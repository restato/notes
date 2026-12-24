const test=require("node:test");
const assert=require("node:assert/strict");
const {feedPath,providerPath}=require("../subscribe.js");
test("existing release paths preserved and security paths normalized",()=>{
 assert.equal(feedPath("BerriAI/litellm"),"rss/releases/berriai/litellm.xml");
 assert.equal(feedPath("BerriAI/litellm","security"),"rss/operations/security/berriai/litellm.xml");
 for(const unsafe of ["../foo","foo/..","foo/bar/baz","foo/<bar>","foo/bar?x=evil","https://evil.com"]){assert.equal(feedPath(unsafe,"security"),null);}
});
test("official provider IDs route correctly",()=>{
 assert.equal(providerPath("incidents","google"),"rss/operations/incidents/google.xml");
 assert.equal(providerPath("retirements","google-cloud"),"rss/operations/retirements/google-cloud.xml");
 assert.equal(providerPath("retirements","google-open"),"rss/operations/retirements/google-open.xml");
 assert.equal(providerPath("retirements","google"),null);
 assert.equal(providerPath("incidents","../evil"),null);
});
