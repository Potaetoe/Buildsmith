import {rememberFuture} from './future-techniques.mjs';
import {configure} from './preferences.mjs';
import {recordExperiment,experimentContext} from './experiments.mjs';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {openLibrary} from './library-store.mjs';
import {discoveryContext,remember,restoreDiscoveries} from './discoveries.mjs';
import {editable,keys,pick,check,str,now,profile,revise,fresh} from './build-profile.mjs';
import {addSource,removeSource,compareSource,preview} from './build-sources.mjs';
import {applyIdea,saveIdea,checkNews,deferIdea} from './build-ideas.mjs';
import {importCharacter,hasPlanEdits} from './character-import.mjs';
import {campaignResearch} from './campaign-report.mjs';
import {propose,loadCapture} from './research-records.mjs';
import {research,reviewInput,isCharacterReview} from './build-review.mjs';
import {saveTree,updateTree,undoTree} from './plan-history.mjs';

export {profile,preview,loadCapture,hasPlanEdits,reviewInput,isCharacterReview};

function initial(seed) {
  const build=fresh({
    name:'Bleed Duelist',game:'Path of Exile 2',patch:'1.0',level:'22',className:'Man at Arms',
    goal:'Finish the campaign and transition to Eviscerate with Giant’s Blood, dual wielding two-handed weapons.',
    skills:'Parry\nBloodied Blade\nPerforate',rotation:'Parry → Bloodied Blade → Perforate',
    gear:'Weapon set 1 — Two-handed weapon\nWeapon set 2 — Dual wield',
    notes:'Act 2 · Leveling with bleed.'
  });
  if(seed) {
    const capture=JSON.parse(readFileSync(new URL('./starter.json',import.meta.url),'utf8'));
    loadCapture(build,capture,'starter');
  }
  return {version:1,builds:[build]};
}

// The four-second sync check only needs identity, revision and edit status.
// Keep immutable metadata separate from the full detached snapshots used for edits.
function syncIndex(state){
  const builds=state.builds.map(b=>{
    const c=b.character;
    return Object.freeze({id:b.id,game:b.game,archived:b.archived,starter:b.research?.origin==='starter',
      edited:!!c?.fields&&hasPlanEdits(b),character:c&&Object.freeze({
        key:c.key,source:c.source,fromGame:c.fromGame,modified:c.modified,tree:!!c.tree,pobTotals:c.pobTotals
      })});
  });
  return Object.freeze({version:state.version,builds:Object.freeze(builds)});
}

export function workspace(directory,{seed=true}={}) {
  const library=openLibrary(directory,()=>initial(seed));
  const state=library.read();
  if(!state.recoveryRequired&&!library.created&&seed&&state.version===1&&state.builds.length===1){
    const old=state.builds[0];
    const capture=JSON.parse(readFileSync(new URL('./starter.json',import.meta.url),'utf8'));
    if(!old.archived&&!old.research&&!old.sources.length&&!old.messages.length&&!old.history.length&&keys.every(k=>old[k]===capture.build[k])){
      loadCapture(old,capture,'starter');
      library.commit(state);
    }
  }
  let links=syncIndex(state);
  return {
    read(){
      const snapshot=library.read();
      for(const b of snapshot.builds)if(b.futureTechniques?.length)rememberFuture(b);
      return snapshot;
    },
    syncState:()=>links,
    async act(data,signal,sessionCapture,snapshot,context={}) {
      if(data.op==='previewBackup')return {backup:library.previewBackup(data.version)};
      if(data.op==='restoreBackup'){
        signal?.throwIfAborted();
        const restored=library.restoreBackup(data.version,data.token);
        links=syncIndex(restored);
        return {state:restored,id:restored.builds.find(b=>!b.archived)?.id??restored.builds[0]?.id};
      }
      const next=library.begin(data.version);
      if(['sourceAction','research','news'].includes(data.op)){
        const fields=['request','prompt','provider','model','history','sources','review','confirmReview'];
        if(data.op!=='sourceAction')fields.push('sourceIds');
        check(!fields.some(key=>Object.hasOwn(data,key)),'Use a guided build action.');
      }
      let planUpdate;
      let b=next.builds.find(a=>a.id===data.id);
      if(data.op==='character'){
        b=importCharacter(snapshot,b,data);
        if(data.mode==='new'||(b.research?.origin==='campaign'&&!b.research?.reviewVersion)){
          if(b.research?.origin==='campaign')delete b.research;
          campaignResearch(b);
        }
        if(data.mode==='new')next.builds.unshift(b);
      }else if(['new','duplicate','import','experiment'].includes(data.op)) {
        if(data.op==='experiment'){
          check(b?.news&&!b.archived,'Choose a current news report.');
          const parent=b;
          b=fresh({...parent,name:parent.name.slice(0,85).toWellFormed()+' · Experiment'});
          b.news=structuredClone(parent.news);
          if(parent.discoveries)b.discoveries=structuredClone(parent.discoveries);
          if(parent.pastTechniques)b.pastTechniques=structuredClone(parent.pastTechniques);
          if(parent.futureTechniques)b.futureTechniques=structuredClone(parent.futureTechniques);
          delete b.news.planUpdate;
          if(parent.treePlan)b.treePlan=structuredClone(parent.treePlan);
          if(parent.character)b.character={...structuredClone(parent.character),source:'file',key:randomUUID()};
        }else if(data.op==='duplicate') {
          check(b,'Choose a build to duplicate.');
          const parent=b;
          b={...fresh({...b,name:(b.name.slice(0,92)+' · Copy')}),sources:b.sources.map(s=>({...s,id:randomUUID()}))};
          if(parent.research){
            const ids=new Map(parent.sources.map((s,i)=>[s.id,b.sources[i].id]));
            b.research={...parent.research,profile:{...parent.research.profile,name:b.name},sourceIds:parent.research.sourceIds.map(id=>ids.get(id)||id)};
          }
        } else if(data.op==='import') {
          const file=data.file;
          check(file?.format==='buildsmith-1' && file?.build && Array.isArray(file.sources),'Choose a Buildsmith JSON export.');
          b=fresh(file.build);
          for(const s of [...file.sources].reverse()) addSource(b,s);
        } else b=fresh(data.build);
        next.builds.unshift(b);
      } else {
        check(b,'This build could not be found.');
        if(b.archived && data.op!=='archive') throw new Error('Restore the build before editing it.');
        // Migrate only the selected build, before its old report can be replaced.
        if(data.op==='research'||data.op==='news'){
          check(next.preferences?.cloud!==false,'Live searches are off. Enable Codex in Settings.');
          restoreDiscoveries(b);
          const previous=data.op==='news'?b.news:b.research;
          const key=data.op==='news'?previous?.mode:previous?.snapshot?'review':null;
          if(['impact','techniques','review'].includes(key)){
            // Only one immutable report per question. Never nest earlier reports or replay edits.
            const {summaries,planUpdate,audit,...report}=previous;
            if(key==='review')report.references=b.sources.filter(s=>previous.sourceIds.includes(s.id))
              .map(({title,link,summary})=>({title,link,summary}));
            (b.savedChecks??={})[key]=structuredClone(report);
          }
          if(next.preferences?.shareTrials)context={...context,outcomes:experimentContext(b)};
          if(next.preferences?.autoApply===false)data={...data,previewOnly:true};
        }
        switch(data.op) {
          case 'configure': configure(next,b,data); break;
          case 'recordExperiment': recordExperiment(b,data); break;
          case 'archive': b.archived=!b.archived; break;
          case 'edit': revise(b,pick({...profile(b),...data.build}, keys),'Manual edit'); break;
          case 'restore': {
            const target=b.history.find(h=>h.id===data.revision);
            check(target,'This version is no longer available.');
            revise(b,target.snapshot,'Restored earlier version');
            break;
          }
          case 'source': {
            const s=addSource(b,data.source);
            if(data.asNew===true) {
              b.sources.shift();
              const newBuild=fresh({name:s.title.slice(0,100),game:b.game,patch:str(data.patch,80),...s.fields});
              newBuild.sources.push(s);
              next.builds.unshift(newBuild); b=newBuild;
            }
            break;
          }
          case 'removeSource': removeSource(b,data.sourceId); break;
          case 'sourceAction': compareSource(b,data); break;
          case 'research': planUpdate=await research(b,data,signal,{...context,memory:discoveryContext(b)}); break;
          case 'applyIdea':
            await context.checkSave?.();
            planUpdate=applyIdea(b,data,context);
            break;
          case 'applyTreePicks':
          case 'undoTreePicks':
            await context.checkSave?.();
            planUpdate=data.op==='applyTreePicks'?updateTree(b,context):undoTree(b,context);
            break;
          case 'news': await checkNews(b,data,signal,context); break;
          case 'deferIdea': deferIdea(b,data); break;
          case 'forgetFuture': {
            const index=b.futureTechniques?.findIndex(item=>item.date===data.date);
            check(index>=0,'This technique is no longer tracked.');
            b.futureTechniques.splice(index,1);
            break;
          }
          case 'saveIdea': saveIdea(b,data); break;
          case 'saveTree': {
            const plan=context.plan;
            check(plan&&b.character,'Choose a valid tree in the passive viewer.');
            saveTree(b,plan);
            break;
          }
          case 'sessionResearch': {
            check(sessionCapture,'A Codex workspace result is required.');
            loadCapture(b,sessionCapture);
            propose(b);
            break;
          }
          case 'proposeStarter': {
            check(b.research?.origin==='starter','There is no starter report for this character.');
            check(!b.messages.some(m=>m.starter&&m.status==='pending'),'The starter changes are already awaiting review.');
            propose(b,true);
            break;
          }
          case 'apply': case 'dismiss': {
            const m=b.messages.find(i=>i.id===data.messageId && i.status==='pending');
            check(m,'That suggestion is no longer current. Run the check again with your latest build.');
            if(data.op==='dismiss'){m.status='dismissed';break;}
            check(Array.isArray(data.fields) && data.fields.length && data.fields.every(k=>editable.includes(k)&&Object.hasOwn(m.changes,k)),'Select the changes to apply.');
            const changes=pick(m.changes,data.fields);
            m.status='applied';m.applied=Object.keys(changes);
            revise(b,changes,m.provider==='commands'?'Applied local edit':'Applied research suggestion',m.sourceNames);
            break;
          }
          default: throw new Error('Unknown action.');
        }
      }
      check(!signal?.aborted,'Request stopped.');
      remember(b,data.op);
      b.updated=now();
      library.commit(next);
      links=syncIndex(next);
      return {state:next,id:b.id,...(planUpdate?{planUpdate}:{})};
    }
  };
}
