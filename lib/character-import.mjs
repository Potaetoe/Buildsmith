import { characterTree } from './pobtree.mjs';
import { field, fresh, revise, check, loadoutFields } from './build-profile.mjs';
import { recordTree, retireUndo } from './plan-history.mjs';

export const hasPlanEdits = b =>
  Boolean(b.character && loadoutFields.some(k => b[k] !== (b.character.fields[k] || '')));

/** Create a detached build or refresh the matching link while keeping the player’s goal and notes. */
export function importCharacter(snapshot, b, data) {
  check(
    snapshot && snapshot.game === 'Path of Exile 2' && snapshot.realm === 'poe2',
    'Preview your PoE2 character first.'
  );
  const incoming = Object.fromEntries(loadoutFields.map(k => [k, field(k, snapshot.fields[k] || '')]));
  if (snapshot.fields.patch) incoming.patch = field('patch', snapshot.fields.patch);
  if (data.mode === 'new') {
    const goal = data.keepGoal === true && b?.game === snapshot.game ? b.goal : '';
    b = fresh({ name: snapshot.name.slice(0, 100).toWellFormed(), game: snapshot.game, goal, ...incoming });
  } else {
    check(
      data.mode === 'refresh' &&
        b &&
        !b.archived &&
        b.game === snapshot.game &&
        b.character?.key === snapshot.key &&
        b.character.source === snapshot.source &&
        snapshot.source === 'pob',
      'Choose this character’s original save to refresh it.'
    );
    if (Object.keys(incoming).some(k => b[k] !== incoming[k]))
      revise(b, incoming, 'Refreshed from Path of Building 2');
  }
  if (b.character) {
    retireUndo(b);
    const previous = b.character.tree || characterTree(b.character);
    const current = snapshot.tree || characterTree(snapshot);
    if (
      previous.ids?.length &&
      (current.version !== previous.version ||
        previous.ids.length !== current.ids.length ||
        previous.ids.some(id => !current.ids.includes(id)))
    ) {
      recordTree(b, previous, 'Imported level ' + b.character.fields.level);
    }
  }
  b.character = snapshot;
  return b;
}
