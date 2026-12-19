export const fields=Object.freeze(['skills','rotation','gear','passives','goal','notes']);

export function must(condition,message){if(!condition)throw new Error(message)}
export function text(value,limit,empty=false){
  must(typeof value==='string' && value.length<=limit && (empty||value.trim()) &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value),'Codex returned an invalid research field. Try again.');
  return value.trim();
}
