(function(){
 "use strict";
 const validId=id=>typeof id==="string"&&/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(id)&&id.split("/").every(x=>x!=="."&&x!=="..");
 const num=x=>Number.isInteger(x)&&x>=0;
 const iso=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!Number.isNaN(Date.parse(x));
 const earlier=(date,days)=>new Date(Date.parse(date+"T00:00:00Z")-days*86400000).toISOString().slice(0,10);
 function normalized(data){return (data?.schema===1&&Array.isArray(data.days)?data.days:[]).filter(s=>iso(s.date)).sort((a,b)=>a.date.localeCompare(b.date));}
 function newest(days,kind){
  const rows=new Map();
  for(const day of days){
   for(const x of day[kind]||[]){if(validId(x.id))rows.set(x.id,{...x,date:day.date});}
  }
  if(kind==="models"){
   // Select membership only from the last successful trending list; never treat
   // a model's absence on a subsequent list as zero downloads.
   const day=days.filter(d=>!d.model_error&&(d.models||[]).some(x=>num(x.rank))).at(-1);
   return (day?.models||[]).filter(x=>validId(x.id)&&num(x.rank)).map(x=>({...x,date:day.date}));
  }
  return [...rows.values()];
 }
 function metric(days,kind,row,key){
  if(key==="stars7"||key==="downloads7"){
   const field=key==="stars7"?"stars":"downloads30";
   const base=days.find(d=>d.date===earlier(row.date,7))?.[kind]?.find(x=>x.id===row.id);
   return num(row[field])&&num(base?.[field])?row[field]-base[field]:null;
  }
  return num(row[key])?row[key]:null;
 }
 function rowsFor(days,kind,key,watchIds){
  return newest(days,kind).filter(x=>kind!=="tools"||!watchIds||watchIds.has(x.id)).map(row=>({...row,value:metric(days,kind,row,key)})).sort((a,b)=>{
   if(a.value===null&&b.value===null)return (a.rank??Infinity)-(b.rank??Infinity)||a.id.localeCompare(b.id);
   if(a.value===null)return 1;if(b.value===null)return -1;
   return (key==="rank"?a.value-b.value:b.value-a.value)||a.id.localeCompare(b.id);
  });
 }
 function trend(days,kind,id,field,end){
  const start=earlier(end,29);return days.filter(d=>d.date>=start&&d.date<=end).map(d=>({date:d.date,value:d[kind]?.find(x=>x.id===id)?.[field]})).filter(x=>num(x.value));
 }
 if(typeof module==="object"&&module.exports){module.exports={normalized,newest,metric,rowsFor,trend,earlier};return;}
 if(typeof document==="undefined")return;
 const $=id=>document.getElementById(id), toolMetric=$("radar-tool-metric"),modelMetric=$("radar-model-metric");
 const element=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
 const fmt=new Intl.NumberFormat("ko-KR"), compact=new Intl.NumberFormat("ko-KR",{notation:"compact",maximumFractionDigits:1});
 let days=[],watchIds=null,expanded=false;
 function chart(points,end,label){
  if(points.length<2)return null;
  const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
  svg.setAttribute("viewBox","0 0 86 26");svg.setAttribute("class","radar-spark");svg.setAttribute("role","img");svg.setAttribute("aria-label",label+" 최근 30일 실제 관측 "+points.length+"개");
  const lo=Math.min(...points.map(p=>p.value)),hi=Math.max(...points.map(p=>p.value)),start=Date.parse(earlier(end,29)+"T00:00:00Z");
  let prev=null;
  for(const p of points){
   const x=3+(Date.parse(p.date+"T00:00:00Z")-start)/86400000*80/29,y=hi===lo?13:23-20*(p.value-lo)/(hi-lo);
   // Draw a segment only across consecutive observed days.
   if(prev&&earlier(p.date,1)===prev.date){const line=document.createElementNS(ns,"line");line.setAttribute("x1",prev.x);line.setAttribute("y1",prev.y);line.setAttribute("x2",x);line.setAttribute("y2",y);svg.append(line);}
   const dot=document.createElementNS(ns,"circle");dot.setAttribute("cx",x);dot.setAttribute("cy",y);dot.setAttribute("r","1.7");svg.append(dot);prev={date:p.date,x,y};
  }
  return svg;
 }
 function rowView(row,kind,key,extent){
  const item=element("article","radar-row"),top=element("div","radar-row-top"),a=element("a","radar-name",kind==="tools"?(row.name||row.id):row.id);
  a.href=(kind==="tools"?"https://github.com/":"https://huggingface.co/")+row.id;a.target="_blank";a.rel="noopener noreferrer";
  const delta=key==="stars7"||key==="downloads7";
  const value=element("strong","radar-value",row.value===null?"—":key==="rank"?"#"+row.value:(delta&&row.value>0?"+":"")+compact.format(row.value));
  if(row.value!==null){value.title=(delta&&row.value>0?"+":"")+fmt.format(row.value);if(delta&&row.value<0)value.classList.add("radar-negative");if(delta&&row.value>0)value.classList.add("radar-positive");}
  top.append(a,value);item.append(top);
  const info=element("div","radar-row-info");
  const latest=days.at(-1)?.date;let detail=kind==="models"?"트렌딩 #"+row.rank:"";
  if(row.date!==latest)detail+=(detail?" · ":"")+"관측 "+row.date;
  else if(row.value===null)detail+=(detail?" · ":"")+(delta?"7일 전 기록 없음":"지표 미확인");
  if(detail)info.append(element("span","",detail));
  const spark=key==="rank"?null:chart(trend(days,kind,row.id,key==="stars7"?"stars":key==="downloads7"?"downloads30":key,row.date),row.date,row.id);
  if(spark)info.append(spark);
  if(info.childNodes.length)item.append(info);
  if(row.value!==null&&key!=="rank"){
   const track=element("div","radar-track"),bar=element("span","radar-bar");
   bar.style.width=(extent?Math.abs(row.value)/extent*100:0)+"%";
   if(row.value<0)bar.classList.add("radar-bar-negative");
   track.append(bar);track.setAttribute("aria-hidden","true");item.append(track);
  }
  return item;
 }
 function render(){
  const latest=days.at(-1);
  $("radar-date").textContent=latest?"수집 "+latest.date+" KST"+(latest.github_errors?.length||latest.model_error?" · 일부 수집 실패":""):"아직 수집된 기록 없음";
  for(const [kind,key,target,caption] of [["tools",toolMetric.value,$("radar-tools"),$("radar-tool-caption")],["models",modelMetric.value,$("radar-models"),$("radar-model-caption")]]){
   const rows=rowsFor(days,kind,key,watchIds),valid=rows.filter(x=>x.value!==null),extent=Math.max(1,...valid.map(x=>Math.abs(x.value)));
   let desc=kind==="tools"?"Watchlist "+rows.length+"개":"최근 정상 트렌딩 "+rows.length+"개";
   if(kind==="models"&&rows.length&&rows[0].date!==latest?.date)desc+=" · "+rows[0].date+" 관측";
   if(key==="stars7"||key==="downloads7")desc+=" · 정확히 7일 전과 비교 "+valid.length+"개"+(key==="downloads7"?" (30일 값의 차이)":"");
   else if(key==="releases30")desc+=" · 정식 버전";
   caption.textContent=desc;
   target.replaceChildren(...rows.slice(0,kind==="models"&&!expanded?8:rows.length).map(row=>rowView(row,kind,key,extent)));
   if(!rows.length)target.append(element("p","trends-hint","수집된 지표가 없습니다."));
   else if(!valid.length)target.prepend(element("p","radar-baseline","비교에 필요한 관측이 아직 부족합니다. 기록이 쌓이면 자동으로 표시합니다."));
   if(kind==="models"){$("radar-more").hidden=rows.length<=8;$("radar-more").textContent=expanded?"접기":"모델 "+(rows.length-8)+"개 더보기";}
  }
 }
 toolMetric.addEventListener("change",render);modelMetric.addEventListener("change",render);
 $("radar-more").addEventListener("click",()=>{expanded=!expanded;render();});
 const read=url=>fetch(url,{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("unavailable");return r.json();});
 Promise.all([read("radar-history.json"),read("watchlist.json").catch(()=>null)]).then(([data,watch])=>{
  days=normalized(data);if(Array.isArray(watch?.projects))watchIds=new Set(watch.projects.map(x=>x.repo));render();
 }).catch(()=>{$("radar-date").textContent="지표를 불러오지 못했습니다.";});
})();
