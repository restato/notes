(function(){
"use strict";
const REPO=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/,GHSA=/^GHSA-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/;
const levels={critical:"심각",high:"높음",medium:"보통",low:"낮음",unknown:"미확인"};
const patchLabels={reported:"패치 버전 명시",partial:"패치 일부 명시",unknown:"패치 정보 미기재"};
const validTime=t=>typeof t==="string"&&Number.isFinite(Date.parse(t));
function safeRepo(id){return typeof id==="string"&&REPO.test(id)&&id.split("/").every(x=>x!=="."&&x!=="..");}
function validProjects(data){
 return data?.schema===1&&Array.isArray(data.projects)?data.projects.filter(p=>safeRepo(p.repo)&&Array.isArray(p.advisories)):[];
}
function advisoryRows(projects){
 return projects.flatMap(p=>p.advisories.filter(a=>GHSA.test(a.id)&&validTime(a.published)).map(a=>({
  ...a,repo:p.repo,name:p.name||p.repo,severity:Object.hasOwn(levels,a.severity)?a.severity:"unknown",
  patch:Object.hasOwn(patchLabels,a.patch)?a.patch:"unknown",affected:Array.isArray(a.affected)?a.affected:[],
  href:"https://github.com/"+p.repo+"/security/advisories/"+a.id
 }))).sort((a,b)=>Date.parse(b.published)-Date.parse(a.published)||a.id.localeCompare(b.id));
}
function matches(row,filters,now=Date.now()){
 if(filters.repo!=="all"&&row.repo!==filters.repo)return false;
 if(filters.severity==="serious"&&!["critical","high"].includes(row.severity))return false;
 if(!["all","serious"].includes(filters.severity)&&row.severity!==filters.severity)return false;
 if(filters.patch!=="all"&&row.patch!==filters.patch)return false;
 if(filters.period!=="all"&&Date.parse(row.published)<now-Number(filters.period)*86400000)return false;
 const search=String(filters.search||"").toLowerCase().trim();
 if(!search)return true;
 const fields=[row.id,row.cve,row.name,row.repo,...row.affected.flatMap(v=>[v.package,v.ecosystem,v.range,v.fixed])].filter(Boolean);
 return fields.some(v=>String(v).toLowerCase().includes(search));
}
function status(p,now=Date.now()){
 if(!validTime(p.checked_at))return "unavailable";
 if(p.status==="partial"||p.complete===false)return "partial";
 return p.status==="fresh"&&now-Date.parse(p.checked_at)<=36*3600000?"fresh":"stale";
}
function stats(rows){return [rows.length,rows.filter(r=>["critical","high"].includes(r.severity)).length,rows.filter(r=>r.patch!=="reported").length];}
if(typeof module==="object"&&module.exports){module.exports={validProjects,advisoryRows,matches,status,stats};return;}
if(typeof document==="undefined")return;
const $=id=>document.getElementById(id), el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
const date=iso=>validTime(iso)?new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(iso)):"미관측";
const timestamp=iso=>validTime(iso)?new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",dateStyle:"medium",timeStyle:"short"}).format(new Date(iso))+" KST":"미관측";
const controls=["sec-repo","sec-severity","sec-patch","sec-period","sec-search"].map($);
let projects=[],rows=[],limit=20,availableCount=0;
function packageView(v){
 const line=el("div","security-package"), pkg=el("strong","",v.package||"패키지 미기재");
 pkg.append(el("small","",v.ecosystem||"생태계 미기재"));
 const range=el("span","");range.append(el("small","","영향 버전"),el("b","",v.range||"미기재"));
 const fixed=el("span","");fixed.append(el("small","","패치 버전"),el("b","",v.fixed||"미기재"));
 line.append(pkg,range,fixed);return line;
}
function rowView(row){
 const article=el("article","security-row");
 const top=el("div","security-row-top"),meta=el("div","security-row-meta");
 meta.append(el("span","security-badge security-badge-"+row.severity,levels[row.severity]),el("strong","",row.name),el("span","","공개 "+date(row.published)));
 if(typeof row.score==="number"&&Number.isFinite(row.score))meta.append(el("span","","CVSS "+row.score.toFixed(1)));
 const fix=el("span","security-fix"+(row.patch==="reported"?"":" security-fix-unknown"),patchLabels[row.patch]);
 top.append(meta,fix);
 const link=el("a","security-link",row.id+(row.cve?" · "+row.cve:"")+" ↗");link.href=row.href;link.target="_blank";link.rel="noopener noreferrer";
 article.append(top,link);
 const cwes=Array.isArray(row.categories)?row.categories.filter(c=>c?.id).map(c=>c.name||c.id):[];
 if(cwes.length)article.append(el("p","security-type",cwes.join(" · ")));
 const list=el("div","security-affected");
 for(const v of row.affected.slice(0,4))list.append(packageView(v));
 if(row.affected.length>4){
  const detail=el("details","security-extra");detail.append(el("summary","","영향 범위 "+(row.affected.length-4)+"개 더 보기"));
  for(const v of row.affected.slice(4))detail.append(packageView(v));
  list.append(detail);
 }
 if(!row.affected.length)list.append(el("p","security-note","영향 패키지·버전 정보 미기재. 원문 확인이 필요합니다."));
 article.append(list);return article;
}
function render(){
 const f={repo:controls[0].value,severity:controls[1].value,patch:controls[2].value,period:controls[3].value,search:controls[4].value};
 const list=rows.filter(r=>matches(r,f)),summary=$("sec-stats");summary.replaceChildren();
 const scoped=projects.filter(p=>f.repo==="all"||p.repo===f.repo);
 const observations=scoped.filter(p=>status(p)!=="unavailable").length;
 const incomplete=scoped.some(p=>["partial","unavailable"].includes(status(p)));
 const values=stats(list);
 [incomplete?"관측된 권고 (일부)":"공개 권고","심각 · 높음","패치 정보 일부·미기재"].forEach((label,i)=>{
  const c=el("div","security-stat");c.append(el("span","",label),el("strong","",observations?values[i].toLocaleString("ko-KR")+"건":"—"));summary.append(c);
 });
 $("sec-count").textContent=observations?list.length.toLocaleString("ko-KR")+"건"+(incomplete?" 관측 (일부)":"")+" · "+Math.min(limit,list.length)+"건 표시":"미관측";
 const result=$("sec-results");result.replaceChildren();
 if(!observations){result.append(el("p","security-empty","정상 수집 기록이 없습니다. 공개 권고를 미확인 상태로 표시합니다."));}
 else if(!list.length)result.append(el("p","security-empty","조회된 데이터에서 선택한 조건의 권고를 찾지 못했습니다. 보안 위험이 없음을 의미하지 않습니다."));
 else for(const row of list.slice(0,limit))result.append(rowView(row));
 $("sec-more").hidden=list.length<=limit;$("sec-more").textContent="더 보기 ("+(list.length-Math.min(list.length,limit))+"건 남음)";
}
function renderSources(){
 const target=$("sec-projects");target.replaceChildren();
 const repoSelect=controls[0]; for(const p of projects){
  const option=el("option","",p.name||p.repo);option.value=p.repo;repoSelect.append(option);
  const line=el("div","security-project"),info=el("div"),a=el("a","",p.name||p.repo);
  a.href="https://github.com/"+p.repo+"/security/advisories";a.target="_blank";a.rel="noopener noreferrer";
  const s=status(p), label={fresh:"정상",stale:"이전 관측",partial:"일부 조회",unavailable:"미관측"}[s];
  info.append(a,el("small","",timestamp(p.checked_at)));
  const flag=el("div","security-flag security-flag-"+s,label+(s!=="unavailable"?" · "+p.advisories.length+"건"+(s==="partial"?" 관측":""):""));line.append(info,flag);target.append(line);
 }
 const fresh=projects.filter(p=>status(p)==="fresh").length;
 availableCount=projects.filter(p=>status(p)!=="unavailable").length;
 $("sec-coverage-title").textContent="공식 저장소별 수집 상태 · 정상 "+fresh+"/"+projects.length;
 if(fresh<projects.length)$("sec-coverage").open=true;
}
for(const c of controls)c.addEventListener(c===controls[4]?"input":"change",()=>{limit=20;render();});
$("sec-more").addEventListener("click",()=>{limit+=20;render();});
fetch("security-data.json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("unavailable");return r.json();}).then(data=>{
 projects=validProjects(data);
 if(!projects.length){$("sec-status").textContent="아직 정상 수집된 보안 권고 데이터가 없습니다.";return;}
 rows=advisoryRows(projects);renderSources();render();$("sec-dashboard").hidden=false;
 $("sec-status").textContent="마지막 수집 시도 "+timestamp(data.attempted_at)+" · "+availableCount+"/"+projects.length+"개 저장소 관측 · 매일 갱신";
}).catch(()=>{$("sec-status").textContent="보안 권고 데이터를 불러오지 못했습니다. 원문을 확인하세요.";});
})();
