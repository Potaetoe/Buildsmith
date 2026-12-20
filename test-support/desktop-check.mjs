import fs from 'node:fs';
import { prepareFixture } from './fixture.mjs';
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';
const f = await prepareFixture();
try {
  const env = {
    ...process.env,
    BUILDSMITH_POB2_HOME: f.pobInstall,
    BUILDSMITH_POB2_DIR: f.pobFolders.poe2[0]
  };
  for (const arg of ['--smoke-test', '--smoke-tree']) {
    if (arg === '--smoke-tree')
      fs.writeFileSync(
        join(f.pobInstall, 'poe_api_response.json'),
        JSON.stringify({
          character: {
            id: 'abcd1234'.repeat(8),
            name: 'TestBlade',
            class: 'Duelist1',
            level: 35,
            realm: 'poe2',
            league: 'Fixture',
            metadata: { version: '1.0.0c' },
            equipment: [{ inventoryId: 'Weapon', typeLine: 'Greatsword', explicitMods: ['+19 to Strength'] }],
            skills: [{ typeLine: 'Perforate', socketedItems: [{ typeLine: 'Gouge', support: true }] }],
            passives: { hashes: f.allocations }
          }
        })
      );
    const r = spawnSync(resolve(process.env.TEST_HOME || '.', 'Buildsmith.exe'), [arg], {
      env,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 42000
    });
    console.log(arg, r.status, r.stdout, r.stderr, r.error?.message || '');
    if (r.status !== 0) process.exitCode = 1;
  }
} finally {
  await f.cleanup();
}
