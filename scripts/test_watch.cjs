const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const W=require("../watch.js"), NOW=Date.parse("2026-12-25T00:00:00Z"), recently="2026-12-24T23:00:00Z", old="2026-12-01T00:00:00Z";
const mk=(scope,context,model)=>W.modelKey(scope,context,model);
test("local storage defensively defaults, deduplicates, validates IDs, retains well-formed unavailable selections",()=>{
 assert.deepEqual(W.decode("{"),{schema:1,tools:[],providers:[],models:[]});
 assert.deepEqual(W.decode(JSON.stringify({schema:1,tools:["x/y","x/y","../x","https://a","new/removed"],providers:["openai","<script>"],models:[mk("openai","A","same"),mk("aws","","same"),"bad"]})),{schema:1,tools:["x/y","new/removed"],providers:["openai"],models:[mk("openai","A","same"),mk("aws","","same")]});
});
test("provider/service/context exact identity and custom unknown ID",()=>{
 const input={schema:1,sources:[{id:"aws",provider:"AWS",scope:"Bedrock",rows:[{model:"same"},{model:"same-v2"}]},{id:"other",provider:"AWS",scope:"Other",rows:[{model:"same"}]},{id:"openai",provider:"OpenAI",scope:"API",rows:[{model:"same",context:"Codex"},{model:"same",context:"Base"}]}]};
 const rows=W.depCatalog(input);
 assert.equal(W.exactModelRows(rows,mk("openai","Codex","same")).length,1);
 assert.equal(W.exactModelRows(rows,mk("other","","same"))[0].source.id,"other");
 assert.equal(W.exactModelRows(rows,mk("aws","","not-listed")).length,0);
 assert.equal(W.exactModelRows(rows,mk("aws","","same")).length,1);
 assert.equal(W.modelChoices(input).length,4);
 assert.equal(W.depKind({deadline:"2027-01-01",date_kind:"not_before"},"2026-12-25"),"최소 보장일");
 assert.equal(W.depKind({deadline:"2026-12-24",date_kind:"exact",state:"announced"},"2026-12-25"),"날짜 경과");
});
test("unavailable/stale never treated as healthy",()=>{
 assert.equal(W.toolHealth(null,NOW),"unavailable");assert.equal(W.toolHealth({checked_at:old,status:"fresh"},NOW),"stale");assert.equal(W.toolHealth({checked_at:recently,status:"fresh",complete:false},NOW),"stale");
 assert.equal(W.incidentHealth({status_checked_at:recently,status_error:"HTTP 403"},"status",NOW),"stale");
 assert.equal(W.incidentHealth({status_checked_at:recently},"status",NOW),"fresh");
 assert.equal(W.depHealth({checked_at:recently,coverage:"manual_partial"},NOW),"stale");
 assert.equal(W.incidentKind({id:"1",state:"ongoing"},{active_ids:["1"],history_checked_at:old},NOW),"현재 상태 미확인");
 assert.equal(W.incidentKind({id:"1",state:"ongoing"},{active_ids:["1"],history_checked_at:recently},NOW),"진행");
});
test("safe official hosts, URLs and IDs",()=>{
 assert.equal(W.safeURL("https://user:secret@status.openai.com/",["status.openai.com"]),null);
 assert.equal(W.safeURL("https://status.openai.com.evil.org/",["status.openai.com"]),null);
 assert.equal(W.safeURL("javascript:alert(1)",["status.openai.com"]),null);
 assert.equal(W.releaseURL("https://github.com/a/b/releases/tag/v1","a/b","v2"),null);
 assert.equal(W.releaseURL("https://github.com/a/b/releases/tag/v1","a/b","v1"),"https://github.com/a/b/releases/tag/v1");
 assert.equal(W.safeAdvisory("a/b","GHSA-aaaa-bbbb-cccc"),"https://github.com/a/b/security/advisories/GHSA-aaaa-bbbb-cccc");
 assert.equal(W.safeAdvisory("a/b","bad"),null);
});
test("selected feeds use source-level deduplication and only known scopes",()=>{
 const selected={tools:["A/B","missing/x"],providers:["openai","other"],models:[mk("aws","","x"),mk("aws","","y"),mk("absent","","z")]};
 const f=W.selectedFeeds(selected,{projects:[{name:"A&B",repo:"A/B"}]},{schema:1,sources:[{id:"openai",name:"OpenAI"}]},{schema:1,sources:[{id:"aws",provider:"AWS",scope:"Bedrock"}]});
 assert.equal(f.length,4);assert.equal(f[0].url,"https://notes.restatolabs.com/rss/releases/a/b.xml");assert.equal(f[3].url,"https://notes.restatolabs.com/rss/operations/retirements/aws.xml");
 assert.match(W.opml(f),/A&amp;B/);assert.equal((W.opml(f).match(/xmlUrl=/g)||[]).length,4);
});
test("responsive panels and local DOM IDs",()=>{
 const html=fs.readFileSync("watch.html","utf8"),css=fs.readFileSync("watch.css","utf8"),js=fs.readFileSync("watch.js","utf8");
 assert.match(css,/@media\(max-width:760px\)[^}]*grid-template-columns:minmax\(0,1fr\)/);
 for(const m of js.matchAll(/\$\("([\w-]+)"\)/g))assert.ok(html.includes('id="'+m[1]+'"'),m[1]);
 assert.ok(!/fetch\([^)]*,\s*\{[^}]*method:\s*["']POST/.test(js));
});
