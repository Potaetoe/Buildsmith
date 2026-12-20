// Offline desktop and integration fixture. Every input and output lives below
// a freshly created temp folder. All tree data and review text are synthetic.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRoster } from '../lib/roster.mjs';
import { profile, workspace } from '../lib/workspace.mjs';

const allocations = [11, 12, 13, 21, 22, 23, 31, 32, 41, 42, 51];
const treePicks = [
  { id: 14, reason: 'Compare the extra physical damage with your current sword.' },
  { id: 24, reason: 'Choose Dexterity for the next gem tier.' }
];

function lua(value) {
  if (typeof value !== 'object') return JSON.stringify(value);
  return (
    '{' +
    Object.entries(value)
      .map(([key, v]) => '[' + JSON.stringify(key) + ']=' + lua(v))
      .join(',') +
    '}'
  );
}

function passiveTree() {
  const groups = { 1: { x: 0, y: 0 } };
  const nodes = { 1: { skill: 1, group: 1, orbit: 0, orbitIndex: 0, classesStart: { 1: 'Duelist' } } };
  const names = ['Physical damage', 'Attributes', 'Sword mastery', 'Armour', 'Bleeding', 'Attack speed'];
  for (let branch = 1; branch <= 6; branch++) {
    const angle = (branch * Math.PI) / 3;
    for (let step = 1; step <= 5; step++) {
      const id = branch * 10 + step,
        radius = step * 210;
      groups[id] = { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
      nodes[id] = {
        skill: id,
        stringId: 'fixture' + id,
        group: id,
        orbit: 0,
        orbitIndex: 0,
        name: names[branch - 1],
        isNotable: step === 4,
        isAttribute: id === 24,
        stats: { 1: id === 24 ? 'Choose an attribute' : 'Sample modifier ' + id },
        connections: { 1: { id: step === 1 ? 1 : id - 1 } }
      };
    }
  }
  return (
    'return ' +
    lua({
      classes: {
        1: { name: 'Duelist', ascendancies: { 1: { name: 'Master at Arms', internalId: 'Duelist1' } } }
      },
      constants: { orbitRadii: { 1: 0 }, orbitAnglesByOrbit: { 1: { 1: 0 } } },
      groups,
      nodes
    })
  );
}

const equipment = [
  ['Weapon 1', 'Sunder Edge', 'Greatsword', 'Adds 12 to 25 Physical Damage'],
  ['Boots', 'Ember Trail', 'Iron Greaves', '15% increased Movement Speed'],
  ['Amulet', 'Verdant Locket', 'Jade Amulet', '+10 to Dexterity'],
  ['Gloves', 'Iron Grasp', 'Iron Gauntlets', '+26 to maximum Life']
];
const xml = `<PathOfBuilding2>
  <Build className="Duelist" ascendClassName="Master at Arms" level="35" mainSocketGroup="1"/>
  <Skills>
    <Skill><Gem nameSpec="Perforate" level="8"/><Gem nameSpec="Gouge"/></Skill>
    <Skill><Gem nameSpec="Engage"/></Skill>
  </Skills>
  <Items>${equipment
    .map(
      ([slot, name, base, mod], i) =>
        `<Item id="${i + 1}">Rarity: RARE\n${name}\n${base}\nImplicits: 0\n${mod}</Item><Slot itemId="${i + 1}" name="${slot}"/>`
    )
    .join('')}</Items>
  <Tree><Spec treeVersion="1_0" nodes="${allocations.join(',')}"/></Tree>
</PathOfBuilding2>`;
const slots =
  'return {\n' +
  equipment.map(([name], i) => `\t["${name}"] = { id = "Fixture${i}", slot_x = 0 },`).join('\n') +
  '\n}';
const gems =
  'return {\n' +
  ['Perforate', 'Gouge', 'Engage', 'Eviscerate']
    .map(name => {
      const support = name === 'Gouge';
      const id = 'Metadata/Items/Gems/' + (support ? 'Support' : 'Skill') + 'Gem' + name;
      return `\t["${id}"] = {\n\t\tname = "${name}",\n\t\tgameId = "${id}",\n\t\tsupport = ${support},\n\t},`;
    })
    .join('\n') +
  '\n}';

async function seed(directory, pobInstall, pobFolders) {
  const db = workspace(directory, { seed: false });
  const roster = createRoster({ folders: pobFolders, install: pobInstall });
  const source = { source: 'pob', realm: 'poe2' };
  const { characters } = await roster.handle({ ...source, op: 'list' });
  const { previewId } = await roster.handle({ ...source, op: 'preview', key: characters[0].key });
  const { id } = await roster.handle(
    {
      op: 'import',
      mode: 'new',
      keepGoal: true,
      previewId,
      id: db.read().builds[0].id,
      version: db.read().version
    },
    db
  );
  const edit = build => db.act({ op: 'edit', id, version: db.read().version, build });
  await edit({ patch: '1.0', rotation: 'Parry → Engage → Perforate' });
  const { state } = await edit({ notes: 'Practice charge generation before switching to Eviscerate.' });
  const build = profile(state.builds[0]);
  const sources = ['Perforate', 'Eviscerate'].map((title, i) => ({
    title,
    author: 'Test fixture',
    patch: build.patch,
    stage: i ? 'later' : 'now',
    link: 'https://poe2db.tw/us/' + title,
    tip: i ? 'Test charge generation on a boss.' : 'Compare the next gem tier.',
    tradeoff: 'Verify the requirements in game.'
  }));
  const capture = {
    build,
    urls: sources.map(s => s.link),
    searches: 2,
    date: new Date().toISOString(),
    result: {
      game: build.game,
      patch: build.patch,
      sources,
      changes: {},
      checks: ['Check the active weapon set.'],
      answer:
        'Simulated review. Compare the physical damage and Dexterity passives before switching to Eviscerate.'
    }
  };
  const review = await db.act({ id, version: state.version, op: 'sessionResearch' }, undefined, capture);
  // Reproduce an older saved live review so applying its picks needs no new request.
  const b = review.state.builds[0];
  Object.assign(b.research, { origin: 'live', treePicks, snapshot: b.character.date });
  await writeFile(join(directory, 'builds.json'), JSON.stringify(review.state));
  return { id, version: review.state.version };
}

export async function prepareFixture() {
  const home = await mkdtemp(join(tmpdir(), 'buildsmith-ui-'));
  const cleanup = () => rm(home, { recursive: true, force: true, maxRetries: 3 });
  try {
    const directory = join(home, 'library'),
      gameFolder = join(home, 'Path of Exile 2');
    const pobInstall = join(home, 'PoB2'),
      saves = join(home, 'Builds'),
      pobFolders = { poe2: [saves] };
    const tree = join(pobInstall, 'TreeData', '1_0'),
      data = join(pobInstall, 'Data');
    for (const folder of [gameFolder, saves, tree, data]) await mkdir(folder, { recursive: true });
    await writeFile(join(tree, 'tree.lua'), passiveTree());
    await writeFile(join(data, 'Gems.lua'), gems);
    await writeFile(join(data, 'InventorySlots.lua'), slots);
    await writeFile(join(saves, 'Emberblade.xml'), xml);
    const identity = await seed(directory, pobInstall, pobFolders);
    return {
      directory,
      gameFolder,
      pobInstall,
      pobFolders,
      cleanup,
      ...identity,
      allocations: [...allocations],
      picks: treePicks.map(p => p.id)
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  // Disable CLI discovery for this preview process only.
  process.env.PATH = '';
  delete process.env.APPDATA;
  const { start } = await import('../server.mjs');
  const fixture = await prepareFixture();
  try {
    const { origin, server } = await start({ port: 0, ...fixture });
    console.log('Synthetic offline Buildsmith preview', origin);
    const stop = () => {
      server.close();
      server.closeAllConnections();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    await new Promise(done => server.once('close', done));
  } finally {
    await fixture.cleanup();
  }
}
