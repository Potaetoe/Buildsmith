import {createHash,randomUUID} from 'node:crypto';
import {lstat,open,opendir,realpath} from 'node:fs/promises';
import {homedir} from 'node:os';
import {isAbsolute,join,relative,resolve,sep} from 'node:path';
import {parseSavedCharacter} from './importer.mjs';
import {normalizeCharacter} from './character.mjs';
import {spawn} from 'node:child_process';
import {enrichTree} from './pobtree.mjs';

const digest=(...parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const maxBytes=4*1024*1024;
const gggKey=(realm,id)=>digest('ggg',realm,id);
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const unavailable=()=>fail('This save is unavailable. Rescan your Path of Building saves or choose the file manually.',409);

export function defaultFolders(){
  const docs=[...new Set([homedir(),process.env.OneDrive].filter(Boolean).map(home=>join(home,'Documents')))];
  const roots=(custom,app)=>custom?[resolve(custom)]:docs.map(dir=>join(dir,app,'Builds'));
  return {poe2:roots(process.env.BUILDSMITH_POB2_DIR,'Path of Building (PoE2)')};
}
function checkRealm(source,realm){
  if(!['pob','file'].includes(source)||realm!=='poe2')fail('Select a Path of Exile 2 character.');
  return 'Path of Exile 2';
}
function contained(root,path){
  const sub=relative(root,path);
  return sub && sub!=='..' && !sub.startsWith('..'+sep) && !isAbsolute(sub);
}
async function scan(folders,realm){
  const game=checkRealm('pob',realm), entries=new Map();
  let budget=10000, limited=false;
  async function visit(root,dir,depth){
    if(depth>10||budget<=0||entries.size>=1000){limited=true;return}
    try{
      const list=await opendir(dir);
      for await(const entry of list){
        if(--budget<0||entries.size>=1000){limited=true;break}
        if(entry.isSymbolicLink()||entry.name.startsWith('.'))continue;
        const path=join(dir,entry.name);
        if(entry.isDirectory()){await visit(root,path,depth+1);continue}
        if(!entry.isFile()||!entry.name.toLowerCase().endsWith('.xml'))continue;
        const st=await lstat(path).catch(()=>null);
        if(!st?.isFile())continue;
        const key=digest('pob',realm,process.platform==='win32'?path.toLowerCase():path);
        const name=relative(root,path).slice(0,-4).split(sep).join(' / ');
        entries.set(key,{root,path,summary:{source:'pob',key,name,realm,game,modified:st.mtime.toISOString()}});
      }
    }catch{ /* Missing, moved or inaccessible saves can still be selected manually. */ }
  }
  for(const folder of [folders[realm]||[]].flat()){
    try{
      const root=await realpath(folder);
      if((await lstat(root)).isDirectory())await visit(root,root,0);
    }catch{}
  }
  return {entries,limited};
}
// The browser can identify a listed file only by its opaque key. Recheck the
// canonical path and read a bounded amount from the open file, even if it grows.
async function readSave(entry){
  let file;
  try {
    const {root,path}=entry;
    const actual=await realpath(path);
    if(!contained(root,actual)||relative(path,actual)!==''||!(await lstat(path)).isFile())unavailable();
    file=await open(path,'r');
    const before=await file.stat();
    if(!before.isFile()||before.size===0)unavailable();
    if(before.size>maxBytes)fail('Choose a PoB save up to 4 MiB.');
    const bytes=Buffer.alloc(before.size);
    for(let offset=0;offset<bytes.length;){
      const part=await file.read(bytes,offset,bytes.length-offset,offset);
      if(!part.bytesRead)unavailable();
      offset+=part.bytesRead;
    }
    const after=await file.stat();
    if(after.mtimeMs!==before.mtimeMs||after.size!==before.size)unavailable();
    return {text:bytes.toString('utf8'),modified:after.mtime.toISOString()};
  }catch(e){if(e.status)throw e;unavailable()}
  finally{await file?.close()}
}

export function defaultInstall(){
  return process.env.BUILDSMITH_POB2_HOME||
    (process.env.APPDATA?join(process.env.APPDATA,'Path of Building Community (PoE2)'):'');
}

export function createRoster({folders=defaultFolders(),install=defaultInstall(),now=Date.now}={}){
  const executable=install&&join(install,'Path of Building-PoE2.exe');
  const apiFile=install&&join(install,'poe_api_response.json');
  const canOpen=async()=>Boolean(executable&&(await lstat(executable).catch(()=>null))?.isFile());
  const pending=new Map();
  let saved=new Map(),cached=null;
  const timestamp=()=>new Date(now()).toISOString();
  async function launch(){
    if(!await canOpen())fail('Open Path of Building 2 from the Windows Start menu.');
    await new Promise((done,reject)=>{
      const child=spawn(executable,[],{cwd:install,detached:true,stdio:'ignore',shell:false});
      child.once('error',()=>reject(new Error('Open Path of Building 2 from the Windows Start menu.')));
      child.once('spawn',()=>{child.unref();done()});
    });
    return {opened:true};
  }
  // PoB2 writes different API responses to the same file. Only the most recent
  // single-character response can be used. Never collect account or list data.
  // Match a co-saved PoB2 configuration only when the time, level, class and
  // several rare names all agree. Read at most one candidate. No XML metadata leaves here.
  async function supplement(c){
    if(!c.fields.gear||!c.fields.level||!c.tree?.ids?.length)return;
    const rares=c.fields.gear.split('\n').map(line=>line.match(/^.+? - (.+?) \/ .+?\(Rare[,)]/)?.[1]).filter(Boolean);
    if(rares.length<4)return;
    const {entries}=await scan(folders,'poe2');
    const near=[...entries.values()].filter(e=>Math.abs(Date.parse(c.modified)-Date.parse(e.summary.modified))<=90000);
    if(near.length!==1)return;
    const {text}=await readSave(near[0]);
    const {fields}=parseSavedCharacter({game:c.game,text});
    if(fields.level!==c.fields.level||fields.className!==c.fields.className||
      !rares.every(name=>fields.gear?.includes('— '+name+' (')))return;
    const allocations=new Set((fields.passives?.split('\n')[0].split(' - ')[1]||'').split(',').map(Number));
    if(c.tree.ids.filter(id=>allocations.has(id)).length<Math.ceil(c.tree.ids.length*0.90))return;
    const totals=fields.gear?.split('\n').find(s=>s.startsWith('PoB totals (saved configuration)'));
    if(totals)c.pobTotals=totals;
  }
  async function latest(){
    if(!apiFile)return;
    const st=await lstat(apiFile).catch(()=>null);
    if(!st?.isFile()||!st.size||st.size>maxBytes){cached=null;return}
    const stamp=st.mtimeMs+'-'+st.size;
    if(cached?.stamp===stamp)return cached.value;
    try{
      const {text,modified}=await readSave({path:apiFile,root:install});
      const raw=JSON.parse(text).character;
      if(!raw||raw.realm!=='poe2'||(!Array.isArray(raw.equipment)&&!Array.isArray(raw.skills)&&!raw.passives)){
        cached={stamp};return;
      }
      const {id,...c}=normalizeCharacter('poe2',raw);
      const value=await enrichTree({...c,fromGame:true,source:'pob',modified,key:gggKey('poe2',id)},install);
      if(Array.isArray(raw.jewels))value.jewelCount=raw.jewels.length;
      await supplement(value).catch(()=>{});
      cached={stamp,value};
      return value;
    }catch{cached=null;return}
  }
  async function list({source,realm}){
    checkRealm(source,realm);
    if(source!=='pob')fail('Choose Path of Building 2.');
    const [{entries,limited},game]=await Promise.all([scan(folders,realm),latest()]);
    saved=entries;
    const characters=[...entries.values()].map(e=>e.summary).sort((a,b)=>b.modified.localeCompare(a.modified));
    if(game){
      const {fields,warnings,counts,tree,pobTotals,...summary}=game;
      characters.unshift({...summary,level:fields.level,className:fields.className});
    }
    return {characters,warnings:limited?['Only part of this folder could be listed. Choose the XML file directly if needed.']:[]};
  }
  async function load({source,realm,key,text}){
    const game=checkRealm(source,realm);
    let name,modified;
    if(source==='pob'){
      const entry=saved.get(key);
      if(!entry){
        const character=await latest();
        if(!character||character.key!==key)unavailable();
        return {...character,date:timestamp()};
      }
      ({text,modified}=await readSave(entry));
      name=entry.summary.name;
    }else{
      if(typeof text!=='string'||!text.trim()||Buffer.byteLength(text)>maxBytes)fail('Choose a PoB2 save or export up to 4 MiB.');
      key=randomUUID();
    }
    const {fields,counts,warnings}=parseSavedCharacter({game,text});
    if(!name)name=[fields.className||'Imported build',fields.level&&'Level '+fields.level].filter(Boolean).join(' - ');
    return enrichTree({source,key,realm,game,name,league:'',fields,counts,warnings,modified,date:timestamp()},install);
  }
  async function preview(data){
    const character=await load(data);
    const previewId=randomUUID();
    for(const [id,p] of pending)if(p.until<=now())pending.delete(id);
    while(pending.size>=12)pending.delete(pending.keys().next().value);
    pending.set(previewId,{character,until:now()+600000});
    return {previewId,character};
  }
  async function checkSave(c,requireFile=false){
    if(c?.source!=='pob')return;
    let current;
    if(c.fromGame){
      const recent=await latest();
      if(recent?.key===c.key)current=recent.modified;
    }else{
      let entry=saved.get(c.key);
      if(!entry)entry=(await scan(folders,'poe2')).entries.get(c.key);
      const stat=entry&&await lstat(entry.path).catch(()=>null);
      if(stat?.isFile())current=stat.mtime.toISOString();
    }
    if(!current){if(requireFile)unavailable();return}
    if(current!==c.modified)fail('The PoB2 source changed. Preview and refresh it before reviewing or importing.',409);
  }
  async function sync(data,db,signal){
    let state=db.syncState(),updatedState;
    if(state.version!==data.version)fail('Your library changed. Reload Buildsmith to sync.',409);
    function applied(result){
      state=db.syncState();
      if(state.version!==result.state.version)fail('Your library changed. Reload Buildsmith to sync.',409);
      updatedState=result.state;
      id=result.id;
      updated++;
    }
    const snapshots=[],recent=await latest();
    let updated=0,conflicts=0,skipped=0,id;
    if(recent)snapshots.push({...recent,date:timestamp()});
    const links=state.builds.filter(b=>!b.archived&&b.character?.source==='pob'&&!b.character.fromGame);
    if(links.length){
      // One missing save must not cause a complete rescan for each broken link.
      if(links.some(b=>!saved.has(b.character.key)))saved=(await scan(folders,'poe2')).entries;
      const keys=new Set();
      for(const b of links){
        const {key,modified}=b.character;
        if(keys.has(key))continue;
        const entry=saved.get(key);
        const st=entry&&await lstat(entry.path).catch(()=>null);
        if(!st?.isFile()){skipped++;continue}
        if(st.mtime.toISOString()===modified)continue;
        keys.add(key);
        try{snapshots.push(await load({source:'pob',realm:'poe2',key}))}catch{skipped++}
      }
    }
    for(const c of snapshots){
      const matching=state.builds.filter(b=>b.character?.key===c.key);
      // A re-import must never bring back an archived character, overwrite
      // an edited setup, or mix equipment from one identity with another.
      if(!matching.length && c.fromGame){
        const starter=state.builds.find(b=>!b.archived&&b.starter&&b.game===c.game);
        const keepGoal=Boolean(starter&&/Duelist1|Master at Arms|Man at Arms/i.test(c.fields.className));
        const result=await db.act({op:'character',id:starter?.id,version:state.version,mode:'new',keepGoal},signal,undefined,c);
        applied(result);
      }else for(const b of matching){
        if(b.archived)continue;
        if(b.character.modified===c.modified&&(!c.tree||b.character.tree)&&(!c.pobTotals||c.pobTotals===b.character.pobTotals))continue;
        if(b.edited||Date.parse(b.character.modified)>Date.parse(c.modified)){conflicts++;continue}
        const result=await db.act({op:'character',id:b.id,version:state.version,mode:'refresh'},signal,undefined,c);
        applied(result);
      }
    }
    return {updated,conflicts,skipped,...(updated?{state:updatedState,id}:{})};
  }
  async function handle(data,db,signal){
    switch(data.op){
      case 'status':return {canOpen:await canOpen()};
      case 'open':return launch();
      case 'list':return list(data);
      case 'preview':return preview(data);
      case 'sync':return sync(data,db,signal);
      case 'import':{
        const token=pending.get(data.previewId);
        if(!token||token.until<=now())fail('This preview expired. Preview your character again.',409);
        const {character}=token;
        await checkSave(character,true);
        const result=await db.act({op:'character',id:data.id,version:data.version,mode:data.mode,keepGoal:data.keepGoal},signal,undefined,character);
        pending.delete(data.previewId);
        return result;
      }
      default:fail('Unknown character action.');
    }
  }
  return {handle,checkSave};
}
