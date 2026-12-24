const test=require("node:test"), assert=require("node:assert/strict"), fs=require("node:fs");
const {selectRange,resolveSelection,walkReviewed,verifiedURL}=require("../releases.js");
const catalog=JSON.parse(fs.readFileSync("release-catalog.json","utf8")), curated=JSON.parse(fs.readFileSync("release-curated.json","utf8")), watch=JSON.parse(fs.readFileSync("watchlist.json","utf8"));
test("catalog includes all watchlist projects, real source links, stable core versions",()=>{
  assert.deepEqual(catalog.projects.map(p=>p.repo),watch.projects.map(p=>p.repo));
  for(const p of catalog.projects){
    assert.ok(Array.isArray(p.releases),p.repo);
    if(p.status==="fresh") assert.ok(p.releases.length>0,p.repo);
    assert.ok(p.releases.every(r=>/^v?\d+\.\d+\.\d+$/.test(r.tag)));
    assert.ok(p.releases.every(r=>verifiedURL(r.url,p.repo)));
  }
  assert.ok(new Set(catalog.projects.find(p=>p.name==="Hermes Agent").releases.map(r=>/^v?20\d{2}\./.test(r.tag))).size<=1);
});
test("vLLM range excludes source and includes stable targets plus named RC reference",()=>{
  const p=catalog.projects.find(p=>p.name==="vLLM");
  const r=selectRange(p,"v0.31.0","v0.34.0");
  assert.ok(r.rows.some(x=>x.tag==="v0.34.0"));
  assert.ok(r.rows.some(x=>x.tag==="v0.32.0"));
  assert.ok(r.rows.some(x=>x.tag==="v0.33.0"||x.tag==="v0.33.0rc3"&&x.reference));
  assert.ok(walkReviewed(r,curated,p.repo).length>=3);
  assert.equal(selectRange(p,"v0.34.0","v0.31.0"),null);
});
test("backport published after selected target excluded, RC not counted in stable signals",()=>{
  let p={releases:[{tag:"v1.0.0",date:"2026-01-01"},{tag:"v1.0.1",date:"2026-01-08"},{tag:"v1.1.0",date:"2026-01-02",signals:[{category:"config",count:2}]}],reference_releases:[{tag:"v1.0.2rc1",date:"2026-01-02",reference:true,signals:[{category:"config",count:20}]}]};
  let r=selectRange(p,"v1.0.0","v1.1.0");
  assert.equal(r.excluded.length,1);assert.equal(r.metrics.config,2);
  assert.equal(verifiedURL("https://github.com/other/repo/pull/1","a/b"),null);
  assert.equal(verifiedURL("javascript:alert(1)","a/b"),null);
});

test("default aliases follow new stable versions, historical selections stay pinned",()=>{
  const p={releases:[{tag:"v0.31.0",date:"2026-10-01"},{tag:"v0.34.0",date:"2026-11-01"},{tag:"v0.35.0",date:"2026-12-01"}]};
  assert.deepEqual(resolveSelection(p,"previous","latest"),{from:"v0.34.0",to:"v0.35.0"});
  assert.deepEqual(resolveSelection(p,"v0.31.0","latest"),{from:"v0.31.0",to:"v0.35.0"});
  p.releases.push({tag:"v0.36.0",date:"2026-12-24"});
  assert.deepEqual(resolveSelection(p,"previous","latest"),{from:"v0.35.0",to:"v0.36.0"});
  assert.deepEqual(resolveSelection(p,"v0.31.0","v0.34.0"),{from:"v0.31.0",to:"v0.34.0"});
});
