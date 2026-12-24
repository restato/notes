const test=require("node:test"),assert=require("node:assert/strict");
const {normalized,rowsFor,trend,metric}=require("../radar.js");
const days=normalized({schema:1,days:[
 {date:"2026-12-18",tools:[{id:"a/b",stars:100}],models:[{id:"x/y",rank:1,downloads30:60}]},
 {date:"2026-12-24",tools:[],models:[],model_error:true},
 {date:"2026-12-25",tools:[{id:"a/b",stars:105},{id:"a/c",stars:7}],models:[{id:"x/y",rank:2,downloads30:50},{id:"x/z",rank:1,downloads30:900}]}
]});
test("changes use exact 7-day observations, unknown is not 0",()=>{
 const rows=rowsFor(days,"tools","stars7");
 assert.equal(rows[0].value,5);assert.equal(rows[1].value,null);
 const models=rowsFor(days,"models","downloads7");
 assert.equal(models[0].value,-10);assert.equal(models[1].value,null);
});
test("failed snapshot retains last actual values and dates; gaps are not invented",()=>{
 const failed=days.concat({date:"2026-12-26",tools:[],models:[],model_error:true});
 assert.equal(rowsFor(failed,"models","rank")[0].date,"2026-12-25");
 assert.equal(rowsFor(failed,"tools","stars")[0].date,"2026-12-25");
 assert.deepEqual(trend(failed,"tools","a/b","stars","2026-12-26").map(x=>x.date),["2026-12-18","2026-12-25"]);
});
test("filter tools by watchlist, no external result URLs or rankings by wrong metric",()=>{
 assert.equal(rowsFor(days,"tools","stars",new Set(["a/c"])).length,1);
 assert.equal(rowsFor(days,"models","rank")[0].id,"x/z");
 assert.equal(rowsFor(days,"models","downloads30")[0].value,900);
});
