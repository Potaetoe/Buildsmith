import { createHash } from 'node:crypto';
import { check } from './build-profile.mjs';
import { choices, planChanges, validateChanges } from './calc-input.mjs';
import { calcSource } from './calc-source.mjs';
import { summary } from './calc-summary.mjs';
import { openCalculator } from './calc-worker.mjs';
import { treeMap } from './tree-map.mjs';

export { choices, validateChanges, summary };

function prepareChanges(build, install) {
  let graph;
  return async changes => {
    if (!changes.plan) return changes;
    check(changes.target || build.treePlan, 'Save a passive plan first.');
    graph ??= await treeMap(build, install);
    return planChanges(changes, build, graph);
  };
}

async function runBatch(trials, { prepare, run, signal, level }) {
  check(trials.length > 0 && trials.length <= 8, 'Compare up to eight independent changes at a time.');
  const batch = [];
  const indices = [];
  const rows = trials.map(() => null);
  for (const [index, trial] of trials.entries()) {
    try {
      batch.push(await prepare(trial));
      indices.push(index);
    } catch {
      signal.throwIfAborted();
    }
  }
  if (!batch.length) return rows;
  const results = await run({ batch });
  check(Array.isArray(results) && results.length === batch.length, 'PoB2 returned an incomplete comparison.');
  // Preserve the position of an unsupported trial when another change succeeds.
  for (const [index, result] of results.entries()) {
    try {
      rows[indices[index]] = summary(result, batch[index], level);
    } catch {
      rows[indices[index]] = null;
    }
  }
  return rows;
}

/** Run one comparison at a time. Only an internal caller may supply a prepared trial or batch. */
export function calculator({ install, folders }) {
  let running = false;
  let last;

  async function compare(db, data, signal, internal) {
    check(!running, 'A comparison is running. Wait for it to finish.');
    running = true;
    try {
      const state = db.read();
      const checkVersion = revision => {
        signal.throwIfAborted();
        check(
          !revision.recoveryRequired && data.version === revision.version,
          'Your build changed. Reopen Compare build.'
        );
      };
      checkVersion(state);
      const build = state.builds.find(item => item.id === data.id && !item.archived);
      check(build?.character, 'Choose an imported character first.');
      const worker = await openCalculator(install, signal);
      const { xml, source } = await calcSource(build, folders, install);

      async function run(input) {
        const result = await worker.run({ xml, ...input });
        checkVersion(db.read());
        return result;
      }
      const menu = choices(await run({}), build, 'PoB2 ' + worker.version + ' · ' + source);
      if (data.changes === undefined) return menu;

      const prepare = prepareChanges(build, install);
      const level = build.character.fields.level;
      if (Array.isArray(internal)) return await runBatch(internal, { prepare, run, signal, level });
      const changes = await prepare(internal ?? validateChanges(data.changes, menu));
      // Retain one detached result in memory. XML and pasted items never enter the library.
      const key = createHash('sha256')
        .update(xml)
        .update(worker.manifest)
        .update(JSON.stringify(changes))
        .digest('hex');
      if (last?.key === key) {
        checkVersion(db.read());
        return structuredClone(last.value);
      }
      const value = summary(await run({ changes }), changes, level);
      last = { key, value: structuredClone(value) };
      return value;
    } finally {
      running = false;
    }
  }

  compare.batch = (db, data, signal, trials) => compare(db, { ...data, changes: trials }, signal, trials);
  return compare;
}
