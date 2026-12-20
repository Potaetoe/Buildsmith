/** Use PoB2's Ascendancy identity even for small nodes with ordinary-looking names. */
export const isAscendancy = node => Boolean(node?.ascendancy) || node?.type === 'ascendancyStart';

// Match PoB2's CountAllocNodes. A choice underneath a paid Ascendancy passive is free.
export const costsAscendancy = node =>
  isAscendancy(node) &&
  node.type !== 'ascendancyStart' &&
  node.type !== 'start' &&
  !node.free &&
  !node.choiceOption &&
  node.choiceGroup == null;

/** Count spent points only. A character's level cannot establish which trials they completed. */
export function ascendancySpent(ids, byId) {
  let spent = 0;
  for (const id of ids) {
    if (costsAscendancy(byId.get(id))) spent++;
  }
  return spent;
}

export function ascendancyLimitMessage(limit) {
  const action = limit
    ? 'Refund an Ascendancy point in this plan or refresh your PoB2 import.'
    : 'Allocate Ascendancy points in PoB2 and refresh your import.';
  return (
    'Your import shows ' + limit + ' spent Ascendancy ' + (limit === 1 ? 'point. ' : 'points. ') + action
  );
}
