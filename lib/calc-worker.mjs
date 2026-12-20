import { spawn } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from './build-profile.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const failure = 'PoB2 could not calculate this setup. Update PoB2, open the build and save it again.';
const outputLimit = 131072;

async function localFile(path) {
  return (await lstat(path).catch(() => null))?.isFile();
}

function invoke(exe, install, input, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(exe, [], {
      cwd: install,
      windowsHide: true,
      timeout: 25000,
      stdio: ['pipe', 'pipe', 'ignore']
    });
    const cancel = () => child.kill();
    signal.addEventListener('abort', cancel, { once: true });
    let output = '';
    let overflow = false;
    child.stdout.setEncoding('utf8').on('data', chunk => {
      if (overflow) return;
      output += chunk;
      if (output.length > outputLimit) {
        overflow = true;
        cancel();
      }
    });
    child.on('error', () => reject(new Error(failure)));
    // An early engine exit closes the input pipe before the process closes.
    child.stdin.on('error', () => {});
    child.on('close', code => {
      signal.removeEventListener('abort', cancel);
      if (signal.aborted) return reject(signal.reason);
      try {
        check(code === 0 && !overflow, failure);
        resolve(JSON.parse(output));
      } catch {
        reject(new Error(failure));
      }
    });
    child.stdin.end(JSON.stringify(input));
  });
}

/** Resolve only the shipped calculator executable and a local PoB2 installation. */
export async function openCalculator(install, signal) {
  check(install && isAbsolute(install) && !/^[\\/]{2}/.test(install), 'Install PoB2 locally first.');
  const hasRuntime =
    (await localFile(join(install, 'lua51.dll'))) && (await localFile(join(install, 'Launch.lua')));
  check(hasRuntime, 'Install the Windows desktop version of PoB2 first.');
  const packaged = join(root, 'runtime/Calculator.exe');
  const exe = (await localFile(packaged)) ? packaged : join(root, 'desktop/dist/Calculator.exe');
  check(await localFile(exe), 'Install the latest Buildsmith release to enable the calculator.');
  const manifest = await readFile(join(install, 'manifest.xml'), 'utf8');
  const version = manifest.match(/\bnumber="([\d.]+)"/)?.[1];
  check(version, failure);
  return { manifest, version, run: input => invoke(exe, install, input, signal) };
}
