import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=file=>readFileSync(new URL('../public/'+file,import.meta.url),'utf8');
const styles=read('style.css');
const tokens=styles.match(/:root\s*\{([^}]+)\}/)[1];
const components=styles.replace(tokens,'')+'\n'+read('tree.css');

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
