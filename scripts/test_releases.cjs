const test=require("node:test"), assert=require("node:assert/strict"), fs=require("node:fs");
const {releaseRows,verifiedURL}=require("../releases.js");
const catalog=JSON.parse(fs.readFileSync("release-catalog.json","utf8")), watch=JSON.parse(fs.readFileSync("watchlist.json","utf8"));
test("all watched tools retain official stable release links, with no analysis data",()=>{
  assert.deepEqual(catalog.projects.map(p=>p.repo),watch.projects.map(p=>p.repo));
  for(const p of catalog.projects){
    const rows=releaseRows(p);
    if(p.status==="fresh") assert.ok(rows.length>0,p.repo);
    assert.equal(rows.length,p.releases.length);
    assert.ok(rows.every(r=>/^v?\d+\.\d+\.\d+$/.test(r.tag)));
    assert.ok(rows.every(r=>verifiedURL(r.url,p.repo,r.tag)));
    assert.ok(rows.every(r=>!Object.hasOwn(r,"signals")&&!Object.hasOwn(r,"source_hash")));
    assert.ok(rows.every((r,i)=>!i||rows[i-1].date>=r.date));
  }
});
test("only exact official release links are displayed",()=>{
  assert.equal(verifiedURL("https://github.com/a/b/releases/tag/v1.0.0","a/b","v1.0.0"),"https://github.com/a/b/releases/tag/v1.0.0");
  assert.equal(verifiedURL("https://github.com/other/repo/releases/tag/v1.0.0","a/b","v1.0.0"),null);
  assert.equal(verifiedURL("https://github.com/a/b/releases/tag/v2.0.0","a/b","v1.0.0"),null);
  assert.equal(verifiedURL("javascript:alert(1)","a/b","v1.0.0"),null);
});
test("release page contains no analysis interface or fetches",()=>{
  const html=fs.readFileSync("releases.html","utf8"), js=fs.readFileSync("releases.js","utf8");
  assert.ok(html.includes("공식 릴리스 기록"));
  assert.ok(!html.includes("release-reviewed")&&!html.includes("release-metrics"));
  assert.ok(!js.includes("release-curated.json")&&!js.includes("release-review-queue.json"));
});
