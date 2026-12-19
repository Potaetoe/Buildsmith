import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read=file=>readFileSync(new URL('../public/'+file,import.meta.url),'utf8');
const styles=read('style.css');
const tokens=styles.match(/:root\s*\{([^}]+)\}/)[1];
const components=styles.replace(tokens,'')+'\n'+read('tree.css');

test('guided checks work without chat and lead with the answer and evidence',async()=>{
  const calls=[];
  const ui=runInNewContext(read('app.js')+`
    main=chat=render=()=>{};
    act=async(op,data)=>calls.push({op,...data});
    ({newsView,overview,action,assistantOpen})`,{
    URL,calls,AbortController,fetch:()=>new Promise(()=>{}),localStorage:{getItem(){}},
    setInterval(){},clearInterval(){},document:{querySelector:()=>({value:'Draft',scrollIntoView(){}}),addEventListener(){}},
    matchMedia:()=>({matches:false,addEventListener(){}})
  });
  assert.equal(ui.assistantOpen,false);
  const b={game:'Path of Exile 2',rotation:'',news:{
    date:'2026-01-01',mode:'impact',verdict:'reported',answer:'Check <this>',answerIds:[0],
    sources:[{title:'A player test',status:'discovery',link:'https://example.org/test'}],
    ideas:[{title:'Use a different support',sourceIds:[0],difference:'Missing effect',rule:'Check attributes'}],
    audit:{posts:[],additional:[],corrections:[],tracked:5,changes:[{kind:'revised',label:'<patch>',link:'https://pathofexile2.com/community/post/1'}]}
  }};
  for(const html of [ui.overview(b),ui.newsView(b)]){
    assert.match(html,/data-value="impact"[^>]*>.*Check my build/);
    assert.match(html,/data-value="techniques"[^>]*>.*Find a technique/);
  }
  const result=ui.newsView(b);
  for(const label of ['Players report a possible change','Confirm it','Check &lt;this&gt;','Evidence for this answer (1)',
    'Missing effect','Check attributes','Tracking 5','Revised ·','&lt;patch&gt;'])assert.ok(result.includes(label),label);
  assert.ok(result.indexOf('Check &lt;this&gt;')<result.indexOf('Patch checklist'));
  for(const mode of ['impact','techniques','overview'])await ui.action('explore-news',mode);
  assert.deepEqual(calls.map(c=>[c.op,c.mode,c.confirmCloud]),['impact','techniques','overview'].map(m=>['news',m,true]));
});

test('news renders source provenance, comparisons and safe plan actions for the matching snapshot',()=>{
  // Keep startup suspended on its first request while rendering the actual tab.
  const render=runInNewContext(read('app.js')+'\nnewsView',{
    URL,fetch:()=>new Promise(()=>{}),localStorage:{getItem(){}},
    document:{querySelector:()=>({}),addEventListener(){}},matchMedia:()=>({addEventListener(){}})
  });
  const b={character:{date:'import',fields:{skills:'Existing skill'}},news:{
    snapshot:'import',date:'2026-01-01',searches:2,coverage:'Incomplete coverage',
    ideas:[{title:'Test <swap>',origin:'experiment',confidence:'low',sourceIds:[0],
      passiveIds:[5],treePicks:[{name:'Example',id:5}]}],
    sources:[{title:'<img>',link:'https://example.org/test',status:'demonstration',cached:true}]
  }};
  const html=render(b);
  for(const text of ['AI experiment','low confidence','Player demonstration','Previously reviewed',
    'Incomplete coverage','Existing skill','Example #5','apply-idea','experiment','save-idea','discuss-idea',
    '&lt;swap&gt;','&lt;img&gt;','href="https://example.org/test"'])assert.ok(html.includes(text),text);
  assert.doesNotMatch(html,/<img>|<swap>/);
  b.news.audit={forum:'https://pathofexile2.com/community/patch-notes/new',discovery:'javascript:alert(1)',
    notice:'Incomplete',findings:[],additional:[],posts:[{link:'https://pathofexile2.com/community/post/683',label:'Launch',state:'Missing'}],
    corrections:[{from:'https://pathofexile2.com/community/post/683',to:'https://pathofexile2.com/community/post/2941',topic:'<correction>'}]};
  assert.match(render(b),/Launch<\/a> · Missing/);
  assert.match(render(b),/&lt;correction&gt;/);
  assert.doesNotMatch(render(b),/javascript:|<correction>/);
  b.treePlan={date:'new plan'};
  b.news.planUpdate={canUndo:true,names:['Example'],added:[5]};
  const changed=render(b);
  assert.doesNotMatch(changed,/apply-idea/);
  assert.match(changed,/Added Example #5/);
  assert.match(changed,/undo-picks/);
});

test('all tabs, controls and the passive canvas use the shared theme',()=>{
  const files=components+read('app.js')+read('tree.js');
  assert.doesNotMatch(files,/(?:[\s:'"]#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\()/i,'Define colors in the theme.');
  assert.doesNotMatch(components,/font(?:-size|-family)?\s*:[^;}]*?(?:\d+px|Segoe|Arial|Georgia)/i);
  assert.doesNotMatch(components,/border-radius:\s*\d+px/);
  for(const [,key] of components.matchAll(/var\((--[\w-]+)/g)){
    assert.ok(tokens.includes(key+':'),'Missing theme value '+key);
  }
  assert.doesNotMatch(read('tree.css'),/--pt-\w+\s*:/);
  assert.doesNotMatch(read('tree.js'),/\$\('summary'\)/,'Scope warning captions to the tree warnings panel.');
});

test('body copy, secondary labels, status text, navigation and button labels retain readable contrast',()=>{
  const colors=Object.fromEntries([...tokens.matchAll(/--([\w-]+):#([a-f0-9]{6})\b/gi)].map(m=>[m[1],m[2]]));
  const luminance=key=>colors[key].match(/../g).map(hex=>parseInt(hex,16)/255)
    .map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4)
    .reduce((sum,c,i)=>sum+c*[0.2126,0.7152,0.0722][i],0);
  function compare(text,background){
    const a=luminance(text),b=luminance(background);
    assert.ok((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)>=4.5,text+' on '+background);
  }
  for(const bg of ['bg','dark','panel','lift']){
    for(const text of ['body','text','muted','gold','mint','danger'])compare(text,bg);
  }
  compare('ink','gold');compare('mint','positive');compare('danger','negative');compare('gold','tint');
});

test('only a deliberate filter generation writes a file and the shell is shared across sections',()=>{
  const code=read('app.js');
  assert.match(code,/main\(installFilter=false\)/);
  assert.match(code,/loadFilter\(installFilter\)/);
  assert.equal(code.match(/<nav class="tabs"/g)?.length,1);
  assert.doesNotMatch(components,/\.tree-page\s+(?:#agent|\.banner|\.tabs)/);
  assert.match(read('tree.js'),/class="section-head"/);
  assert.match(read('tree.js'),/new ResizeObserver/);
});
