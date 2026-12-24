const test=require('node:test'),assert=require('node:assert/strict');
const {filtered,providers,history}=require('../gpu-market.js');
const offer=(props={})=>({model:'H100',memory:'80GB',count:8,market:'instant',provider:'a',tier:'',state:'reported',price:2,...props});
test('exact model, VRAM, count and market',()=>assert.equal(filtered([offer(),offer({memory:'94GB'}),offer({count:1}),offer({market:'spot'})],'H100','80GB',8,'instant').length,1));
test('reported stock preferred to cheaper qualitative estimate',()=>assert.equal(providers([offer({state:'low',price:1}),offer()])[0].price,2));
test('select cheapest per provider/tier, not sum counts',()=>assert.equal(providers([offer(),offer({price:3}),offer({tier:'secure',price:4})]).length,2));
test('unknown/absent data is not zero price or zero availability',()=>assert.deepEqual(history([{date:'2026-12-25',groups:{}}],'id'),[{date:'2026-12-25',min:null,providers:null}]));
