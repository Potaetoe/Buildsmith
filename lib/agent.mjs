import childProcess from 'node:child_process';
import fs from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';

function codexPath() {
  const win = process.platform === 'win32';
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
  const candidates = [win ? 'codex.exe' : 'codex'];
  if (win) {
    // Use the native executable, never a cmd or PowerShell wrapper.
    const base = 'node_modules/@openai/codex';
    for (const folder of ['bin', 'codex']) {
      const suffix = 'vendor/' + arch + '-pc-windows-msvc/' + folder + '/codex.exe';
      candidates.push(base + '/node_modules/@openai/codex-win32-' + process.arch + '/' + suffix,
        'node_modules/@openai/codex-win32-' + process.arch + '/' + suffix, base + '/' + suffix);
    }
  }
  const folders=(process.env.PATH ?? '').split(delimiter);
  if(win&&process.env.APPDATA)folders.push(join(process.env.APPDATA,'npm'));
  for (const dir of new Set(folders)) {
    if (!isAbsolute(dir)) continue;
    for (const name of candidates) {
      const path = join(dir, name);
      try {
        if (fs.statSync(path, { throwIfNoEntry: false })?.isFile()) return path;
      } catch {
        // An inaccessible PATH entry must not hide providers that follow it.
      }
    }
  }
  return null;
}

// These checks never start a model run or return a login identifier, account
// value, system path, credential or the source process's diagnostic output.
export async function codexStatus(){
  const exe=codexPath();
  if(!exe)return {installed:false};
  const call=args=>new Promise(resolve=>childProcess.execFile(exe,args,
    {windowsHide:true,shell:false,timeout:12000,maxBuffer:256000},(error,stdout,stderr)=>{
      resolve({ok:!error,output:stdout+'\n'+stderr});
    }));
  const v=await call(['--version']);
  const auth=await call(['login','status']);
  const help=await call(['exec','--help']);
  const supported=help.ok&&['--output-schema','--json','--sandbox','--ignore-user-config','--ephemeral'].every(k=>help.output.includes(k));
  const advisory=/unable to open database file|failed to open state db|access is denied|os error 5\b/i.test(v.output+auth.output+help.output);
  return {installed:true,version:v.output.match(/codex-cli\s+([\d.]+(?:-[\w.]+)?)/i)?.[1]||'unknown',
    signedIn:auth.ok&&/logged in/i.test(auth.output),supported,
    restricted:process.env.CODEX_SANDBOX_NETWORK_DISABLED==='1',advisory};
}

function cliFailure(diagnostic) {
  // Never return CLI logs, which may contain the entire prompt or local paths.
  if (/failed to (?:initialize in-process app-server|open state db)|unable to open database file/i.test(diagnostic)&&/access is denied|os error 5|unable to open database/i.test(diagnostic)){
    return new Error('Windows denied Codex access to its local state. Start Buildsmith.exe in your signed-in Windows session. Use Check Codex to verify access before retrying.');
  }
  if (/unknown feature|unexpected argument|not supported with|unrecognized option/i.test(diagnostic)){
    return new Error('This Codex CLI does not support the required options. Check your installed CLI version under Check Codex.');
  }
  if (/access is denied|permission denied|os error 5\b/i.test(diagnostic)) {
    return new Error('Windows denied access while starting Codex. Open Buildsmith.exe under your signed-in Windows account and check that Codex can start there. Your previous research is unchanged.');
  }
  if (/error sending request|connection refused|failed to connect|network is unreachable|timed out/i.test(diagnostic)) {
    return new Error('Codex could not connect. Check your network and retry. No results were replaced.');
  }
  if (/unauthorized|authenticat|sign in|codex login|\b401\b/i.test(diagnostic)) {
    return new Error('Codex needs a login. Run codex login and try again.');
  }
  if (/rate limit|usage limit|quota|\b429\b/i.test(diagnostic)) {
    return new Error('Codex reached a usage limit. Try again later.');
  }
  return new Error('Codex could not complete the request. Check your connection, CLI version and sign-in.');
}

const maxOutputBytes = 10 * 1024 * 1024;
const disabled = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'browser_use',
  'computer_use', 'multi_agent', 'image_generation', 'view_image', 'js_repl', 'memories'];

// Each guided action gets a fresh process, schema and input. Never resume a thread.
export async function runCodex({prompt, system, schema}, signal, onChunk) {
  signal.throwIfAborted();
  const exe = codexPath();
  if (!exe) throw new Error('Install the Codex CLI and sign in before using Codex.');
  const dir = await mkdtemp(join(tmpdir(), 'buildsmith-'));
  try {
    await writeFile(join(dir, 'reply.json'), JSON.stringify(schema), { mode: 0o600 });
    const args = ['--no-daemon', '--ask-for-approval', 'never', '--search', 'exec', '--ignore-user-config',
      '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '--color', 'never',
      '--json', '-c', 'project_doc_max_bytes=0',
      ...disabled.flatMap(feature => ['--disable', feature]), '--output-schema', 'reply.json', '-'];
    signal.throwIfAborted();
    await new Promise((resolve, reject) => {
      const child = childProcess.spawn(exe, args, {
        cwd: dir, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'],
        signal, killSignal: 'SIGKILL'
      });
      let bytes = 0, diagnostic = '', failed = false;
      const fail = () => { failed = true; };
      for (const stream of [child, child.stdin, child.stdout, child.stderr]) stream.on('error', fail);
      child.stdout.setEncoding('utf8').on('data', data => {
        if (failed || signal.aborted) return;
        bytes += Buffer.byteLength(data);
        if (bytes <= maxOutputBytes) {
          try { return onChunk(data); } catch { /* Discard partial results. */ }
        }
        failed = true;
        child.kill('SIGKILL');
      });
      child.stderr.setEncoding('utf8').on('data', data => { diagnostic = (diagnostic + data).slice(-4000); });
      // Wait for both output pipes to close before deleting the private working directory.
      child.once('close', code => {
        if (signal.aborted) return reject(signal.reason);
        if (failed || code !== 0) return reject(cliFailure(diagnostic));
        resolve();
      });
      child.stdin.end(system + '\n\n' + prompt);
    });
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
