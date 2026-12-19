import {comparisonResult} from './compare.js';
import {esc,fields,icon,btn,date,canFilter,heading,reviewButton,fileStatus,sourceLink} from './views.js';

function evidence(sources){
 const live=sources.filter(s=>s?.evidence==='observed'&&!s.cached&&!s.supersededBy);
 if(live.some(s=>s.status==='live'&&s.summary))return 'Dated GGG release linked';
 if(live.some(s=>s.status==='discovery'||s.status==='demonstration'))return 'Community evidence · check in game';
 return live.length?'Unconfirmed interpretation':'No live link verified';
}

function rankedTest(test,answer,delta,index,allowGear){
 const top=test.rank===1;
 const badge=test.future?'For later':top?'1 · Try first':test.rank?'#'+test.rank:'Unranked';
 const advice=test.advice&&!answer.includes(test.advice)?'<p>'+esc(test.advice)+'</p>':'';
 const source=test.link?sourceLink(test):'';
 const caution=test.tradeoff?'<p class="hint">'+esc(test.tradeoff)+'</p>':'';
 const details='<details><summary>See PoB2 numbers</summary>'+
   (top?'':advice+caution+source)+'<div class="pob-table">'+comparisonResult({...test,warnings:[]})+'</div></details>';
 return '<div class="pob-option'+(top?' pob-first':'')+'">'+
   '<div class="pob-title"><span>'+esc(badge)+'</span><strong>'+esc(test.label)+'</strong></div>'+
   '<p class="pob-delta">'+esc([test.reason?.replace(/\.$/,''),delta].filter(Boolean).join(' · ')||'No visible change in these stats.')+'</p>'+
   '<small>'+esc(test.target?'One modifier only':test.active?'Mana cost only':test.future?'Partial test':test.warnings.length?'Check requirements':'PoB2 measured')+
     ' · '+(test.link?(test.observed?'Source link matched':'Check source'):test.label.includes('passive')?'Local tree comparison':'Source unverified')+'</small>'+
   (top?advice+caution+source:'')+
   (allowGear&&test.target?'<div>'+btn('target-item','Test a replacement','shield','',String(index))+'</div>':'')+
   test.warnings.map(w=>'<p class="stale">'+esc(w)+'</p>').join('')+details+'</div>';
}

export function measurement(pob,answer='',allowGear=false){
 if(!pob)return '';
 const number=n=>Number(n.toFixed(2));
 const stats=pob.stats;
 const baseline=stats?[pob.skill,Number.isFinite(stats['Skill DPS'])&&number(stats['Skill DPS'])+' DPS',stats.Life+' life'].filter(Boolean).join(' · '):'';
 const tests=pob.tests.map((test,index)=>{
   const changed=Object.keys(test.before).filter(k=>Number.isFinite(test.after[k])&&number(test.before[k])!==number(test.after[k]));
   const text=changed.filter(k=>k!=='Average hit'||!changed.includes('Skill DPS')).slice(0,4).map(k=>(k==='Skill DPS'&&test.skill?test.skill+' DPS':k)+' '+number(test.before[k])+' → '+number(test.after[k])).join(' · ');
   if(pob.ranking||test.rank||test.reason)return rankedTest(test,answer,text,index,allowGear);
   return '<p><strong>'+esc(test.label)+'</strong><br>'+esc(text||'No visible change in these stats.')+'</p>'+
     test.warnings.map(w=>'<p class="stale">'+esc(w)+'</p>').join('')+
     '<details><summary>See PoB2 numbers</summary><div class="pob-table">'+comparisonResult({...test,warnings:[]})+'</div></details>';
 });
 return '<div class="pob-check"><strong>'+esc(tests.length?'PoB2 · Tested on a copy':stats?'PoB2 · Current build only':'Not tested in PoB2')+'</strong>'+
   (baseline?'<p class="hint">'+(tests.length?'Main skill · ':'')+esc(baseline)+'</p>':'')+tests.join('')+
   (pob.unmeasured||[]).map(t=>'<p>Needs an in-game test · '+esc(t.advice)+'</p><small>'+esc(t.tradeoff)+' · '+(t.observed?'Source link matched':'Check source')+'</small>'+sourceLink(t)).join('')+
   (pob.ranking&&tests.length?'<details><summary>How these are ranked</summary><p>'+esc(pob.ranking)+'</p></details>':'')+
   (pob.note?'<p>'+esc(pob.note)+'</p>':'')+
   (tests.length?'<small>Each test is separate. Check timing and requirements in game.</small>':'')+'</div>';
}

const reportByline=r=>({campaign:'Included campaign research · matched to your snapshot',live:'Live Codex search',starter:'Included research',session:'Codex workspace research'}[r.origin]||'Saved research');
export const staleReport=b=>Boolean(b.research?.snapshot&&b.research.snapshot!==b.character?.date)||b.research?.profile && Object.entries(b.research.profile).some(([k,v])=>b[k]!==v);

import {experimentButton} from './coach.js';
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
 const technique=b.news.mode==='techniques'&&idea.origin==='player';
 const measured=b.news.pob?.tests?.find(t=>t.ideaTitle===idea.title);
 const status=measured?(measured.future||measured.active?'Partial PoB2 test':'PoB2 measured skill stats'):'Needs an in-game test';
 const tracked=b.futureTechniques?.some(item=>item.title===idea.title&&item.change===idea.change);
 const defer=technique&&!stale&&!tracked&&(idea.addition||idea.applicability==='later')&&
   idea.sourceIds.some(i=>b.news.sources[i]?.evidence==='observed'&&['discovery','demonstration'].includes(b.news.sources[i].status));
 const planned=b.treePlan?.ids?.filter(id=>!b.treePlan.base?.includes(id))||[];
 return `<article class="ref idea" tabindex="-1">
 <div class="block-head">${icon(idea.kind==='replay'?'refresh':'bolt')}<h3>${esc(idea.title)}</h3></div>
 <small>${esc(evidence(idea.sourceIds.map(i=>b.news.sources[i])))} · ${esc(status)}</small>
 ${technique?'<p>'+esc(idea.change)+'</p>'+line('Difference',idea.difference)+line('When',idea.timing)+line('Tradeoff',idea.tradeoff)+line('Before trying',idea.requirements)+line('Test',idea.test):''}
 <details><summary>Compare with my build</summary><div class="report-meta">${esc(meta.filter(Boolean).join(' · '))}</div>
 ${line('Why it matters',idea.relevance)}
 ${line('Gain',idea.gain)}${technique?'':line('Tradeoff',idea.tradeoff)}
 <div class="idea-compare"><div>
 <h3>${b.character?'Imported character':'Current build'}</h3>
 <p>${esc([current.className,current.level&&'Level '+current.level,current.patch].filter(Boolean).join(' · '))}</p>
 ${line('Goal',b.goal)}${line('Saved rotation',b.rotation)}
 ${planned.length?line('Planned additions',planned.length+' passive points'):''}
 ${['skills','gear','passives'].filter(k=>current[k]).map(k=>`<details><summary>${fields[k]}</summary><p class="preserve">${esc(current[k])}</p></details>`).join('')}
 </div><div><h3>Proposed change</h3><p>${esc(idea.change)}</p>${technique?'':line('Difference',idea.difference)}${line('PoE2 rule',idea.rule)}${line('How it works',idea.mechanism)}${technique?'':line('Requirements',idea.requirements)}
 ${technique?'':line('Test',idea.test)}${line('Measure',idea.measure)}</div></div></details>
 <details><summary>Supporting sources (${idea.sourceIds.length})</summary>${idea.sourceIds.map(i=>newsSource(b.news.sources[i])).join('')}</details>
 ${line('Suggested passives',ids.map((id,i)=>idea.treePicks?.[i]?.name||'Passive').join(', '))}${ids.length?`<details><summary>Passive IDs</summary>${esc(ids.join(', '))}</details>`:''}
 <div class="flex wrap">${canApply?btn('apply-idea','Apply to plan','check','solid',key):''}${technique&&!stale?experimentButton(index):''}${defer?btn('defer-idea','Save for later','book','',key):''}${btn('save-idea','Save idea to notes','book','',key)}</div></article>`;
}

function newsReceipt(b,files){
 const change=b.ideaReview?.planUpdate?.canUndo?b.ideaReview.planUpdate:b.news.planUpdate;
 if(!change||change.superseded)return '';
 return `<section class="plan-summary" id="idea-receipt" tabindex="-1"><h3>Passive plan</h3>
 <p role="status">${esc(change.message)}</p>
 ${change.canUndo?`<ul class="lines">${change.added.map((id,i)=>`<li>Added ${esc(change.names?.[i]||'passive')}</li>`).join('')}</ul>`:''}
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
 impact:{label:'What changed?',icon:'shield',description:'Check patch effects on your setup.',progress:'Checking patch effects on your build…'},
 techniques:{label:'What am I missing?',icon:'people',description:'Find new techniques and skip repeats.',progress:'Checking Reddit, forums and guides for techniques that fit your build…'},
 overview:{progress:'Checking league changes, player discoveries and guides…'}
};
export function guidedChecks(b,busy=false,p={}){
 if(busy||!canFilter(b))return '';
 if(p.cloud===false)return '<p class="hint">Live checks are off. Local tools still work. '+btn('settings','Settings','grid','plain')+'</p>';
 const ready=b.futureTechniques?.find(item=>item.missing?.length===0);
 return `<section class="guided" aria-label="Compare my build">
 <div class="guided-actions">${['impact','techniques'].map(mode=>{
   const c=checks[mode];
   return `<div>${btn('explore-news',c.label,c.icon,'full',mode)}<p class="hint">${mode==='techniques'&&ready?'Ready to recheck · '+esc(ready.title):c.description}</p><small>Up to ${mode==='impact'?6:12} searches</small></div>`;
 }).join('')}${b.character?`<div>${reviewButton('solid full')}<p class="hint">${p.autoApply?'Apply compatible passives.':'Preview ranked upgrades.'} ${p.autoExport?'Saving also writes the planner and loot filter.':''}</p><small>Up to 10 searches</small></div>`:`<div>${btn('research','Find player builds','search','solid full')}<p class="hint">Get advice for your goal.</p></div>`}</div>
 <p class="hint">One Codex request per check · PoB2 tests are free on this PC.</p>
 <details><summary>What gets shared?</summary><p class="hint">These checks use your Codex allowance and send your setup, PoB2 stats, rotation, goal and relevant discoveries to Codex. ${p.shareTrials?'Linked test outcomes are included.':''} Recent source notes help focus new checks for 24 hours. ${p.autoExport?'Saving writes the planner and loot filter.':'Save the planner and loot filter separately.'}</p></details>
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

function newsAnswer(r,interactive=false){
 const verdict={affected:'A change affects your build',reported:'Players report a possible change','no-confirmed-impact':'No impact confirmed',uncertain:'The evidence is incomplete',
   future:'Something to try later','techniques-found':r.ideas?.length>1?'Techniques to compare':'A technique to try','no-match':'No matching technique found'}[r.verdict];
 const cited=(r.answerIds||[]).map(i=>r.sources[i]).filter(Boolean);
 return `<div role="status"><h3>${esc(r.reason==='tracked'?'Already saved for later':r.reason==='rotation'&&r.matched?'Already in your rotation':r.reason==='discovered'?'Already discovered':r.reason==='setup'?'Already in your setup':verdict||'Research briefing')}</h3></div>
 <small>${esc(evidence(cited))}</small>
 ${r.verdict==='reported'?'<p class="stale">This comes from community reports. Confirm it in official notes or test it before changing your build.</p>':''}
 <p class="preserve">${esc(r.answer)}</p>
 ${r.mode==='techniques'&&r.pob?.tests?.length&&!r.pob.tests.some(t=>t.rank)?'<small>PoB2 couldn’t rank this result. Check the trade-offs in game.</small>':''}
 ${interactive&&r.mode==='techniques'&&r.ideas?.length>1?'<div class="idea-jumps">'+r.ideas.map((idea,i)=>btn('view-idea',idea.title,'arrow','plain',String(i))).join('')+'</div>':''}
 ${measurement(r.pob,r.answer)}
 ${cited.length?`<details><summary>Evidence for this answer (${cited.length})</summary>${cited.map(newsSource).join('')}</details>`:''}`;
}

function usage(r){
 const u=r.usage;
 return '<span>'+esc(r.searches)+(u?' of '+esc(u.limit):'')+' searches</span>'+
   (u?.provided?'<span>'+esc(u.provided)+(u.provided===1?' saved source note shared':' saved source notes shared')+'</span>':'');
}

function newsView(b,{busy,requestMode,newsMode='overview',lastMode,lastError,files}={}){
 const r=b.news;
 const running=busy&&requestMode==='news';
 const status=running?`<div class="notice progress"><span class="spinner"></span><span role="status">${checks[newsMode].progress}</span><span role="timer" id="news-elapsed"></span></div>`:
   lastError&&lastMode==='news'?`<div class="notice failure" role="alert">${esc(lastError)}${r?' Your previous report is still here.':''}</div>`:'';
 if(!r)return status;
 const stale=r.snapshot!==b.character?.date||r.planDate!==b.treePlan?.date||Object.entries(r.profile||{}).some(([k,v])=>!['name','notes'].includes(k)&&b[k]!==v);
 const known=value=>value&&value!=='unknown';
 const league=[known(r.league)&&r.league,known(r.leagueStart)&&'Started '+r.leagueStart,known(r.currentPatch)&&'Patch '+r.currentPatch].filter(Boolean).join(' · ');
 return status+`<section class="ref report"><div class="flex wrap report-meta">${icon('news')}<strong>${esc(checks[r.mode]?.label||'Game news')}</strong><span>${esc(date(r.date))}</span>${usage(r)}</div>
 <p class="hint">${running||lastError&&lastMode==='news'?'Previous result ':''}${esc(league)}</p>
 ${stale?'<p class="stale">Your build or plan has changed. Refresh the news before applying more ideas.</p>':''}
 ${newsAnswer(r,true)}
 ${!stale&&r.pob?.costs?'<details data-rotation="news"></details>':''}
 ${earlierImpact(b,r)}
 <details><summary>Evidence and checks</summary>
 ${r.mode==='impact'?importComparison(b):''}
 ${!stale?Object.values(r.summaries||{}).map(s=>`<details><summary>${esc(checks[s.mode].label)} · ${esc(date(s.date))}</summary>${newsAnswer(s)}</details>`).join(''):''}
 ${r.mode==='techniques'?'':patchCoverage(r.audit)}
 ${r.coverage?`<details><summary>Research coverage and gaps</summary><p class="hint">${esc(r.coverage)}</p></details>`:''}
 ${r.checks?.length?`<details><summary>What to verify (${r.checks.length})</summary><ul class="lines">${r.checks.map(c=>`<li>${esc(c)}</li>`).join('')}</ul></details>`:''}
 ${r.ideas.length?btn('experiment','Create experimental copy','copy'):''}</details></section>
 ${newsReceipt(b,files)}${r.ideas.map((idea,i)=>i?`<details class="ref"><summary>${esc(idea.title)}</summary>${newsIdea(b,idea,i,stale)}</details>`:newsIdea(b,idea,i,stale)).join('')}
 <details class="ref"><summary>All news sources (${r.sources.length})</summary>${r.sources.map(newsSource).join('')}</details>`;
}

function researchView(b,{busy,requestMode,lastMode,lastError,lastCharacterReview,plan=''}={}){
 const r=b.research;
 const list=(r?.sourceIds||[]).map(id=>b.sources.find(s=>s.id===id)).filter(Boolean);
 const running=busy&&requestMode==='research';
 const header=` ${running?`<div class="notice progress" role="status"><span class="spinner"></span>Comparing upgrades with your build… <span role="timer" id="news-elapsed"></span></div>`:''}
 ${lastError && lastMode==='research'?`<div class="notice failure" role="alert">${esc(lastError)}${r?' Your previous results are still here.':''} ${btn('retry',lastCharacterReview?'Retry review':'Retry search','refresh')}</div>`:''}`;
 if(!r)return header;
 const missing=r.sourceIds.length-list.length;
 const details=`<section class="ref report">
 <div class="flex wrap report-meta">${icon('spark',16)}<strong>${esc(r.snapshot&&r.origin==='live'?'Improve my build':reportByline(r))}</strong><span>${esc(date(r.date))}</span>${r.searches>0&&r.origin==='live'?usage(r):''}</div>
 ${staleReport(b)?`<p class="stale">You’ve changed this build since the last search. Run it again for an updated plan.</p>`:''}
 ${reviewSummary(r.answer)}
 ${measurement(r.pob,r.answer,!staleReport(b))}
 ${!staleReport(b)&&r.pob?.costs?'<details data-rotation="review"></details>':''}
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
 return header+details+plan+`<details class="ref"><summary>Player advice and sources (${list.length})</summary>${groups.map(([stage,title])=>{
   const group=list.filter(s=>(['now','later'].includes(s.research?.stage)?s.research.stage:'reference')===stage);
   return group.length?`<section class="tip-group ${stage}"><h3>${esc(title)}</h3>${group.map(card).join('')}</section>`:'';
 }).join('')}</details>`;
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

function reviewSummary(answer){
 const full=String(answer||'').trim();
 const first=full.split(/\n/)[0];
 const lead=first.length>360?first.slice(0,350).replace(/\s+\S*$/,'')+'…':first;
 return '<p class="preserve">'+esc(lead)+'</p>'+(lead===full?'':'<details><summary>Full review</summary><p class="preserve">'+esc(full)+'</p></details>');
}

function earlierImpact(b,r){
 if(r.mode!=='impact'||!['uncertain','no-confirmed-impact'].includes(r.verdict))return '';
 const prior=b.discoveries?.find(d=>d.mode==='impact'&&d.verdict==='affected'&&d.date!==r.date&&!d.superseded);
 return prior?'<p class="stale">An earlier check found an impact. See Previous discoveries for the '+esc(date(prior.date))+' finding before changing your setup.</p>':'';
}

function previousDiscoveries(b,displayed){
 const items=(b.discoveries||[]).filter(d=>d.date!==displayed);
 if(!items.length)return '';
 const labels={impact:'Patch',techniques:'Technique',review:'Review',research:'Player builds',overview:'Game news'};
 const rows=items.map(d=>{
   const status=d.superseded?'Superseded':d.current?'Saved finding':'Earlier setup · verify before using';
   const ideas=(d.ideas||[]).map(i=>'<p><b>'+esc(i.title)+'</b> · '+esc(i.change)+'</p>'+(i.rule?'<p>'+esc(i.rule)+'</p>':'')).join('');
   const links=(d.sources||[]).map(s=>'<div class="news-source"><span>'+esc(s.title)+'</span>'+sourceLink(s)+'</div>').join('');
   return '<details><summary>'+esc([labels[d.mode],date(d.date),d.patch,status].filter(Boolean).join(' · '))+'</summary><p class="preserve">'+esc(d.answer)+'</p>'+ideas+links+'</details>';
 });
 return '<details class="ref"><summary>Previous discoveries ('+items.length+')</summary>'+rows.join('')+'</details>';
}

function futureTechniques(b){
 const items=b.futureTechniques||[];
 if(!items.length)return '';
 const rows=items.toSorted((a,b)=>a.missing.length-b.missing.length).map(item=>{
   const missing=item.missing||[];
   const status=missing.length?'Waiting for '+esc(missing.join(', ')):'Ready to recheck';
   const sources=item.sources.map(s=>'<div class="news-source"><span>'+esc(s.title)+'</span>'+sourceLink(s)+'</div>').join('');
   return '<details><summary>'+esc(item.title)+' · '+status+'</summary><p>'+esc(item.change)+'</p>'+
     '<p>'+esc(item.requirements)+'</p><p class="hint">'+esc([item.patch,date(item.date)].filter(Boolean).join(' · '))+'</p>'+
     sources+btn('forget-future','Stop tracking','close','',item.date)+'</details>';
 }).join('');
 return '<section class="ref"><h3>Saved for later</h3>'+rows+
   '<p class="hint">What am I missing? rechecks eligible techniques against live sources. Your plan stays unchanged.</p></section>';
}

function savedReport(r,mode){
 const sources=r.references||r.sources||[];
 return '<section class="ref report"><h3>'+esc(checks[mode]?.label||'Improve my build')+' · '+esc(date(r.date))+'</h3>'+(r.searches?'<div class="flex wrap report-meta">'+usage(r)+'</div>':'')+
   '<p class="hint">Read only · Based on the setup at that date. Check your current gear and plan before using it.</p>'+
   (mode==='review'?reviewSummary(r.answer)+measurement(r.pob,r.answer):newsAnswer(r))+
   (r.ideas||[]).map(i=>'<details><summary>'+esc(i.title)+'</summary><p>'+esc(i.change)+'</p><p>'+esc(i.requirements)+'</p><p>'+esc(i.tradeoff)+'</p><p>'+esc(i.test)+'</p></details>').join('')+
   '<details><summary>Sources and checks</summary>'+sources.map(newsSource).join('')+(r.checks||[]).map(t=>'<p>'+esc(t)+'</p>').join('')+'</details></section>';
}

export function discoveries(b,progress={}){
 const {busy,requestMode,lastMode,lastError}=progress;
 const available={...b.news?.summaries,...b.savedChecks};
 if(b.news?.mode)available[b.news.mode]=b.news;
 if(b.research?.snapshot)available.review=b.research;
 const selected=busy||lastError?null:available[progress.savedMode];
 const modes=['impact','techniques','review'].filter(m=>available[m]);
 const shown=selected||(b.news&&(!b.research||b.news.date>=b.research.date)?b.news:b.research);
 const tabs=busy||!modes.length?'':'<div class="flex wrap saved-choices"><small>Saved · Free</small>'+modes.map(m=>
   btn('saved-check',checks[m]?.label||'Improve my build','hist',shown===available[m]?'chosen':'',m)).join('')+'</div>';
 const primary=busy?requestMode:lastError?lastMode:selected?selected===b.research?'research':'news':
   b.news&&(!b.research||b.news.date>=b.research.date)?'news':'research';
 const current=primary==='news'?b.news:b.research;
 const other=primary==='news'?b.research:b.news;
 const secondary=primary==='news'?'Player advice':checks[other?.mode]?.label||'Game news';
 const main=selected&&selected!==b.news&&selected!==b.research?savedReport(selected,progress.savedMode):primary==='news'?newsView(b,progress):researchView(b,progress);
 const alternate=other?(primary==='news'?researchView(b,progress):newsView(b,progress)):'';
 const more=busy||progress.preferences?.cloud===false?'':'<details class="ref"><summary>More searches</summary><div class="flex wrap">'+
   (b.character||!canFilter(b)?btn('research','Find player builds','search'):'')+
   (canFilter(b)?btn('explore-news','Explore game news','news','','overview'):'')+
   '</div><p class="hint">These searches use Codex with your setup, goal and saved rotation. Neither updates your plan.</p></details>';
 const actions=guidedChecks(b,busy,progress.preferences);
 return heading('Results',busy?btn('stop','Stop search','stop'):btn('tab','Back to overview','grid','','overview'))+
   tabs+main+(current&&actions?'<details class="ref"><summary>Run another check</summary>'+actions+'</details>':actions)+futureTechniques(b)+
   (alternate?'<details class="ref"><summary>'+esc(secondary)+' · '+esc(date(other.date))+'</summary>'+alternate+'</details>':'')+
   previousDiscoveries(b,shown?.date)+more;
}
