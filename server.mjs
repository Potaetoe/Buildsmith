import {prepareProof} from './lib/recommendations.mjs';
import {calculator} from './lib/calculator.mjs';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {localGameFolder} from './lib/game-files.mjs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {workspace,preview,isCharacterReview} from './lib/workspace.mjs';
import {treeMap,treeAsset} from './lib/tree-map.mjs';
import {createRoster,defaultInstall} from './lib/roster.mjs';
import {codexStatus} from './lib/codex-install.mjs';
import {gameExports,treeRoutes} from './lib/game-exports.mjs';
import {desktopAccess} from './lib/desktop-access.mjs';
import {desktopUpdates} from './lib/desktop-updates.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
const assets={
  '/':'text/html','/style.css':'text/css','/tree.css':'text/css',
  '/app.js':'text/javascript','/tree.js':'text/javascript','/views.js':'text/javascript','/reports.js':'text/javascript',
  '/characters.js':'text/javascript','/checks.js':'text/javascript','/updates.js':'text/javascript',
  '/rotation.js':'text/javascript','/compare.js':'text/javascript','/equipment.js':'text/javascript','/coach.js':'text/javascript','/settings.js':'text/javascript',
  '/ridge.svg':'image/svg+xml','/mark.svg':'image/svg+xml'
};
const postRoutes=new Set([...treeRoutes,'/api/compare','/api/updates','/api/preview','/api/action','/api/filter','/api/install-filter','/api/characters']);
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

export async function start({directory=join(root,'data'),port=48173,gameFolder=localGameFolder(),pobFolders,pobInstall=defaultInstall(),desktop=false,updates,comparisonEngine}={}) {
  if(desktop&&process.env.BUILDSMITH_SMOKE==='1')gameFolder=null;
  const token=randomBytes(32).toString('hex');
  let origin, db, roster, files, busy=false, newsProgress;
  let access;
  const compare=comparisonEngine??calculator({install:pobInstall,folders:pobFolders});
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
      if(path==='/api/compare')return send(200,await compare(db,data,signal));
      if(path==='/api/characters')return send(200,await roster.handle(data,db,signal));
      if(treeRoutes.has(path))return send(200,await files.tree(path,data,signal));
      if(path==='/api/filter'||path==='/api/install-filter')return send(200,files.filter(path,data));
      if(busy&&data.op==='restoreBackup')return send(409,{error:'Stop research before restoring.'});
      const researching=data.op==='news'||data.op==='research';
      if(researching && busy) return send(409,{error:'A build check is already in progress.'});
      if(researching) busy=true;
      try {
        const context={};
        if(researching)context.progress=value=>{newsProgress=value};
        if(data.op==='news'){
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
            if(researching&&(isCharacterReview(data)||['impact','techniques'].includes(data.mode))&&db.read().preferences?.cloud!==false)
              context.proof=await prepareProof(compare,db,data,signal,b,context.graph);
          }
        }
        signal.throwIfAborted();
        const result=await db.act(data,signal,undefined,undefined,context);
        // A refresh can change gems or gear while all suggested passives are
        // already planned. Rebuild the files without creating a tree revision.
        const writeFiles=!context.keepDraft&&['applied','undone','unchanged'].includes(result.planUpdate?.status);
        return send(200,writeFiles?await files.exportSaved(result,context.graph,data.settings):result);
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
    files=gameExports({db,gameFolder,pobInstall});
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
