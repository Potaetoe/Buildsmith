import {lstat, open} from 'node:fs/promises';
import {join} from 'node:path';
import {characterTree, localTree, matchClass} from './pobtree.mjs';

const installed = () => process.env.BUILDSMITH_POB2_HOME ||
  (process.env.APPDATA && join(process.env.APPDATA,'Path of Building Community (PoE2)'));
const allowed = /^(?:skills|frame|mastery-effect-active|group-background|background(?:-[a-z]{1,24})?)\.webp$/;
const valid = id => Number.isSafeInteger(id) && id >= 0;
const data = value => value && typeof value === 'object' ? Object.values(value) : [];
const label = x => typeof x === 'string' ? x.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g,' ').trim() : '';
const stats = value => data(value).flatMap(x => label(x).split('\n')).filter(Boolean);
const round = x => Math.round(x * 1000) / 1000;
const error = message => Object.assign(new Error(message),{status:404});
const artError = () => error('This passive tree image is unavailable.');
const finite = (...numbers) => numbers.every(n => Number.isFinite(n) && Math.abs(n) <= 1000000);

// No arbitrary file route. Only the local WebP atlases referenced by the
// selected installed tree are readable, never player XML, settings or Lua.
export async function treeAsset(installDir = installed(),version,file) {
  if (typeof version !== 'string' || !/^\d{1,2}[._]\d{1,2}$/.test(version) ||
      typeof file !== 'string' || !allowed.test(file)) throw artError();
  version = version.replace('.','_');
  let handle;
  try {
    const tree = await localTree(installDir,version);
    if (!tree?.spriteCoords?.[file]) throw artError();
    const path = join(installDir,'TreeData',version,file);
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size < 12 || stat.size > 8*1024*1024) throw artError();
    handle = await open(path,'r');
    const bytes = Buffer.alloc(stat.size);
    for (let offset=0; offset<bytes.length;) {
      const {bytesRead} = await handle.read(bytes,offset,bytes.length-offset,offset);
      if (!bytesRead) throw artError();
      offset += bytesRead;
    }
    if (bytes.toString('ascii',0,4)!=='RIFF' || bytes.toString('ascii',8,12)!=='WEBP') throw artError();
    return bytes;
  } catch { throw artError(); }
  finally { await handle?.close(); }
}

function sprites(tree,version) {
  const assets = {}, cache = new Map();
  for (const [file,atlas] of Object.entries(tree.spriteCoords ?? {})) {
    if (!allowed.test(file)) continue;
    for (const [key,sprite] of Object.entries(atlas ?? {})) {
      const {x,y,w,h} = sprite ?? {};
      if (![x,y,w,h].every(n=>valid(n) && n<=32768) || !w || !h) continue;
      cache.set(key,{file,x,y,w,h});
    }
  }
  function lookup(key) {
    const icon = cache.get(key);
    if (icon) assets[icon.file] = '/api/tree-asset/'+version+'/'+icon.file;
    return icon;
  }
  return {lookup,assets};
}

function typeOf(n) {
  if (n.classesStart) return 'start';
  if (n.isAscendancyStart) return 'ascendancyStart';
  if (n.isOnlyImage) return 'mastery';
  if (n.isJewelSocket) return 'jewel';
  if (n.isKeystone) return 'keystone';
  return n.isNotable ? 'notable' : 'normal';
}
const artwork = {
  normal:['Normal',37,54], notable:['Notable',54,80], keystone:['Keystone',82,120],
  jewel:['Socket',76,76], mastery:['',380,0], start:['',37,1], ascendancyStart:['',0,50]
};
function decorate(node,n,tree,lookup) {
  const {type}=node;
  const [key,iconSize,frameSize] = artwork[type];
  node.iconSize = n.containJewelSocket ? 80 : iconSize;
  node.frameSize = n.ascendancyName && type==='normal' ? 80 :
    n.ascendancyName && type==='notable' && !n.containJewelSocket ? 100 : frameSize;
  if (type==='start') return;
  if (type==='ascendancyStart') {
    const image=lookup('AscendancyMiddle');
    if (image) node.frame = {active:image,inactive:image};
    return;
  }
  node.icon=lookup(n.isOnlyImage ? n.activeEffectImage : n.icon);
  const overlay = n.nodeOverlay ?? tree.nodeOverlay?.[key];
  if (overlay) node.frame={active:lookup(overlay.alloc),inactive:lookup(overlay.unalloc)};
}
function backgrounds(base,asc,origin,lookup) {
  const results=[];
  function add(image,geometry,center=geometry,rotation=0) {
    if (!geometry || !center || !finite(center.x,center.y,geometry.width,geometry.height)) return;
    const icon=lookup(image);
    if (icon) results.push({icon,x:center.x,y:center.y,width:2*geometry.width,height:2*geometry.height,rotation});
  }
  const bg=base?.background;
  if (bg) {
    add(asc?.background?.image ?? bg.image,bg);
    if (origin) add('BGTreeActive',bg.active,bg,Math.PI/2+Math.atan2(origin.y-bg.y,origin.x-bg.x));
    add('BGTree',bg.bg,bg);
  }
  if (asc?.background) add(asc.background.image,asc.background);
  return results;
}

// PoB2 stores one-based orbit lookup tables and zero-based node offsets.
// Angles are not uniformly spaced. Use its actual radians for every node.
function location(n,tree) {
  const g = tree.groups[n.group], orbit = n.orbit+1;
  const radius = tree.constants.orbitRadii?.[orbit];
  const angle = tree.constants.orbitAnglesByOrbit?.[orbit]?.[n.orbitIndex+1];
  if (!g || !finite(g.x,g.y,radius,angle)) return;
  return {x:round(g.x + Math.sin(angle)*radius),y:round(g.y - Math.cos(angle)*radius)};
}

// Curved connections have a signed radius index. Send the center of the
// smaller arc for the canvas. Same-ring edges use the shared group center.
function edge(a,b,orbit,tree) {
  const line=[a.id,b.id];
  const radius=tree.constants.orbitRadii[Math.abs(orbit)+1];
  if (orbit && radius>0) {
    const dx=b.x-a.x, dy=b.y-a.y, distance=Math.hypot(dx,dy);
    if (distance>0 && distance<radius*2) {
      const normal=Math.sign(orbit)*Math.sqrt(radius*radius-distance*distance/4)/distance;
      return [...line,round(a.x+dx/2+normal*dy),round(a.y+dy/2-normal*dx)];
    }
  } else if (orbit===0) {
    const n=tree.nodes[a.id], m=tree.nodes[b.id];
    if (n.group===m.group && n.orbit===m.orbit && n.orbit!==0) {
      const group=tree.groups[n.group];
      return [...line,group.x,group.y];
    }
  }
  return line;
}

function resolve(n,base,asc,snapshot) {
  if (n.isSwitchable) {
    const choice=n.options?.[base?.name] ?? n.options?.[asc?.name];
    if (choice) return {...n,...choice};
  }
  if (n.isAttribute || n.isMultipleChoiceVariant) {
    const name=snapshot.attributes?.[n.skill] ?? snapshot.choices?.[n.skill];
    const effect=snapshot.effects?.[n.skill];
    const choice=data(n.options).find(v=>v.name===name || (effect && v.effectId===effect));
    if (choice) return {...n,...choice};
  }
  return n;
}

export async function treeMap(build,installDir=installed()) {
  const source=build?.character ?? build;
  if (!source || (source.game && source.game!=='Path of Exile 2')) throw error('Choose a PoE2 character first.');
  const profile=source.fields ?? source;
  const snapshot=source.tree?.version && Array.isArray(source.tree.ids) ? source.tree : characterTree(source);
  const version=snapshot.version;
  if (!version) throw error('Import a character with a matching PoB2 tree version to display its passives.');
  const tree=await localTree(installDir,version).catch(()=>null);
  if (!tree?.groups || !tree.constants?.orbitRadii || !tree.constants?.orbitAnglesByOrbit) {
    throw error('The matching PoB2 tree is unavailable. Check the installed version of Path of Building 2.');
  }
  const {base,asc}=matchClass(tree,snapshot.ascendancy || profile.className || build.className || '');
  const className=[base?.name,asc?.name].filter(Boolean).join(' / ') || profile.className || '';
  const {lookup,assets}=sprites(tree,version);
  const selected=new Set(snapshot.ids.filter(valid)), nodes=[], edges=[], start=[], warnings=[];
  const map=new Map(), seen=new Set();
  let origin;
  if (!base) warnings.push('No matching class start was found. Check the imported class before editing.');
  for (const [key,record] of Object.entries(tree.nodes)) {
    if (!record || !valid(record.skill) || String(record.skill)!==key) continue;
    const n=resolve(record,base,asc,snapshot), id=n.skill;
    if (n.ascendancyName && n.ascendancyName!==asc?.name) continue;
    const requirements=data(n.unlockConstraint?.nodes);
    if (requirements.some(k=>!selected.has(k)) && !selected.has(id)) continue;
    const req=n.variantRequirement;
    if (req && req.effectId!==snapshot.effects?.[req.nodeId] && !selected.has(id)) continue;
    const coords=location(n,tree);
    if (!coords) continue;
    const type=typeOf(n), classes=data(n.classesStart);
    const isStart=type==='start' || type==='ascendancyStart';
    const node={id,name:classes.length ? classes.join(' / ') : label(n.name),stats:stats(n.stats),...coords,type,
      eligible:Boolean(base) && !isStart && !n.isOnlyImage && !n.isFreeAllocate &&
        (!n.isMultipleChoiceVariant || selected.has(id))};
    if (type==='start' && classes.includes(base?.name)) {
      start.unshift(id);
      origin=node;
    }
    if (type==='ascendancyStart') start.push(id);
    if (n.ascendancyName) node.ascendancy=n.ascendancyName;
    if (n.isMultipleChoiceOption) {
      const parent=data(n.connections).find(v=>tree.nodes[v.id]?.isMultipleChoice);
      if (parent) node.choiceGroup=parent.id;
    }
    if (n.isAttribute) {
      node.attribute=true;
      node.options=data(n.options).map(v=>({name:label(v.name),stats:stats(v.stats),icon:lookup(v.icon)}));
    }
    if (n.isMultipleChoiceVariant) {
      node.variant=true;
      if (!selected.has(id)) node.stats.push('Choose a variant in Path of Building 2 and reimport.');
    }
    if (n.isFreeAllocate) node.free=true;
    decorate(node,n,tree,lookup);
    map.set(id,node);
    nodes.push(node);
  }
  for (const a of nodes) {
    if (a.type==='mastery') continue;
    for (const link of data(tree.nodes[a.id].connections)) {
      const b=map.get(link?.id);
      if (!b || a===b || b.type==='mastery' || a.ascendancy!==b.ascendancy) continue;
      const uid=Math.min(a.id,b.id)+'/'+Math.max(a.id,b.id);
      if (seen.has(uid)) continue;
      seen.add(uid);
      edges.push(edge(a,b,link.orbit ?? 0,tree));
    }
  }
  const allocated=[...selected].filter(id=>map.has(id) && !start.includes(id) && map.get(id).type!=='mastery');
  const offTree=[...selected].filter(id=>!map.has(id));
  const unknown=offTree.filter(id=>!snapshot.choices?.[id]);
  if (unknown.length) warnings.push('The diagram omits unmapped IDs '+unknown.join(', ')+'. Your import keeps them.');
  const bonuses=offTree.filter(id=>snapshot.choices?.[id]).map(id=>snapshot.choices[id]);
  if (bonuses.length) warnings.push('The import also includes '+bonuses.join(', ')+' outside the diagram.');
  if (!assets['skills.webp']) warnings.push('This PoB2 version lacks WebP icons. The diagram uses simple markers.');
  if (!origin && base) warnings.push('The installed tree has no matching class origin.');
  if (!selected.size) warnings.push('No allocated passives were imported. This is the unallocated class tree.');
  return {version:version.replace('_','.'),className,ascendancy:asc?.name || '',nodes,edges,start,allocated,offTree,
    unknown,assets,backgrounds:backgrounds(base,asc,origin,lookup),warnings};
}

