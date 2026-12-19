import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {lstatSync,readFileSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {workspace,preview,isCharacterReview} from './lib/workspace.mjs';
import {treeMap,treeAsset} from './lib/tree-map.mjs';
import {candidateNodes,planData,validatedPlan} from './lib/upgrades.mjs';
import {makePlanner,readPlannerIds} from './lib/planner.mjs';
import {createRoster,defaultInstall} from './lib/roster.mjs';
import {detectAgents,codexStatus} from './lib/agent.mjs';
import {filterOptions,generateFilter} from './lib/filter.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
const assets={'/tree.css':'text/css','/tree.js':'text/javascript','/':'text/html','/style.css':'text/css','/app.js':'text/javascript','/ridge.svg':'image/svg+xml','/mark.svg':'image/svg+xml'};
function localGameFolder(){
  if(process.platform!=='win32')return;
  for(const home of [homedir(),process.env.OneDrive].filter(Boolean)){
    const path=join(home,'Documents','My Games','Path of Exile 2');
    try{if(lstatSync(path).isDirectory())return path}catch{}
  }
}
function saveFilter(folder,filter){
  if(!folder||!lstatSync(folder,{throwIfNoEntry:false})?.isDirectory())throw new Error('The PoE2 folder is unavailable. Download the filter and use the in-game folder button.');
  const {filename,content}=filter;
  const path=join(folder,filename);
  try{
    writeFileSync(path,content,{flag:'wx',encoding:'utf8'});
    return {filename,saved:true};
  }catch(e){
    if(e.code==='EEXIST'){
      const info=lstatSync(path);
      if(info.isFile()&&info.size===Buffer.byteLength(content)&&readFileSync(path,'utf8')===content)return {filename,saved:false};
      throw new Error('A different file with this name already exists. Download the new filter and give it a different name.');
    }
    throw new Error('Could not save in the game folder. Use Download .filter to save a copy.');
  }
}
export async function start({directory=join(root,'data'),port=48173,gameFolder=localGameFolder(),pobFolders,pobInstall=defaultInstall(),desktop=false}={}) {
  const plannerFolder=gameFolder&&join(gameFolder,'BuildPlanner');
  const canInstallPlan=()=>Boolean(plannerFolder&&lstatSync(plannerFolder,{throwIfNoEntry:false})?.isDirectory());
  const token=randomBytes(32).toString('hex');
  let origin, db, roster, busy=false;
  let ticket=desktop?randomBytes(32).toString('hex'):null;
  const session=randomBytes(32).toString('hex');
  const server=createServer(async (req,res)=>{
    const ctrl=new AbortController();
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
      if(desktop && req.method==='GET' && ticket && path==='/desktop/'+ticket){
        ticket=null;
        res.writeHead(303,{Location:'/','Set-Cookie':'bs_'+server.address().port+'='+session+'; Path=/; HttpOnly; SameSite=Strict',
          'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
        return res.end();
      }
      if(desktop && !req.headers.cookie?.split(/;\s*/).includes('bs_'+server.address().port+'='+session))return send(403,{error:'Use the Buildsmith desktop window.'});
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
      if(req.method==='GET' && path==='/api/codex-status')return send(200,await codexStatus());
      if(req.method==='GET' && path==='/api/agents')return send(200,await detectAgents({codexOnly:true}));
      if(req.method!=='POST' || !['/api/preview','/api/action','/api/filter','/api/install-filter','/api/characters','/api/tree','/api/save-tree','/api/planner','/api/install-planner','/api/read-planner'].includes(path))return send(404,{error:'Unknown endpoint.'});
      if(req.headers.origin!==origin || req.headers['content-type']!=='application/json')return send(403,{error:'Use the Buildsmith window.'});
      const chunks=[];let size=0;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>34*1024*1024) return send(413,{error:'File too large.'});
        chunks.push(chunk);
      }
      let data;
      try { data=JSON.parse(Buffer.concat(chunks).toString('utf8')) }
      catch { return send(400,{error:'The submitted data is invalid.'}) }
      if(desktop){
        const game=path==='/api/preview'?data.game:path!=='/api/action'?undefined:
          data.op==='new'?data.build?.game:data.op==='import'?data.file?.build?.game:undefined;
        if(game!==undefined && game!=='Path of Exile 2')return send(400,{error:'Choose a Path of Exile 2 build.'});
      }
      if(path==='/api/preview')return send(200,preview(data.game,data));
      if(path==='/api/characters')return send(200,await roster.handle(data,db,ctrl.signal));
      if(['/api/tree','/api/save-tree','/api/planner','/api/install-planner','/api/read-planner'].includes(path)){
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
        if(path==='/api/save-tree')return send(200,await db.act({op:'saveTree',version:data.version,id:b.id},ctrl.signal,undefined,undefined,{plan}));
        const out=await makePlanner(b,{install:pobInstall,ids:[...plan.ids,...(plan.ids.length?graph.offTree:[])],goal:data.goal===true,notes:plan.notes});
        if(path==='/api/planner')return send(200,{...out,canInstall:canInstallPlan()});
        if(data.filename!==out.filename||state.version!==db.read().version)throw new Error('Preview the latest planner file before saving.');
        if(!canInstallPlan())throw new Error('Open Build Planner in PoE2 first or use Download .build.');
        const dest=join(plannerFolder,out.filename);
        try{writeFileSync(dest,out.content,{flag:'wx',encoding:'utf8'});return send(200,{filename:out.filename,saved:true})}
        catch(e){
          if(e.code==='EEXIST'&&lstatSync(dest).isFile()&&lstatSync(dest).size===Buffer.byteLength(out.content)&&readFileSync(dest,'utf8')===out.content)
            return send(200,{filename:out.filename,saved:false});
          throw new Error('The plan could not be saved. Existing files are protected. Use Download .build.');
        }
      }
      if(path==='/api/filter'||path==='/api/install-filter'){
        const state=db.read();
        if(data.version!==state.version)return send(409,{error:'Reload your latest build before generating a filter.'});
        const build=state.builds.find(b=>b.id===data.id && !b.archived);
        if(!build)return send(404,{error:'Choose an active build.'});
        const filter=generateFilter(build,{focus:data.focus,stage:data.stage});
        if(path==='/api/install-filter')return send(200,saveFilter(gameFolder,filter));
        return send(200,{...filter,options:filterOptions,canInstall:Boolean(gameFolder)});
      }
      const asking=data.op==='research'||(data.op==='ask' && data.provider!=='commands');
      if(asking && busy) return send(409,{error:'A model request is already in progress.'});
      if(asking) busy=true;
      try {
        const context={};
        if(asking && isCharacterReview(data)){
          const b=db.read().builds.find(b=>b.id===data.id&&!b.archived);
          await roster.checkSave(b?.character);
          if(b?.character&&data.op==='research')try{context.neighbors=candidateNodes(await treeMap(b,pobInstall))}catch{}
        }
        return send(200,await db.act(data,ctrl.signal,undefined,undefined,context))
      }
      finally {if(asking) busy=false;}
    }catch(e) {
      if(!res.headersSent && !ctrl.signal.aborted)send(e.status||400,{error:e.code && /^E[A-Z]+$/.test(e.code)?'Could not complete the operation. Check folder permissions and free space.':e.message});
    }
  });
  await new Promise((done,fail)=>server.once('error',fail).listen(port,'127.0.0.1',done));
  try{
    origin='http://127.0.0.1:'+server.address().port;
    db=workspace(directory);
    roster=createRoster({folders:pobFolders,install:pobInstall});
  } catch(e){server.close();throw e;}
  return {origin,server,...(desktop?{url:origin+'/desktop/'+ticket}:{})};
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  if(!process.argv.includes('--desktop')){
    console.error('Open Buildsmith.exe to start the desktop app.');
    process.exitCode=1;
  }else{
    const local=process.env.LOCALAPPDATA;
    const directory=process.env.BUILDSMITH_DATA||(local?join(local,'Buildsmith','PoE2'):join(root,'data'));
    start({port:0,directory,desktop:true}).then(({url,server})=>{
      console.log('BUILDSMITH_DESKTOP '+url);
      const stop=()=>{server.closeAllConnections();server.close();process.exit(0)};
      process.stdin.setEncoding('utf8');
      process.stdin.on('data',chunk=>{if(chunk.trim()==='stop')stop()});
      process.stdin.once('end',stop);
    }).catch(()=>{console.error('Could not open the local Buildsmith library. Check folder permissions.');process.exitCode=1});
  }
}
