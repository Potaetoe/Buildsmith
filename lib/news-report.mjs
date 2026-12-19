import {shortlist} from './discovery-plan.mjs';
import {milestones,missingRequirements,sameTechnique} from './future-techniques.mjs';
import {postKey,auditPatches} from './patch-index.mjs';
import {publicLink,linkKey} from './source-links.mjs';
import {validateIds} from './upgrades.mjs';
import {game,statuses,details} from './news-schema.mjs';
import {duplicateTechnique,rotationLabel} from './novelty.mjs';

function requireThat(ok,message){if(!ok)throw new Error(message)}
function text(value,max){
  requireThat(typeof value==='string'&&value.trim()&&value.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
    && !/https?:\/\//i.test(value),'The news report contained invalid text. Try the search again.');
  return value.trim();
}

function officialPage(link){
  const url=new URL(link);
  if(/^(?:www\.)?pathofexile2\.com$/.test(url.hostname)&&
    /^\/(?:[a-z]{2}\/)?community\/post\/\d+\/?$/i.test(url.pathname))return true;
  return /^(?:www\.)?pathofexile2?\.com$/.test(url.hostname)&&
    /^\/(?:forum\/view-thread\/\d+|(?:news|patch-notes|announcements)\/[^/]+)\/?$/i.test(url.pathname);
}

export const official=s=>s.status==='live'||s.status==='upcoming';
function validDate(value,today){
  return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&value<=today&&
    Number.isFinite(Date.parse(value))&&new Date(value).toISOString().startsWith(value);
}
function optionalText(value,max){
  try{return text(value,max)}catch{return ''}
}

function sourceFrom(source,urls,today,warn){
  requireThat(source?.game===game&&statuses.includes(source.status),'wrong game or status');
  const link=publicLink(source.link),key=postKey(link)||linkKey(link);
  requireThat(!urls.size||urls.has(key),'missing search record');
  const published=text(source.published,10);
  requireThat(published==='unknown'||validDate(published,today),'invalid date');
  const author=text(source.author,100),title=text(source.title,240);
  requireThat(!/\b(?:path of exile|poe)\s*(?:1|i)\b/i.test(title),'wrong game');
  let status=source.status;
  if(official(source)&&(!officialPage(link)||author!=='Grinding Gear Games'||published==='unknown')){
    status='theory';
    warn('Treat “'+title+'” as unconfirmed. Its attribution, page or date could not establish an official change.');
  }
  return {title,author,link,published,patch:text(source.patch,80),status,evidence:urls.has(key)?'observed':'cited',
    summary:optionalText(source.summary,2500),supersededBy:optionalText(source.supersededBy,240)};
}

function ideaFrom(idea,index,sources,options,warn){
  requireThat(['upgrade','replay'].includes(idea?.kind)&&Array.isArray(idea.sourceIds),'invalid idea');
  const ids=[...new Set(idea.sourceIds)];
  const sourceIds=[...new Set(ids.map(i=>index.get(i)).filter(Number.isInteger))];
  requireThat(sourceIds.length,'no evidence');
  const partial=ids.some(i=>!index.has(i));
  const cited=sourceIds.map(i=>sources[i]);
  const player=idea.origin==='player'&&cited.some(s=>['discovery','demonstration'].includes(s.status));
  const uncertain=partial||cited.some(s=>s.status==='theory'||s.supersededBy||s.status==='upcoming');
  if(partial)warn('Some supporting links are missing. Review the remaining evidence before trying this idea.');
  const result={kind:idea.kind,title:text(idea.title,160),change:text(idea.change,1500),test:text(idea.test,1000),
    tradeoff:text(idea.tradeoff,800),sourceIds,origin:player?'player':'experiment',
    confidence:uncertain||!['high','medium'].includes(idea.confidence)?'low':idea.confidence,passiveIds:[]};
  for(const key of Object.keys(details))result[key]=optionalText(idea[key],1000);
  if(options.mode!=='overview'){
    result.difference=text(idea.difference,800);
    result.rule=text(idea.rule,800);
    result.applicability=idea.applicability;
    if(options.mode==='techniques'){
      requireThat(player&&!partial&&['now','later'].includes(idea.applicability)&&
        cited.some(s=>['discovery','demonstration'].includes(s.status)&&!s.supersededBy),'unsupported technique');
      result.steps=Array.isArray(idea.steps)?idea.steps.slice(0,12).map(step=>text(step,100)):[];
      result.addition=optionalText(idea.addition,100);
      Object.assign(result,milestones(idea));
      const index=idea.revisit??-1;
      requireThat(Number.isInteger(index)&&index>=-1,'invalid saved technique');
      const saved=index>=0?options.future?.[index]:options.future?.find(item=>sameTechnique(item,result));
      if(index>=0)requireThat(saved&&sameTechnique(saved,result),'unknown saved technique');
      if(saved){
        if(!saved.review||idea.applicability!=='now')result.waiting=true;
        else result.revisitedDate=saved.date;
      }
      if(idea.applicability==='later'||result.revisitedDate){
        requireThat(cited.some(s=>s.evidence==='observed'&&!s.supersededBy&&
          ['discovery','demonstration'].includes(s.status)),'missing live player evidence');
      }
    }
    if(idea.applicability!=='now'||cited.some(s=>s.evidence!=='observed'))result.confidence='low';
    if(idea.applicability!=='now')return result;
  }
  if(idea.passiveIds?.length){
    try{
      const {graph,candidates,plannedIds}=options;
      requireThat(!partial&&Array.isArray(idea.passiveIds)&&idea.passiveIds.length<=3,'invalid picks');
      const ids=idea.passiveIds.map(i=>Number.isInteger(i)?candidates[i]?.id:undefined);
      validateIds(graph,[...plannedIds,...ids]);
      result.passiveIds=ids;
      result.treePicks=idea.passiveIds.map(i=>({id:candidates[i].id,name:candidates[i].name}));
    }catch{warn('Some proposed passives could not be verified against the plan and evidence. They were left out.')}
  }
  return result;
}

export function reportFrom(trace,profile,date,previous,options,inventory){
  const {result,searches}=trace;
  const urls=new Set([...trace.urls].map(url=>postKey(url)||url));
  const today=date.slice(0,10);
  requireThat(result?.game===game&&result.patch===profile.patch,'The news report was for a different game or build patch.');
  const warnings=new Set(),warn=message=>warnings.add(message);
  const sources=[],seen=new Map(),index=new Map();
  // Keep original citation positions even when preceding links are dropped or merged.
  for(const [i,raw] of (Array.isArray(result.sources)?result.sources:[]).entries()){
    try{
      const source=sourceFrom(raw,urls,today,warn),key=postKey(source.link)||linkKey(source.link);
      if(!seen.has(key)){
        seen.set(key,sources.length);
        sources.push(source);
      }
      index.set(i,seen.get(key));
    }catch{warn('Coverage is incomplete. Some pages had invalid metadata or were missing from the search record.')}
  }
  requireThat(sources.length,'No usable PoE2 pages were returned. Your previous news report is unchanged.');
  if(!urls.size)warn('Codex reported web searches without a URL list. Open the cited pages to verify the claims.');
  const hasOfficial=sources.some(official);
  if(options.mode!=='techniques'&&!hasOfficial)warn('Official coverage is incomplete. No dated GGG change was confirmed by this search.');
  const league=optionalText(result.league,120)||'unknown';
  const leagueStart=hasOfficial&&validDate(result.leagueStart,today)?result.leagueStart:'unknown';
  const currentPatch=hasOfficial&&optionalText(result.currentPatch,80)||'unknown';
  if([league,leagueStart,currentPatch].includes('unknown'))warn('Some current league, start date or patch details remain unconfirmed.');
  let ideas=[];
  let reason,matched='';
  const supplied=Array.isArray(result.ideas)?result.ideas:[];
  const memory=options.history?[...options.history,...(options.memory||[]).filter(r=>r.mode!=='techniques')]:options.memory;
  for(const raw of options.mode==='techniques'?supplied.slice(0,5):supplied){
    try{
      const idea=ideaFrom(raw,index,sources,options,warn);
      if(options.mode==='techniques'){
        const missing=missingRequirements(options.requirements??profile,idea);
        if(idea.waiting){reason='tracked';continue}
        if(idea.applicability==='later')requireThat(missing.length,'missing future milestone');
        else requireThat(!missing.length,'unmet requirements');
        const duplicate=duplicateTechnique(idea,profile,memory);
        if(duplicate){
          reason=duplicate;
          if(reason==='rotation')matched=rotationLabel(profile,idea.steps);
          continue;
        }
      }
      if(options.mode!=='techniques'&&ideas.some(i=>i.change===idea.change||i.title===idea.title))continue;
      if(options.simulation)idea.simulation=raw.simulation;
      ideas.push(idea);
      if(options.mode==='impact')break;
    }
    catch{warn('An idea was omitted because its evidence or instructions could not be validated.')}
  }
  if(options.mode==='techniques')ideas=shortlist(ideas,sources);
  // Never use a cached page as new evidence. Only append it after resolving this run's citations.
  if(previous?.league===league&&league!=='unknown'&&Array.isArray(previous.sources)){
    for(const source of previous.sources){
      if(!official(source))continue;
      const key=postKey(source.link)||linkKey(source.link);
      if(!seen.has(key)){seen.set(key,sources.length);sources.push({...source,cached:true})}
    }
  }
  for(const check of Array.isArray(result.checks)?result.checks:[]){
    const message=optionalText(check,1000);
    if(message)warn(message);
  }
  let answer=optionalText(result.answer,6000)||'Review the evidence and opportunities below.';
  const coverage=optionalText(result.coverage,1800)||'Coverage is incomplete. The search did not document its scope.';
  const audit=options.mode==='techniques'?undefined:auditPatches({league,sources},inventory,result.corrections,index);
  const {mode}=options;
  const answerIds=[...new Set((Array.isArray(result.answerIds)?result.answerIds:[]).map(i=>index.get(i)).filter(Number.isInteger))];
  const evidence=answerIds.map(i=>sources[i]);
  let verdict;
  if(mode==='impact'){
    const released=evidence.some(s=>s.status==='live'&&s.evidence==='observed'&&!s.supersededBy&&s.summary);
    const reported=evidence.some(s=>['discovery','demonstration','theory'].includes(s.status)&&!s.supersededBy);
    verdict='uncertain';
    if(result.verdict==='affected'&&released)verdict='affected';
    else if(result.verdict==='reported'&&reported)verdict='reported';
    else if(result.verdict==='no-confirmed-impact'&&evidence.length)verdict=result.verdict;
    else if(result.verdict!=='uncertain'||!evidence.length)
      answer='I couldn’t verify the claimed impact on your setup. Keep your plan and check the available sources before making changes.';
  }else if(mode==='techniques'){
    verdict=ideas.length?'techniques-found':'no-match';
    if(!ideas.length){
      if(!reason&&result.alreadyUsed===true&&profile.rotation?.trim())reason='rotation';
      if(reason==='rotation')matched ||= rotationLabel(profile,result.skippedSteps);
      const explanations={
        rotation:matched?matched+' is already in your saved rotation.':'Skipped a familiar rotation.',
        discovered:'You already have this technique in your discoveries.',
        tracked:'That technique is already saved for later.',
        setup:'Your build or saved plan already includes this change.'
      };
      answer=(reason?explanations[reason]+' ':'')+'No new technique was verified for your setup today.';
    }
    else if(ideas[0].applicability==='later'){
      verdict='future';
      answer=ideas[0].change+' Missing from your setup · '+missingRequirements(options.requirements??profile,ideas[0]).join(', ')+'.';
      answerIds.splice(0,answerIds.length,...ideas[0].sourceIds);
    }
    else if(!answerIds.length||ideas.length!==supplied.length||ideas[0].title!==supplied[0]?.title){
      answer=ideas[0].change;
      answerIds.splice(0,answerIds.length,...ideas[0].sourceIds);
    }
  }
  return {mode,verdict,...(!ideas.length&&reason?{reason,...(matched?{matched}:{})}:{}),answerIds,date,searches,answer,checks:[...warnings],ideas,sources,league,leagueStart,currentPatch,coverage,audit};
}
