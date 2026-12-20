import childProcess from 'node:child_process';
import fs from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

export function codexPath() {
  const win = process.platform === 'win32';
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
  const candidates = [win ? 'codex.exe' : 'codex'];
  if (win) {
    // Use the native executable, never a cmd or PowerShell wrapper.
    const base = 'node_modules/@openai/codex';
    for (const folder of ['bin', 'codex']) {
      const suffix = 'vendor/' + arch + '-pc-windows-msvc/' + folder + '/codex.exe';
      candidates.push(
        base + '/node_modules/@openai/codex-win32-' + process.arch + '/' + suffix,
        'node_modules/@openai/codex-win32-' + process.arch + '/' + suffix,
        base + '/' + suffix
      );
    }
  }
  const folders = (process.env.PATH ?? '').split(delimiter);
  if (win && process.env.APPDATA) folders.push(join(process.env.APPDATA, 'npm'));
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

/** Check CLI availability and sign-in without exposing account details or starting a model run. */
export async function codexStatus() {
  const exe = codexPath();
  if (!exe) return { installed: false };
  const call = args =>
    new Promise(resolve =>
      childProcess.execFile(
        exe,
        args,
        { windowsHide: true, shell: false, timeout: 12000, maxBuffer: 256000 },
        (error, stdout, stderr) => {
          resolve({ ok: !error, output: stdout + '\n' + stderr });
        }
      )
    );
  const v = await call(['--version']);
  const auth = await call(['login', 'status']);
  const help = await call(['exec', '--help']);
  const supported =
    help.ok &&
    ['--output-schema', '--json', '--sandbox', '--ignore-user-config', '--ephemeral'].every(k =>
      help.output.includes(k)
    );
  const advisory = /unable to open database file|failed to open state db|access is denied|os error 5\b/i.test(
    v.output + auth.output + help.output
  );
  return {
    installed: true,
    version: v.output.match(/codex-cli\s+([\d.]+(?:-[\w.]+)?)/i)?.[1] || 'unknown',
    signedIn: auth.ok && /logged in/i.test(auth.output),
    supported,
    restricted: process.env.CODEX_SANDBOX_NETWORK_DISABLED === '1',
    advisory
  };
}
