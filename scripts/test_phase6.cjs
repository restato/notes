const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {feedPath}=require("../subscribe.js");
const {entries,selectEntry}=require("../stack-map.js");
test("all watched tools have unique generated feeds",()=>{
 const projects=JSON.parse(fs.readFileSync("watchlist.json","utf8")).projects;
 const urls=projects.map(p=>feedPath(p.repo));
 assert.equal(new Set(urls).size,projects.length);
 for(const url of urls){assert.ok(url);assert.ok(fs.existsSync(url),url);}
 assert.ok(fs.existsSync("rss/releases/all.xml"));
 assert.equal(feedPath("../foo"),null);
 assert.equal(feedPath("abc/../def"),null);
});
test("every stack-map node/connection has real related content",()=>{
 const html=fs.readFileSync("stack-map.html","utf8");
 const ids=[...html.matchAll(/data-item="([^"]+)"/g)].map(m=>m[1]);
 assert.ok(ids.length>=15);
 assert.equal(new Set(ids).size,ids.length);
 assert.deepEqual(new Set(ids),new Set(Object.keys(entries)));
 for(const id of ids){
  const entry=selectEntry(id);assert.ok(entry&&entry[1]&&entry[2]&&entry[3],id);
  for(const [label,href] of entry[4]){
   assert.ok(label);const [path,fragment]=href.split("#");assert.ok(fs.existsSync(path),href);
   if(fragment)assert.ok(fs.readFileSync(path,"utf8").includes('id="'+fragment+'"'),href);
  }
 }
 assert.equal(selectEntry("constructor"),null);
});
