'use strict';
const $=s=>document.querySelector(s);
const token=$('meta[name=buildsmith]').content;
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const fields={className:'Class / ascendancy',level:'Level',goal:'Goal',skills:'Skills',rotation:'Rotation',gear:'Equipment',passives:'Passive tree',notes:'Notes'};
const icons={
 news:'M5 5h16v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9h2m2-4v14a2 2 0 0 1-2 2M10 9h7m-7 4h7m-7 4h4',
 search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Zm-2.5 5.5 6 6',
 people:'M15 21v-2a6 6 0 0 0-12 0v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm4-4a4 4 0 0 1 0 8m1 3a6 6 0 0 1 3 5v2',
 refresh:'M21 4v6h-6M3 20v-6h6m-6 0a9 9 0 0 0 16 4m2-8A9 9 0 0 0 5 6',
 filter:'M3 4h18L14.5 12v6L9.5 21V12Z',
 external:'M14 3h7v7M21 3l-11 11m0-10H4v16h16v-6',
 plus:'M12 5v14M5 12h14', down:'m6 9 6 6 6-6', arrow:'M5 12h14m-6-6 6 6-6 6',
 bolt:'M13 2 4 14h7l-1 8 10-13h-8Z', edit:'m4 16 12-12 4 4-12 12H4Zm10-10 4 4',
 check:'m4 12 5 5L20 6', book:'M4 18V5q0-2 2-2h13v18H6a2 2 0 0 1 0-4h13M8 7h7m-7 4h4',
 copy:'M9 9h12v12H9zM15 6V3H3v12h3', export:'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
 import:'M4 15v5h16v-5M12 15V3M7 8l5-5 5 5', close:'m6 6 12 12M6 18 18 6',
 sword:'m3 3 5 1 11 12-3 3L4 8ZM13 20l7-7m-2 5 4 4M17 9l3-2 1-4-5 1-2 3M8 14l-4 4m-1-5 8 8m-5-3-4 4',
 target:'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9m-1 5h-4V4',
 shield:'m12 2 8 4v6q0 6-8 10-8-4-8-10V6Zm0 2v15', grid:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
 flow:'m3 6 6 6-6 6m10-12 6 6-6 6', hist:'M3 10a9 9 0 1 1 2 8M3 4v6h6m3-3v5l4 3',
 chat:'M3 4h18v13H9l-6 4ZM8 9h8m-8 4h5', archive:'M3 4h18v4H3zm2 4v12h14V8m-10 4h6',
 send:'M12 20V4m-7 7 7-7 7 7', link:'m9 15 6-6M7 10l-3 3a5 5 0 0 0 7 7l3-3m-4-10 3-3a5 5 0 1 1 7 7l-3 3',
 pc:'M2 4h20v13H2zm7 17h6m-3-4v4', stop:'M5 5h14v14H5z',
 spark:'M10 3q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9ZM19 2v6m-3-3h6m-3 12v4m-2-2h4',
 tree:'M12 6v5m-6 5v-5h12v5M10 3h4v4h-4zM4 16h4v4H4zm12 0h4v4h-4z',
 dots:'M5 12h.1m6.8 0h.1m6.8 0h.1', trash:'M4 6h16m-14 0 1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
 file:'M6 2h8l5 5v15H6zM14 2v6h5M9 13h7m-7 4h5', help:'M21 12A9 9 0 1 1 3 12a9 9 0 1 1 18 0M9 9a3 3 0 1 1 4 3q-1 0-1 2m0 3h.1'
};
const icon=(id,n=17)=>`<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${id==='dots'?3.5:1.7}" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[id]}"/></svg>`;
const btn=(act,label,ic='',cls='',value='',tip='')=>`<button type="button" data-act="${act}" data-value="${esc(value)}" class="${cls}" ${tip?`title="${esc(tip)}" aria-label="${esc(tip)}"`:''}>${ic?icon(ic):''}${esc(label)}</button>`;
const date=t=>new Date(t).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const kinds={pob:'Path of Building',template:'Build details',link:'Bookmark',note:'Player tip'};
const modal=$('#modal');
let state, active=localStorage.getItem('active'), section='overview',selected=[],busy=null,waiting='',timer;
let web=true,review=false,requestMode='',lastError='',lastMode='',lastPrompt='',lastCharacterReview=false,filterPreview=null;
const filterSettings=new Map();
const overlay=matchMedia('(max-width:1120px)'),compact=matchMedia('(max-width:760px)');
let assistantOpen=false,libraryOpen=false,preferAssistant=false;
function syncPanes(){
 const frame=$('.frame');
 const overChat=overlay.matches&&assistantOpen&&Boolean(build());
 frame.classList.toggle('assistant-closed',!assistantOpen||!build());
 frame.classList.toggle('library-open',libraryOpen);
 frame.classList.toggle('drawer-open',overChat||libraryOpen);
 $('#main').inert=$('#compact').inert=overChat||libraryOpen;
 $('#side').inert=overChat;
 for(const t of document.querySelectorAll('[data-act=toggle-agent]')){
   t.setAttribute('aria-controls','agent');t.setAttribute('aria-expanded',String(assistantOpen));
   t.title=assistantOpen?'Close chat':'Ask about this build';
   if(!t.textContent.trim())t.setAttribute('aria-label',t.title);
 }
 const menu=$('#compact [data-act=toggle-library]');
 if(menu){menu.setAttribute('aria-controls','side');menu.setAttribute('aria-expanded',String(libraryOpen))}
}
function closePanes(restore=false){
 const wasLibrary=libraryOpen;
 libraryOpen=false;
 if(overlay.matches)assistantOpen=false;
 syncPanes();
 if(restore){
    const target=wasLibrary?'#compact [data-act=toggle-library]':(compact.matches?'#compact':'.build-tools')+' [data-act=toggle-agent]';
    $(target)?.focus({preventScroll:true});
 }
}
overlay.addEventListener('change',()=>{assistantOpen=!overlay.matches&&preferAssistant;libraryOpen=false;syncPanes()});
compact.addEventListener('change',()=>{libraryOpen=false;syncPanes()});
const canFilter=b=>/^(?:path of exile 2|poe\s?2)$/i.test(b?.game?.trim());
const reportByline=r=>({campaign:'Included campaign research · matched to your snapshot',live:'Live Codex search',starter:'Included research',session:'Codex workspace research'}[r.origin]||'Saved research');
const staleReport=b=>b.research?.profile && Object.entries(b.research.profile).some(([k,v])=>b[k]!==v);
const fileReceipts=new Map();
const plannerSettings=new Map();
const exportSettings=id=>({...filterSettings.get(id),goal:plannerSettings.get(id)??true});
const keepDraft=()=>Boolean(window.hasTreeDraft?.(active));
const heading=(title,tools='',hint='')=>`<header class="section-head"><div class="bar wrap"><h2>${esc(title)}</h2>${tools?`<div class="flex wrap">${tools}</div>`:''}</div>${hint?`<p class="hint">${esc(hint)}</p>`:''}</header>`;
const reviewButton=(cls='solid')=>btn('review-character','Review & update plan','spark',cls);
const reviewFor=b=>b.research?.snapshot?b.research:b.lastPlanReview;
const fileBasis=b=>JSON.stringify([b.character?.date,b.treePlan?.date,b.level,b.patch,b.className,b.name,b.skills,b.goal,b.rotation,b.gear,b.passives]);
function receiptFor(b){
 const entry=fileReceipts.get(b.id);
 return entry?.basis===fileBasis(b)?entry.files:null;
}
function rememberFiles(b,files){
 if(files)fileReceipts.set(b.id,{basis:fileBasis(b),files:{...receiptFor(b),...files}});
}
function fileStatus(files){
 if(!files)return '';
 const items=Object.entries(files);
 const failed=items.some(([,f])=>f.error);
 const title=failed?'Check file placement':items.length===2?'Planner and filter saved to the PoE2 folder':items[0][0]==='planner'?'Planner saved to the PoE2 folder':'Loot filter saved to the PoE2 folder';
 return `<details class="notice file-status ${failed?'failure':''}" ${failed||items.length===1?'open':''}><summary>${icon(failed?'help':'check',16)}${title}</summary>
 ${items.map(([kind,f])=>`<div class="file-row"><strong>${kind==='planner'?'Planner':'Loot filter'} · ${f.error?'Could not save':f.saved?'Saved':'Already saved'}</strong>
 ${f.error?`<p>${esc(f.error)}</p>`:`<p>${esc(f.path)}</p><p>Choose <b>${esc(f.name||f.filename.replace(/\.filter$/i,''))}</b> in PoE2.</p>`}
 ${f.warnings?.length?`<details><summary>${f.warnings.length} ${f.warnings.length===1?'check':'checks'}</summary>${f.warnings.map(w=>`<p>${esc(w)}</p>`).join('')}</details>`:''}</div>`).join('')}</details>`;
}
function planSummary(b,compact=false){
 if(!b.character)return '';
 const r=reviewFor(b),update=r?.planUpdate;
 const relevant=!update?.superseded&&r?.origin==='live'&&r.snapshot===b.character.date&&(!r.profile||r.profile.goal===b.goal);
 const picks=relevant?r.treePicks||[]:[];
 const receipt=receiptFor(b);
 const saved=Boolean(b.treePlan);
 const canApply=picks.length&&(!update||['blocked','undone'].includes(update.status));
 const changes=relevant&&update?.canUndo?update.added:[];
 const details=picks.filter(p=>changes.includes(p.id)||canApply);
 const hasUpdate=relevant&&update&&(!saved||update.canUndo||update.status!=='applied');
 const title=hasUpdate?update.message:canApply?'The last review has passive suggestions ready to add.':saved?'Your passive plan is saved separately from your character.':'Your plan starts with the imported passives.';
 const actions=(section!=='tree'?btn('tab','Passive tree','tree','','tree'):'')+
   (canApply?btn('apply-picks','Apply to plan','check','solid'):'')+
   (relevant&&update?.canUndo?btn('undo-picks','Undo Codex changes','hist'):'')+
   (section!=='tree'?btn('planner','Save .build to PoE2','export'):'');
 if(compact&&!canApply&&!hasUpdate&&!receipt)return '';
 return `<section class="plan-summary ${compact?'compact':''}">
 <div class="flex plan-label">${icon('tree')}<h3>${changes.length?'Codex updated your plan':'Passive plan'}</h3>${b.treePlan?.date?`<small>${esc(date(b.treePlan.date))}</small>`:''}</div>
 <p role="status">${esc(title)}</p>
 ${details.length?`<${compact?'details':'div'} class="picks">${compact?`<summary>Review ${details.length} passive choices</summary>`:''}${details.map(p=>`<div><b>${p.name?esc(p.name)+' · ':''}#${esc(p.id)}</b><span>${esc(p.reason)}</span></div>`).join('')}</${compact?'details':'div'}>`:''}
 ${keepDraft()?'<p class="character-warning">Save or discard your tree edits before changing the saved plan.</p>':''}
 ${actions?`<div class="flex wrap">${actions}</div>`:''}
 ${fileStatus(receipt)}
 </section>`;
}
function treeReceipt(b){
 const content=planSummary(b,true);
 if(!content)return '';
 const files=receiptFor(b);
 const failed=Object.values(files||{}).some(f=>f.error);
 const update=reviewFor(b)?.planUpdate;
 const title=failed?'Check file placement':
    !update?.superseded&&update?.canUndo?'Codex updated your plan · Review or undo':
    !update?.superseded&&update?.status==='undone'?'Codex changes undone · Review details':
    files?'PoE2 files · View placement details':'Review passive suggestions';
 return `<details class="tree-change" ${failed?'open':''}><summary>${esc(title)}</summary>${content}</details>`;
}
function newsSource(s){
 const label={live:'Official release',upcoming:'Official announcement',demonstration:'Player demonstration',discovery:'Community discovery',theory:'Community theory'};
 const meta=[label[s.status],s.author,s.published,s.patch&&s.patch!=='unknown'?'Patch '+s.patch:'',s.cached?'Previously reviewed':'',
   s.evidence==='observed'?'Link in search record':s.evidence==='cited'?'Check link manually':''];
 return `<div class="news-source"><div><strong>${esc(s.title)}</strong><small>${esc(meta.filter(Boolean).join(' · '))}</small>
 ${s.summary?`<p>${esc(s.summary)}</p>`:''}${s.supersededBy?`<p class="stale">Superseded by ${esc(s.supersededBy)}</p>`:''}</div>${sourceLink(s)}</div>`;
}
function newsIdea(b,idea,index,stale){
 const key=String(index),current=b.character?.fields||b;
 const line=(label,value)=>value?`<p><b>${label}</b> · ${esc(value)}</p>`:'';
 const meta=[{now:'Try now',later:'Plan for later',unknown:'Requirements unconfirmed'}[idea.applicability],
   idea.origin==='experiment'?'AI experiment':idea.origin==='player'?'Player strategy':'',idea.confidence&&idea.confidence+' confidence',idea.timing];
 const ids=idea.passiveIds||[];
 const canApply=ids.length&&!stale&&b.character;
 const planned=b.treePlan?.ids?.filter(id=>!b.treePlan.base?.includes(id))||[];
 return `<article class="ref idea">
 <div class="block-head">${icon(idea.kind==='replay'?'refresh':'bolt')}<h3>${esc(idea.title)}</h3></div>
 <div class="report-meta">${esc(meta.filter(Boolean).join(' · '))}</div>
 <p>${esc(idea.change)}</p>${line('What’s different',idea.difference)}${line('How it fits PoE2 rules',idea.rule)}${line('Why it matters',idea.relevance)}
 ${line('Gain',idea.gain)}${line('Tradeoff',idea.tradeoff)}
 <details><summary>Compare with my build</summary><div class="idea-compare"><div>
 <h3>${b.character?'Imported character':'Current build'}</h3>
 <p>${esc([current.className,current.level&&'Level '+current.level,current.patch].filter(Boolean).join(' · '))}</p>
 ${line('Goal',b.goal)}
 ${line('Planned additions',planned.map(id=>'#'+id).join(', '))}
 ${['skills','gear','passives'].filter(k=>current[k]).map(k=>`<details><summary>${fields[k]}</summary><p class="preserve">${esc(current[k])}</p></details>`).join('')}
 </div><div><h3>Proposed change</h3><p>${esc(idea.change)}</p>${line('How it works',idea.mechanism)}${line('Requirements',idea.requirements)}
 ${line('Test',idea.test)}${line('Measure',idea.measure)}</div></div></details>
 <details><summary>Supporting sources (${idea.sourceIds.length})</summary>${idea.sourceIds.map(i=>newsSource(b.news.sources[i])).join('')}</details>
 ${line('Suggested passives',ids.map((id,i)=>[idea.treePicks?.[i]?.name,'#'+id].filter(Boolean).join(' ')).join(', '))}
 <div class="flex wrap">${canApply?btn('apply-idea','Apply to plan','check','solid',key):''}${btn('save-idea','Save idea to notes','book','',key)}${btn('discuss-idea','Ask about this idea','chat','plain',key)}</div></article>`;
}
function newsReceipt(b){
 const change=b.ideaReview?.planUpdate?.canUndo?b.ideaReview.planUpdate:b.news.planUpdate;
 if(!change||change.superseded)return '';
 return `<section class="plan-summary" id="idea-receipt" tabindex="-1"><h3>Passive plan</h3>
 <p role="status">${esc(change.message)}</p>
 ${change.canUndo?`<ul class="lines">${change.added.map((id,i)=>`<li>Added ${esc(change.names?.[i])} #${esc(id)}</li>`).join('')}</ul>`:''}
 <div class="flex wrap">${btn('tab','Passive tree','tree','','tree')}${change.canUndo?btn('undo-picks','Undo Codex changes','hist'):''}</div>
 ${fileStatus(receiptFor(b))}</section>`;
}
function patchCoverage(audit){
 if(!audit)return '';
 const link=(url,label)=>/^https:\/\/(?:pathofexile2\.com\/community\/(?:post\/\d+|patch-notes\/new)|waypost\.gg\/poe-2\/patch-notes)$/.test(url)?
   `<a class="origin" target="_blank" rel="noopener noreferrer" href="${esc(url)}">${esc(label)}</a>`:esc(label);
 const label=url=>audit.posts.find(p=>p.link===url)?.label||'Post '+url.split('/').pop();
 const anchor=url=>link(url,label(url));
 return `<p class="hint">${esc(audit.notice)}</p>
 ${audit.changes?.length?`<details><summary>New or revised references (${audit.changes.length})</summary>
 <p>These links changed in the index. Check the original posts before changing your plan.</p>
 <ul class="lines">${audit.changes.map(c=>`<li>${c.kind==='new'?'New':'Revised'} · ${link(c.link,c.label)}</li>`).join('')}</ul></details>`:''}
 <details><summary>Patch checklist and corrections</summary>
 ${Number.isInteger(audit.tracked)?`<p>Tracking ${audit.tracked} Waypost summaries. A revised summary is a lead to verify with GGG.</p>`:''}
 <p>${link(audit.forum,'GGG patch forum')} · ${link(audit.discovery,'Waypost index')}
 ${audit.available&&audit.posts.length?' · '+esc(audit.matched)+' matching links':''}</p>
 ${audit.corrections.map(c=>`<p><strong>${c.checked?'Checked '+esc(c.checked):'Codex interpretation'}</strong> · ${anchor(c.from)} → ${anchor(c.to)}<br>${esc(c.topic)}</p>`).join('')}
 ${audit.posts.length?`<p>Observed means the search record included the link and Codex summarized the post. It does not verify every edit.</p>
 <ul class="lines">${audit.posts.map(p=>`<li>${anchor(p.link)} · ${esc(p.state)}${p.absent?' · Missing from Waypost':''}<br>${esc(p.topic)}</li>`).join('')}</ul>`:''}
 ${audit.additional.length?`<p>Other links from Waypost may include announcements. Verify their contents separately.</p>
 <ul class="lines">${audit.additional.map(url=>`<li>${anchor(url)}</li>`).join('')}</ul>`:''}</details>`;
}
const checks={
 impact:{label:'Check my build',icon:'shield',question:'Did a patch change how my build works?',description:'Check patches and corrections against your skills, gear and passives.',progress:'Comparing patch notes and corrections with your build and saved plan…'},
 techniques:{label:'Find a technique',icon:'people',question:'What are other players doing that I could use?',description:'Find a player strategy you’re missing and check the requirements.',progress:'Checking Reddit, forums and guides for techniques that fit your build…'},
 overview:{question:'Explore recent PoE2 news for my build',progress:'Checking league changes, player discoveries and guides…'}
};
let newsMode='overview';
function guidedChecks(b){
 if(busy||!canFilter(b))return '';
 return `<section class="ref guided" aria-label="Compare my build">
 <div class="guided-actions">${['impact','techniques'].map(mode=>{
   const c=checks[mode];
   return `<div>${btn('explore-news',c.label,c.icon,'solid full',mode)}<p class="hint">${c.description}</p></div>`;
 }).join('')}</div>
 <p class="hint">Each check uses Codex web search with your ${b.character?'PoB2 snapshot':'build'}, goal and saved plan. You choose what to apply.</p>
 </section>`;
}
function importComparison(b){
 const refresh=b.history?.find(h=>h.reason==='Refreshed from Path of Building 2');
 if(!refresh||!b.character)return '';
 const changed=refresh.changed.filter(k=>fields[k]||k==='patch');
 if(!changed.length)return '';
 return `<details><summary>Last PoB2 refresh · ${esc(date(refresh.date))} · ${changed.map(k=>fields[k]||'Patch').join(', ')}</summary>
 <p>These fields changed when the import was saved. Check your current setup in Overview.</p>
 ${changed.map(k=>`<details><summary>Previous ${esc((fields[k]||'patch').toLowerCase())}</summary><p class="preserve">${esc(refresh.snapshot[k]||'Empty')}</p></details>`).join('')}</details>`;
}
function newsAnswer(r){
 const verdict={affected:'A change affects your build',reported:'Players report a possible change','no-confirmed-impact':'No impact confirmed',uncertain:'The evidence is incomplete',
   'techniques-found':'A technique to try','no-match':'No matching technique found'}[r.verdict];
 const cited=(r.answerIds||[]).map(i=>r.sources[i]).filter(Boolean);
 return `<div role="status"><h3>${esc(verdict||'Research briefing')}</h3></div>
 ${r.verdict==='reported'?'<p class="stale">This comes from community reports. Confirm it in official notes or test it before changing your build.</p>':''}
 <p class="preserve">${esc(r.answer)}</p>
 ${cited.length?`<details><summary>Evidence for this answer (${cited.length})</summary>${cited.map(newsSource).join('')}</details>`:''}`;
}
function newsView(b){
 const r=b.news;
 const running=busy&&requestMode==='news';
 const action=running?btn('stop','Stop search','stop'):btn('explore-news','Explore game news','news','','overview');
 const head=heading('Game news',action)+(r&&!running?`<div class="flex wrap">${['impact','techniques'].map(m=>btn('explore-news',checks[m].label,checks[m].icon,'',m)).join('')}</div>`:guidedChecks(b));
 const status=running?`<div class="notice progress"><span class="spinner"></span><span role="status">${checks[newsMode].progress}</span><span role="timer" id="news-elapsed"></span></div>`:
   lastError&&lastMode==='news'?`<div class="notice failure" role="alert">${esc(lastError)}${r?' Your previous report is still here.':''}</div>`:'';
 if(!r)return head+status;
 const stale=r.snapshot!==b.character?.date||r.planDate!==b.treePlan?.date||Object.entries(r.profile||{}).some(([k,v])=>!['name','notes'].includes(k)&&b[k]!==v);
 const known=value=>value&&value!=='unknown';
 const league=[known(r.league)&&r.league,known(r.leagueStart)&&'Started '+r.leagueStart,known(r.currentPatch)&&'Patch '+r.currentPatch].filter(Boolean).join(' · ');
 return head+status+`<section class="ref report"><div class="flex wrap report-meta">${icon('news')}<strong>${esc(league||'News for your build')}</strong><span>${esc(date(r.date))}</span><span>${esc(r.searches)} searches</span></div>
 <p class="hint">${running||lastError&&lastMode==='news'?'Previous result · ':''}${esc(checks[r.mode]?.label||'Game news')}</p>
 ${stale?'<p class="stale">Your build or plan has changed. Refresh the news before applying more ideas.</p>':''}
 ${newsAnswer(r)}
 ${r.mode==='impact'?importComparison(b):''}
 ${!stale?Object.values(r.summaries||{}).map(s=>`<details><summary>${esc(checks[s.mode].label)} · ${esc(date(s.date))}</summary>${newsAnswer(s)}</details>`).join(''):''}
 ${patchCoverage(r.audit)}
 ${r.coverage?`<details><summary>Research coverage and gaps</summary><p class="hint">${esc(r.coverage)}</p></details>`:''}
 ${r.checks?.length?`<details><summary>What to verify (${r.checks.length})</summary><ul class="lines">${r.checks.map(c=>`<li>${esc(c)}</li>`).join('')}</ul></details>`:''}
 ${r.ideas.length?btn('experiment','Create experimental copy','copy'):''}</section>
 ${newsReceipt(b)}${r.ideas.map((idea,i)=>newsIdea(b,idea,i,stale)).join('')}
 <details class="ref"><summary>All news sources (${r.sources.length})</summary>${r.sources.map(newsSource).join('')}</details>`;
}
function sourceLink(s){
 try{
   const link=new URL(s.link);
   if(!['https:','http:'].includes(link.protocol)||link.username||link.password)return '';
   return '<a class="origin" target="_blank" rel="noopener noreferrer" href="'+esc(link.href)+'">'+esc(link.hostname.replace(/^www\./,''))+' '+icon('external',14)+'</a>';
 }catch{return ''}
}
const build=()=>state?.builds.find(b=>b.id===active&&!b.archived);
const rows=(obj)=>Object.keys(obj).map(k=>`<div class="row"><small>${fields[k]||esc(k)}</small><div class="preserve">${esc(obj[k]||'Empty')}</div></div>`).join('');
const choose=(id)=>{active=id;section='overview';selected=[];lastError='';lastMode='';lastPrompt='';localStorage.setItem('active',active||'')};
function notify(msg){
  const e=modal.open?$('#error'):$('#toast');
  e.textContent=msg;e.hidden=false;clearTimeout(timer);
  if(!modal.open)timer=setTimeout(()=>e.hidden=true,5000);
}
async function api(path,body,signal) {
  const r=await fetch('/api/'+path,{method:body?'POST':'GET',headers:{'x-buildsmith':token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal});
  const result=await r.json();
  if(!r.ok) throw new Error(result.error||'The request failed.');
  return result;
}
async function act(op,data={},signal) {
  if(busy && signal!==busy.signal)throw new Error('Finish or stop the current request first.');
  const result=await api('action',{version:state.version,id:active,op,...data},signal);
  state=result.state;
  if(result.files)rememberFiles(state.builds.find(b=>b.id===result.id),result.files);
  if(active!==result.id || !build())choose(state.builds.find(b=>b.id===result.id&&!b.archived)?.id || state.builds.find(b=>!b.archived)?.id);
  selected=selected.filter(id=>build()?.sources.some(s=>s.id===id));
  return result;
}
let release,updateTask;
function updateLabel(){
 return release?.status==='available'?(release.ready?'Install update':'Update available'):'Check for updates';
}
function showUpdates(){
 const newer=release?.status==='available';
 const progress=updateTask==='download'?'Downloading and verifying the installer.':updateTask==='install'?'Opening Windows Installer.':'Checking GitHub for updates.';
 const summary=updateTask?progress:release?.ready?'Buildsmith '+release.version+' is downloaded and verified.':release?.message;
 const button=release?.ready?btn('install-update','Close & install','check','solid'):btn('download-update','Download update','export','solid');
 dialog('Buildsmith updates',`<div id="update-status" role="status">
   ${release?.current?'<p>Installed version '+esc(release.current)+'</p>':''}
   <p class="flex">${updateTask?'<span class="spinner"></span>':''}${esc(summary||'Checking for updates.')}</p>
   ${newer?'<p><a target="_blank" rel="noopener noreferrer" href="'+esc(release.url)+'">Read release notes on GitHub</a></p>':''}
   <p class="hint">${release?.ready?'Save your work first. Windows Installer closes Buildsmith to update it. Reopen it from Start when setup finishes. Your saved builds stay on this PC.':'Buildsmith checks public GitHub releases at startup. Only the installer is downloaded when you choose an update. No character data is sent.'}</p>
   </div><div class="actions wrap">${btn('close',newer?'Later':'Close','','plain')}
   ${!updateTask?btn('recheck-update','Check again','refresh')+(newer?button:''):''}</div>`);
}
async function checkUpdate(op='check',visible=false){
 if(updateTask){if(visible)showUpdates();return}
 if(op==='install'&&(state.builds.some(b=>window.hasTreeDraft?.(b.id))||$('#request')?.value.trim()))throw new Error('Save or discard your tree edits and unsent chat message first.');
 updateTask=op;
 if(visible)showUpdates();
 try{
   const result=await api('updates',{op,version:release?.version,confirm:op==='install'});
   if(result.accepted){modal.close();notify('Opening Windows Installer.');release=undefined;return}
   const changed=result.status==='available'&&result.version!==release?.version;
   release=result;
   if(!visible&&changed&&!modal.open)notify('Buildsmith '+result.version+' is available. Choose Update available in your library.');
 }catch(e){
   release={status:'unavailable',current:release?.current,message:e.message};
 }finally{
   updateTask=null;
   const control=$('[data-act=updates]');
   if(control){
     control.textContent=updateLabel();
     control.insertAdjacentHTML('afterbegin',icon('export'));
     control.classList.toggle('available',release?.status==='available');
   }
   if(modal.open&&$('#update-status'))showUpdates();
 }
}
function sidebar(){
 const list=state.builds.filter(b=>!b.archived);
 $('#compact').innerHTML=`${btn('toggle-library','Library','book','plain')}<strong>Buildsmith</strong>${build()?btn('toggle-agent','Ask','chat','plain'):''}`;
 $('#side').innerHTML=`<div class="brand"><img src="mark.svg" width="35" height="35" alt="">Buildsmith${btn('close-panes','','close','ghost','','Close library')}</div>
 <div class="nav-wrap">${btn('characters','My characters','people','solid full')}${btn('new','New build','plus','full new-build')}
 <div class="caption spaced">My builds <span>${list.length}</span></div>
 <nav>${list.map(b=>`<button data-act="select" data-value="${b.id}" class="build-item ${b.id===active?'on':''}">
 <span class="sigil">${icon('sword',19)}</span><span><b>${esc(b.name)}</b><small>${esc(b.character?[(b.level&&'Lvl '+b.level),b.className].filter(Boolean).join(' · '):b.research?.origin==='starter'?'Example · Level 22':b.game)}</small></span></button>`).join('')}</nav></div>
 <div class="utility">${btn('import','Import backup','import','plain')}${btn('archive-list','Archive','archive','plain')}
 ${btn('codex-status','Check Codex','spark','plain')}${btn('updates',updateLabel(),'export',release?.status==='available'?'plain available':'plain')}${btn('help','How to use','help','plain')}</div>
 <div class="storage">${icon('refresh',17)}<span id="sync-status" role="status">${esc(syncLabel)}</span></div>`;
}
function overview(b){
 const tools=b.character?reviewButton(''):btn('research','Find player builds','search');
 const block=(key,ic,html,cls='')=>`<section class="build-block ${cls}"><div class="block-head">${icon(ic)}<h3>${fields[key]}</h3>
 ${btn('edit','','edit','ghost tiny',key,'Edit '+fields[key].toLowerCase())}</div>${html||btn('edit','Add '+fields[key].toLowerCase(),'plus','plain muted',key)}</section>`;
 const split=b.rotation.split(/\s*(?:→|->|›)\s*/);
 const rotation=split.length>1 && split.length<9?`<div class="sequence">${split.map((s,i)=>`<span><em>${i+1}</em>${esc(s)}</span>`).join(icon('arrow',15))}</div>`:esc(b.rotation);
 const paragraph=key=>{
   if(!b[key])return '';
   if(key==='gear'&&b.character)return b.gear.split('\n').map(line=>{
     const [item,...mods]=line.split(' | ');
     return mods.length?`<details class="gear-row"><summary>${esc(item)}</summary><div class="preserve">${esc(mods.join('\n'))}</div></details>`:`<p class="hint">${esc(item)}</p>`;
   }).join('');
   if(key==='passives'&&b.character)return `<details class="gear-row"><summary>Show allocations and node details</summary><div class="preserve">${esc(b[key])}</div></details>`;
   return `<div class="preserve">${esc(b[key])}</div>`;
 };
 return heading('Build overview',tools)+guidedChecks(b)+`<div class="overview">
 ${b.character?characterPanel(b):''}
 ${b.character?`<div class="wide">${planSummary(b)}</div>`:''}
 ${block('goal','target',paragraph('goal'),'wide goal')}
 ${block('rotation','flow',rotation,'wide')}
 ${block('skills','bolt',b.skills&&`<ul class="lines">${b.skills.split('\n').filter(Boolean).map(s=>`<li>${esc(s)}</li>`).join('')}</ul>`)}
 ${block('gear','shield',paragraph('gear'))}
 ${block('passives','tree',paragraph('passives'))}
 ${block('notes','book',paragraph('notes'))}
 </div>`;
}
function sources(b){
 return `${heading('Sources',btn('add-source','Add source','plus','solid'),'Attach up to five sources for Codex to compare, or select one to copy specific fields.')} ${b.sources.length?b.sources.map(s=>`<section class="ref">
 <div class="flex"><input type="checkbox" data-source="${s.id}" aria-label="Include ${esc(s.title)}" ${selected.includes(s.id)?'checked':''}><strong>${esc(s.title)}</strong><small>${s.research?'Research':kinds[s.kind]}</small>${btn('remove-source','','trash','ghost tiny',s.id,'Remove source')}</div>
 <p>${esc(s.summary)}</p>${s.research?sourceLink(s):''}
 ${s.warnings.map(w=>`<p class="hint">${esc(w)}</p>`).join('')}
 <details><summary>View source</summary>${s.link?`<a target="_blank" rel="noopener noreferrer" href="${esc(s.link)}">${esc(s.link)}</a>`:''}${rows(s.fields)}<pre>${esc(s.text)}</pre>${btn('copy-text','Copy original','copy','',s.id)}</details>
 <div class="flex wrap">${Object.keys(s.fields).length?btn('compare','Compare','grid','',s.id)+btn('copy','Review changes','arrow','',s.id):''}${s.kind==='note'||s.fields.notes?btn('tip','Save tip to notes','book','',s.id):''}${btn('use','Use in chat','chat','plain',s.id)}</div></section>`).join(''):`<div class="empty">${icon('book',30)}<h3>Keep a player’s idea with your build</h3><p>Paste a PoB2 export, a guide excerpt or a tip you want to try.</p></div>`}`;
}
function researchView(b){
 const r=b.research;
 const list=(r?.sourceIds||[]).map(id=>b.sources.find(s=>s.id===id)).filter(Boolean);
 const running=busy&&requestMode==='research';
 const start=running?btn('stop','Stop search','stop','outline'):btn('research','Find player builds','search',b.character?'':'solid')+(b.character?reviewButton():'');
 const header=`${heading('Research',start,b.character?'Find player builds for advice only. Review & update plan also saves valid passive picks and writes both PoE2 files.':'Codex searches the web using your build and goal. Each search uses your Codex account.')}
 ${planSummary(b)}
 ${running?`<div class="notice progress" role="status"><span class="spinner"></span>Searching for player builds and checking their advice…</div>`:''}
 ${lastError && lastMode==='research'?`<div class="notice failure" role="alert">${esc(lastError)}${r?' Your previous results are still here.':''}</div>`:''}`;
 if(!r)return header+`<div class="empty">${icon('search',29)}<h3>Find ideas for ${esc(b.name)}</h3><p>Start a search to compare players’ setups. You’ll see what to try now, what to save for later and who suggested it.</p></div>`;
 const missing=r.sourceIds.length-list.length;
 const details=`<section class="ref report">
 <div class="flex wrap report-meta">${icon('spark',16)}<strong>${esc(reportByline(r))}</strong><span>${esc(date(r.date))}</span>${r.searches>0&&r.origin==='live'?`<span>${r.searches} ${r.searches===1?'search':'searches'}</span>`:''}</div>
 ${staleReport(b)?`<p class="stale">You’ve changed this build since the last search. Run it again for an updated plan.</p>`:''}
 <p class="preserve">${esc(r.answer)}</p>

 ${r.origin==='starter'&&!staleReport(b)&&Object.keys(r.changes||{}).length&&!b.messages.some(m=>m.starter&&m.status==='pending')?btn('proposeStarter','Review starter changes','arrow','outline'):''}
 ${r.checks?.length?`<details class="checks"><summary>What to verify in game (${r.checks.length})</summary><ul class="lines">${r.checks.map(t=>`<li>${esc(t)}</li>`).join('')}</ul></details>`:''}
 ${missing?`<small>${missing===1?'One source has':missing+' sources have'} been removed from this build.</small>`:''}</section>`;
 function card(s){
   const info=s.research||{};
   const byline=[info.author,info.patch&&info.patch!=='unknown'?'Patch '+info.patch:'Patch unconfirmed'].filter(Boolean);
   return `<article class="ref tip">
     <div class="flex wrap tip-line"><strong>${esc(s.title.startsWith(info.author+' · ')?s.title.slice(info.author.length+3):s.title)}</strong>${sourceLink(s)}</div>
     ${byline.length?`<p class="byline">${esc(byline.join(' · '))}</p>`:''}
     <p class="preserve">${esc(info.tip||s.summary||s.text)}</p>
     ${info.tradeoff?`<p class="hint">${esc(info.tradeoff)}</p>`:''}
     <div class="flex wrap">${btn('tip','Save tip to notes','book','',s.id)}${btn('use','Use in chat','chat','plain',s.id)}</div>
   </article>`;
 }
 const groups=[['now','Try now'],['later','Save for later'],['reference','Mechanics & references']];
 return header+details+groups.map(([stage,title])=>{
   const group=list.filter(s=>(['now','later'].includes(s.research?.stage)?s.research.stage:'reference')===stage);
   return group.length?`<section class="tip-group ${stage}"><h3>${esc(title)}</h3>${group.map(card).join('')}</section>`:'';
 }).join('');
}
function lootPriority(t){
 const [label,...rest]=t.split(/\s+[—–-]\s+/);
 const marks={'Red triangle':['weapon','▲'],'Pink star':['target','★'],'Gold diamond':['craft','◆'],'Lavender border':['swap','▭'],'Cyan circle':['stats','●'],'Blue border':['armour','▭']};
 if(!Object.hasOwn(marks,label)||!rest.length)return `<li>${esc(t)}</li>`;
 const [key,symbol]=marks[label];
 return `<li><span class="marker ${key}"><i aria-hidden="true">${symbol}</i>${esc(label)}</span><span>${esc(rest.join(' – '))}</span></li>`;
}
async function loadFilter(autoInstall=true){
 const el=$('#loot-preview'), b=build();
 if(!el||!canFilter(b))return;
 const version=state.version;
 const settings=filterSettings.get(b.id)||{focus:'auto',stage:'auto'};
 filterPreview=null;
 el.setAttribute('aria-busy','true');
 const request=String(++filterRequest);
 el.dataset.request=request;
 const valid=()=>el.isConnected&&el.dataset.request===request&&b.id===active&&version===state.version;
 try{
   const result=await api('filter',{id:b.id,...settings,version,autoInstall});
   if(!valid())return;
   filterPreview=result;
   if(result.placement)rememberFiles(b,{filter:result.placement});
   const placement=result.placement||receiptFor(b)?.filter;
   const current=el.contains(document.activeElement)?document.activeElement.id:null;
   const selector=(key,title)=>`<label class="field">${title}<select id="filter-${key}" data-setting="${key}">
     ${Object.entries(result.options[key]).map(([k,v])=>`<option value="${esc(k)}" ${settings[key]===k?'selected':''}>${esc(v)}</option>`).join('')}
   </select></label>`;
   const resolved=['focus','stage'].map(k=>result.options[k][result[k]]||result[k]).join(' · ');
   const actions=btn('download-filter','Download .filter','export')+(!placement||placement.error?btn('retry-filter',placement?'Retry save':'Save to PoE2','refresh','solid'):'');
   el.innerHTML=heading('Loot filter',actions,'Opening this tab or changing a setting saves the filter to PoE2. All drops stay visible.')+
     (placement?fileStatus({filter:placement}):'<p class="notice">The build changed. Save the updated filter to PoE2.</p>')+`
     <div class="filter-controls">${selector('focus','Weapon focus')}${selector('stage','Progression')}</div>
     <section class="ref goal">
       <div class="block-head">${icon('filter')}<h3>${esc(resolved)}</h3></div>
       <ul class="priorities">${result.priorities.map(lootPriority).join('')}</ul>
       ${result.warnings.map(t=>`<p class="hint">${esc(t)}</p>`).join('')}
       <details class="filter-code"><summary>Preview ${esc(result.filename)}</summary><pre>${esc(result.content)}</pre></details>
     </section>
     <section class="ref install"><h3>Use in Path of Exile 2</h3>
     <p>${placement?.error?'Download the file and place it in the folder opened by the in-game filter button. ':''}Open <b>Options → Game → Item Filter</b>. Refresh the list and select <b>${esc((placement?.filename||result.filename).replace(/\.filter$/i,''))}</b>.</p></section>`;
   if(current)document.getElementById(current)?.focus({preventScroll:true});
 }catch(error){
   if(valid())el.innerHTML=`<div class="notice failure" role="alert">${esc(error.message)}</div>${btn('retry-filter','Try again','hist')}`;
 }finally{
   if(valid())el.removeAttribute('aria-busy');
 }
}
let filterRequest=0;
function historyView(b) {
 return `${heading('History',b.history.length?btn('restore','Undo last edit','hist','',b.history[0].id):'','Restore an earlier build edit here. Compare previous passive plans in Passive tree.')}
 ${b.character?planSummary(b,true):''}
 ${b.history.length?b.history.map(h=>`<section class="ref"><div class="flex"><strong>${esc(h.reason)}</strong><small>${date(h.date)}</small></div>
 <p>${h.changed.map(k=>esc(fields[k]||k)).join(' · ')}</p>
 ${h.sourceNames.length?`<p class="hint">From ${esc(h.sourceNames.join(', '))}</p>`:''}
 <details><summary>Before this edit</summary>${rows(h.snapshot)}${btn('restore','Restore this version','hist','',h.id)}</details></section>`).join(''):`<div class="empty">${icon('hist',28)}<h3>No edits yet</h3><p>Your last 60 edits will appear here.</p></div>`}`;
}
async function showCodex(){
 dialog('Codex CLI', '<p id="cli-check" class="hint">Checking the local installation and login…</p>');
 const here=$('#cli-check');
 try{
  const s=await api('codex-status');
  if(!here.isConnected)return;
  const messages=[];
  if(!s.installed)messages.push('Install the Codex CLI and sign in with codex login.');
  else {
    if(!s.signedIn)messages.push('Sign in using codex login under your Windows account.');
    if(!s.supported)messages.push('Update the Codex CLI to use structured output and search.');
    if(s.restricted)messages.push('This process is running with network access disabled. Open the desktop application from your regular Windows session.');
    if(s.advisory)messages.push('Windows reported a local state or temporary file access error. Check that Codex starts under this Windows account.');
  }
  here.outerHTML='<div class="choices">'+rows({Installation:s.installed?'codex-cli '+s.version:'Unavailable',Login:s.signedIn?'Signed in':'Unconfirmed',Capabilities:s.supported?'Structured reviews supported':'Unconfirmed',Network:s.restricted?'Restricted by host':'No host restriction reported'})+'</div>'+
    messages.map(t=>'<p class="character-warning">'+esc(t)+'</p>').join('')+
    '<p class="hint">Installation and login checks use no model calls. A live character review uses your Codex account and web search. Only a completed search with usable sources replaces a previous report.</p><div class="actions">'+btn('close','Close','','plain')+btn('codex-status','Recheck','refresh')+
    (build()?.character&&s.signedIn&&s.supported&&!s.restricted?btn('cli-review','Review & update plan','spark','solid'):'')+'</div>';
 }catch(e){if(here.isConnected)here.textContent=e.message}
}

async function mountTree(b,external=null){
 const container=$('#tree-root');
 if(!container)return;
 const request={id:b.id,version:state.version};
 try{
   const view=await api('tree',request);
   if(!container.isConnected)return;
   if(busy){$('#tree-panel').innerHTML='<div class="notice">Finish the current request before editing passives.</div>';return}
   if(view.warning)view.graph.warnings.push(view.warning);
   if(external){
     view.proposal={ids:external.ids,label:'Imported planner · '+external.name};
     view.graph.warnings.push(...external.warnings,'Imported comparison uses the planner’s passives only. Exported gems, gear and weapon sets come from this character.');
   }
   const panel=$('#tree-panel');
   await window.showPassiveTree(panel,{build:b,api,...view,external:Boolean(external),
    save:async (ids,fromReview)=>{
      const settings=exportSettings(b.id);
      const r=fromReview?await api('action',{...request,op:'applyTreePicks',settings}):
        await api('save-tree',{...request,ids,settings});
      const updated=r.state.builds.find(item=>item.id===b.id);
      rememberFiles(updated,r.files);
      if(r.state.version>=state.version)state=r.state;
      request.version=r.state.version;
      if(fromReview&&!r.files)throw new Error(r.planUpdate?.message||'Check the latest review before applying it.');
      if(panel.isConnected){
        if(Object.values(r.files).some(f=>f.error))notify('Plan saved. Check the file placement warning.');
      }
      return r.files;
    },
    afterSave:()=>{if(panel.isConnected&&$('#tree-receipt'))$('#tree-receipt').innerHTML=treeReceipt(build())},
    exportPlan:ids=>exportPlanner(ids)
   });
   if(panel.isConnected&&$('#tree-receipt'))$('#tree-receipt').innerHTML=treeReceipt(b);
 }catch(e){
   if(container.isConnected)$('#tree-panel').innerHTML='<p class="notice failure">'+esc(e.message)+'</p>';
 }
}

async function exportPlanner(ids){
 const b=build();
 if(!b?.character)throw new Error('Import your character from PoB2 first.');
 const meta={id:b.id,version:state.version,ids};
 const target=/eviscerate/i.test(b.goal);
 dialog('PoE2 planner file', '<p class="hint">Buildsmith saves this selection to the game folder automatically. Changing the milestone creates a separate plan.</p>'+
    (target?`<label class="flex planner-option"><input id="plan-goal" type="checkbox" ${plannerSettings.get(b.id)!==false?'checked':''}> Include Eviscerate from level 41</label>`:'')+
    '<div id="plan-body" aria-live="polite"></div>',true);
 const host=$('#plan-body');
 let revision=0;
 async function refresh(){
   const seq=++revision;
   const body={...meta,goal:!!$('#plan-goal')?.checked,autoInstall:true};
   if(target)plannerSettings.set(b.id,body.goal);
   host.textContent='Matching passive and gem IDs in Path of Building 2…';
   try{
    const p=await api('planner',body);
    if(!host.isConnected||revision!==seq)return;
    if(!ids){
      rememberFiles(b,{planner:p.placement});
      const status=$('.plan-summary .file-status');
      if(status)status.outerHTML=fileStatus(receiptFor(b));
    }
    host.innerHTML=fileStatus({planner:p.placement})+
      '<section class="ref planner-result"><h3>'+esc(p.summary)+'</h3>'+
      '<details><summary>Inspect planner JSON</summary><pre>'+esc(p.content)+'</pre></details></section>'+
      (p.placement.error?'<p>Save the download to <b>Documents / My Games / Path of Exile 2 / BuildPlanner</b>.</p>':'')+
      '<div class="actions wrap">'+btn('plan-download','Download .build','export')+(p.placement.error?btn('plan-retry','Retry save','refresh'):'')+btn('close','Done','check','solid')+'</div>';
    $('[data-act=plan-download]').onclick=()=>saveFile(p.filename,p.content,'application/octet-stream');
    if(p.placement.error)$('[data-act=plan-retry]').onclick=refresh;
   }catch(e){if(host.isConnected&&revision===seq)host.textContent=e.message}
 }
 if(target)$('#plan-goal').onchange=refresh;
 await refresh();
}

function importPlanner(){
 const b=build();
 dialog('Compare an in-game build','<p>Choose a .build file from PoE2. This previews the passive differences. Your gems, equipment and weapon set assignments stay as they are.</p>'+
 '<label class="field">PoE2 Build Planner file<input id="native-build" type="file" accept=".build,application/json"></label>'+
 '<label class="field">Target level<input id="native-lvl" type="number" min="1" max="100" value="'+esc(b.level||100)+'"></label>'+
 '<div id="native-result"></div><div class="actions">'+btn('close','Cancel','','plain')+btn('read-native','Compare passives','tree','solid')+'</div>');
 $('[data-act=read-native]').onclick=async e=>{
  const button=e.currentTarget;
  try{
    const f=$('#native-build').files[0];
    if(!f||f.size>2*1024*1024)throw new Error('Choose a .build file up to 2 MiB.');
    const level=Number($('#native-lvl').value);
    if(!Number.isInteger(level)||level<1||level>100)throw new Error('Choose a target level from 1 to 100.');
    button.disabled=true;
    const parsed=await api('read-planner',{id:b.id,version:state.version,text:await f.text(),level});
    if(!button.isConnected)return;
    if(parsed.partial)throw new Error('Some planned nodes are missing in this version. Check your PoB2 patch before comparing.');
    modal.close();await mountTree(b,parsed);
  }catch(e){notify(e.message);button.disabled=false}
 };
}

function main(installFilter=false){
 $('.frame').classList.toggle('tree-page',section==='tree');
 syncPanes();
 const b=build();
 if(!b){$('#main').innerHTML=`<div class="empty"><h1>Start a build</h1>${btn('new','New build','plus','solid')} ${btn('archive-list','Restore from archive','archive')}</div>`;return}
 const tabs=[['overview','Overview','grid'],...(b.character?[['tree','Passive tree','tree']]:[]),['research','Research','search'],['news','Game news','news'],...(canFilter(b)?[['filter','Loot filter','filter']]:[]),['sources','Sources','book'],['history','History','hist']];
 const views={overview,tree:()=>`<div id="tree-root"><div id="tree-panel"><p class="hint">Reading your local PoB2 tree.</p></div></div>`,
  research:researchView,news:newsView,sources,filter:()=>'<div id="loot-preview"><p class="hint">Preparing filter.</p></div>',history:historyView};
 $('#main').innerHTML=`<header class="banner">
 <div class="intro"><div class="caption">${esc(b.game)}${b.patch?' / '+esc(b.patch):''}</div>
 <h1>${esc(b.name)}</h1><div class="identity">${b.level?`<b>Level ${esc(b.level)}</b>`:''}${b.className?`<span>${esc(b.className)}</span>`:''}</div></div>
 <div class="flex build-tools">${btn('edit','Edit build','edit')}${btn('options','','dots','ghost','','More build actions')}${btn('toggle-agent','Ask','chat','ghost')}</div></header>
 <nav class="tabs" aria-label="Build sections">${tabs.map(([id,label,ic])=>`<button type="button" data-act="tab" data-value="${id}" ${section===id?'aria-current="page"':''} class="${section===id?'current':''}">${icon(ic,16)}${label}</button>`).join('')}</nav>
 <div class="canvas">${views[section](b)}</div>`;
 syncPanes();
 if(section==='tree')void mountTree(b);
 if(section==='filter'&&canFilter(b))void loadFilter(installFilter);
}

const agentName=p=>p==='codex'?'Codex':p==='commands'?'Build tools':'Saved assistant';
function proposal(m,b) {
 if(m.status==='answer')return '';
 if(m.status!=='pending')return `<p class="status">${m.status==='applied'?'Applied · '+esc(m.applied.map(k=>fields[k]).join(', ')):m.status==='dismissed'?'Dismissed':'Build changed · Ask again to refresh'}</p>`;
 return `<div class="proposal" id="p-${m.id}">${Object.entries(m.changes).map(([k,v])=>`<label class="change"><span><input type="checkbox" checked value="${k}">${fields[k]}</span><del>${esc(b[k]||'Empty')}</del><ins>${esc(v||'Clear this field')}</ins></label>`).join('')}
 <div class="flex">${btn('apply','Apply selected','check','solid',m.id)}${btn('dismiss','Dismiss','','plain',m.id)}</div></div>`;
}
function chat(scroll=true) {
 const b=build(),panel=$('#agent'),draft=$('#request')?.value||'';
 if(!b){panel.innerHTML='';return}
 const suggestions=[['Plan my next upgrades','target'],['Improve my rotation','flow']];
 const searching=busy&&['research','news'].includes(requestMode);
 const researchLabel=b.research?reportByline(b.research):'';
 const header=busy?btn('stop',searching?'Stop search':'Stop request','stop','outline full'):btn('research','Find player builds','search','full')+btn('tab','Game news','news','full','news');
 panel.innerHTML=`<header class="top"><h2>${icon('chat',21)}Ask about my build</h2><div class="flex">${btn('chat-settings','','dots','ghost','','Chat settings')}${btn('toggle-agent','','close','ghost','','Close chat')}</div></header>
 <div class="engine"><div class="engine-tools">${header}</div>
 <p class="hint">${busy?'You can cancel before the response is saved.':'Chat uses your Codex account and shares build details, recent chat and attached sources.'}</p></div>
 <div id="log" aria-live="polite">
 ${!b.messages.length&&!busy?`<div class="welcome">
 <h2>${b.research?'Research for your build':'What should we change?'}</h2>
 <p>${b.research?esc(staleReport(b)?'Your build has changed. Run a new search to update the plan.':b.research.answer.slice(0,190).trim()+(b.research.answer.length>190?'…':'')):'Find player builds matching your skills and goal, or ask a question below. Codex will look for relevant guides and explain what to try.'}</p>
 ${b.research?`<button type="button" class="research-link" data-act="tab" data-value="research">${icon('book')}<span>View research<small>${esc(researchLabel)} · ${esc(date(b.research.date))}</small></span>${icon('arrow')}</button>`:''}
 <div class="suggestions">${suggestions.map(([t,i])=>btn('suggest',t,i,'',t)).join('')}
 ${canFilter(b)?btn('tab','Loot filter','filter','','filter'):''}</div></div>`:''}
 ${b.messages.map(m=>m.role==='user'?`<div class="user">${esc(m.content)}</div>`:`<article class="reply">
 <small>${icon('spark',15)} ${m.starter?'Included research':agentName(m.provider)}${m.review?' · Self-reviewed':''}</small>
 <div class="preserve">${esc(m.content)}</div>${m.sourceNames?.length?`<details class="credit"><summary>${m.sourceNames.length} source${m.sourceNames.length===1?'':'s'}</summary><ul>${m.sourceNames.map(s=>`<li>${esc(s)}</li>`).join('')}</ul></details>`:''}
 ${m.checks?.length?`<ul>${m.checks.map(t=>`<li>${esc(t)}</li>`).join('')}</ul>`:''}${proposal(m,b)}</article>`).join('')}
 ${busy?`<div class="user">${esc(waiting)}</div><div class="pulse progress"><span class="spinner"></span>${requestMode==='news'?'Checking game news…':searching?'Searching the web for player builds…':'Preparing a response…'}</div>`:''}
 ${lastError?`<div class="notice failure" role="alert">${esc(lastError)}${lastMode==='research'?btn('retry','Retry search','hist','plain'):''}</div>`:''}</div>
 <form id="ask"><div class="attach">
 <label class="flex hint" title="Search for other players’ builds and tips with Codex"><input type="checkbox" id="web" ${web?'checked':''} ${busy?'disabled':''}>Web in chat</label>
 <div class="flex">${btn('attach',selected.length?selected.length+' attached':'Add source','link','plain')}${selected.length?btn('detach','','close','ghost tiny','','Clear sources'):''}</div></div>
 ${!web?`<label class="flex hint" id="review-option"><input type="checkbox" id="review" ${review?'checked':''} ${busy?'disabled':''}>Draft &amp; review · 2 model calls</label>`:''}
 <div class="composer"><textarea maxlength="4000" aria-label="Message" id="request" rows="3" placeholder="${web?'Ask Codex about player builds…':'Ask about your saved build…'}" ${busy?'disabled':''}>${esc(draft)}</textarea>
 <footer><small>${web?'Codex · Web search':'Codex · Saved context'}</small>${busy?btn('stop','','stop','solid','','Stop request'):`<button class="solid send" title="Send" aria-label="Send">${icon('send',19)}</button>`}</footer></div></form>`;
 if(scroll)$('#log').scrollTop=$('#log').scrollHeight;
}
function render(reset=false){
 const draft=reset?'':$('#request')?.value||'';
 sidebar();main();chat();syncPanes();if($('#request'))$('#request').value=draft;
 if(reset)$('#main').scrollTop=0;
}
function dialog(title,body,large=false){
 modal.className=large?'large':'';
 modal.innerHTML=`<header class="bar"><h2 id="dialog-title">${esc(title)}</h2>${btn('close','','close','ghost','','Close')}</header>${body}<div id="error" role="alert" hidden></div>`;
 if(!modal.open)modal.showModal();
 modal.scrollTop=0;
}
const formEnd=label=>`<div class="actions">${btn('close','Cancel','','plain')}<button class="solid">${esc(label)}</button></div></form>`;
function input(key,label,value='',limit=100,required=false,area=0){
 const common=`name="${key}" maxlength="${limit}" ${required?'required':''}`;
 return `<label class="field">${esc(label)}${area?`<textarea ${common} rows="${area}">${esc(value)}</textarea>`:`<input ${common} value="${esc(value)}" ${key==='level'?'inputmode="numeric" pattern="[1-9][0-9]{0,3}"':''}>`}</label>`;
}
function editor(create,key){
 const b=create?{}:build();
 const cols=(a,b)=>`<div class="cols">${a}${b}</div>`;
 dialog(create?'New build':'Edit build',`<form id="editor" data-new="${create}">${input('name','Build name',b.name,100,true)}
 <input type="hidden" name="game" value="Path of Exile 2">
 ${cols(input('patch','Patch / league',b.patch,80),input('level','Level',b.level,4))}
 ${input('className','Class / spec',b.className,12000)}
 ${input('goal','Goal',b.goal,12000,false,2)}
 ${create?'<p class="hint">Once saved, add skills and gear or import another player’s setup under Sources.</p>':
 ['skills','gear','rotation','passives','notes'].map(k=>input(k,fields[k],b[k],12000,false,k==='rotation'?2:3)).join('')}
 ${formEnd(create?'Create build':'Save build')}`,true);
 if(key) $('#editor [name="'+key+'"]')?.focus();
}
function addSource(){
 dialog('Add a source',`<form id="source">
 <p class="hint">Paste a player’s build, a tip or a Path of Building 2 export. Links are bookmarks. Include the actual text for analysis.</p>
 ${input('title','Player or source name','',120,true)}
 ${input('link','Source link (optional)','',2048)}
 <label class="field">Build or tip<textarea required name="text" maxlength="600000" rows="6" placeholder="Skills: …&#10;Gear: …&#10;Rotation: …&#10;Notes: …"></textarea></label>
 <div class="flex wrap">${btn('load-source','Open XML or text file','import')}<input type="file" id="raw-file" accept=".xml,.txt" hidden>${btn('example','Try an example','','plain accent')}</div>
 <div id="preview"></div><div class="actions">${btn('close','Cancel','','plain')}<button class="solid" id="inspect">Preview source</button></div></form>`,true);
}
let pendingSource;
async function inspect(form) {
 const data=Object.fromEntries(new FormData(form));
 const r=await api('preview',{game:build().game,text:data.text});
 if(!form.isConnected || data.text!==form.elements.text.value)return;
 pendingSource=data;
 $('#preview').innerHTML=`<div class="ref"><strong>${kinds[r.kind]}</strong><p>${esc(r.summary)}</p>${rows(r.fields)}
 ${r.warnings.map(w=>`<p class="hint">${esc(w)}</p>`).join('')}</div>
 ${Object.keys(r.fields).length?`<label class="flex"><input type="checkbox" id="fork"> Create a separate build from these fields</label>`:''}`;
 $('#inspect').textContent='Save source';$('#preview').scrollIntoView({block:'nearest'});
}
const characterAPI=(op,options={})=>api('characters',{op,...options});
const characterSource=c=>c.fromGame?'GGG via PoB2':c.source==='file'?'PoB2 export':'PoB2 save';
const reviewNotice=()=>`Codex searches with your imported setup and goal, adds valid passives to your plan and saves both PoE2 files. Your character and PoB2 save stay unchanged.`;
function characterCounts(c){
 return `<div class="character-counts">${[['equipment','Equipped'],['skills','Skill groups'],['passives','Passives']].map(([key,name])=>
  `<span><b>${esc(c.counts[key]??'—')}</b> ${name}</span>`).join('')}</div>`;
}
function characterDetails(c){
 return `${c.warnings.map(w=>`<p class="character-warning">${esc(w)}</p>`).join('')}
 <details class="character-details"><summary>Inspect imported fields</summary>${rows(c.fields)}</details>`;
}
function characterPanel(b){
 const c=b.character;
 const changed=['level','className','skills','gear','passives'].some(k=>(c.fields[k]||'')!==(b[k]||''));
 return `<section class="build-block wide snapshot">
 <div class="bar wrap"><div class="flex"><span class="snapshot-icon">${icon('people',20)}</span><div>
 <h3>${characterSource(c)}${c.source==='file'?' snapshot':' · linked'}</h3>
 <small>${esc([c.league,(c.modified?'Source saved '+date(c.modified):'Imported '+date(c.date))].filter(Boolean).join(' · '))}</small></div></div>
 <div class="flex wrap">${c.source==='file'?btn('characters','New import','import'):btn('refresh-character','Refresh','refresh')}
 </div></div>
 ${characterCounts(c)}
 ${c.pobTotals?'<details class="character-details"><summary>Matched PoB2 configuration</summary><p>'+esc(c.pobTotals)+'</p><small>Verify in-game Spirit and resistances. PoB2 assumptions can differ from your campaign.</small></details>':''}
 ${b.research?.origin==='campaign'&&!staleReport(b)?btn('tab','See campaign research','book','plain','research'):''}
 ${c.source==='pob'?'<p class="hint">'+(c.fromGame?'Reimport in PoB2 to update this character.':'Save over this build in PoB2 to update it here.')+' Review conflicting edits before syncing.</p>':''}
 ${changed?'<p class="character-warning">Your plan has changed. Review uses the original imported setup with your current goal.</p>':''}
 ${characterDetails(c)}
 <p class="hint review-notice">${reviewNotice()}</p></section>`;
}
async function reviewCharacter(){
 if(!build()?.character)throw new Error('Choose an imported character first.');
 const request='Review my imported character. Identify the biggest issue for my level and goal. Rank three realistic upgrades and give me one change to test now. Separate later upgrades and flag missing information.'+
   ' Compare my setup with current player builds and add compatible passive picks to my plan.';
 await ask(request,'research',[],true);
}

// Each request belongs to one dialog. A response after closing it cannot replace a later preview.
async function openCharacters(target=null){
 dialog('My characters',`<fieldset id="characters"><div id="roster-body"></div></fieldset>
 <div id="roster-progress" class="progress hint" role="status" hidden></div>
 <footer class="character-footer">This product isn't affiliated with or endorsed by Grinding Gear Games in any way.</footer>`,true);
 modal.classList.add('roster-dialog');
 const controls=$('#characters'),body=$('#roster-body'),progress=$('#roster-progress'),close=modal.querySelector('[data-act=close]');
 const open=()=>modal.open&&controls.isConnected;
 const realm='poe2';
 let status={},source='pob',pending=null;
 const preventClose=e=>e.preventDefault();
 async function run(label,fn,committing=false){
   if(!open()||controls.disabled)return;
   controls.disabled=true;$('#error').hidden=true;
   progress.hidden=false;progress.textContent=label;
   if(committing){close.disabled=true;modal.addEventListener('cancel',preventClose)}
   try{await fn()}
   catch(e){
     if(open()){
       notify(e.message);$('#error').scrollIntoView({block:'nearest'});
     }
   }finally{
     controls.disabled=false;progress.hidden=true;close.disabled=false;
     if(committing)modal.removeEventListener('cancel',preventClose);
   }
 }
 const identity=c=>[c.level&&'Level '+c.level,c.className,c.league,c.modified&&'Saved '+date(c.modified)].filter(Boolean).join(' · ');
 const actionButton=(op,label,ic,cls='',value='')=>btn('roster-'+op,label,ic,cls,value);
 function heading(){
   const tab=(key,label,ic)=>actionButton('source',label,ic,source===key?'chosen':'',key)
     .replace('<button ','<button aria-pressed="'+(source===key)+'" ');
   return `<div class="bar wrap roster-controls">
   <div class="roster-tabs" role="group" aria-label="Character source">${tab('pob','Path of Building 2','book')}${tab('file','File or code','import')}</div>
   ${source==='pob'?`<div class="flex">${status.canOpen?actionButton('open','Open PoB2','external','outline'):''}${actionButton('rescan','Rescan','refresh')}</div>`:''}</div>`;
 }
 function steps(){
   return `<ol class="pob-steps">
    <li>Open <b>Path of Building 2</b>. In <b>Import/Export Build</b>, authorize with Path of Exile.</li>
    <li>Choose your league and character. Import <b>Passive Tree and Jewels</b>, then <b>Items and Skills</b>.</li>
    <li>Return here and click <b>Rescan</b>. Repeat for each character you want to add.</li>
   </ol><p class="hint">To keep separate PoB2 saves, use <kbd>Ctrl</kbd> + <kbd>S</kbd> for each build. You can also open an XML file under <b>File or code</b>.</p>`;
 }
 async function list(refresh=false,linked=null){
   pending=null;
   body.innerHTML=heading()+'<div id="character-list"></div>';
   modal.scrollTop=0;
   const contents=$('#character-list');
   if(source==='file'){
     contents.innerHTML=`<div class="roster-file">
     <h3>Open a Path of Building 2 export</h3>
     <p class="hint">Choose a saved XML or paste the complete export code. This creates a separate snapshot that you can review anytime.</p>
     ${actionButton('file','Choose XML or TXT','file')}<input type="file" accept=".xml,.txt" id="character-file" hidden>
     <label class="field" for="character-code">PoB2 code or XML</label>
     <textarea id="character-code" rows="4" maxlength="4194304" placeholder="Paste your export here" spellcheck="false" autocomplete="off"></textarea>
     <div class="bar wrap"><small>Up to 4 MiB · No links or login details</small>${actionButton('paste','Preview export','arrow','solid')}</div></div>`;
     return;
   }
   const {characters,warnings=[]}=await characterAPI('list',{source,realm,refresh});
   if(!open())return;
   contents.innerHTML=`${characters.length?`<div class="caption">Available on this PC · ${characters.length}</div>
     <p class="hint">Choose a character or save to preview. For updated gear or another character, import in PoB2 and click Rescan.</p>
     <div class="roster-list">${characters.map(c=>`<button type="button" data-act="roster-preview" class="${c.fromGame?'game-character':''}" data-value="${esc(c.key)}">
     <span class="snapshot-icon">${icon(c.fromGame?'sword':'file',19)}</span><span>
     ${c.fromGame?'<span class="game-label">Last character from GGG via PoB2</span>':''}
     <b>${esc(c.name)}</b><small>${esc(identity(c))}</small></span>
     ${icon('arrow')}</button>`).join('')}</div>`:''}
     ${warnings.map(w=>`<p class="character-warning">${esc(w)}</p>`).join('')}
     ${characters.length?`<details class="roster-help"><summary>How to import a character in Path of Building 2</summary>${steps()}</details>`:
       `<section class="roster-guide"><h3>No saves found for Path of Exile 2</h3>${steps()}</section>`}`;
   if(linked){
     if(!characters.some(c=>c.key===linked.key))throw new Error('Reimport this character in Path of Building 2, click Rescan and choose it from the list.');
     await preview({key:linked.key},active);
   }
 }

 function destination(){
   const c=pending.character,b=build(),id=$('#character-destination').value;
   const match=state.builds.find(x=>x.id===id);
   const keep=b?.game===c.game&&b.goal;
   const changes=match?['className','level','gear','skills','passives'].filter(k=>match[k]!== (c.fields[k]||'')).map(k=>fields[k].toLowerCase()):[];
   const note=changes.length?'Replaces '+changes.join(', ')+'. Missing values clear those fields. History keeps the previous version.':'These fields already match your plan.';
   $('#character-impact').innerHTML=match?
     `<p class="hint">${esc(note)} Your goal and notes stay in place.</p>`:
     keep?`<label class="flex"><input type="checkbox" id="keep-goal" checked>Use the goal from ${esc(b.name)}</label><p class="hint goal-preview">${esc(b.goal)}</p>`:
       '<p class="hint">Your existing builds stay separate. You can add a goal from the new overview.</p>';
   $('#character-actions').innerHTML=actionButton('save','Save only','check')+actionButton('review',match?'Refresh & update plan':'Import & update plan','spark','solid');
 }
 async function preview(input,updateId=''){
   if(input.text!==undefined&&(!input.text.trim()||new Blob([input.text]).size>4*1024*1024))throw new Error('Choose a Path of Building export up to 4 MiB.');
   const result=await characterAPI('preview',{source,realm,...input});
   if(!open())return;
   pending=result;
   const c=result.character;
   const linked=state.builds.filter(b=>!b.archived&&c.source!=='file'&&b.character?.key===c.key&&b.character.source===c.source&&b.game===c.game);
   if(!updateId && linked.length===1)updateId=linked[0].id;
   body.innerHTML=`<div class="bar wrap roster-back">${actionButton('back','Choose another','arrow','plain')}<small>${characterSource(c)} · Path of Exile 2</small></div>
   <div class="roster-preview">
    <div class="flex"><span class="snapshot-icon">${icon('sword',23)}</span><div><h3>${esc(c.name)}</h3>
    <small>${esc(identity({...c,...c.fields}))}</small></div></div>
    ${characterCounts(c)}
    ${characterDetails(c)}
   </div>
   <label class="field" ${linked.length?'':'hidden'}>Save as<select id="character-destination">
    <option value="">New build</option>
    ${linked.map(b=>`<option ${updateId===b.id?'selected':''} value="${esc(b.id)}">Update ${esc(b.name)}</option>`).join('')}
   </select></label>
   <div id="character-impact"></div>
   <p class="hint review-notice">Save only keeps the snapshot on this PC. ${reviewNotice()}</p>
   <div class="actions wrap" id="character-actions"></div>`;
   destination();modal.scrollTop=0;
 }
 async function save(andReview){
   const id=$('#character-destination').value;
   const result=await characterAPI('import',{id:id||active,version:state.version,previewId:pending.previewId,
     mode:id?'refresh':'new',keepGoal:!!$('#keep-goal')?.checked});
   state=result.state;choose(result.id);modal.close();render(true);
   if(andReview)await reviewCharacter();
   else notify(id?'Snapshot updated.':'Character saved as a separate build.');
 }
 controls.addEventListener('click',e=>{
   const button=e.target.closest('button[data-act^="roster-"]');
   if(!button||controls.disabled)return;
   e.stopPropagation();
   const value=button.dataset.value;
   switch(button.dataset.act){
     case 'roster-source':
       if(source!==value){source=value;void run('Opening source…',()=>list())}
       break;
     case 'roster-back':void run('Opening character list…',()=>list());break;
     case 'roster-rescan':void run('Checking for updates…',()=>list(true));break;
     case 'roster-preview':void run('Reading character…',()=>preview({key:value}));break;
     case 'roster-file':$('#character-file').click();break;
     case 'roster-paste':void run('Reading export…',()=>preview({text:$('#character-code').value}));break;
     case 'roster-save':case 'roster-review':
       void run('Saving character…',()=>save(button.dataset.act==='roster-review'),true);break;
     case 'roster-open':void run('Opening Path of Building 2…',async()=>{
       await characterAPI('open');
       if(open()&&!$('#character-list .notice'))$('#character-list').insertAdjacentHTML('afterbegin','<p class="notice" role="status">After importing your character in PoB2, return here and click Rescan.</p>');
     });break;
   }
 });
 controls.addEventListener('change',e=>{
   const t=e.target;
   if(t.id==='character-destination')destination();
   if(t.id==='character-file'&&t.files?.length){
     const file=t.files[0];t.value='';
     void run('Reading file…',async()=>{
       if(file.size>4*1024*1024)throw new Error('Choose a Path of Building export up to 4 MiB.');
       const text=await file.text();
       if(open())await preview({text});
     });
   }
 });
 await run('Looking for characters…',async()=>{
   status=await characterAPI('status');
   if(!open())return;
   await list(!!target,target);
 });
}

function confirmAction(title,text,label,fn){
 dialog(title,`<p>${esc(text)}</p><div class="actions">${btn('close','Cancel','','plain')}<button type="button" id="confirm" class="solid">${esc(label)}</button></div>`);
 $('#confirm').onclick=async e=>{e.target.disabled=true;try{await fn();modal.close()}catch(err){e.target.disabled=false;notify(err.message)}};
}
async function ask(request,mode=web?'research':'codex',sids=selected,characterReview=false) {
 if(busy||(!request.trim()&&!['research','news'].includes(mode)))return;
 const ctrl=new AbortController(), researching=mode==='research'||mode==='news';
 const old=$('#request').value;
 busy=ctrl;waiting=request||'Find player builds';requestMode=mode;lastError='';lastMode=mode;lastPrompt=request;lastCharacterReview=characterReview;
 $('#request').value='';
 if(researching){
   if(overlay.matches)closePanes();
   section=mode;main();
   if(matchMedia('(min-width:791px)').matches)$('#main').scrollTop=0;
   else $('.tabs').scrollIntoView({block:'start'});
 }
 chat();
 let success=false;
 const started=Date.now();
 const elapsed=mode==='news'?setInterval(async()=>{
   const counter=$('#news-elapsed');
   if(!counter)return;
   const seconds=Math.floor((Date.now()-started)/1000)+'s';
   try{
     const {count,channels}=await api('news-progress',undefined,ctrl.signal);
     counter.textContent=[seconds,count+' searches',...channels].join(' · ');
   }catch{counter.textContent=seconds}
 },2000):null;
 try{
   if(mode==='news')await act('news',{mode:newsMode,confirmCloud:true},ctrl.signal);
   else if(researching)await act('research',{request,confirmCloud:true,sourceIds:sids,characterReview,keepDraft:keepDraft(),settings:exportSettings(active)},ctrl.signal);
   else await act('ask',{provider:mode,request,sourceIds:sids,characterReview,confirmCloud:mode==='codex',review:mode==='codex'&&review,confirmReview:mode==='codex'&&review},ctrl.signal);
   success=true;
   if(characterReview&&build().research?.planUpdate)notify(build().research.planUpdate.message);
 }catch(e){
   if(ctrl.signal.aborted)notify('Request stopped.');
   else lastError=mode==='news'?'This check couldn’t finish. '+(e.message||'Check the connection and try again.'):e.message||'The request failed. Try again.';
 }finally{
   clearInterval(elapsed);
   busy=null;waiting='';requestMode='';render();
   if(!success||old.trim()!==request.trim())$('#request').value=old;
   if(!researching&&matchMedia('(max-width:790px)').matches)$('#agent').scrollIntoView({block:'start'});
 }
}
function saveFile(filename,data,type) {
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=filename;
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
function download(json) {
 const b=build(),profile=Object.fromEntries(['name','game','patch',...Object.keys(fields)].map(k=>[k,b[k]]));
 const name=b.name.replace(/[^a-z0-9_-]+/gi,'-')||'Build';
 if(json)saveFile(name+'.json',JSON.stringify({format:'buildsmith-1',build:profile,sources:b.sources.map(({title,text,link})=>({title,text,link}))},null,2),'application/json');
 else saveFile(name+'.txt',[b.name,[b.game,b.patch].filter(Boolean).join(' · '),...Object.entries(fields).map(([k,v])=>v+'\n'+(b[k]||'—')),'Sources',...b.sources.map(s=>[s.title,s.link,s.summary].filter(Boolean).join('\n'))].join('\n\n'),'text/plain');
 modal.close();
}

async function action(a,v) {
 if(a==='stop'){busy?.abort();return}
 if(a==='close'){modal.close();return}
 if(busy&&!['tab','download-filter','retry-filter','toggle-agent','toggle-library','close-panes'].includes(a))throw new Error('Finish or stop the current request first.');
 if(libraryOpen&&a!=='close-panes')closePanes();
 const b=build();
 async function update(op,data,msg,reset=false){
   await act(op,data);modal.close();render(reset);if(msg)notify(msg);
 }
 switch(a){
  case 'toggle-agent':{
    assistantOpen=!assistantOpen;libraryOpen=false;
    if(!overlay.matches)preferAssistant=assistantOpen;
    syncPanes();
    if(assistantOpen)$('#request')?.focus({preventScroll:true});
    else closePanes(true);
    break;
  }
  case 'toggle-library':libraryOpen=true;assistantOpen=false;syncPanes();$('#side [data-act=close-panes]')?.focus();break;
  case 'close-panes':closePanes(true);break;
  case 'apply-picks':case 'undo-picks':{
    if(keepDraft())throw new Error('Save or discard your edits in Passive tree first.');
    const result=await act(a==='apply-picks'?'applyTreePicks':'undoTreePicks',{settings:exportSettings(b.id)});
    render();notify(result.planUpdate.message);break;
  }
  case 'explore-news':
    newsMode=Object.hasOwn(checks,v)?v:'overview';
    await ask(checks[newsMode].question,'news',[]);break;
  case 'experiment':
    if(keepDraft())throw new Error('Save or discard your edits in Passive tree first.');
    await act('experiment');section='news';render(true);notify('Experimental copy created. Your original build is unchanged.');break;
  case 'apply-idea':{
    if(keepDraft())throw new Error('Save or discard your edits in Passive tree first.');
    const index=Number(v);
    confirmAction('Apply to plan?',`Add compatible passives from “${b.news.ideas[index].title}” to your saved plan and regenerate the PoE2 planner and loot filter. Equipment, skills and imported passives stay unchanged.`,'Apply to plan',async()=>{
      const result=await act('applyIdea',{index,date:b.news.date,settings:exportSettings(b.id)});
      modal.close();render();$('#idea-receipt')?.focus();notify(result.planUpdate.message);
    });
    break;
  }
  case 'save-idea':await update('saveIdea',{index:Number(v),date:b.news.date},'Saved the idea and sources to Notes. Undo it in History.');break;
  case 'discuss-idea':{
    const idea=b.news.ideas[Number(v)];
    assistantOpen=true;main();chat();
    $('#request').value=('How would I test this on my build? '+idea.title+' — '+idea.change+' '+idea.sourceIds.map(i=>b.news.sources[i].link).join(' ')).slice(0,4000);
    $('#request').focus();break;
  }
  case 'codex-status':await showCodex();break;
  case 'updates':if(release?.status==='available')showUpdates();else await checkUpdate('check',true);break;
  case 'recheck-update':await checkUpdate('refresh',true);break;
  case 'download-update':await checkUpdate('download',true);break;
  case 'install-update':await checkUpdate('install',true);break;
  case 'cli-review':modal.close();await reviewCharacter();break;
  case 'planner':await exportPlanner();break;
  case 'import-plan':importPlanner();break;
  case 'characters':await openCharacters();break;
  case 'refresh-character':await openCharacters(b.character);break;
  case 'review-character':await reviewCharacter();break;
  case 'select':if(v!==active){choose(v);render(true)}break;
  case 'new':editor(true);break;
  case 'edit':editor(false,v);break;
  case 'tab':
    if(v==='filter'&&!canFilter(b))return;
    if(overlay.matches)closePanes();
    if(v===section)return;
    $('#toast').hidden=true;
    section=v;main(v==='filter');chat();
    $('.tabs .current')?.focus({preventScroll:true});
    if(matchMedia('(min-width:791px)').matches)$('#main').scrollTop=0;
    else $('.tabs')?.scrollIntoView({block:'start'});
    break;
  case 'research':await ask('','research');break;
  case 'proposeStarter':
    assistantOpen=true;await update('proposeStarter');
    if(matchMedia('(max-width:790px)').matches)$('#agent').scrollIntoView({block:'start'});
    $('#log').scrollTop=$('#log').scrollHeight;
    break;
  case 'retry':await ask(lastPrompt,'research',lastCharacterReview?[]:selected,lastCharacterReview);break;
  case 'retry-filter':await loadFilter();break;
  case 'download-filter':
    if(!filterPreview||section!=='filter'||!canFilter(b))throw new Error('Wait for the preview to finish.');
    saveFile(filterPreview.filename,filterPreview.content,'text/plain');
    break;
  case 'duplicate':await update('duplicate',{},'Copy created.',true);break;
  case 'options':dialog('Manage build',`<div class="choices">${btn('edit','Edit build','edit')+btn('duplicate','Duplicate build','copy')}${btn('export','Export build','export')}${btn('archive','Move to archive','archive')}</div>`);break;
  case 'archive':await update('archive',{},'Moved to archive.',true);break;
  case 'archive-list':dialog('Archived builds',`<div class="choices">${state.builds.filter(i=>i.archived).map(i=>btn('unarchive','Restore '+i.name,'hist','',i.id)).join('')||'<p class="hint">No archived builds.</p>'}</div>`);break;
  case 'unarchive':await update('archive',{id:v},'Build restored.',true);break;
  case 'restore':confirmAction('Restore this version?','The current version will remain available in History. Your sources and messages will stay in place.','Restore',()=>update('restore',{revision:v},'Version restored.'));break;
  case 'add-source':pendingSource=null;addSource();break;
  case 'load-source':$('#raw-file').click();break;
  case 'example':{
    const e=$('#source').elements;e.title.value='Practice setup · example';e.link.value='';
    e.text.value='Level: '+(Math.min(9999,(Number(b.level)||1)+1))+'\nNotes: Record one boss attempt before changing gear. Repeat it with the new setup.';
    pendingSource=null;await inspect($('#source'));break;
  }
  case 'remove-source':confirmAction('Remove this source?','This removes the original text from the source list. Previous edits and conversation excerpts will remain.','Remove',()=>update('removeSource',{sourceId:v},'Source removed.'));break;
  case 'copy-text':await navigator.clipboard.writeText(b.sources.find(s=>s.id===v).text);notify('Copied original source.');break;
  case 'use':selected=[v];assistantOpen=true;main();chat();$('#request').focus();break;
  case 'compare':case 'copy':case 'tip':
    assistantOpen=true;syncPanes();selected=[v];await ask(({tip:'Save this trick',copy:'Copy',compare:'Compare'})[a],'commands',[v]);break;
  case 'attach':if(!b.sources.length)return action('add-source');
    dialog('Attach sources',`<p class="hint">Select up to five sources to include in your next request.</p><div class="choices">${b.sources.map(s=>`<label class="flex"><input type="checkbox" data-source="${s.id}" ${selected.includes(s.id)?'checked':''}>${esc(s.title)}</label>`).join('')}</div><div class="actions">${btn('add-source','New source','plus','plain')}${btn('close','Done','check','solid')}</div>`);break;
  case 'detach':selected=[];main();chat();break;
  case 'dismiss':await update('dismiss',{messageId:v});break;
  case 'apply':await update('apply',{messageId:v,fields:[...document.querySelectorAll('#p-'+v+' input:checked')].map(e=>e.value)},'Changes applied. See History to undo.');break;
  case 'chat-settings':dialog('Chat settings',`<p>Web search lets Codex look up player builds. Turn it off to ask only about your saved build and attached sources. Both modes use your Codex account.</p><p class="hint">Keep private information out of your build, chat and sources.</p><div class="choices">${btn('clear','Clear this chat','trash')}${btn('help','How to use','help')}</div>`);break;
  case 'clear':confirmAction('Clear this conversation?','This removes messages and unapplied suggestions for this build. Saved edits remain in History.','Clear chat',()=>update('clearChat',{},'Conversation cleared.'));break;
  case 'suggest':await ask(v);break;
  case 'export':dialog('Export build',`<p class="hint">JSON includes current fields and original sources for reimport. The text summary is easy to read and share. Neither includes chat or version history.</p><div class="choices">${btn('json','Buildsmith backup (.json)','export')}${btn('txt','Readable summary (.txt)','file')}</div>`);break;
  case 'json':case 'txt':download(a==='json');break;
  case 'import':$('#import').click();break;
  case 'help':dialog('How to use Buildsmith',`<h3>1. Start with your character</h3>
 <p>Import a character in Path of Building 2. Buildsmith checks PoB2’s last character response and linked XML saves every few seconds. For the first import of a saved build, choose My characters. If you edit the setup, use Refresh to compare it before syncing. Reviews use the imported setup and your goal. Duplicate a build to experiment separately.</p>
 <h3>2. Review &amp; update plan</h3><p>Codex checks current player builds, ranks upgrades and adds compatible adjacent passives to your saved plan. Review the changes or undo them in Research. Find player builds runs a separate advice-only search.</p>
 <h3>3. Compare and adapt</h3><p>Use Save tip to notes to review a player’s advice before adding it. Sources also accepts Path of Building 2 exports and labeled text. Select a source to compare or copy specific fields. History lets you undo a change.</p>
 <h3>4. Ask Codex</h3><p>Web in chat starts enabled. Turn it off to focus on your own setup and selected sources. Both modes send your build, recent messages and selected source details to OpenAI using your Codex account. Keep private information out of these fields.</p>
 <h3>5. Save game files</h3><p>Save plan writes both the planner and loot filter. Save .build to PoE2 writes the selected allocation. Opening Loot filter or changing either selector writes that filter. Choose each saved version inside PoE2.</p>
 <h3>6. Explore game news</h3><p>Choose Check my build for patch impact or Find a technique for new player strategies. Expand the evidence to check sources, use Ask for follow-ups or create an experimental copy. Apply to plan adds compatible passives and updates both game files. Undo Codex changes restores the previous plan.</p>
 <p class="hint">Buildsmith stores planning notes. It cannot control games, simulate damage or validate in-game requirements.</p>
 <p class="hint">This product isn't affiliated with or endorsed by Grinding Gear Games in any way.</p>`);break;
 }
}
document.addEventListener('click',e=>{
 const t=e.target.closest('button[data-act]');
 if(t)action(t.dataset.act,t.dataset.value).catch(err=>notify(err.message));
});
document.addEventListener('input',e=>{
 if(e.target.form?.id==='source' && ['text','link','title'].includes(e.target.name)){
  pendingSource=null;$('#preview').innerHTML='';$('#inspect').textContent='Preview source';
 }

});
document.addEventListener('change',async e=>{
 try{
  const t=e.target;
  if(t.id==='review'){review=t.checked;return}
  if(t.id==='web'){web=t.checked;chat(false);$('#web').focus();return}
  if(t.dataset.setting){
    const options={focus:$('#filter-focus').value,stage:$('#filter-stage').value};
    filterSettings.set(active,options);
    await loadFilter();return;
  }
  if(t.dataset.source){
    if(busy){t.checked=!t.checked;throw new Error('Finish this request before changing attached sources.')}
    if(t.checked && selected.length>=5){t.checked=false;throw new Error('Choose up to five sources.')}
    selected=t.checked?[...new Set([...selected,t.dataset.source])]:selected.filter(s=>s!==t.dataset.source);
    chat();if(modal.open)main();
  }
  if(!['import','raw-file'].includes(t.id)||!t.files?.length)return;
  const f=t.files[0];t.value='';
  if(f.size>(t.id==='import'?34*1024*1024:2400000))throw new Error('File too large.');
  const text=await f.text();
  if(t.id==='import'){
    let file;try{file=JSON.parse(text)}catch{throw new Error('Choose a valid Buildsmith JSON backup.')}
    await act('import',{file});render(true);notify('Imported as a new build.');
  }else{
    if(text.length>600000)throw new Error('The source exceeds 600,000 characters.');
    const elements=$('#source').elements;elements.text.value=text;
    if(!elements.title.value)elements.title.value=f.name.slice(0,120);
    pendingSource=null;$('#preview').innerHTML='';$('#inspect').textContent='Preview source';await inspect($('#source'));
  }
 }catch(err){notify(err.message)}
});
document.addEventListener('submit',async e=>{
 e.preventDefault();const f=e.target;
 try{
  if(f.id==='ask'){const q=$('#request').value.trim();if(q)await ask(q);else $('#request').focus();return}
  if(f.id==='editor'){
    const data=Object.fromEntries(new FormData(f));
    const create=f.dataset.new==='true';await act(create?'new':'edit',{build:data});modal.close();render(create);notify('Build saved.');
  }
  if(f.id==='source'){
    if(!pendingSource)return await inspect(f);
    const asNew=!!$('#fork')?.checked;
    await act('source',{source:pendingSource,asNew});pendingSource=null;modal.close();
    selected=[build().sources[0].id];section=asNew?'overview':'sources';render(asNew);
    notify(asNew?'Created a separate build.':'Source saved and attached to chat.');
  }
 }catch(err){notify(err.message)}
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!modal.open&&$('.drawer-open')){e.preventDefault();closePanes(true);return}
 if(e.target.id==='request'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#ask').requestSubmit()}
});
let syncing=false,syncLabel='Checking PoB2…';
async function syncPoB(first=false){
 if(syncing||busy||modal.open||!state||section==='tree'||keepDraft())return;
 syncing=true;
 try{
   const version=state.version;
   const result=await characterAPI('sync',{version});
   syncLabel=result.conflicts?'PoB2 · Review changes':result.skipped?'PoB2 · Check linked saves':'PoB2 sync on';
   if(result.updated && result.state.version>state.version){
     state=result.state;
     if(first||!build())choose(result.id);
     if(!first){
       render(false);
       notify('Synced '+result.updated+' '+(result.updated===1?'build':'builds')+' from PoB2. Previous changes are in History.');
     }
   }
 }catch(e){
   syncLabel='PoB2 sync paused';
   if(first||/changed|reload/i.test(e.message))notify(e.message);
 }finally{
   if($('#sync-status'))$('#sync-status').textContent=syncLabel;
   syncing=false;
 }
}
(async()=>{
 try {
   state=await api('state');
   await syncPoB(true);
   if(!build())choose(state.builds.filter(b=>!b.archived).sort((a,b)=>b.updated.localeCompare(a.updated))[0]?.id);
   render(true);
   void checkUpdate();
   setInterval(()=>{if(!modal.open&&!updateTask&&!release?.ready)void checkUpdate()},6*60*60*1000);
   setInterval(()=>syncPoB(),4000);
   window.addEventListener('focus',()=>syncPoB());
 }catch(e){notify(e.message)}
})();

