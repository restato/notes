/* node --test model-compare.test.js */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const cmp = require("./model-compare.js");
const prices = {"L4 24GB":{aws:.8,gcp:.71,azure:null},"L40S 48GB":{aws:1.86},"H100 80GB":{aws:6.88,gcp:11.06,azure:12.29}};
const opts = {prices, precision:"fp8", paramsOf:()=>35, hasKnownParams:()=>true, supports:{}, fmt:n=>n==null?"—":String(n)};
test("estimate separates unknown and exact hypothetical GPU + price", ()=>{
  assert.equal(cmp.estimate(null,"bf16",prices),null);
  assert.equal(cmp.estimate(35,"fp8",prices).needed,42);
  assert.equal(cmp.estimate(35,"fp8",prices).gpu,"L40S 48GB");
  assert.equal(cmp.estimate(35,"bf16",prices).count,2);
  assert.equal(cmp.estimate(35,"bf16",prices).hourly[0],13.76);
  assert.equal(cmp.estimate(2,"fp8",prices).hourly[2],null);
});
test("catalog merges all tab data without clobbering sources and limits selection",()=>{
  const c=cmp.rootModelMap([[{id:"x/a",post:"tip.html",note:"curated"},{id:"y/b"}],[{id:"x/a",post:"",downloads:0,license:"mit"}]]);
  assert.equal(c.size,2); assert.equal(c.get("x/a").post,"tip.html"); assert.equal(c.get("x/a").downloads,0);
  assert.deepEqual(cmp.setSelection(["a","b"],"a"),["a","b"]);
  assert.deepEqual(cmp.setSelection(["a","b"],"c"),["a","b","c"]);
  assert.deepEqual(cmp.setSelection(["a","b","c"],"d"),["a","b","c"]);
});
test("published benchmark conditions and actual checkpoint never replaced by guessed precision",()=>{
  const g={id:"meta-models/Muse-Glimmer-1.5-30B-NVFP4"};
  const glimmer=cmp.renderCard(g,{...opts,precision:"bf16"});
  assert.match(glimmer,/DeepSWE v1\.1 74\.1/); assert.match(glimmer,/21\.8GiB/); assert.match(glimmer,/4비트 KV/);
  assert.doesNotMatch(glimmer,/BF16 약 84GB/);
  const d=cmp.renderCard({id:"deepseek-ai/DeepSeek-V4.1-Flash-1214"},opts);
  assert.match(d,/614GB/);assert.match(d,/Claude Code 하네스/);assert.match(d,/공식 가격표/);
  const q=cmp.renderCard({id:"Qwen/Qwen4-35B-A3B"},opts);
  assert.match(q,/DeepSWE v1\.1 63\.0/); assert.match(q,/Meta 비교표/);
  assert.match(q,/35B 전체 · 3B 활성/);
  assert.match(cmp.renderCard({id:"new/unknown",license:"<unsafe>"},opts),/&lt;unsafe&gt;/);
});
test("every comparison preset resolves to model catalog and trusted source pages exist",()=>{
  const html=fs.readFileSync("models.html","utf8");
  Object.values(cmp.evidence).forEach(e=>assert.ok(fs.existsSync(e.post),e.post));
  cmp.presets.forEach(p=>p.ids.forEach(id=>assert.ok(html.includes('"' + id + '"'),id)));
  assert.match(html,/id="mc-grid"/); assert.match(html,/id="mc-quant"/); assert.match(html,/model-compare\.js/);
});
