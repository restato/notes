/* node --test benchmarks.test.js */
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const db=require("./benchmark-data.json");
const api=require("./benchmarks.js");
const rec=db.records;
test("schema and identifiers are complete; only public source URLs and existing related notes",()=>{
  assert.ok(api.validateData(db));
  assert.ok(rec.length>=35);
  for(const r of rec){
    assert.ok(["https://huggingface.co/","https://pypi.org/","https://github.com/vllm-project/vllm/"].some(p=>r.sourceUrl.startsWith(p)));
    assert.ok(fs.existsSync(r.article),r.article);
    assert.ok(r.checkedAt);
    assert.ok(Object.hasOwn(r,"measuredAt"));
    assert.ok(Object.hasOwn(r.conditions,"gpu"));
    assert.ok(Object.hasOwn(r.conditions,"engine"));
    assert.ok(Object.hasOwn(r.conditions,"precision"));
    assert.ok(["vendor","external","project"].includes(r.provenance));
  }
});
test("filters by model GPU category benchmark and source work together",()=>{
  const rows=api.filterRecords(rec,{q:"whisper",category:"speech",benchmark:"KsponSpeech",provenance:"external"});
  assert.equal(rows.length,1);assert.equal(rows[0].value,11.06);
  const serve=api.filterRecords(rec,{q:"H200",category:"serving"});
  assert.equal(serve.length,2);assert.ok(serve.every(r=>r.model==="MiniMax-M3"));
});
test("same benchmark from differing scoring protocols stays separate; unknown version disables chart",()=>{
  const g=api.groupRecords(api.filterRecords(rec,{benchmark:"FLEURS"}));
  assert.equal(g.length,2);
  assert.equal(g.filter(x=>x.chart).length,1);
  assert.equal(g.find(x=>x.chart).records[0].metric,"kocer CER");
  assert.equal(g.find(x=>!x.chart).records[0].provenance,"vendor");
});
test("Glimmer xhigh vs high kept separate and DeepSeek differing harness stays recorded only",()=>{
  const g=api.groupRecords(api.filterRecords(rec,{benchmark:"DeepSWE"}));
  assert.equal(g.length,2);assert.equal(g.find(x=>x.chart).records.length,4);
  assert.ok(g.find(x=>x.chart).records.every(r=>r.conditions.reasoningEffort==="xhigh"));
  assert.ok(!g.find(x=>!x.chart).records.some(r=>r.conditions.reasoningEffort==="xhigh"));
  assert.ok(api.groupRecords(api.filterRecords(rec,{benchmark:"Terminal-Bench"})).every(x=>!x.chart));
});
test("group key alone cannot merge different measured conditions or metric",()=>{
  const original=rec.find(r=>r.comparisonGroup==="vllm-abort-gb200");
  const bad={...original,id:"mismatch",conditions:{...original.conditions,gpu:"H100"}};
  const badMetric={...original,id:"metric-mismatch",metric:"throughput"};
  const g=api.groupRecords([original,bad,badMetric]);
  assert.equal(g.length,3);assert.ok(g.every(x=>!x.chart));
});
test("charts show values without mixing rank or fake measurements; approximate values and unknowns retain labels",()=>{
  const group=api.groupRecords(api.filterRecords(rec,{benchmark:"OSWorld"}))[0];
  assert.ok(group.chart);const html=api.renderGroup(group,0);
  assert.match(html,/83\.3/);assert.match(html,/74\.9/);assert.match(html,/오프라인 82과제/);
  assert.match(html,/미공개/);assert.match(html,/원문/);
  const r=rec.find(r=>r.id==="vllm-kv-1");
  assert.match(api.valueLabel(r),/^약 433,000 tokens/);
  const hi={...r,model:"<script>bad</script>"};
  assert.match(api.renderGroup(api.groupRecords([hi])[0],1),/&lt;script&gt;bad&lt;\/script&gt;/);
});
