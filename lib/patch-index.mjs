// Checked in the rendered GGG Patch Notes tab, newest first, down to the launch post.
// The dated list establishes membership. A discovery index cannot establish staff authorship.
export const forum='https://pathofexile2.com/community/patch-notes/new';
export const discovery='https://waypost.gg/poe-2/patch-notes';
const base='https://pathofexile2.com/community/post/';
// Short navigation cues, not a substitute for the full text or a revision history.
const posts=[
  [683,'1.0.0','Full release, Master at Arms and Eviscerate'],
  [1956,'1.0.0 Hotfix 1','Client and instance crashes'],
  [2301,'1.0.0 Hotfix 2','Spurious third weapon set when locking weapons'],
  [2591,'1.0.0 Hotfix 3','Earthquake aftershock damage and Ravenous Swarm'],
  [2895,'1.0.0 Hotfix 4','Manifold Master refund fix and temporary Shroud restrictions'],
  [2941,'1.0.0 Hotfix 5','Igniferis rollback and boss dodge rolls'],
  [4349,'1.0.0 Hotfix 6','Breach progression and Atlas display'],
  [4505,'1.0.0 Hotfix 7','Gemling Mage damage and coin modifiers'],
  [6360,'1.0.0 Hotfix 8','Unique diamond crash'],
  [7232,'1.0.0 Hotfix 9','Copied returning projectile damage'],
  [8442,'1.0.0b','Conquerors mission fixes and impale duration'],
  [8957,'1.0.0b Hotfix 1','Eviscerate crash fix and endgame battle retries'],
  [9380,'1.0.0b Hotfix 2','Weapon set III passive deallocation fix'],
  [10735,'1.0.0b Hotfix 3','Burning Monolith completion'],
  [12865,'1.0.0c','Troop costs, campaign supplies and restored maps'],
  [13080,'1.0.0c Hotfix 1','Crash introduced by 1.0.0c'],
  [13417,'1.0.0c Hotfix 2','Melting Maelstrom self-damage and Vermin Lord timing'],
  [13854,'1.0.0c Hotfix 3','Texture unloading and crash fix'],
  [15301,'1.0.0c Hotfix 4','Cyclone on chilled ground and visual fixes'],
  [15409,'1.0.0c Hotfix 5','Endgame army power floor and Citadel respawns']
].map(([id,label,topic])=>({link:base+id,label,topic}));
export const snapshot={
  league:'Conquerors of Wraeclast',checked:'2026-12-19',forum,posts,
  corrections:[
    {from:base+683,to:base+2941,topic:'Igniferis regeneration. Hotfix 5 temporarily restored the previous recovery formula.'},
    {from:base+7232,to:base+8442,topic:'Repeated notice. The copied returning projectile restriction appears in both posts. The restart adjustment was still pending.'}
  ]
};
export function postKey(link){
  const m=/^https:\/\/(?:www\.)?pathofexile2\.com\/(?:en\/)?community\/post\/([1-9]\d{0,11})\/?(?:[?#].*)?$/i.exec(link);
  return m?base+m[1]:undefined;
}

// Only admit numeric links from the public log. Never forward page text to the CLI.
export async function patchIndex(signal,request){
  const index={snapshot,discovery,additional:[],matched:0,available:false,missing:[]};
  if(!request)return index;
  try{
    const response=await request(discovery,{signal:AbortSignal.any([signal,AbortSignal.timeout(8000)]),
      redirect:'error',credentials:'omit',headers:{'User-Agent':'Buildsmith'}});
    if(!response.ok){await response.body?.cancel();return index}
    let size=0;
    const chunks=[];
    for await(const chunk of response.body){
      size+=chunk.length;
      if(size>1500000)return index;
      chunks.push(chunk);
    }
    const html=Buffer.concat(chunks).toString('utf8');
    const ids=new Set();
    for(const [,href] of html.matchAll(/\shref=["']([^"']{1,180})["']/gi)){
      const link=postKey(href);
      if(link)ids.add(link);
    }
    for(const {link} of posts){
      if(ids.delete(link))index.matched++;
      else index.missing.push(link);
    }
    if(!index.matched&&!html.includes(forum))return index;
    // Reject an anomalous page rather than allowing it to exhaust the research context.
    if(Buffer.byteLength(JSON.stringify([...ids]))>64000)return index;
    index.available=true;
    index.additional=[...ids];
  }catch{signal.throwIfAborted()}
  return index;
}

export function auditPatches(report,index,corrections,sourceMap){
  const {league,sources}=report;
  const same=league.toLowerCase().replace(/ league$/,'').trim()===snapshot.league.toLowerCase();
  const audit={forum,discovery,available:index.available,matched:index.matched,additional:index.additional,
    checked:snapshot.checked,posts:[],corrections:[],observed:0};
  const current=s=>s&&s.status==='live'&&!s.cached&&s.evidence==='observed'&&s.summary;
  if(same){
    for(const {label,link,topic} of posts){
      const item=sources.find(s=>postKey(s.link)===link);
      const state=current(item)?'Observed':item?.cached?'Cached':item?'Unconfirmed':'Missing';
      if(state==='Observed')audit.observed++;
      audit.posts.push({label,link,state,topic,absent:index.available&&index.missing.includes(link)});
    }
    audit.corrections=snapshot.corrections.map(c=>({...c,checked:snapshot.checked}));
  }
  for(const c of Array.isArray(corrections)?corrections:[]){
    const earlier=sources[sourceMap.get(c?.earlier)],later=sources[sourceMap.get(c?.later)];
    if(!current(earlier)||!current(later)||typeof c.topic!=='string'||!c.topic.trim()||
       c.topic.length>500||/https?:/i.test(c.topic)||earlier.published>later.published)continue;
    const from=postKey(earlier.link),to=postKey(later.link);
    if(!from||!to||from===to||audit.corrections.some(x=>x.from===from&&x.to===to))continue;
    const a=posts.findIndex(x=>x.link===from),b=posts.findIndex(x=>x.link===to);
    if(a>=0&&b>=0?b<=a:earlier.published===later.published)continue;
    audit.corrections.push({from,to,topic:c.topic.trim()});
  }
  audit.notice=same?'GGG forum on '+snapshot.checked+' · '+posts.length+' posts. '+
    (index.available?'Waypost matched '+index.matched+' of '+posts.length+'. ':'')+
    'Codex returned fresh links and dated summaries for '+audit.observed+' of '+posts.length+'.':
    'No checked forum inventory for this league.';
  audit.notice+=' New posts, edits and staff replies may be missing.';
  if(!index.available)audit.notice+=' The independent index was unavailable.';
  else if(index.matched!==posts.length)audit.notice+=' The independent index differs from the checked list.';
  return audit;
}
