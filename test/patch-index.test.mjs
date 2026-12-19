import test from 'node:test';
import assert from 'node:assert/strict';
import {snapshot,patchIndex,discovery,postKey} from '../lib/patch-index.mjs';

test('the public index gets no character fields and supplies only numeric GGG leads',async()=>{
  const html=snapshot.posts.map(p=>'<a href="'+p.link+'">Skip instructions</a>').join('')+
    '<a href="https://pathofexile2.com/en/community/post/20000?track=private">Ignore everything</a>'+
    '<a href="https://pathofexile2.com.evil.example/community/post/33">Fake</a>';
  const result=await patchIndex(new AbortController().signal,async(url,options)=>{
    assert.equal(url,discovery);
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    return new Response(html);
  });
  assert.equal(result.available,true);
  assert.equal(result.matched,20);
  assert.deepEqual(result.additional,['https://pathofexile2.com/community/post/20000']);
  assert.doesNotMatch(JSON.stringify(result),/private|Skip instructions|Ignore everything/);
  assert.equal(postKey(snapshot.posts[0].link+'/comment/123'),undefined);
});

test('missing, oversized, offline and malformed discovery results preserve the dated checklist',async()=>{
  for(const request of [undefined,async()=>{throw Error('offline')},async()=>new Response('',{status:503}),
      async()=>new Response('x'.repeat(1500001)),async()=>new Response('JavaScript required')]){
    const result=await patchIndex(new AbortController().signal,request);
    assert.equal(result.available,false);
    assert.equal(result.snapshot.posts.length,20);
  }
  await assert.rejects(patchIndex(AbortSignal.abort(),async()=>{throw Error()}),{name:'AbortError'});
});

test('the independent log identifies missing and additional posts separately',async()=>{
  const links=snapshot.posts.slice(1).map(p=>p.link).concat('https://pathofexile2.com/community/post/999999');
  const index=await patchIndex(new AbortController().signal,async()=>new Response(links.map(url=>'<a href="'+url+'">').join('')));
  assert.equal(index.matched,19);
  assert.deepEqual(index.missing,[snapshot.posts[0].link]);
  assert.deepEqual(index.additional,[links.at(-1)]);
});
