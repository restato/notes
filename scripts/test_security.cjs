const {test}=require("node:test"),assert=require("node:assert/strict");
const {validProjects,advisoryRows,matches,status,stats}=require("../security.js");
const now=Date.parse("2026-12-25T00:00:00Z");
const advisory={id:"GHSA-aaaa-bbbb-cccc",cve:"CVE-2026-1234",severity:"high",patch:"unknown",published:"2026-12-24T00:00:00Z",affected:[{package:"langgraph-cli",ecosystem:"pip",range:"<2",fixed:null}],url:"https://untrusted.test"};
const project={repo:"org/repo",name:"Repo",status:"fresh",checked_at:"2026-12-24T10:00:00Z",advisories:[advisory]};
const filters={repo:"all",severity:"all",patch:"all",period:"90",search:""};
test("missing or empty source does not imply all safe",()=>{assert.deepEqual(validProjects({schema:1,sources:[]}),[]);assert.equal(status({...project,checked_at:null},now),"unavailable");});
test("source links reconstructed for exact repository and GHSA",()=>{assert.equal(advisoryRows([project])[0].href,"https://github.com/org/repo/security/advisories/GHSA-aaaa-bbbb-cccc");assert.equal(validProjects({schema:1,projects:[{...project,repo:"../evil"}]}).length,0);});
test("filters select exact repository, severity, patch status, search package or ID and published period",()=>{
 const r=advisoryRows([project])[0];assert.equal(matches(r,{...filters,severity:"serious",search:"langgraph-cli"},now),true);assert.equal(matches(r,{...filters,search:"CVE-2026-1234"},now),true);assert.equal(matches(r,{...filters,repo:"other/repo"},now),false);assert.equal(matches(r,{...filters,patch:"reported"},now),false);
 assert.equal(matches({...r,published:"2026-01-01T00:00:00Z"},filters,now),false);
});
test("stale metadata and aggregate unknown patch",()=>{assert.equal(status(project,now),"fresh");assert.equal(status({...project,checked_at:"2026-12-21T00:00:00Z"},now),"stale");assert.equal(status({...project,status:"partial",complete:false},now),"partial");assert.deepEqual(stats(advisoryRows([project])),[1,1,1]);});
