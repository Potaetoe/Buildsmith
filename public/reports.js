import {esc,fields,icon,btn,date,canFilter,heading,reviewButton,fileStatus,sourceLink} from './views.js';

const reportByline=r=>({campaign:'Included campaign research · matched to your snapshot',live:'Live Codex search',starter:'Included research',session:'Codex workspace research'}[r.origin]||'Saved research');
export const staleReport=b=>b.research?.profile && Object.entries(b.research.profile).some(([k,v])=>b[k]!==v);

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
 <p>${esc(idea.change)}</p>${line('Why it matters',idea.relevance)}
 ${line('Gain',idea.gain)}${line('Tradeoff',idea.tradeoff)}
 <details><summary>Compare with my build</summary><div class="idea-compare"><div>
 <h3>${b.character?'Imported character':'Current build'}</h3>
 <p>${esc([current.className,current.level&&'Level '+current.level,current.patch].filter(Boolean).join(' · '))}</p>
 ${line('Goal',b.goal)}
 ${line('Planned additions',planned.map(id=>'#'+id).join(', '))}
 ${['skills','gear','passives'].filter(k=>current[k]).map(k=>`<details><summary>${fields[k]}</summary><p class="preserve">${esc(current[k])}</p></details>`).join('')}
 </div><div><h3>Proposed change</h3><p>${esc(idea.change)}</p>${line('Difference',idea.difference)}${line('PoE2 rule',idea.rule)}${line('How it works',idea.mechanism)}${line('Requirements',idea.requirements)}
 ${line('Test',idea.test)}${line('Measure',idea.measure)}</div></div></details>
 <details><summary>Supporting sources (${idea.sourceIds.length})</summary>${idea.sourceIds.map(i=>newsSource(b.news.sources[i])).join('')}</details>
 ${line('Suggested passives',ids.map((id,i)=>[idea.treePicks?.[i]?.name,'#'+id].filter(Boolean).join(' ')).join(', '))}
 <div class="flex wrap">${canApply?btn('apply-idea','Apply to plan','check','solid',key):''}${btn('save-idea','Save idea to notes','book','',key)}</div></article>`;
}

function newsReceipt(b,files){
 const change=b.ideaReview?.planUpdate?.canUndo?b.ideaReview.planUpdate:b.news.planUpdate;
 if(!change||change.superseded)return '';
 return `<section class="plan-summary" id="idea-receipt" tabindex="-1"><h3>Passive plan</h3>
 <p role="status">${esc(change.message)}</p>
 ${change.canUndo?`<ul class="lines">${change.added.map((id,i)=>`<li>Added ${esc(change.names?.[i])} #${esc(id)}</li>`).join('')}</ul>`:''}
 <div class="flex wrap">${btn('tab','Passive tree','tree','','tree')}${change.canUndo?btn('undo-picks','Undo plan changes','hist'):''}</div>
 ${fileStatus(files)}</section>`;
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

export const checks={
 impact:{label:'Check my build',icon:'shield',description:'Check patches and corrections against your skills, gear and passives.',progress:'Comparing patch notes and corrections with your build and saved plan…'},
 techniques:{label:'Find a technique',icon:'people',description:'Find a player strategy you’re missing and check the requirements.',progress:'Checking Reddit, forums and guides for techniques that fit your build…'},
 overview:{progress:'Checking league changes, player discoveries and guides…'}
};
export function guidedChecks(b,busy=false){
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

export function newsView(b,{busy,requestMode,newsMode='overview',lastMode,lastError,files}={}){
 const r=b.news;
 const running=busy&&requestMode==='news';
 const action=running?btn('stop','Stop search','stop'):btn('explore-news','Explore game news','news','','overview');
 const head=heading('Build ideas',action)+(r&&!running?`<div class="flex wrap">${['impact','techniques'].map(m=>btn('explore-news',checks[m].label,checks[m].icon,'',m)).join('')}</div>`:guidedChecks(b,busy));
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
 ${newsReceipt(b,files)}${r.ideas.map((idea,i)=>newsIdea(b,idea,i,stale)).join('')}
 <details class="ref"><summary>All news sources (${r.sources.length})</summary>${r.sources.map(newsSource).join('')}</details>`;
}

export function researchView(b,{busy,requestMode,lastMode,lastError,lastCharacterReview,plan=''}={}){
 const r=b.research;
 const list=(r?.sourceIds||[]).map(id=>b.sources.find(s=>s.id===id)).filter(Boolean);
 const running=busy&&requestMode==='research';
 const start=running?btn('stop','Stop search','stop','outline'):btn('research','Find player builds','search',b.character?'':'solid')+(b.character?reviewButton():'');
 const header=`${heading('Player builds',start,b.character?'Find player builds for advice only. Review & update plan also saves valid passive picks and writes both PoE2 files.':'Codex searches the web using your build and goal. Each search uses your Codex account.')}
 ${plan}
 ${running?`<div class="notice progress" role="status"><span class="spinner"></span>Searching for player builds and checking their advice…</div>`:''}
 ${lastError && lastMode==='research'?`<div class="notice failure" role="alert">${esc(lastError)}${r?' Your previous results are still here.':''} ${btn('retry',lastCharacterReview?'Retry review & update plan':'Retry search','refresh')}</div>`:''}`;
 if(!r)return header+`<div class="empty">${icon('search',29)}<h3>Find ideas for ${esc(b.name)}</h3><p>Start a search to compare players’ setups. You’ll see what to try now, what to save for later and who suggested it.</p></div>`;
 const missing=r.sourceIds.length-list.length;
 const details=`<section class="ref report">
 <div class="flex wrap report-meta">${icon('spark',16)}<strong>${esc(reportByline(r))}</strong><span>${esc(date(r.date))}</span>${r.searches>0&&r.origin==='live'?`<span>${r.searches} ${r.searches===1?'search':'searches'}</span>`:''}</div>
 ${staleReport(b)?`<p class="stale">You’ve changed this build since the last search. Run it again for an updated plan.</p>`:''}
 <p class="preserve">${esc(r.answer)}</p>
 ${reviewFields(b,r)}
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
     <div class="flex wrap">${btn('tip','Save tip to notes','book','',s.id)}</div>
   </article>`;
 }
 const groups=[['now','Try now'],['later','Save for later'],['reference','Mechanics & references']];
 return header+details+groups.map(([stage,title])=>{
   const group=list.filter(s=>(['now','later'].includes(s.research?.stage)?s.research.stage:'reference')===stage);
   return group.length?`<section class="tip-group ${stage}"><h3>${esc(title)}</h3>${group.map(card).join('')}</section>`:'';
 }).join('');
}

export function reviewFields(b,r){
 if(staleReport(b))return '';
 const m=b.messages?.findLast(m=>m.status==='pending'&&(r.origin==='starter'?m.starter:m.research)&&m.content===r.answer);
 return m?'<details><summary>Review suggested changes</summary>'+proposal(m,b)+'</details>':'';
}

export function proposal(m,b) {
 if(m.status!=='pending')return '';
 return `<div class="proposal" id="p-${m.id}">${Object.entries(m.changes).map(([k,v])=>`<label class="change"><span><input type="checkbox" checked value="${k}">${fields[k]}</span><del>${esc(b[k]||'Empty')}</del><ins>${esc(v||'Clear this field')}</ins></label>`).join('')}
 <div class="flex">${btn('apply','Apply selected','check','solid',m.id)}${btn('dismiss','Dismiss','','plain',m.id)}</div></div>`;
}
