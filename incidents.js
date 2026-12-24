(function(){
"use strict";
const OPEN = new Set(["investigating","identified","monitoring","ongoing"]);
const CLOSED = new Set(["resolved","postmortem","completed"]);
const FRESH = 3*3600000; // hourly target, allow scheduled start/build delays.
const parse = s => (typeof s==="string"?Date.parse(s):NaN);
const fresh = (s, now, part) => !!s && !s[part+"_error"] && Number.isFinite(parse(s[part+"_checked_at"])) && now>=parse(s[part+"_checked_at"])-300000 && now-parse(s[part+"_checked_at"])<=FRESH;
const safe = v => {try{const u=new URL(v);return u.protocol==="https:" && !u.username && !u.password && ["status.openai.com","status.claude.com","status.anthropic.com","status.cloud.google.com","status.aws.amazon.com","health.aws.amazon.com","status.azure.com","azure.status.microsoft"].includes(u.hostname)?u.href:null;}catch(e){return null;}};
function category(r,s,now){
 if(CLOSED.has(r.state))return "resolved";
 if(r.state==="notice")return "notice";
 if(OPEN.has(r.state)&&fresh(s,now,"history")&&(s.active_ids||[]).includes(r.id))return "open";
 return "unknown"; // previously open, now missing/stale, is not inferred resolved.
}
function duration(r){
 const a=parse(r.start),b=parse(r.end);
 return CLOSED.has(r.state)&&Number.isFinite(a)&&Number.isFinite(b)&&b>=a&&r.start_kind!=="published"?Math.floor((b-a)/60000):null;
}
function rowsFor(data,opts={},now=Date.now()){
 const cutoff=now-(opts.days||30)*86400000;
 const query=(opts.query||"").toLowerCase().trim();
 return (data.sources||[]).filter(s=>!opts.provider||opts.provider==="all"||s.id===opts.provider).flatMap(s=>
  (s.incidents||[]).filter(r=>Number.isFinite(parse(r.start))&&parse(r.start)>=cutoff&&parse(r.start)<=now+300000)
   .map(r=>({...r,source:s,category:category(r,s,now)}))
   .filter(r=>(!opts.status||opts.status==="all"||r.category===opts.status)&&(!query||[s.name,r.title,...(r.components||[]),...(r.regions||[])].join(" ").toLowerCase().includes(query))))
   .sort((a,b)=>parse(b.start)-parse(a.start));
}
function recordCounts(data,days,now=Date.now()){
 const rows=rowsFor(data,{days},now);
 return (data.sources||[]).map(s=>({id:s.id,name:s.name,count:s.history_checked_at?rows.filter(r=>r.source.id===s.id).length:null,stale:!fresh(s,now,"history")}));
}
function cardStatus(s,now){
 if(!fresh(s,now,"status"))return [s.status_checked_at?"이전 관측":"수집 미확인","warn"];
 const i=s.current?.indicator;
 return ({none:["공식 전체 정상","good"],minor:["일부 영향","warn"],major:["주요 영향","bad"],critical:["심각한 영향","bad"],maintenance:["점검","warn"],public_ongoing:["진행 공개 공지","warn"],public_no_ongoing:["진행 공개 공지 없음","neutral"],notice_only:["RSS 공지 추적","neutral"]})[i]||["상태 미확인","neutral"];
}
if(typeof module==="object"&&module.exports){module.exports={fresh,category,duration,rowsFor,recordCounts,cardStatus,safe};return;}
if(typeof document==="undefined")return;
const $=id=>document.getElementById(id), e=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
const badge=(label,color)=>e("span","ir-badge"+(color==="neutral"?"":" ir-badge-"+color),label);
const dtf=new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",dateStyle:"medium",timeStyle:"short"});
const date=s=>Number.isFinite(parse(s))?dtf.format(parse(s)):"미확인";
function link(label,url){const n=e("a","",label);const u=safe(url);if(u){n.href=u;n.target="_blank";n.rel="noopener noreferrer";}else return e("span","",label);return n;}
const DUR=m=>m===0?"1분 미만":m>=60?Math.floor(m/60)+"시간 "+(m%60)+"분":m+"분";
let data={schema:1,sources:[]},limit=20;
function renderCards(now){
 const cards=$("ir-current");cards.replaceChildren();
 if(!data.sources.length){cards.append(e("p","ir-note","아직 수집된 공급사 기록이 없습니다."));return;}
 for(const s of data.sources){
  const card=e("article","ir-card"), head=e("div","ir-card-head"),h=e("h3","");h.append(link(s.name,s.url));
  const [label,color]=cardStatus(s,now);head.append(h,badge(label,color));card.append(head,e("p","ir-note",s.scope));
  if(!fresh(s,now,"status"))card.append(e("p","ir-note",s.status_error?"최근 수집 실패 · "+s.status_error:"정상 관측이 지연되었습니다."));
  if(s.status_checked_at)card.append(e("p","ir-observation","상태 확인 "+date(s.status_checked_at)));
  if(s.history_checked_at)card.append(e("p","ir-note","기록 확인 "+date(s.history_checked_at)+(!fresh(s,now,"history")?" · 최신 확인 불가":"")));
  else card.append(e("p","ir-note","기록 수집 미확인"));
  if(s.history_error&&s.history_error!==s.status_error)card.append(e("p","ir-note","기록 수집 실패 · "+s.history_error));
  if(fresh(s,now,"status")&&s.current?.affected?.length){
   card.append(e("p","ir-note",s.current.affected.slice(0,3).map(x=>x.name).join(", ")+(s.current.affected.length>3?" 외 "+(s.current.affected.length-3)+"개":"")));
  }
  const current=fresh(s,now,"history")?(s.active_ids||[]).length:null;
  if(current!==null&&s.kind!=="rss")card.append(e("p","ir-note","조회된 현재 진행 공지 "+current+"건"));
  cards.append(card);
 }
}
function render(){
 const now=Date.now(),days=Number($("ir-period").value), provider=$("ir-provider").value;
 const bars=$("ir-bars");bars.replaceChildren();
 const counts=recordCounts(data,days,now),max=Math.max(1,...counts.map(x=>x.count||0));
 for(const x of counts){
  const row=e("div","ir-bar-row"), name=e("span","",x.name+(x.stale?" *":"")), track=e("span","ir-bar-track"),fill=e("span","ir-bar-fill");
  fill.style.width=(x.count===null?0:x.count/max*100)+"%";track.append(fill);row.append(name,track,e("span","ir-bar-count",x.count===null?"—":x.count));bars.append(row);
 }
 if(!counts.length)bars.append(e("p","ir-note","기록 없음"));
 else if(counts.some(x=>x.stale))bars.append(e("p","ir-note","* 최신 수집 미확인 또는 지연. 이전 기록만 표시합니다."));
 const rows=rowsFor(data,{days,provider,status:$("ir-status").value,query:$("ir-search").value},now);
 $("ir-count").textContent="선택 기간 내 수집 기록 "+rows.length+"건 · 한국 표준시";
 const records=$("ir-records");records.replaceChildren();
 const labels={open:["진행","warn"],resolved:["해결","good"],notice:["RSS 공지","neutral"],unknown:["현재 상태 미확인","neutral"]};
 for(const r of rows.slice(0,limit)){
  const row=e("article","ir-row"),top=e("div","ir-row-top"),meta=e("div","ir-row-meta",r.source.name+" · "+date(r.start));
  const [label,color]=labels[r.category];top.append(meta,badge(label,color));const headline=e("h3","");headline.append(link(r.title,r.url));
  const info=e("p","ir-row-detail");
  if(r.components?.length)info.append(e("span","",r.components.join(", ")));
  if(r.regions?.length)info.append(e("span","",r.regions.slice(0,4).join(", ")+(r.regions.length>4?" 외 "+(r.regions.length-4)+"개":"")));
  if(r.severity&&r.severity!=="unknown")info.append(e("span","","영향 "+r.severity));
  const m=duration(r);if(m!==null)info.append(e("span","",(r.start_kind==="created"?"등록":"보고 시작")+"~해결 "+DUR(m)));
  if(r.category==="resolved"&&r.end)info.append(e("span","","해결 "+date(r.end)));
  row.append(top,headline,info);records.append(row);
 }
 if(!rows.length)records.append(e("p","ir-note","해당 조건의 수집 기록이 없습니다. 공급사 장애가 없었다는 뜻은 아닙니다."));
 $("ir-more").hidden=rows.length<=limit;
}
for(const id of ["ir-period","ir-provider","ir-status","ir-search"])$(id).addEventListener(id==="ir-search"?"input":"change",()=>{limit=20;render();});
$("ir-more").addEventListener("click",()=>{limit+=20;render();});
fetch("incidents-data.json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("fetch");return r.json();}).then(x=>{
 if(x.schema!==1||!Array.isArray(x.sources))throw Error("schema");
 data=x;
 $("ir-checked").textContent=x.checked_at?"최근 수집 시도 "+date(x.checked_at)+" KST":"수집 이력 없음";
 for(const s of data.sources){const o=e("option","",s.name);o.value=s.id;$("ir-provider").append(o);}
 renderCards(Date.now());render();
}).catch(()=>{$("ir-checked").textContent="수집 데이터 미확인";renderCards(Date.now());render();});
})();
