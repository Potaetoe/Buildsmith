(() => {
'use strict';

// Keep a draft in this window only. A new source or saved revision must never
// be silently mixed with the allocations seen when editing started.
const drafts = new Map();
window.hasTreeDraft=id=>drafts.has(id);
const codes = {
  plus:'M5 12h14 M12 5v14', minus:'M5 12h14',
  wide:'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  narrow:'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  fit:'M4 8V5h3M17 5h3v3M4 16v3h3M17 19h3v-3 M12 8a4 4 0 1 0 .01 0Z',
  search:'M11 4a7 7 0 1 0 .01 0ZM16 16l5 5',
  download:'M12 4v11m-5-5 5 5 5-5M4 16v4h16v-4',
  reset:'M9 5l-4 4 4 4M5 9h9a5 5 0 0 1 0 10h-3'
};
function svg(id) {
  return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="'+codes[id]+'"/></svg>';
}
function el(tag,cls,value) {
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(value!==undefined)node.textContent=String(value);
  return node;
}
function control(name,title,icon,text=''){
  return '<button type="button" data-pt="'+name+'" title="'+title+'" aria-label="'+title+'">'+(icon?svg(icon):'')+text+'</button>';
}
const setOf=arr=>new Set((arr||[]).map(Number).filter(Number.isSafeInteger));
const sorted=a=>[...a].sort((x,y)=>x-y);
const same=(a,b)=>a.size===b.size&&[...a].every(id=>b.has(id));
const minus=(a,b)=>[...a].filter(id=>!b.has(id));
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const shorten=s=>String(s||'').replace(/<\/?[a-z]+>/gi,'').replace(/\[(?:[^\[\]|]+\|)?([^\[\]|]+)\]/g,'$1').replace(/[{}]/g,'');
const theme=getComputedStyle(document.documentElement);
const color=token=>theme.getPropertyValue('--'+token).trim();
const colours={unallocated:color('tree-idle'),neutral:color('tree-path'),base:color('gold'),added:color('mint'),
  removed:color('danger'),search:color('lilac'),focus:color('focus'),node:color('tree-node')};
const labels={normal:'Passive',keystone:'Keystone',notable:'Notable',jewel:'Jewel socket',start:'Class start',ascendancyStart:'Ascendancy start',mastery:'Mastery'};
const intrinsic=n=>n.type==='start'||n.type==='ascendancyStart';
const plural=(n,s)=>n+' '+s+(n===1?'':'s');
const TAU=Math.PI*2;

window.showPassiveTree=async function(container,options){
  const {build,api,save,exportPlan}=options;
  const root=el('section','pt-wrap');
  root.setAttribute('aria-label','Passive tree');
  root.append(el('p','hint','Opening your local Path of Building 2 tree…'));
  container.replaceChildren(root);
  try{
    const response=options.graph||await api('tree',{id:build.id});
    if(!root.isConnected)return;
    const graph=response.graph||response;
    if(!Array.isArray(graph.nodes)||!graph.nodes.length||!Array.isArray(graph.edges))throw Error('Open a PoB2 character with a matching installed passive tree first.');
    mount(root,graph,{...options,save,exportPlan});
  }catch(error){
    root.replaceChildren(el('h2','', 'Passive tree unavailable'),el('p','hint',error.message||'Check your PoB2 installation.'));
    const retry=el('button','outline','Retry');
    retry.type='button';
    retry.onclick=()=>window.showPassiveTree(container,options);
    root.append(retry);
  }
};

function mount(root,graph,options){
  const {build,save,exportPlan,history=[],proposal}=options;
  const $=s=>root.querySelector(s);
  const button=id=>$('[data-pt="'+id+'"]');
  const nodes=graph.nodes.filter(n=>Number.isFinite(n.x)&&Number.isFinite(n.y));
  const by=new Map(nodes.map(n=>[n.id,n]));
  const starts=setOf(graph.start);
  const usable=nodes.filter(n=>n.type!=='mastery');
  const assets=Object.create(null);
  const adjacency=new Map(usable.map(n=>[n.id,[]]));
  const paths=[];
  for(const [id,next,cx,cy] of graph.edges){
    const a=by.get(id),b=by.get(next);
    if(!a||!b||!adjacency.has(id)||!adjacency.has(next))continue;
    adjacency.get(id).push(next);
    adjacency.get(next).push(id);
    const edge={a,b};
    if(Number.isFinite(cx)&&Number.isFinite(cy)){
      const start=Math.atan2(a.y-cy,a.x-cx);
      const stop=Math.atan2(b.y-cy,b.x-cx);
      const span=((stop-start+3*Math.PI)%TAU)-Math.PI;
      const radius=Math.hypot(a.x-cx,a.y-cy);
      if(radius>0&&Math.abs(radius-Math.hypot(b.x-cx,b.y-cy))<2){
        Object.assign(edge,{cx,cy,start,span,radius});
      }
    }
    paths.push(edge);
  }
  function selectable(arr){
    const ids=setOf(arr);
    // An off-tree choice, hidden GGG ID or implicit start is never a guessed
    // position on the canvas. The importer retains the original source.
    return new Set([...ids].filter(id=>adjacency.has(id)&&!intrinsic(by.get(id))));
  }
  const source=setOf(options.currentIds??graph.allocated);
  const current=selectable([...source]);
  const saved=selectable(options.plannedIds??[...current]);
  const external=options.external===true&&Array.isArray(proposal?.ids);
  const fromReview=!external&&proposal?.fromReview===true;
  const suggestion=external||proposal?.ids?.length?selectable(proposal.ids):null;
  const proposed=!!suggestion&&(external||!same(suggestion,current));
  const version=String(graph.version||'').replace('_','.');
  const key=build.id;
  const identity=()=>JSON.stringify([version,sorted(current),sorted(saved)]);
  const cache=drafts.get(key);
  const recovered=cache?.signature===identity();
  if(cache&&!recovered)drafts.delete(key);
  let draft=new Set(recovered?cache.ids:saved);
  let mode=external?'proposal':recovered?'plan':proposed&&same(saved,current)?'proposal':'plan';
  let base=current,target=draft,added=[],removed=[],selected=null,hover=null;
  let busy=false,renderFrame=0,alertTimer,disposed=false;
  let searchMatches=[],searchCursor=-1,searchSet=new Set();
  const historySets=history.filter(h=>Array.isArray(h.ids)).map(h=>({label:h.label,ids:selectable(h.ids)}));
  const controller=new AbortController();
  const listen=(obj,name,fn,extra={})=>obj.addEventListener(name,fn,{...extra,signal:controller.signal});
  const hasAsc=nodes.some(n=>n.ascendancy||n.type==='ascendancyStart');
  const isAsc=n=>!!n.ascendancy||n.type==='ascendancyStart';
  const nodeName=n=>n.name||labels[n.type]||'Node '+n.id;
  const nodeSize=n=>n.frameSize>1?n.frameSize:({normal:54,notable:80,keystone:120,jewel:76,start:90,ascendancyStart:65}[n.type]||54);
  const nodeStats=n=>(n.stats||[]).map(shorten).filter(Boolean);
  const firstClass=[...starts].map(id=>by.get(id)).find(n=>n&&n.type==='start');
  const notesFor=id=>proposal?.notes?.[id]||build.treePlan?.notes?.[id]||'';
  const infoFor=id=>typeof notesFor(id)==='string'?notesFor(id):'';
  root.innerHTML=`
    <header class="section-head"><div class="bar wrap">
      <div class="pt-title"><h2>Passive tree</h2><span class="pt-version"></span><span data-dirty hidden>Unsaved changes</span></div>
      <div class="pt-actions">
        <button type="button" data-act="import-plan">Compare .build</button>
        ${control('reset','Discard unsaved changes','reset','Discard')}
        ${control('export','Preview .build','download','Preview .build')}
        <button type="button" data-pt="save" class="solid">Save plan</button>
      </div>
    </div><p class="hint">${options.autoExport?'Saving updates the planner and filter.':'Saving updates only your plan.'} Preview .build to export the selected allocation.</p></header>
    <div id="tree-receipt"></div>
    <div class="pt-tools">
      <div class="pt-mode"><label for="pt-comparison">Compare</label><select id="pt-comparison" aria-label="Compare passive trees"></select></div>
      <div class="pt-search">${svg('search')}
        <input type="search" aria-label="Find a passive node" placeholder="Search passives, stats or ID" autocomplete="off" spellcheck="false" role="combobox" aria-controls="pt-results" aria-expanded="false">
        <div class="pt-search-list" role="listbox" id="pt-results" hidden></div>
      </div>
    </div>
    <div class="pt-layout">
      <div class="pt-stage">
        <canvas tabindex="0" aria-label="Interactive passive tree. Arrow keys pan. Use plus and minus to zoom. Search to select a node and press Enter to edit it."></canvas>
        <div class="pt-mask">${control('character','Fit allocated passives',null,'Character')}${hasAsc?control('asc','View ascendancy',null,'Ascendancy'):''}${control('all','Fit the full tree',null,'Full tree')}</div>
        <div class="pt-controls">
          ${control('wide','Expand tree','wide')}${control('in','Zoom in','plus')}${control('out','Zoom out','minus')}${control('fit','Fit changes','fit')}
        </div>
        <div class="pt-key"><span>Kept</span><span>Added</span><span>Removed</span></div>
        <div class="pt-alert" role="status" hidden></div>
        <div class="pt-pop" hidden></div>
      </div>
      <aside class="pt-panel" aria-label="Passive changes">
        <div class="pt-summary"><span data-caption>Node changes</span><div class="pt-tally"><b class="pt-add"></b><b class="pt-remove"></b></div></div>
        <div class="pt-totals"><b data-before></b><span>→</span><b data-after></b><small>mapped nodes</small></div>
        <div class="pt-details" aria-live="polite"></div>
        <div class="pt-step"><label for="pt-list-mode">Show</label><select id="pt-list-mode"><option value="changes">Changes</option><option value="allocated">All allocated</option><option value="available">Adjacent nodes</option></select></div>
        <div class="pt-list"></div>
      </aside>
    </div>
    <div class="pt-info"><span>Drag to pan · Scroll to zoom · Click to allocate · Right-click to refund</span><span><kbd>/</kbd> Find &nbsp; <kbd>F</kbd> Fit &nbsp; <kbd>Esc</kbd> Exit</span></div>
    <details class="pt-warnings" hidden><summary></summary><div></div></details>`;
  const canvas=$('canvas'),stage=$('.pt-stage'),ctx=canvas.getContext('2d');
  const comparison=$('#pt-comparison'),listMode=$('#pt-list-mode'),details=$('.pt-details'),list=$('.pt-list');
  const search=$('.pt-search input'),results=$('.pt-search-list'),pop=$('.pt-pop'),alert=$('.pt-alert');
  const warnBox=$('.pt-warnings');
  $('.pt-version').textContent=['PoB2 '+version,graph.ascendancy||graph.className].filter(Boolean).join(' · ');
  comparison.add(new Option('Character → My plan','plan'));
  if(proposed){
    const label=external?'Imported plan':(proposal.label||'Codex suggestion').split(' · ')[0].slice(0,42);
    comparison.add(new Option('Character → '+label,'proposal'));
  }
  for(const [i,h] of historySets.entries())comparison.add(new Option((h.label||'Earlier snapshot')+' → Character','history-'+i));
  comparison.disabled=comparison.options.length<2;
  const message=(text,good=false)=>{
    alert.textContent=text;
    alert.classList.toggle('pt-positive',good);
    alert.hidden=false;
    clearTimeout(alertTimer);
    alertTimer=setTimeout(()=>alert.hidden=true,4700);
  };
  const status=id=>target.has(id)?(base.has(id)?'base':'added'):base.has(id)?'removed':'unallocated';
  const mapped=n=>target.has(n.id)||starts.has(n.id);
  const active=id=>target.has(id)||starts.has(id);
  const classFor=s=>s==='added'?'pt-add':s==='removed'?'pt-remove':'';
  const textFor=s=>({base:'Kept',added:'Added',removed:'Removed',unallocated:'Unallocated'})[s];
  const visibleWarnings=new Set(graph.warnings||[]);
  const missing=[...new Set(graph.unknown||[...source].filter(id=>!adjacency.has(id)))];
  if(missing.length&&![...visibleWarnings].some(w=>/unmapped/i.test(w))){
    visibleWarnings.add('No tree position for '+missing.map(id=>'#'+id).join(', ')+'. These IDs stay in the source snapshot.');
  }
  function reachable(ids){
    const seen=new Set(starts),queue=[...seen];
    for(const here of queue){
      for(const id of adjacency.get(here)||[]){
        if(seen.has(id)||!ids.has(id)||intrinsic(by.get(id)))continue;
        seen.add(id);queue.push(id);
      }
    }
    return seen;
  }
  function unavailable(n){
    if(!n||intrinsic(n)||n.type==='mastery')return 'Class and ascendancy starts stay fixed.';
    if(!n.eligible&&!target.has(n.id))return 'This passive is unavailable for the selected class or needs a special choice in PoB2.';
    if(mode.startsWith('history'))return 'Choose My plan to edit. This comparison shows the previous import.';
    if(!target.has(n.id)){
      if(!adjacency.get(n.id)?.some(active))return 'Select an adjacent passive first. No path was allocated.';
      if(n.choiceGroup!=null&&[...target].some(id=>by.get(id)?.choiceGroup===n.choiceGroup))return 'Refund the other choice in this group first.';
      return '';
    }
    const before=reachable(target),next=new Set(target);
    next.delete(n.id);
    const after=reachable(next);
    if([...next].some(id=>before.has(id)&&!after.has(id)))return 'Refund the dependent nodes first. Removing this passive would break a connection.';
    return '';
  }
  const nameTag=n=>[n.ascendancy,labels[n.type]||'Passive'].filter(Boolean).join(' · ');
  function nodeFacts(host,n,isPopup=false){
    const state=status(n.id);
    const header=el('strong','',nodeName(n));
    host.append(header,el('span','pt-mini',nameTag(n)));
    const label=starts.has(n.id)?'Starting point':textFor(state);
    host.append(el('span','pt-mini '+classFor(state),label));
    for(const line of nodeStats(n))host.append(el('p','',line));
    const hint=infoFor(n.id);
    if(hint&&target.has(n.id))host.append(el('p','pt-add',hint));
    else if(n.attribute&&!current.has(n.id))host.append(el('p','pt-muted','Choose the attribute in PoB2 or in game.'));
    if(!intrinsic(n)){
      const refund=target.has(n.id);
      const reason=unavailable(n);
      if(isPopup){host.append(el('div','pt-muted',reason||(refund?'Right-click to refund':'Click to allocate')))}
      else if(reason)host.append(el('div','pt-muted',reason));
      else{
        const action=el('button',refund?'':'outline',refund?'Refund in plan':'Allocate in plan');
        action.type='button';action.disabled=busy;
        action.onclick=()=>edit(n,refund);
        host.append(action);
      }
    }
  }
  function inspect(n){
    details.replaceChildren();
    if(n)nodeFacts(details,n);
    else{
      const heading=mode==='proposal'?(external?'Imported plan':(proposal.label||'Codex suggestion').split(' · ')[0]):mode==='plan'?'Your next upgrade':'Since the earlier snapshot';
      const note=mode==='proposal'?(fromReview?'Apply these Codex picks to your plan. You can undo this change.':'Select a change to locate it. Save to replace your plan.'):
        mode==='plan'?'Select a node to inspect it. Save plan keeps a copy of your changes.':'Choose a change below to inspect it. This view is read-only.';
      details.append(el('strong','',heading),el('p','',note));
    }
    details.scrollTop=0;
  }
  function entry(n,searchResult=false){
    const state=status(n.id);
    const row=el('button'),body=el('span');
    row.type='button';row.dataset.node=n.id;
    const mark=el('span','pt-mark '+classFor(state),({base:'◆',added:'+',removed:'−',unallocated:'○'})[state]);
    if(state==='unallocated')mark.classList.add('muted');
    const text=infoFor(n.id)||nodeStats(n)[0]||labels[n.type]||'Passive';
    body.append(el('b','',nodeName(n)),el('small','',text));
    row.append(mark,body);
    row.title=nodeName(n)+' · '+textFor(state)+' · #'+n.id;
    if(searchResult)row.setAttribute('role','option');
    else row.setAttribute('aria-current',String(n===selected));
    row.onclick=()=>{closeSearch();locate(n);canvas.focus({preventScroll:true})};
    return row;
  }
  function fillList(){
    const ids=listMode.value==='changes'?[...added,...removed]:
      listMode.value==='allocated'?[...target]:
      usable.filter(n=>!active(n.id)&&!intrinsic(n)&&n.eligible&&adjacency.get(n.id).some(active)).map(n=>n.id);
    list.replaceChildren();
    if(!ids.length){
      list.append(el('p','pt-muted',listMode.value==='changes'?'The two allocations match. Choose Adjacent nodes to see where you can spend a point.':'No matching nodes in the current view.'));
    }else{
      list.append(...ids.map(id=>entry(by.get(id))));
    }
    list.scrollTop=0;
  }
  function refresh(resetList=false){
    const prior=mode.startsWith('history');
    base=prior?historySets[Number(mode.slice(8))].ids:current;
    target=prior?current:mode==='proposal'?suggestion:draft;
    added=minus(target,base);removed=minus(base,target);
    comparison.value=mode;
    comparison.title=(mode==='proposal'&&proposal.label)||comparison.selectedOptions[0].textContent;
    $('[data-caption]').textContent=mode==='proposal'&&external?'Imported plan':'Node changes';
    comparison.disabled=busy||comparison.options.length<2;
    $('[data-before]').textContent=base.size;
    $('[data-after]').textContent=target.size;
    $('.pt-tally .pt-add').textContent='+'+added.length;
    $('.pt-tally .pt-remove').textContent='−'+removed.length;
    const dirty=!same(draft,saved);
    $('[data-dirty]').hidden=!dirty;
    const warnings=new Set(visibleWarnings);
    const pending=dirty&&mode==='proposal';
    if(pending)warnings.add('Save or discard your unsaved changes in My plan before accepting another allocation.');
    const unmapped=mode==='proposal'?proposal.ids.filter(id=>!adjacency.has(Number(id))&&!(graph.offTree||[]).includes(Number(id))):[];
    if(unmapped.length)warnings.add('The selected tree has no position for '+unmapped.map(id=>'#'+id).join(', ')+'. Verify the plan version before editing.');
    const lost=minus(target,reachable(target));
    if(lost.length)warnings.add(plural(lost.length,'node')+' without a verified path to a start. Check '+lost.map(id=>'#'+id).join(', ')+'.');
    const choiceGroups=[...target].map(id=>by.get(id).choiceGroup).filter(g=>g!=null);
    const multiple=choiceGroups.length!==new Set(choiceGroups).size;
    const invalid=multiple||lost.some(id=>!current.has(id))||[...target].some(id=>!by.get(id).eligible&&!current.has(id));
    if(multiple)warnings.add('There are competing choices in the same group. Pick only one.');
    if(invalid)warnings.add('Reconnect or remove unavailable added nodes before saving.');
    if([...target].some(id=>by.get(id).attribute&&!current.has(id)))warnings.add('Verify the selected attribute on each new attribute node in the game planner.');
    warnBox.hidden=!warnings.size; 
    $('.pt-warnings div').replaceChildren(...[...warnings].map(t=>el('p','',t)));
    warnBox.querySelector('summary').textContent=plural(warnings.size,'tree check')+' · '+(missing.length?plural(missing.length,'unmapped ID'):'Verify your allocation');
    button('save').textContent=mode==='proposal'?(external?'Save imported plan':fromReview?'Apply to plan':'Save suggestion'):'Save plan';
    button('save').disabled=busy||prior||pending||!save||invalid||unmapped.length>0||same(target,saved);
    button('reset').hidden=!dirty||mode!=='plan';
    button('reset').disabled=busy;
    button('export').disabled=busy||!exportPlan||prior||invalid||unmapped.length>0||!target.size;
    if(resetList)listMode.value=(added.length||removed.length)?'changes':target.size?'allocated':'available';
    inspect(selected);
    fillList();
    draw();
  }
  function record(){
    if(same(draft,saved))drafts.delete(key);
    else{
      drafts.set(key,{ids:[...draft],signature:identity()});
      if(drafts.size>20)drafts.delete(drafts.keys().next().value);
    }
  }
  function edit(n,refund){
    if(busy||!n)return;
    selected=n;
    const reason=unavailable(n);
    if(reason||refund!==target.has(n.id)){
      inspect(n);draw();
      message(reason||(refund?'This passive is already unallocated.':'Already selected. Right-click to refund it.'));
      return;
    }
    if(mode==='proposal'){
      if(!same(saved,draft)){message('Save or discard your pending plan before editing this allocation.');return}
      draft=new Set(target);mode='plan';
    }
    if(refund)draft.delete(n.id);else draft.add(n.id);
    record();hidePop();
    listMode.value='changes';
    refresh();
    message((refund?'Refunded ':'Allocated ')+nodeName(n)+' in your plan.',true);
  }
  async function commit(exporting){
    if(busy)return;
    // Keep the order in which the planner or player selected the upgrades.
    const ids=[...target];
    busy=true;refresh();
    try{
      if(exporting){
        await options.exportPlan(ids);
      }else{
        const files=await options.save(ids,mode==='proposal'&&fromReview);
        drafts.delete(key);
        options.afterSave?.();
        saved.clear();for(const id of ids)saved.add(id);
        draft=new Set(saved);mode='plan';
        const failed=Object.values(files||{}).some(f=>f.error);
        message(failed?'Plan saved. Check the file placement warning.':Object.keys(files||{}).length?'Plan saved. Both PoE2 files are ready.':'Plan saved. Game files are unchanged.',!failed);
      }
    }catch(error){
      message(error.message||'The plan could not be saved.');
    }finally{busy=false;if(root.isConnected)refresh(true)}
  }
  button('save').onclick=()=>commit(false);
  button('export').onclick=()=>commit(true);
  button('reset').onclick=()=>{draft=new Set(saved);record();refresh(true);fitCharacter()};
  listMode.onchange=fillList;
  comparison.onchange=()=>{
    mode=comparison.value;selected=null;hidePop();closeSearch();refresh(true);
    if(added.length||removed.length)focusChanges();else fitCharacter();
  };

  // Coordinates are in the original PoB2 layout. Project the same world to the
  // canvas on every repaint so that pointer hit testing and art stay aligned.
  let width=0,height=0,pixel=1,scale=.1,x=0,y=0,zoomMin=.01,zoomMax=1.2;
  const sx=n=>(n.x-x)*scale+width/2;
  const sy=n=>(n.y-y)*scale+height/2;
  function draw(){
    if(!renderFrame&&!disposed)renderFrame=requestAnimationFrame(paint);
  }
  function fit(group,padding=75,cap=.21){
    if(!group.length)return;
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(const n of group){
      minX=Math.min(minX,n.x);minY=Math.min(minY,n.y);
      maxX=Math.max(maxX,n.x);maxY=Math.max(maxY,n.y);
    }
    const dx=Math.max(1,maxX-minX),dy=Math.max(1,maxY-minY);
    scale=clamp(Math.min((width-padding*2)/dx,(height-padding*2)/dy),zoomMin,cap);
    x=(minX+maxX)/2;y=(minY+maxY)/2;hidePop();draw();
  }
  function fitCharacter(){
    const group=usable.filter(n=>!isAsc(n)&&(active(n.id)||base.has(n.id)));
    if(group.length===1&&firstClass)group.push(...(adjacency.get(firstClass.id)||[]).map(i=>by.get(i)));
    fit(group.length?group:usable.filter(n=>!isAsc(n)),62,.185);
  }
  function focusChanges(){
    const group=[...added,...removed].map(id=>by.get(id));
    if(!group.length)return fitCharacter();
    const island=group.filter(n=>isAsc(n)===isAsc(group[0]));
    fit(island,86,.26);
    if(island.length<group.length)message('Changes span both trees. Choose a change in the list to jump to it.',true);
    selected=group[0];inspect(selected);mark();
  }
  function mark(){
    for(const row of list.children)if(row.dataset.node)row.setAttribute('aria-current',String(selected?.id===Number(row.dataset.node)));
  }
  function locate(n){
    selected=n;x=n.x;y=n.y;scale=Math.max(scale,.275);
    hidePop();inspect(n);mark();draw();
  }
  function resize(){
    const nextW=stage.clientWidth,nextH=stage.clientHeight;
    if(!nextW||!nextH)return;
    const initial=!width;
    const oldExtent=Math.min(width,height);
    width=nextW;height=nextH;
    // Keep the same world center across resizes and limit the backing bitmap on very large displays.
    pixel=Math.min(devicePixelRatio||1,Math.sqrt(16000000/(width*height)),8192/Math.max(width,height));
    canvas.width=Math.round(width*pixel);canvas.height=Math.round(height*pixel);
    zoomMin=Math.max(.001,Math.min(width,height)/68000);
    if(initial)fitCharacter();
    else if(oldExtent>0)scale=clamp(scale*Math.min(width,height)/oldExtent,zoomMin,zoomMax);
    draw();
  }
  function zoom(factor,cx=width/2,cy=height/2){
    const next=clamp(scale*factor,zoomMin,zoomMax);
    x+=(cx-width/2)*(1/scale-1/next);
    y+=(cy-height/2)*(1/scale-1/next);
    scale=next;hidePop();draw();
  }
  const images=graph.assets||{};
  function sprite(src,X,Y,w,h,angle=0){
    if(!src||!src.file||!images[src.file])return false;
    let image=assets[src.file];
    if(!image){
      const url=images[src.file];
      if(typeof url!=='string'||!url.startsWith('/api/tree-asset/'))return false;
      image=assets[src.file]=new Image();
      image.onload=draw;image.decoding='async';image.src=url;
    }
    if(!image.complete||!image.naturalWidth)return false;
    if(angle){ctx.save();ctx.translate(X,Y);ctx.rotate(angle);X=Y=0}
    ctx.drawImage(image,src.x||0,src.y||0,src.w||image.naturalWidth,src.h||image.naturalHeight,X-w/2,Y-h/2,w,h);
    if(angle)ctx.restore();
    return true;
  }
  function circle(cx,cy,r){
    ctx.beginPath();ctx.arc(cx,cy,r,0,TAU);
  }
  function ring(cx,cy,r,colour,line){
    circle(cx,cy,r);ctx.strokeStyle=colour;ctx.lineWidth=line;ctx.stroke();
  }
  function trace(edge){
    const {a,b,cx,cy,radius,start,span}=edge;
    ctx.moveTo(sx(a),sy(a));
    if(radius)ctx.arc((cx-x)*scale+width/2,(cy-y)*scale+height/2,radius*scale,start,start+span,span<0);
    else ctx.lineTo(sx(b),sy(b));
  }
  function paint(){
    renderFrame=0;
    if(disposed||!width)return;
    ctx.setTransform(pixel,0,0,pixel,0,0);ctx.clearRect(0,0,width,height);
    ctx.lineJoin='round';ctx.lineCap='round';ctx.imageSmoothingEnabled=true;
    const near=(n,r)=>sx(n)>-r&&sy(n)>-r&&sx(n)<width+r&&sy(n)<height+r;
    ctx.globalAlpha=.47;
    for(const layer of graph.backgrounds||[])if(near(layer,Math.max(layer.width,layer.height)*scale))sprite(layer.icon,sx(layer),sy(layer),layer.width*scale,layer.height*scale,layer.rotation);
    ctx.globalAlpha=.28;
    if(scale>.025)for(const n of nodes){
      if(n.type!=='mastery'||!near(n,400*scale))continue;
      const size=(n.iconSize||380)*2*scale;sprite(n.icon,sx(n),sy(n),size,size);
    }
    ctx.globalAlpha=1;
    const buckets={unallocated:[],neutral:[],removed:[],base:[],added:[]};
    for(const edge of paths){
      const a=edge.a.id,b=edge.b.id;
      if(!near(edge.a,100*scale)&&!near(edge.b,100*scale)){
        const margin=(edge.radius||0)*scale;
        if(Math.max(sx(edge.a),sx(edge.b))<-margin||Math.min(sx(edge.a),sx(edge.b))>width+margin||
          Math.max(sy(edge.a),sy(edge.b))<-margin||Math.min(sy(edge.a),sy(edge.b))>height+margin)continue;
      }
      const before=(starts.has(a)||base.has(a))&&(starts.has(b)||base.has(b));
      const group=active(a)&&active(b)?(before?'base':'added'):
        before?'removed':active(a)||active(b)?'neutral':'unallocated';
      buckets[group].push(edge);
    }
    for(const [kind,edges] of Object.entries(buckets)){
      if(!edges.length)continue;
      const dim=kind==='unallocated'||kind==='neutral';
      ctx.beginPath();for(const edge of edges)trace(edge);
      if(kind==='removed')ctx.setLineDash([5,5]);
      ctx.lineWidth=dim?clamp(scale*10,.7,5):clamp(scale*17,1.8,8);
      ctx.strokeStyle=colours[kind];ctx.globalAlpha=dim?.67:1;
      ctx.stroke();ctx.globalAlpha=1;ctx.setLineDash([]);
    }
    const visible=[];
    for(const n of usable){
      const X=sx(n),Y=sy(n),picked=mapped(n),state=starts.has(n.id)?'base':status(n.id);
      const size=nodeSize(n)*scale;
      const r=Math.max(picked?2.4:1.3,size*.79);
      if(!near(n,r+65))continue;
      if(n===hover||n===selected||state==='removed'||state==='added'||searchSet.has(n.id))visible.push([n,X,Y,r,state]);
      const bright=state!=='unallocated',colour=bright?colours[state]:n.eligible?colours.neutral:colours.unallocated;
      const framed=n.frame?.[picked?'active':'inactive'];
      circle(X,Y,r);ctx.fillStyle=r<4?colour:colours.node;ctx.fill();
      if(r>=3){
        ctx.globalAlpha=bright||n===hover||n===selected||searchSet.has(n.id)?1:n.eligible?.72:.33;
        const iconSize=(n.iconSize||nodeSize(n)*.68)*2*scale;
        const art=sprite(n.icon,X,Y,iconSize,iconSize);
        const frame=sprite(framed,X,Y,2*size,2*size);
        if(!frame||bright)ring(X,Y,r,colour,bright?clamp(scale*8,1.25,3):1);
        if(!art&&r>5){
          circle(X,Y,r*.42);ctx.fillStyle=colour;ctx.fill();
        }
        ctx.globalAlpha=1;
      }
    }
    for(const [n,X,Y,r,state] of visible){
      if(state==='added'||state==='removed'){
        if(state==='removed')ctx.setLineDash([3,3]);
        ring(X,Y,Math.max(6,r+2),colours[state],2);
        ctx.setLineDash([]);
        if(scale>.027){
          const px=X+Math.max(5,r*.78),py=Y-Math.max(5,r*.78);
          circle(px,py,6);ctx.fillStyle=colours[state];ctx.fill();
          ctx.beginPath();ctx.moveTo(px-2.7,py);ctx.lineTo(px+2.7,py);
          if(state==='added'){ctx.moveTo(px,py-2.7);ctx.lineTo(px,py+2.7)}
          ctx.lineWidth=1.6;ctx.strokeStyle=colours.node;ctx.stroke();
        }
      }
      if(searchSet.has(n.id))ring(X,Y,Math.max(5,r+5),colours.search,2);
      if(n===selected||n===hover)ring(X,Y,Math.max(11,r+8),colours.focus,n===selected?2:1.2);
    }
  }
  function hit(X,Y){
    let best=null,distance=Infinity;
    for(const n of usable){
      const d2=(sx(n)-X)**2+(sy(n)-Y)**2;
      const r=Math.max(6,nodeSize(n)*scale+2);
      if(d2<distance&&d2<=r*r){distance=d2;best=n}
    }
    return best;
  }
  function hidePop(){
    hover=null;pop.hidden=true;canvas.style.cursor='grab';draw();
  }
  function tooltip(X,Y){
    const next=hit(X,Y);
    if(hover!==next){
      hover=next;draw();pop.replaceChildren();
      if(next)nodeFacts(pop,next,true);
    }
    canvas.style.cursor=next?'pointer':'grab';
    pop.hidden=!next;
    if(!next)return;
    const w=pop.offsetWidth,h=pop.offsetHeight;
    pop.style.left=clamp(X+w+24<width?X+17:X-w-17,7,width-w-7)+'px';
    pop.style.top=clamp(Y-h*.35,7,height-h-7)+'px';
  }
  const point=e=>{const rect=canvas.getBoundingClientRect();return [e.clientX-rect.left,e.clientY-rect.top]};
  let down=null;
  listen(canvas,'pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return;
    canvas.focus({preventScroll:true});
    const [X,Y]=point(e);down={X,Y,x,y,drag:false};
    canvas.setPointerCapture(e.pointerId);
  });
  listen(canvas,'pointermove',e=>{
    const [X,Y]=point(e);
    if(!down)return tooltip(X,Y);
    if(!down.drag&&Math.hypot(X-down.X,Y-down.Y)<=4)return;
    down.drag=true;hidePop();canvas.style.cursor='grabbing';
    x=down.x-(X-down.X)/scale;y=down.y-(Y-down.Y)/scale;draw();
  });
  listen(canvas,'pointerup',e=>{
    if(e.button!==0||!down)return;
    const savedDown=down;down=null;
    if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
    hidePop();
    if(savedDown.drag)return;
    const candidate=hit(...point(e));
    if(!candidate){selected=null;inspect(null);mark();draw();return}
    if(target.has(candidate.id)||mode.startsWith('history')||intrinsic(candidate)){
      selected=candidate;inspect(candidate);mark();draw();return;
    }
    edit(candidate,false);
  });
  listen(canvas,'contextmenu',e=>{
    e.preventDefault();hidePop();
    const candidate=hit(...point(e));
    if(candidate)edit(candidate,true);
  });
  listen(canvas,'pointerleave',hidePop);
  listen(canvas,'pointercancel',()=>{down=null;hidePop()});
  listen(canvas,'lostpointercapture',()=>{down=null;hidePop()});
  listen(canvas,'wheel',e=>{
    e.preventDefault();
    zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode===1?15:1),-250,250)*.0018),...point(e));
  },{passive:false});
  button('in').onclick=()=>zoom(1.4);
  button('out').onclick=()=>zoom(1/1.4);
  button('fit').onclick=focusChanges;
  button('all').onclick=()=>fit(usable,48);
  function switchArea(asc){
    selected=usable.find(n=>isAsc(n)===asc&&starts.has(n.id))||null;
    inspect(selected);mark();
    if(asc)fit(usable.filter(isAsc),75,.36);
    else fitCharacter();
  }
  button('character').onclick=()=>switchArea(false);
  if(hasAsc)button('asc').onclick=()=>switchArea(true);
  function toggleWide(){
    const full=root.classList.toggle('pt-wide');
    const btn=button('wide');
    btn.innerHTML=svg(full?'narrow':'wide');
    btn.title=full?'Exit expanded tree':'Expand tree';
    btn.setAttribute('aria-label',btn.title);
    canvas.focus({preventScroll:true});
  }
  button('wide').onclick=toggleWide;

  const searchable=usable.map(n=>({
    n,name:nodeName(n).toLowerCase(),text:[n.ascendancy,n.type,...nodeStats(n)].join(' ').toLowerCase()
  }));
  function closeSearch(){
    results.hidden=true;searchCursor=-1;
    search.setAttribute('aria-expanded','false');
    search.removeAttribute('aria-activedescendant');
  }
  function moveCursor(index){
    if(!searchMatches.length)return;
    searchCursor=(index+searchMatches.length)%searchMatches.length;
    for(const [i,entry] of [...results.querySelectorAll('button')].entries()){
      entry.setAttribute('aria-selected',String(searchCursor===i));
      if(i===searchCursor){
        search.setAttribute('aria-activedescendant',entry.id);
        entry.scrollIntoView({block:'nearest'});
      }
    }
  }
  function findNodes(){
    const query=search.value.trim().toLowerCase().replace(/^#/,'');
    results.replaceChildren();searchSet.clear();searchMatches=[];
    if(!query){closeSearch();draw();return}
    const matches=[];
    for(const {n,name,text} of searchable){
      const rank=String(n.id)===query?0:name===query?1:name.startsWith(query)?2:name.includes(query)?3:text.includes(query)?4:-1;
      if(rank<0)continue;
      matches.push({n,score:rank*100+(active(n.id)?0:10)+(n.eligible?0:30)});
      searchSet.add(n.id);
    }
    matches.sort((a,b)=>a.score-b.score||a.n.id-b.n.id);
    searchMatches=matches.slice(0,24).map(m=>m.n);
    const summary=!matches.length?'No passive matches this search.':matches.length+' '+(matches.length===1?'match':'matches')+(matches.length>24?' · First 24 shown':'');
    results.append(el('div','pt-muted',summary));
    for(const [i,n] of searchMatches.entries()){
      const row=entry(n,true);row.id='pt-result-'+i;
      row.onmousedown=e=>e.preventDefault();
      results.append(row);
    }
    results.hidden=false;search.setAttribute('aria-expanded','true');
    searchCursor=-1;results.scrollTop=0;draw();
  }
  listen(search,'input',findNodes);
  listen(search,'focus',findNodes);
  listen(search,'keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();search.value='';findNodes();canvas.focus({preventScroll:true});return}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      if(results.hidden)findNodes();
      moveCursor(e.key==='ArrowUp'&&searchCursor<0?searchMatches.length-1:searchCursor+(e.key==='ArrowDown'?1:-1));
    }
    if(e.key==='Enter'&&searchMatches.length&&!results.hidden){
      e.preventDefault();const n=searchMatches[Math.max(searchCursor,0)];
      closeSearch();locate(n);canvas.focus({preventScroll:true});
    }
  });
  listen(document,'pointerdown',e=>{if(!e.target.closest('.pt-search'))closeSearch()});
  listen(document,'focusin',e=>{if(!e.target.closest('.pt-search'))closeSearch()});
  listen(document,'keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||e.defaultPrevented||document.querySelector('dialog[open]'))return;
    if(e.key==='Escape'&&root.classList.contains('pt-wide')){toggleWide();return}
    if(e.target.matches('input,textarea,select,[contenteditable]'))return;
    if(e.key==='/'){e.preventDefault();search.focus();search.select();return}
    if(e.target!==canvas)return;
    switch(e.key){
      case '+':case '=':zoom(1.4);break;
      case '-':zoom(1/1.4);break;
      case 'f':case 'F':focusChanges();break;
      case 'Home':fitCharacter();break;
      case 'ArrowLeft':x-=80/scale;break;
      case 'ArrowRight':x+=80/scale;break;
      case 'ArrowUp':y-=80/scale;break;
      case 'ArrowDown':y+=80/scale;break;
      case 'Enter':if(selected)edit(selected,target.has(selected.id));break;
      case 'Delete':case 'Backspace':if(selected)edit(selected,true);break;
      case 'Escape':selected=null;mark();inspect(null);break;
      default:return;
    }
    e.preventDefault();hidePop();draw();
  });

  const observer=new ResizeObserver(resize);observer.observe(stage);
  // A monitor change may alter device pixels with unchanged CSS dimensions.
  function watchScale(){
    const media=matchMedia('(resolution: '+window.devicePixelRatio+'dppx)');
    listen(media,'change',()=>{resize();watchScale()},{once:true});
  }
  watchScale();
  const lifecycle=new MutationObserver(()=>{
    if(root.isConnected)return;
    disposed=true;controller.abort();clearTimeout(alertTimer);
    cancelAnimationFrame(renderFrame);observer.disconnect();lifecycle.disconnect();
    for(const image of Object.values(assets))image.onload=null;
  });
  lifecycle.observe(document.body,{subtree:true,childList:true});
  refresh(true);resize();
  if(added.length||removed.length){
    selected=by.get(added[0]??removed[0]);inspect(selected);mark();
  }
}
})();

