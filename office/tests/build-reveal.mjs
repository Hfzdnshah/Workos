import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import worker from '../dist/server/index.js';
const js=name=>fs.readFileSync(new URL('../worker/'+name,import.meta.url),'utf8');
const sandbox=vm.createContext({});
vm.runInContext(js('studio-motion-scenes.js')+js('studio-watch-cutaway.js')+js('studio-hive-cutaway.js')+js('studio-build-reveal.js'),sandbox);
const html=await (await worker.fetch(new Request('https://office.example/'),{})).text();
assert.match(html,/value="build-reveal">Build &amp; Reveal/);
assert.match(html,/if\(\$\("otMotion"\)\?\.value==="build-reveal"\)return brRun\(\);/);
for(const k of ['fries','zipper','boat','watch','hive']){
 for(const lang of ['en','ms']){
  const p=vm.runInContext(`brPack("${k}","${lang}")`,sandbox);
  assert.equal(p.language,lang);assert.equal(p.beats.length,2);assert.ok(p.closing);
 }
 for(let i=0;i<4;i++){
  const r=await worker.fetch(new Request(`https://office.example/office-voice/${k}-${i}.mp3`),{});
  assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'audio/mpeg');
  assert.ok((await r.arrayBuffer()).byteLength>2000);
 }
}
assert.equal(vm.runInContext('brPack("unknown","en")',sandbox),null);
console.log('PASS: five original narrated Build & Reveal storyboards, twenty bundled English scene tracks, one-tap routing.');
