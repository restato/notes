const test=require('node:test'),assert=require('node:assert/strict');
const D=require('../deprecations.js');
const date='2026-12-25';
const r=(o={})=>({model:'sample',provider:'OpenAI',deadline:'2027-01-10',date_kind:'exact',state:'announced',regions:[],...o});
test('date classification distinguishes minimum guarantee and past announcement',()=>{
 assert.equal(D.category(r(),date),'upcoming');
 assert.equal(D.category(r({date_kind:'not_before'}),date),'unknown');
 assert.equal(D.category(r({deadline:'2026-12-24'}),date),'past');
 assert.equal(D.category(r({state:'retired'}),date),'past');
 assert.equal(D.category(r({deadline:null,date_kind:'unknown'}),date),'unknown');
});
test('monthly counts ignore non-exact and past records',()=>{
 const rows=[r(),r({deadline:'2027-02-02'}),r({date_kind:'not_before'}),r({deadline:'2026-12-24'})];
 assert.deepEqual(D.summary(rows,date),{next30:1,next90:2,unknown:1});
 assert.equal(D.months(rows,date)[1].count,1);
 assert.equal(D.months(rows,date)[2].count,1);
});
test('region filter, provider, stale data annotation and safety',()=>{
 const rows=D.rowsFrom({schema:1,sources:[{provider:'AWS',scope:'Bedrock',coverage:'manual_partial',error:'HTTPError',rows:[r({regions:['ap-northeast-2']})]}]});
 assert.equal(D.selectRows(rows,date,'upcoming','AWS','AP-NORTHEAST-2').length,1);
 assert.equal(rows[0].sourceState,'stale');
 assert.equal(D.rowsFrom({schema:1,sources:[]}).length,0);
 assert.equal(D.safeUrl('javascript:alert(1)'),null);
 assert.equal(D.safeUrl('https://docs.aws.amazon.com.evil.example/'),null);
 assert.ok(D.safeUrl('https://docs.aws.amazon.com/bedrock/latest/userguide/model-lifecycle.html'));
});
