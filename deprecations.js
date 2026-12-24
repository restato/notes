(function(){
"use strict";
const DAY=86400000, validDate=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v+"T00:00:00Z"));
const kstToday=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
const distance=(date,today)=>validDate(date)&&validDate(today)?Math.round((Date.parse(date)-Date.parse(today))/DAY):null;
function category(r,today){
 if(r.date_kind!=="exact"||!validDate(r.deadline))return "unknown";
 if(r.state==="retired"||distance(r.deadline,today)<0)return "past";
 return "upcoming";
}
function rowsFrom(data){
 if(data?.schema!==1||!Array.isArray(data.sources))return [];
 return data.sources.flatMap(s=>Array.isArray(s.rows)?s.rows.filter(r=>r&&typeof r.model==="string").map(r=>({...r,provider:s.provider,scope:s.scope,sourceState:s.error?"stale":"fresh",coverage:s.coverage})):[]);
}
function selectRows(rows,today,view,provider,q){
 const needle=String(q||"").trim().toLowerCase();
 return rows.filter(r=>(provider==="all"||r.provider===provider)&&(view==="all"||category(r,today)===view)&&(!needle||[r.model,r.provider,r.scope,r.context,r.replacement,...(r.regions||[])].join(" ").toLowerCase().includes(needle)))
 .sort((a,b)=>{
  const ad=a.deadline||"9999",bd=b.deadline||"9999";
  return (view==="past"?bd.localeCompare(ad):ad.localeCompare(bd))||String(a.provider).localeCompare(String(b.provider))||a.model.localeCompare(b.model);
 });
}
function summary(rows,today){
 const upcoming=rows.filter(r=>category(r,today)==="upcoming");
 return {next30:upcoming.filter(r=>distance(r.deadline,today)<=30).length,next90:upcoming.filter(r=>distance(r.deadline,today)<=90).length,unknown:rows.filter(r=>category(r,today)==="unknown").length};
}
function months(rows,today){
 const date=new Date(today+"T00:00:00Z"),y=date.getUTCFullYear(),m=date.getUTCMonth();
 return Array.from({length:6},(_,i)=>{
  const key=new Date(Date.UTC(y,m+i,1)).toISOString().slice(0,7);
  return {key,count:rows.filter(r=>category(r,today)==="upcoming"&&r.deadline.slice(0,7)===key).length};
 });
}
function safeUrl(raw){
 try{const u=new URL(raw);return u.protocol==="https:"&&["developers.openai.com","platform.claude.com","docs.cloud.google.com","docs.aws.amazon.com"].includes(u.hostname)?u.href:null;}catch{return null;}
}
if(typeof module==="object"&&module.exports){module.exports={validDate,distance,category,rowsFrom,selectRows,summary,months,safeUrl};return;}
if(typeof document==="undefined")return;
const $=id=>document.getElementById(id), make=(tag,cls,value)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(value!==undefined)e.textContent=value;return e;};
const link=(label,url)=>{const safe=safeUrl(url);if(!safe)return make("span","",label);const a=make("a","dep-link",label);a.href=safe;a.target="_blank";a.rel="noopener noreferrer";return a;};
const fmtTime=iso=>{if(!iso)return "정상 관측 없음";const d=new Date(iso);return isNaN(d.valueOf())?"정상 관측 없음":new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",dateStyle:"short",timeStyle:"short"}).format(d)+" KST";};
let all=[],view="upcoming",limit=24,today=kstToday(),sources=[];
function pill(r){
 const c=category(r,today),d=distance(r.deadline,today);
 if(c==="upcoming")return [d===0?"오늘 예정":"D-"+d,d<=30?"urgent":""];
 if(r.state==="retired")return ["종료 명시",""];
 if(c==="past")return ["날짜 경과",""];
 if(r.date_kind==="not_before")return ["최소 보장일",""];
 if(r.state==="announced")return ["종료일 미정",""];
 return [r.state==="legacy"?"레거시 · 미정":"미정 / 미공지",""];
}
function displaySummary(rows){
 const out=$("dep-summary");out.replaceChildren();
 if(!rows.length){out.append(make("p","dep-muted","표시할 공식 관측 자료가 없습니다."));$("dep-timeline").replaceChildren();return;}
 const s=summary(rows,today);
 for(const [label,num,note] of [["30일 이내",s.next30,"확정일 예정"],["90일 이내",s.next90,"확정일 예정"],["미정·최소 보장",s.unknown,"기한 집계 제외"]]){
  const el=make("div","dep-stat");el.append(make("span","dep-muted",label),make("strong","",num+"건"),make("small","dep-muted",note));out.append(el);
 }
 const timeline=$("dep-timeline"),pts=months(rows,today),max=Math.max(1,...pts.map(p=>p.count));
 timeline.replaceChildren(make("h3","","월별 종료 예정 · 관측 건수"));const group=make("div","dep-months");
 for(const p of pts){const col=make("div","dep-month"),track=make("div","dep-month-track"),bar=make("span","dep-month-bar");bar.style.width=(p.count/max*100)+"%";track.append(bar);col.append(make("span","dep-month-value",p.count+"건"),track,make("span","dep-month-label",p.key.slice(2).replace("-",".")));group.append(col);}
 timeline.append(group,make("p","dep-muted","공식 문서에 확정 날짜가 있는 관측만 집계합니다. 리전별 일정은 별도 건이며, 일부 출처 미수집 시 전체 시장 건수가 아닙니다."));
}
function display(){
 const provider=$("dep-provider").value,q=$("dep-search").value, scoped=selectRows(all,today,"all",provider,q),rows=selectRows(all,today,view,provider,q);
 $("dep-count").textContent=rows.length+"개 관측 기록";displaySummary(scoped);
 const list=$("dep-list");list.replaceChildren();
 for(const r of rows.slice(0,limit)){
  const item=make("article","dep-row"),date=make("div","dep-date",r.deadline||"날짜 미정"),[label,style]=pill(r);
  date.append(make("small","",r.date_kind==="not_before"?"이 날짜보다 빠르지 않음":"공식 문서 표기"));
  date.append(make("span","dep-state "+style,label));
  const body=make("div","dep-row-main"),title=make("div","dep-row-title");
  title.append(make("span","dep-provider",r.provider),make("span","dep-model",r.model));body.append(title,make("p","dep-row-meta",r.scope+(r.context?" · "+r.context:"")));
  if(r.notice)body.append(make("p","dep-row-meta","공지/Legacy 날짜 "+r.notice));
  if(r.replacement)body.append(make("p","dep-row-meta","공식 문서 대체 안내: "+r.replacement));
  if(r.regions?.length){const d=make("details","dep-regions");d.append(make("summary","",r.regions.length+"개 적용 리전"+(r.regions.includes("ap-northeast-2")?" · 서울 포함":"")),make("div","",r.regions.join(", ")));body.append(d);}
  if(r.coverage==="manual_partial")body.append(make("p","dep-row-meta","공식 문서 수동 확인 · 일부 기록"));
  else if(r.sourceState==="stale")body.append(make("p","dep-row-meta","이전 정상 관측 · 최신 확인 실패"));
  body.append(link("공식 원문",r.source_url));item.append(date,body);list.append(item);
 }
 if(!rows.length)list.append(make("p","dep-muted",all.length?"이 조건에 해당하는 관측 기록이 없습니다. 출처의 누락 여부를 확인하세요.":"일정 확인에 필요한 데이터가 아직 없습니다."));
 $("dep-more").hidden=rows.length<=limit;
}
function showSources(){
 const list=$("dep-source-list");list.replaceChildren();
 for(const s of sources){
  const info=make("div",""),h=make("strong","",s.provider+" · ");h.append(link(s.scope,s.url));info.append(h,make("p","",fmtTime(s.checked_at)+" · 기록 "+(s.rows?.length||0)+"건"));
  let badge=s.coverage==="manual_partial"?"수동 확인 · 부분":s.error?(s.checked_at?"이전 데이터":"수집 실패"):"정상";
  const status=make("span","dep-source-badge "+(!s.error?"ok":""),badge);if(s.error)info.append(make("p","","최신 자동 확인 실패 · "+fmtTime(s.attempted_at)));
  const line=make("div","dep-source");line.append(info,status);list.append(line);
 }
 if(!sources.length)list.append(make("p","dep-muted","출처별 수집 상태를 확인할 수 없습니다."));
}
document.querySelectorAll(".dep-tabs button").forEach(b=>b.addEventListener("click",()=>{view=b.dataset.view;document.querySelectorAll(".dep-tabs button").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));limit=24;display();}));
$("dep-provider").addEventListener("change",()=>{limit=24;display();});
$("dep-search").addEventListener("input",()=>{limit=24;display();});
$("dep-more").addEventListener("click",()=>{limit+=24;display();});
fetch("deprecations-data.json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(d=>{
 sources=d.schema===1&&Array.isArray(d.sources)?d.sources:[];all=rowsFrom(d);let fresh=sources.filter(s=>!s.error&&s.coverage==="official_table").length;
 $("dep-status").textContent=sources.length?("자동 정상 "+fresh+"/"+sources.length+" 출처 · 확인 "+fmtTime(d.generated_at)+(fresh!==sources.length?" · 부분/이전 기록 포함":"")):"공식 데이터 미수집";
 display();showSources();
}).catch(()=>{$("dep-status").textContent="공식 데이터 불러오기 실패 · 종료 일정 미확인";display();showSources();});
})();
