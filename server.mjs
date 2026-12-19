import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {localGameFolder,canInstall,saveGameFile} from './lib/game-files.mjs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {workspace,preview,isCharacterReview} from './lib/workspace.mjs';
import {treeMap,treeAsset} from './lib/tree-map.mjs';
import {planData,validatedPlan} from './lib/upgrades.mjs';
import {makePlanner,readPlannerIds} from './lib/planner.mjs';
import {createRoster,defaultInstall} from './lib/roster.mjs';
import {codexStatus} from './lib/agent.mjs';
import {filterOptions,generateFilter} from './lib/filter.mjs';
import {desktopUpdates} from './lib/desktop-updates.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
const assets={
  '/':'text/html','/style.css':'text/css','/tree.css':'text/css',
  '/app.js':'text/javascript','/tree.js':'text/javascript','/views.js':'text/javascript','/reports.js':'text/javascript',
  '/ridge.svg':'image/svg+xml','/mark.svg':'image/svg+xml'
};
const treeRoutes=new Set(['/api/tree','/api/save-tree','/api/planner','/api/install-planner','/api/read-planner']);
const postRoutes=new Set([...treeRoutes,'/api/updates','/api/preview','/api/action','/api/filter','/api/install-filter','/api/characters']);
const maxBodyBytes=34*1024*1024;

async function readCommand(req){
  const chunks=[];
  let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>maxBodyBytes)throw Object.assign(new Error('File too large.'),{status:413});
    chunks.push(chunk);
  }
  let data;
  try { data=JSON.parse(Buffer.concat(chunks,size).toString('utf8')) }
  catch { throw new Error('The submitted data is invalid.') }
  if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('Expected a Buildsmith command.');
  return data;
}

// Exchange the launch URL once, before exposing any assets or API tokens.
function desktopAccess(port){
  let ticket='/desktop/'+randomBytes(32).toString('hex');
  const cookie='bs_'+port+'='+randomBytes(32).toString('hex');
  return {
    path:ticket,
    allow(req,res,send){
      if(ticket&&req.method==='GET'&&req.url===ticket){
        ticket=null;
        res.writeHead(303,{Location:'/','Set-Cookie':cookie+'; Path=/; HttpOnly; SameSite=Strict',
          'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
        res.end();
        return false;
      }
      if(req.headers.cookie?.split(/;\s*/).includes(cookie))return true;
      send(403,{error:'Use the Buildsmith desktop window.'});
      return false;
    }
  };
}
// Commit a validated plan before exporting. An unavailable game directory must
// never discard a completed review, and one failed file cannot block the other.
function placement(game,kind,output){
  try {
    return {...saveGameFile(game,kind,output,{allowAlternate:true}),warnings:output.warnings,
      ...(kind==='planner'?{name:output.plan.name,summary:output.summary}:{})};
  } catch(error){return {error:error.message,filename:output.filename,warnings:output.warnings}}
}
function plannerFor(b,graph,plan,install,goal){
  return makePlanner(b,{install,ids:[...plan.ids,...(plan.ids.length?graph.offTree:[])],goal,notes:plan.notes});
}

export async function start({directory=join(root,'data'),port=48173,gameFolder=localGameFolder(),pobFolders,pobInstall=defaultInstall(),desktop=false,updates}={}) {
  if(desktop&&process.env.BUILDSMITH_SMOKE==='1')gameFolder=null;
  async function exportSaved(result,graph,settings){
    const b=result.state.builds.find(b=>b.id===result.id);
    const files={};
    // Only consume settings, never client-supplied paths, file text or node data.
    const current=()=>{if(db.read().version!==result.state.version)throw new Error('The plan changed. Generate again from the latest version.')};
    try{
      const view=planData(b,graph);
      if(view.warning)throw new Error(view.warning);
      const plan=validatedPlan(b,graph,view.plannedIds);
      const out=await plannerFor(b,graph,plan,pobInstall,settings?.goal!==false);
      current();
      files.planner=placement(gameFolder,'planner',out);
    }catch(e){files.planner={error:e.message}}
    try{
      const filter=generateFilter(b,{focus:settings?.focus,stage:settings?.stage});
      current();
      files.filter=placement(gameFolder,'filter',filter);
    }catch(e){files.filter={error:e.message}}
    return {...result,files};
  }
  const token=randomBytes(32).toString('hex');
  let origin, db, roster, busy=false, newsProgress;
  let access;
  const lifetime=new AbortController();
  const server=createServer(async (req,res)=>{
    const ctrl=new AbortController();
    const signal=AbortSignal.any([ctrl.signal,lifetime.signal]);
    res.on('close',()=>{if(!res.writableEnded)ctrl.abort()});
    const send=(status,body,type='application/json')=>{
      res.writeHead(status,{
        'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self'; img-src 'self' data:",
        'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'
      });
      res.end(type==='application/json'?JSON.stringify(body):body);
    };
    try{
      if('http://'+req.headers.host!==origin)return send(403,{error:'Open the app directly on this PC.'});
      const path=req.url.split('?')[0];
      if((req.headers.origin && req.headers.origin!==origin) ||
          (req.headers['sec-fetch-site'] && !['same-origin','none'].includes(req.headers['sec-fetch-site'])))return send(403,{error:'Open Buildsmith directly.'});
      if(access&&!access.allow(req,res,send))return;
      if(req.method==='GET' && Object.hasOwn(assets,path)){
        const file=join(root,'public',path==='/'?'index.html':path.slice(1));
        let content=readFileSync(file,'utf8');
        if(path==='/') content=content.replace('__TOKEN__',token);
        return send(200,content,assets[path]);
      }
      const art=/^\/api\/tree-asset\/(\d{1,2}_\d{1,2})\/([a-z0-9_-]{1,60}\.webp)$/i.exec(path);
      if(req.method==='GET'&&art){
        const bytes=await treeAsset(pobInstall,art[1],art[2]);
        if(!bytes)return send(404,{error:'Tree asset unavailable.'});
        res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'private, max-age=600','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'});
        return res.end(bytes);
      }
      if(req.headers['x-buildsmith']!==token) return send(403,{error:'Please reload Buildsmith to reconnect.'});
      if(req.method==='GET' && path==='/api/state')return send(200,db.read());
      if(req.method==='GET' && path==='/api/news-progress')return send(200,newsProgress??{count:0,channels:[]});
      if(req.method==='GET' && path==='/api/codex-status')return send(200,await codexStatus());
      if(req.method!=='POST'||!postRoutes.has(path))return send(404,{error:'Unknown endpoint.'});
      if(req.headers.origin!==origin || req.headers['content-type']!=='application/json')return send(403,{error:'Use the Buildsmith window.'});
      const data=await readCommand(req);
      signal.throwIfAborted();
      if(desktop){
        const game=path==='/api/preview'?data.game:path!=='/api/action'?undefined:
          data.op==='new'?data.build?.game:data.op==='import'?data.file?.build?.game:undefined;
        if(game!==undefined && game!=='Path of Exile 2')return send(400,{error:'Choose a Path of Exile 2 build.'});
      }
      if(path==='/api/updates'){
        if(!desktop||!updates||process.env.BUILDSMITH_SMOKE==='1')return send(200,{status:'disabled',message:'Updates are available in the installed Windows app.'});
        if(busy&&data.op==='install')return send(409,{error:'Finish the current Codex request before installing.'});
        return send(200,await updates(data));
      }
      if(path==='/api/preview')return send(200,preview(data.game,data));
      if(path==='/api/characters')return send(200,await roster.handle(data,db,signal));
      if(treeRoutes.has(path)){
        const state=db.read();
        if(data.version!==state.version)return send(409,{error:'This snapshot changed. Reopen the tree before continuing.'});
        const b=state.builds.find(b=>b.id===data.id&&!b.archived);
        if(!b?.character)return send(400,{error:'Choose an imported PoE2 character first.'});
        const graph=await treeMap(b,pobInstall);
        const info=planData(b,graph);
        if(path==='/api/tree')return send(200,{graph,...info});
        if(path==='/api/read-planner'){
          const parsed=await readPlannerIds(b,data.text,{install:pobInstall,level:data.level});
          parsed.ids=parsed.ids.filter(id=>!graph.start.includes(id));
          if(!parsed.ids.length)throw new Error('No passive nodes match this stage of the plan.');
          return send(200,parsed);
        }
        const plan=validatedPlan(b,graph,data.ids??info.plannedIds);
        if(path==='/api/save-tree'){
          const saved=await db.act({op:'saveTree',version:data.version,id:b.id},signal,undefined,undefined,{plan});
          return send(200,await exportSaved(saved,graph,data.settings));
        }
        if(data.ids==null&&info.warning)throw new Error(info.warning);
        const out=await plannerFor(b,graph,plan,pobInstall,data.goal===true);
        if(state.version!==db.read().version)throw new Error('Generate a file from the latest plan.');
        if(path==='/api/planner')return send(200,{...out,canInstall:canInstall(gameFolder,'planner'),
          ...(data.autoInstall===true?{placement:placement(gameFolder,'planner',out)}:{})});
        if(data.filename!==out.filename)throw new Error('Preview the latest planner file before saving.');
        return send(200,saveGameFile(gameFolder,'planner',out));
      }
      if(path==='/api/filter'||path==='/api/install-filter'){
        const state=db.read();
        if(data.version!==state.version)return send(409,{error:'Reload your latest build before generating a filter.'});
        const build=state.builds.find(b=>b.id===data.id && !b.archived);
        if(!build)return send(404,{error:'Choose an active build.'});
        const filter=generateFilter(build,{focus:data.focus,stage:data.stage});
        if(path==='/api/install-filter')return send(200,saveGameFile(gameFolder,'filter',filter));
        return send(200,{...filter,options:filterOptions,canInstall:canInstall(gameFolder,'filter'),
          ...(data.autoInstall===true?{placement:placement(gameFolder,'filter',filter)}:{})});
      }
      const researching=data.op==='news'||data.op==='research';
      if(researching && busy) return send(409,{error:'A build check is already in progress.'});
      if(researching) busy=true;
      try {
        const context={};
        if(data.op==='news'){
          context.progress=value=>{newsProgress=value};
          context.indexRequest=fetch;
        }
        const editPicks=['applyTreePicks','undoTreePicks','applyIdea'].includes(data.op);
        if(editPicks||data.op==='news'||(researching&&isCharacterReview(data))){
          const b=db.read().builds.find(b=>b.id===data.id&&!b.archived);
          context.checkSave=()=>roster.checkSave(b?.character);
          await context.checkSave();
          context.keepDraft=data.keepDraft===true;
          if(b?.character){
            try{context.graph=await treeMap(b,pobInstall)}
            catch(error){if(editPicks)throw error}
          }
        }
        signal.throwIfAborted();
        const result=await db.act(data,signal,undefined,undefined,context);
        // A refresh can change gems or gear while all suggested passives are
        // already planned. Rebuild the files without creating a tree revision.
        const writeFiles=!context.keepDraft&&['applied','undone','unchanged'].includes(result.planUpdate?.status);
        return send(200,writeFiles?await exportSaved(result,context.graph,data.settings):result);
      }
      finally {if(researching){busy=false;newsProgress=undefined}}
    }catch(e) {
      if(!res.headersSent && !signal.aborted)send(e.status||400,{error:e.code && /^E[A-Z]+$/.test(e.code)?'Could not complete the operation. Check folder permissions and free space.':e.message});
    }
  });
  await new Promise((done,fail)=>server.once('error',fail).listen(port,'127.0.0.1',done));
  try{
    origin='http://127.0.0.1:'+server.address().port;
    if(desktop)access=desktopAccess(server.address().port);
    db=workspace(directory);
    roster=createRoster({folders:pobFolders,install:pobInstall});
  } catch(e){server.close();throw e;}
  function stop(){
    if(lifetime.signal.aborted)return;
    server.close();
    lifetime.abort();
    server.closeAllConnections();
  }
  return {origin,server,stop,...(desktop?{url:origin+access.path}:{})};
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  if(!process.argv.includes('--desktop')){
    console.error('Open Buildsmith.exe to start the desktop app.');
    process.exitCode=1;
  }else{
    const local=process.env.LOCALAPPDATA;
    const directory=process.env.BUILDSMITH_DATA||(local?join(local,'Buildsmith','PoE2'):join(root,'data'));
    const version=JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version;
    const updates=process.env.BUILDSMITH_UPDATES&&process.env.BUILDSMITH_SMOKE!=='1'?
      desktopUpdates({version,directory:process.env.BUILDSMITH_UPDATES}):undefined;
    start({port:0,directory,desktop:true,updates}).then(({url,stop})=>{
      console.log('BUILDSMITH_DESKTOP '+url);
      // Let aborted Codex children close their pipes and remove temporary schemas.
      process.stdin.setEncoding('utf8');
      process.stdin.on('data',chunk=>{if(chunk.trim()==='stop'){stop();process.stdin.destroy()}});
      process.stdin.once('end',stop);
    }).catch(()=>{console.error('Could not open the local Buildsmith library. Check folder permissions.');process.exitCode=1});
  }
}
