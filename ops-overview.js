(function(){
"use strict";
const parsed=t=>typeof t==="string"?Date.parse(t):NaN;
const fresh=(t,maxHours,now)=>Number.isFinite(parsed(t))&&now-parsed(t)>=0&&now-parsed(t)<=maxHours*3600000;
function statusSummary(data,now){
 const sources=Array.isArray(data?.sources)?data.sources:[];
 const observed=sources.filter(s=>!s.history_error&&fresh(s.history_checked_at,3,now));
 if(!observed.length)return "최근 조회된 공개 피드 없음";
 const count=observed.reduce((n,s)=>n+(Array.isArray(s.active_ids)?new Set(s.active_ids).size:0),0);
 return "조회된 진행 공지 "+count+"건 · 피드 "+observed.length+"/"+sources.length+"곳";
}
function securitySummary(data,now){
 const sources=Array.isArray(data?.projects)?data.projects:[];
 const observed=sources.filter(s=>s.status==="fresh"&&fresh(s.checked_at,48,now));
 if(!observed.length)return "최근 전체 수집된 저장소 없음";
 const cutoff=now-30*86400000,ids=new Set();
 for(const s of observed) for(const a of s.advisories||[]) if(typeof a.id==="string"&&parsed(a.published)>=cutoff&&parsed(a.published)<=now)ids.add(a.id);
 return "최근 30일 공개 권고 "+ids.size+"건 · 전체 수집 "+observed.length+"/"+sources.length+"곳";
}
function retirementSummary(data,now){
 const sources=Array.isArray(data?.sources)?data.sources:[];
 // No date-based promise if there is no usable published record. Include manual
 // partial records only while recent; mark coverage rather than hiding it.
 const observed=sources.filter(s=>fresh(s.checked_at,7*24,now)&&Array.isArray(s.rows)&&s.rows.length);
 if(!observed.length)return "최근 확인된 일정 없음";
 const today=new Date(now+9*3600000).toISOString().slice(0,10),max=new Date(Date.parse(today)+30*86400000).toISOString().slice(0,10);
 const keys=new Set();
 for(const s of observed) for(const row of s.rows){
  if(row.date_kind==="exact"&&typeof row.deadline==="string"&&row.deadline>=today&&row.deadline<=max&&row.state!=="retired")keys.add([s.id,row.model,row.deadline].join("|"));
 }
 const full=observed.filter(s=>!s.error&&s.coverage==="official_table").length;
 return "30일 내 명시 종료일 "+keys.size+"건 · 자동 확인 "+full+"/"+sources.length+"개 출처";
}
if(typeof module==="object"&&module.exports){module.exports={statusSummary,securitySummary,retirementSummary};return;}
if(typeof document==="undefined")return;
for(const [id,file,summary] of [["ops-status-preview","incidents-data.json",statusSummary],["ops-security-preview","security-data.json",securitySummary],["ops-deprecation-preview","deprecations-data.json",retirementSummary]]){
 const target=document.getElementById(id);if(!target)continue;
 fetch(file,{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("unavailable");return r.json();}).then(d=>{
  if(d.schema!==1)throw Error("unavailable");target.textContent=summary(d,Date.now());
 }).catch(()=>{target.textContent="수집 정보 미확인";});
}
})();
