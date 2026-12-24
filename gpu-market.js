(function(){
"use strict";
const good=x=>typeof x==="number"&&Number.isFinite(x)&&x>0;
const status={reported:"수량 보고",high:"높음",medium:"보통",low:"낮음",none:"없음",unknown:"미확인"};
const score={reported:0,high:1,medium:2,low:3,unknown:4,none:5};
function filtered(rows,model,memory,count,market){return rows.filter(r=>r.model===model&&r.memory===memory&&r.count===count&&r.market===market&&good(r.price));}
function providers(rows){
 const groups=new Map();
 for(const r of rows){
  const key=JSON.stringify([r.provider,r.tier]);
  const previous=groups.get(key);
  if(!previous||(score[r.state]??9)<(score[previous.state]??9)||score[r.state]===score[previous.state]&&r.price<previous.price)groups.set(key,r);
 }
 return [...groups.values()].sort((a,b)=>(score[a.state]??9)-(score[b.state]??9)||a.price-b.price||a.provider.localeCompare(b.provider));
}
function history(days,key){return days.slice(-30).map(d=>{
 const g=d.groups?.[key];return {date:d.date,min:good(g?.min)?g.min:null,providers:Number.isInteger(g?.providers)?g.providers:null};
});}
if(typeof module==="object"&&module.exports){module.exports={filtered,providers,history};return;}
if(typeof document==="undefined")return;
const $=id=>document.getElementById(id);
const e=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
const fmt=v=>"$"+v.toFixed(3).replace(/0$/,"");
const model=$("gpu-filter-model"),memory=$("gpu-filter-memory"),count=$("gpu-filter-count"),market=$("gpu-filter-market");
const preferred=["H100","H200","B200","B300","A100","L40S","L4","PRO6000","RTX5090","RTX4090","MI300X"];
const preferredMemory={H100:"80GB",H200:"141GB",B200:"180GB",A100:"80GB",L4:"24GB",L40S:"48GB",PRO6000:"96GB",RTX5090:"32GB",RTX4090:"24GB",MI300X:"192GB"};
let data,rows=[];
function optionList(select,values,preferredValue){
 const old=select.value;
 select.replaceChildren(...values.map(v=>{const o=e("option","",v);o.value=v;return o;}));
 if(values.includes(preferredValue))select.value=preferredValue;else if(values.includes(old))select.value=old;
}
function memoryList(reset=false){
 const values=[...new Set(rows.filter(r=>r.model===model.value).map(r=>r.memory))].sort((a,b)=>(parseFloat(b)||-1)-(parseFloat(a)||-1)||a.localeCompare(b));
 optionList(memory,values,reset?preferredMemory[model.value]:null);
}
const ns="http://www.w3.org/2000/svg";
function svgEl(tag,attr){const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attr))n.setAttribute(k,v);return n;}
function trendChart(points,key,label,format){
 const box=e("div","gpu-history-card");box.append(e("h4","",label));
 const valid=points.filter(p=>p[key]!==null);
 if(!valid.length){box.append(e("p","gpu-note","아직 확인된 관측 없음"));return box;}
 const last=valid.at(-1);box.append(e("strong","gpu-number",format(last[key])));
 if(valid.length<2){box.append(e("p","gpu-note","첫 관측 · "+last.date));return box;}
 const vals=valid.map(p=>p[key]),lo=Math.min(...vals),hi=Math.max(...vals);
 const svg=svgEl("svg",{viewBox:"0 0 300 85",role:"img","aria-label":label+" 추이, 실제 관측 "+valid.length+"일"});
 const start=Date.parse(points[0].date),end=Date.parse(points.at(-1).date);
 let prev=null;
 for(const p of points){
  if(p[key]===null){prev=null;continue;}
  const x=10+280*(Date.parse(p.date)-start)/Math.max(86400000,end-start),y=hi===lo?42:72-60*(p[key]-lo)/(hi-lo);
  if(prev&&Date.parse(p.date)-Date.parse(prev.date)===86400000)svg.append(svgEl("line",{x1:prev.x,y1:prev.y,x2:x,y2:y,stroke:"currentColor","stroke-width":2}));
  const dot=svgEl("circle",{cx:x,cy:y,r:3,fill:"currentColor"}),title=svgEl("title",{});title.textContent=p.date+" "+format(p[key]);dot.append(title);svg.append(dot);prev={x,y,date:p.date};
 }
 box.append(svg,e("p","gpu-note",points[0].date+" ~ "+points.at(-1).date));return box;
}
function render(){
 const selection=filtered(rows,model.value,memory.value,Number(count.value),market.value), group=providers(selection);
 const confirmed=group.filter(r=>r.state==="reported"),indic=group.filter(r=>["high","medium","low"].includes(r.state));
 const known=confirmed.slice().sort((a,b)=>a.price-b.price), best=known[0], extent=Math.max(1,...known.map(r=>r.price));
 const providerCount=arr=>new Set(arr.map(r=>r.provider)).size;
 const summary=$("gpu-summary");summary.replaceChildren();
 for(const [label,val] of [["수량 보고 공급사",providerCount(confirmed)+"곳"],["재고 신호 공급사",providerCount(indic.filter(r=>!confirmed.some(c=>c.provider===r.provider)))+"곳"],["보고 수량 있는 최저 단가",best?fmt(best.price):"—"]]){
  const card=e("div","gpu-stat");card.append(e("span","gpu-note",label),e("strong","gpu-number",val));summary.append(card);
 }
 const result=$("gpu-result");result.replaceChildren();
 if(!group.length){result.append(e("p","gpu-note","선택 조건의 공개 매물 정보가 없습니다. 품절로 단정할 수 없습니다."));}
 else{
  for(const r of group){
   const item=e("article","gpu-market-row"),head=e("div","gpu-market-head"),name=e("div","gpu-market-name",r.provider+(r.tier?" · "+r.tier:""));
   name.append(e("small","gpu-note",r.region+" · "+r.memory+" · "+r.count+"장"));
   const right=e("div","gpu-market-price",fmt(r.price)+"/GPU·h");
   right.append(e("small","gpu-note",r.count+"장 총 "+fmt(r.price*r.count)+"/h"));
   head.append(name,right);item.append(head);
   const label=e("div","gpu-status-line");label.append(e("span","gpu-stock gpu-stock-"+r.state,status[r.state]||"미확인"));
   if(r.state==="reported")label.append(e("span","gpu-note","해당 매물 API 표시 수량 "+r.quantity));
   else if(["high","medium","low"].includes(r.state))label.append(e("span","gpu-note","정성 신호 · 정확한 수량 미공개"));
   else label.append(e("span","gpu-note","참고 단가 · 확보 미확인"));
   item.append(label);
   if(r.state==="reported"){const track=e("div","gpu-price-track"),bar=e("span","");bar.style.width=(r.price/extent*100)+"%";track.append(bar);item.append(track);if(best===r)item.classList.add("gpu-best");}
   result.append(item);
  }
 }
 const p=history(data.days||[],[model.value,memory.value,count.value,market.value].join("|"));
 $("gpu-history").replaceChildren(trendChart(p,"min","30일 최저 단가 · $/GPU·h",fmt),trendChart(p,"providers","30일 수량 보고 공급사",v=>v+"곳"));
 $("gpu-results-label").textContent=model.value+" · "+memory.value+" · "+count.value+"장 "+(market.value==="instant"?"온디맨드":"Spot");
}
model.addEventListener("change",()=>{memoryList(true);render();});
for(const s of [memory,count,market])s.addEventListener("change",render);
fetch("gpu-market.json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("unavailable");return r.json();}).then(d=>{
 if(d.schema!==1||!Array.isArray(d.latest?.rows)||!d.latest.rows.length)throw Error("no observations");
 data=d;rows=d.latest.rows;
 const when=new Date(d.latest.checked_at),age=(Date.now()-when.valueOf())/3600000;
 $("gpu-market-date").textContent="관측 "+new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",dateStyle:"medium",timeStyle:"short"}).format(when)+" KST"+(d.error?" · 최신 수집 실패":age>6?" · 오래된 관측":"");
 $("gpu-market-source-count").textContent=new Set(rows.map(r=>r.provider)).size+"개 공급사의 공개 시장 정보";
 optionList(model,preferred.filter(m=>rows.some(r=>r.model===m)),"H100");memoryList(true);render();
 $("gpu-market-controls").hidden=false;
}).catch(()=>{$("gpu-market-date").textContent="아직 정상 수집된 시장 데이터가 없습니다.";});
})();
