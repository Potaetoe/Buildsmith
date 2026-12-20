import { spawn } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

/** Launch only the executable in the configured PoB2 installation, with no browser-supplied arguments. */
export function pobClient(install) {
  const executable = install && join(install, 'Path of Building-PoE2.exe');
  const message = 'Open Path of Building 2 from the Windows Start menu.';

  async function canOpen() {
    return Boolean(executable && (await lstat(executable).catch(() => null))?.isFile());
  }

  async function launch() {
    if (!(await canOpen())) throw Object.assign(new Error(message), { status: 400 });
    await new Promise((resolve, reject) => {
      const child = spawn(executable, [], { cwd: install, detached: true, stdio: 'ignore', shell: false });
      child.once('error', () => reject(new Error(message)));
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    });
    return { opened: true };
  }

  return { canOpen, launch };
}
