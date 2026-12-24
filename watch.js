(function(){
"use strict";
const DAY=86400000, KEY="notes:operations-watch:v1";
const text=(s,n=180)=>typeof s==="string"&&s.trim()&&s.length<=n?s:null;
const arr=x=>Array.isArray(x)?x:[];
const parse=s=>typeof s==="string"?Date.parse(s):NaN;
const dt=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(parse(s))&&new Date(parse(s)).toISOString().slice(0,10)===s;
const validRepo=s=>typeof s==="string"&&/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(s)&&s.split("/").every(x=>x!=="."&&x!=="..");
const sourceId=s=>typeof s==="string"&&/^[a-z0-9_-]{1,60}$/.test(s);
const modelId=s=>text(s)!==null&&!/[\u0000-\u001f\u007f]/.test(s);
const modelKey=(id,context,model)=>JSON.stringify([id,context||"",model]);
function readModel(key){try{const a=JSON.parse(key);return Array.isArray(a)&&a.length===3&&sourceId(a[0])&&typeof a[1]==="string"&&a[1].length<=180&&modelId(a[2])?a:null;}catch{return null;}}
function sanitize(value){const s=value&&typeof value==="object"&&value.schema===1?value:{};
 const keys=(v,check)=>[...new Set(arr(v).filter(check))].slice(0,300);
 return {schema:1,tools:keys(s.tools,validRepo),providers:keys(s.providers,sourceId),models:keys(s.models,k=>typeof k==="string"&&k.length<800&&readModel(k)!==null)};
}
function decode(raw){try{return sanitize(JSON.parse(raw));}catch{return sanitize(null);}}
function safeURL(raw,hosts){try{const u=new URL(raw);return u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&hosts.includes(u.hostname)?u.href:null;}catch{return null;}}
function releaseURL(raw,repo,tag){
 if(!validRepo(repo)||!text(tag))return null;
 const href=safeURL(raw,["github.com"]);if(!href)return null;
 try{return decodeURIComponent(new URL(href).pathname)==="/"+repo+"/releases/tag/"+tag?href:null;}catch{return null;}
}
const STATUS_HOSTS=["status.openai.com","status.claude.com","status.anthropic.com","status.cloud.google.com","status.aws.amazon.com","health.aws.amazon.com","status.azure.com","azure.status.microsoft"];
const DEP_HOSTS=["developers.openai.com","platform.claude.com","docs.cloud.google.com","docs.aws.amazon.com"];
const safeAdvisory=(repo,id)=>validRepo(repo)&&typeof id==="string"&&/^GHSA-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/.test(id)?"https://github.com/"+repo+"/security/advisories/"+id:null;
function sources(data,key){return data?.schema===1?arr(data[key]).filter(s=>s&&typeof s==="object"):[];}
function observed(s,field,now,hours,error=false){
 if(!s||!Number.isFinite(parse(s[field])))return "unavailable";
 return error||now-parse(s[field])>hours*3600000||parse(s[field])>now+300000?"stale":"fresh";
}
function toolHealth(s,now){return observed(s,"checked_at",now,36,s?.status!=="fresh"||s?.complete===false);}
function incidentHealth(s,part,now){return observed(s,part+"_checked_at",now,3,!!s?.[part+"_error"]);}
function depHealth(s,now){return observed(s,"checked_at",now,36,!!s?.error||s?.coverage!=="official_table");}
function depCatalog(data){
 return sources(data,"sources").filter(s=>sourceId(s.id)).flatMap(s=>arr(s.rows).filter(r=>r&&modelId(r.model)&&(!r.context||text(r.context))).map(r=>({...r,source:s,key:modelKey(s.id,r.context||"",r.model)})));
}
function modelChoices(data){
 const groups=new Map();for(const s of sources(data,"sources").filter(s=>sourceId(s.id))){
  const contexts=new Set(arr(s.rows).map(r=>r?.context||"").filter(c=>typeof c==="string"&&c.length<=180));
  if(!contexts.size)contexts.add("");
  for(const c of contexts){const key=JSON.stringify([s.id,c]);groups.set(key,{key,id:s.id,context:c,label:(s.provider||s.id)+" · "+(s.scope||s.id)+(c?" · "+c:"")});}
 }
 return [...groups.values()];
}
function exactModelRows(rows,key){return rows.filter(r=>r.key===key);}
function releases(s){return arr(s?.releases).filter(r=>r&&dt(r.date)&&!r.reference&&releaseURL(r.url,s.repo,r.tag)).sort((a,b)=>b.date.localeCompare(a.date)||b.tag.localeCompare(a.tag,undefined,{numeric:true}));}
const OPEN=new Set(["investigating","identified","monitoring","ongoing"]),CLOSED=new Set(["resolved","postmortem","completed"]);
function incidentKind(r,s,now){return CLOSED.has(r.state)?"해결":r.state==="notice"?"공개 공지":OPEN.has(r.state)&&incidentHealth(s,"history",now)==="fresh"&&arr(s.active_ids).includes(r.id)?"진행":"현재 상태 미확인";}
function incidentRows(s,days,now){return arr(s?.incidents).filter(r=>r&&Number.isFinite(parse(r.start))&&parse(r.start)<=now+300000&&(parse(r.start)>=now-days*DAY||(incidentHealth(s,"history",now)==="fresh"&&arr(s.active_ids).includes(r.id)))).sort((a,b)=>Number(incidentKind(b,s,now)==="진행")-Number(incidentKind(a,s,now)==="진행")||parse(b.start)-parse(a.start));}
function advisoryRows(s,days,now){return arr(s?.advisories).filter(r=>r&&safeAdvisory(s.repo,r.id)&&Number.isFinite(parse(r.published))&&parse(r.published)>=now-days*DAY&&parse(r.published)<=now+300000).sort((a,b)=>parse(b.published)-parse(a.published));}
function depKind(r,today){if(r.date_kind!=="exact"||!dt(r.deadline))return r.date_kind==="not_before"&&dt(r.deadline)?"최소 보장일":"정확한 종료일 미정";return r.state==="retired"?"공식 종료":r.deadline<today?"날짜 경과":"종료 예정";}
function modelLabel(key){const a=readModel(key);return a?a[2]:"모델";}
function selectedFeeds(state,watch,incident,dep){
 const base="https://notes.restatolabs.com/", list=[];
 const watched=new Map(arr(watch?.projects).filter(p=>validRepo(p.repo)).map(p=>[p.repo,p.name||p.repo]));
 for(const repo of state.tools.filter(r=>watched.has(r))){const path=repo.toLowerCase()+".xml",name=watched.get(repo);list.push({label:name+" 릴리스",url:base+"rss/releases/"+path},{label:name+" 보안",url:base+"rss/operations/security/"+path});}
 const providers=new Map(sources(incident,"sources").filter(s=>sourceId(s.id)).map(s=>[s.id,s.name||s.id]));
 for(const id of state.providers.filter(i=>providers.has(i)))list.push({label:providers.get(id)+" 장애 공지",url:base+"rss/operations/incidents/"+id+".xml"});
 const docs=new Map(sources(dep,"sources").filter(s=>sourceId(s.id)).map(s=>[s.id,(s.provider||s.id)+" · "+(s.scope||s.id)]));
 for(const id of new Set(state.models.map(readModel).filter(Boolean).map(v=>v[0])))if(docs.has(id))list.push({label:docs.get(id)+" 전체 종료 일정",url:base+"rss/operations/retirements/"+id+".xml"});
 return list;
}
function opml(feeds){const esc=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
 return '<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0"><head><title>노트 운영 워치리스트</title></head><body>'+feeds.map(f=>'<outline type="rss" text="'+esc(f.label)+'" title="'+esc(f.label)+'" xmlUrl="'+esc(f.url)+'"/>').join("")+'</body></opml>';
}
const api={sanitize,decode,readModel,modelKey,safeURL,releaseURL,safeAdvisory,toolHealth,incidentHealth,depHealth,depCatalog,modelChoices,exactModelRows,releases,incidentKind,incidentRows,advisoryRows,depKind,selectedFeeds,opml};
if(typeof module==="object"&&module.exports){module.exports=api;return;}
if(typeof document==="undefined")return;
const $=id=>document.getElementById(id);
const el=(tag,cls,val)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(val!==undefined)e.textContent=val;return e;};
function a(label,url){if(!url)return el("span","",label);const n=el("a","",label);n.href=url;n.target="_blank";n.rel="noopener noreferrer";return n;}
const time=s=>Number.isFinite(parse(s))?new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",dateStyle:"medium",timeStyle:"short"}).format(parse(s))+" KST":"미확인";
const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
const healthLabel=h=>h==="fresh"?"확인":h==="stale"?"이전·부분 수집, 최신 미확인":"수집 미확인";
const badge=(label,kind)=>el("span","watch-badge"+(kind==="warn"?" watch-badge-warn":kind==="good"?" watch-badge-good":""),label);
let state;
try{state=decode(localStorage.getItem(KEY));}catch{state=sanitize(null);$("watch-storage").textContent="브라우저 저장소에 접근할 수 없어 이번 방문에만 선택이 유지됩니다.";}
const data={watch:null,release:null,incidents:null,security:null,dep:null};
let loaded=false;
function save(){try{localStorage.setItem(KEY,JSON.stringify(state));$("watch-storage").textContent="선택을 이 브라우저에 저장했어요.";}catch{$("watch-storage").textContent="저장소에 접근할 수 없어 이번 방문에만 선택이 유지됩니다.";}render();}
function toggle(type,key,on){state[type]=on?[...new Set([...state[type],key])]:state[type].filter(x=>x!==key);state=sanitize(state);save();}
function toolCatalog(){
 const m=new Map();
 for(const p of arr(data.watch?.projects))if(validRepo(p.repo))m.set(p.repo,p.name||p.repo);
 for(const d of [data.release,data.security])for(const p of sources(d,"projects"))if(validRepo(p.repo)&&!m.has(p.repo))m.set(p.repo,p.name||p.repo);
 return m;
}
function incidentCatalog(){return new Map(sources(data.incidents,"sources").filter(s=>sourceId(s.id)).map(s=>[s.id,s]));}
function label(type,key){if(type==="tools")return toolCatalog().get(key)||key;if(type==="providers")return incidentCatalog().get(key)?.name||key;const m=depCatalog(data.dep).find(r=>r.key===key),v=readModel(key);return m?m.model+" · "+(m.source.provider||v[0])+(v[1]?" · "+v[1]:""):modelLabel(key)+" · "+(v?.[0]||"이전 선택")+(v?.[1]?" · "+v[1]:"");}
function chipRender(){const root=$("watch-chips");root.replaceChildren();let n=0;
 for(const type of ["tools","providers","models"])for(const key of state[type]){
  n++;const b=el("button","watch-chip",label(type,key)+" ×");b.type="button";b.setAttribute("aria-label",label(type,key)+" 관심 해제");b.onclick=()=>toggle(type,key,false);root.append(b);
 }
 $("watch-clear").disabled=n===0;
 if(!n)root.append(el("p","watch-note","아직 관심 대상을 선택하지 않았습니다."));}
function option(type,key,main,small){const l=el("label","watch-option"),c=el("input");c.type="checkbox";c.checked=state[type].includes(key);c.onchange=()=>{
 const siblings=state[type];state[type]=c.checked?[...new Set([...siblings,key])]:siblings.filter(v=>v!==key);state=sanitize(state);try{localStorage.setItem(KEY,JSON.stringify(state));$("watch-storage").textContent="선택을 이 브라우저에 저장했어요.";}catch{$("watch-storage").textContent="저장소를 사용할 수 없습니다.";}chipRender();dashboard();renderFeeds();
 };const s=el("span","",main);if(small)s.append(el("small","",small));l.append(c,s);return l;}
function optionsRender(){
 const tools=$("watch-tools"),q=$("watch-tool-search").value.trim().toLowerCase();tools.replaceChildren();
 for(const [repo,name] of toolCatalog())if((name+" "+repo).toLowerCase().includes(q))tools.append(option("tools",repo,name,repo));
 if(!tools.children.length)tools.append(el("p","watch-note",loaded?"일치하는 도구 없음 또는 목록 수집 미확인":"불러오는 중…"));
 const providers=$("watch-providers");providers.replaceChildren();
 for(const [id,s] of incidentCatalog())providers.append(option("providers",id,s.name,s.scope));
 if(!providers.children.length)providers.append(el("p","watch-note",loaded?"공급사 목록 수집 미확인":"불러오는 중…"));
 const select=$("watch-model-source"),prior=select.value;select.replaceChildren();const all=el("option","","모든 공식 문서");all.value="";select.append(all);
 for(const s of modelChoices(data.dep)){const o=el("option","",s.label);o.value=s.key;select.append(o);}
 if([...select.options].some(o=>o.value===prior))select.value=prior;
 modelOptions();
}
function modelOptions(){const root=$("watch-models"),query=$("watch-model-search").value.trim().toLowerCase(),scope=$("watch-model-source").value;root.replaceChildren();const uniq=new Map();
 for(const r of depCatalog(data.dep)){
  if(scope&&JSON.stringify([r.source.id,r.context||""])!==scope)continue;
  if(query&&![r.model,r.source.provider,r.source.scope,r.context].join(" ").toLowerCase().includes(query))continue;
  if(!uniq.has(r.key))uniq.set(r.key,r);
 }
 const rows=[...uniq.values()].sort((a,b)=>Number(state.models.includes(b.key))-Number(state.models.includes(a.key))||a.model.localeCompare(b.model));
 for(const r of rows.slice(0,40))root.append(option("models",r.key,r.model,r.source.provider+" · "+r.source.scope+(r.context?" · "+r.context:"")));
 if(!rows.length)root.append(el("p","watch-note",loaded?"일치하는 모델 없음 또는 목록 수집 미확인":"불러오는 중…"));
 if(rows.length>40)root.append(el("p","watch-note",rows.length+"개 중 40개 표시 · 검색어를 입력하세요"));
}
function panel(title,href){const wrapper=el("section","watch-panel"),head=el("div","watch-panel-head"),link=el("a","","전체 보기 ↗");link.href=href;head.append(el("h3","",title),link);wrapper.append(head);return wrapper;}
function group(p,name,sub){const g=el("div","watch-group");g.append(el("h4","",name));if(sub)g.append(el("p","watch-meta",sub));p.append(g);return g;}
function row(g,headline,href,meta,desc,b){const r=el("div","watch-row"),t=el("div","watch-row-top");t.append(a(headline,href));if(b)t.append(b);r.append(t);if(meta)r.append(el("p","watch-meta",meta));if(desc)r.append(el("p","",desc));g.append(r);return r;}
function extra(g,rows,fn){for(const x of rows.slice(0,3))fn(x);if(rows.length>3){const d=el("details");d.append(el("summary","watch-note","다른 기록 "+(rows.length-3)+"개"));for(const x of rows.slice(3))fn(x,d);g.append(d);}}
function dashboard(){
 const root=$("watch-dashboard");root.replaceChildren();if(!state.tools.length&&!state.providers.length&&!state.models.length){root.append(el("div","watch-empty","위에서 도구·공급사·모델을 선택하면 나의 레이더가 만들어집니다."));return;}
 const now=Date.now(),days=Number($("watch-period").value);
 const rel=panel("정식 릴리스","releases.html"),sec=panel("보안 권고","security.html"),inc=panel("서비스 공개 상태","incidents.html"),dep=panel("모델 지원 종료","deprecations.html");
 for(const repo of state.tools){
  const r=sources(data.release,"projects").find(p=>p.repo===repo),s=sources(data.security,"projects").find(p=>p.repo===repo);
  const g=group(rel,label("tools",repo),healthLabel(toolHealth(r,now))+" · "+time(r?.checked_at)),list=releases(r);
  if(list.length){for(const x of list.slice(0,2))row(g,x.tag,releaseURL(x.url,repo,x.tag),"공식 릴리스 · "+x.date);}
  else g.append(el("p","watch-note","확인된 정식 릴리스 기록 없음"));
  const sg=group(sec,label("tools",repo),healthLabel(toolHealth(s,now))+" · "+time(s?.checked_at)),advs=advisoryRows(s,days,now);
  sg.append(el("p","watch-note","공개 권고 "+(s?.checked_at?advs.length+"건":"미확인")+" · 설치 버전 영향 판정 아님"));
  extra(sg,advs,(x,root=sg)=>{const af=arr(x.affected),details=af.slice(0,3).map(v=>(v.package||"패키지 미기재")+" · "+(v.range||"범위 미기재")+" → "+(v.fixed||"패치 미기재")).join(" / ");
   row(root,x.id+(x.cve?" · "+x.cve:""),safeAdvisory(repo,x.id),time(x.published),details+(af.length>3?" 외 "+(af.length-3)+"개":""),badge(({critical:"심각",high:"높음",medium:"보통",low:"낮음"})[x.severity]||"미확인","warn"));});
  if(!advs.length)sg.append(el("p","watch-note","표시 기간의 수집 기록 없음. 취약점이 없다는 뜻은 아닙니다."));
 }
 for(const id of state.providers){
  const s=incidentCatalog().get(id),fresh=incidentHealth(s,"status",now),history=incidentHealth(s,"history",now);const g=group(inc,s?.name||id,s?.scope||"수집 미확인");
  const statuses={none:"공식 전체 정상",minor:"일부 영향",major:"주요 영향",critical:"심각한 영향",maintenance:"점검",public_ongoing:"진행 공개 공지",public_no_ongoing:"진행 공개 공지 없음",notice_only:"RSS 공지 추적"};
  const visible=fresh==="fresh"?statuses[s?.current?.indicator]||"상태 미확인":healthLabel(fresh);
  row(g,s?.name||id,safeURL(s?.url,STATUS_HOSTS),"상태 확인 "+time(s?.status_checked_at),"",badge(visible,fresh==="fresh"&&s?.current?.indicator==="none"?"good":"warn"));
  g.append(el("p","watch-note","기록 "+healthLabel(history)+" · "+time(s?.history_checked_at)));
  const rows=incidentRows(s,days,now);extra(g,rows,(x,root=g)=>row(root,x.title||"공개 공지",safeURL(x.url,STATUS_HOSTS),time(x.start)+(x.end&&CLOSED.has(x.state)?" · 해결 "+time(x.end):""),arr(x.components).slice(0,3).join(", "),badge(incidentKind(x,s,now))));
  if(!rows.length)g.append(el("p","watch-note","표시 기간의 수집 공지 없음 · 무장애 보장 아님"));
 }
 const catalog=depCatalog(data.dep);
 for(const key of state.models){
  const v=readModel(key);if(!v)continue;const s=sources(data.dep,"sources").find(s=>s.id===v[0]),g=group(dep,v[2],(s?.provider||v[0])+" · "+(s?.scope||"이전 선택")+(v[1]?" · "+v[1]:""));
  g.append(el("p","watch-note",healthLabel(depHealth(s,now))+" · "+time(s?.checked_at)));
  const rows=exactModelRows(catalog,key).sort((a,b)=>(a.deadline||"9999").localeCompare(b.deadline||"9999"));
  if(!rows.length)g.append(el("p","watch-note","정확히 일치하는 공식 일정 기록이 없습니다. 지원 여부 미확인."));
  for(const r of rows)row(g,r.deadline||"날짜 미정",safeURL(r.source_url||s?.url,DEP_HOSTS),r.notice?"공지 "+r.notice:"공지 날짜 미확인",(r.replacement?"대체 "+r.replacement+" · ":"")+(arr(r.regions).length?"적용 리전 "+arr(r.regions).join(", "):""),badge(depKind(r,today()),"warn"));
 }
 for(const [p,category] of [[rel,"도구"],[sec,"도구"],[inc,"공급사"],[dep,"모델"]]){if(p.children.length===1)p.append(el("p","watch-note",category+"를 선택하면 기록이 표시됩니다."));root.append(p);}
}
function renderFeeds(){const out=$("watch-feed-list");out.replaceChildren();const feeds=selectedFeeds(state,data.watch,data.incidents,data.dep);for(const f of feeds)out.append(a(f.label+" ↗",f.url));if(!feeds.length)out.append(el("p","watch-note","아직 선택한 공개 피드 없음"));$("watch-opml").disabled=!feeds.length;
 $("watch-opml").onclick=()=>{const u=URL.createObjectURL(new Blob([opml(feeds)],{type:"text/x-opml;charset=utf-8"}));const link=el("a");link.href=u;link.download="notes-watchlist.opml";document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(u),3000);};}
function render(){chipRender();optionsRender();dashboard();renderFeeds();}
$("watch-clear").onclick=()=>{if(confirm("이 브라우저의 현재 관심 대상 선택을 모두 지울까요?")){state=sanitize(null);save();}};
$("watch-tool-search").addEventListener("input",optionsRender);
$("watch-model-source").addEventListener("change",modelOptions);
$("watch-model-search").addEventListener("input",modelOptions);
$("watch-period").addEventListener("change",dashboard);
$("watch-add-model").onclick=()=>{
 const scope=modelChoices(data.dep).find(s=>s.key===$("watch-model-source").value),id=$("watch-custom-model").value.trim();
 if(!scope||!modelId(id)){$("watch-storage").textContent="서비스를 선택하고 정확한 모델 ID를 입력하세요.";return;}
 $("watch-custom-model").value="";toggle("models",modelKey(scope.id,scope.context,id),true);
};
render();
if(state.tools.length||state.providers.length||state.models.length)$("watch-settings").open=false;
const paths={watch:"watchlist.json",release:"release-catalog.json",incidents:"incidents-data.json",security:"security-data.json",dep:"deprecations-data.json"};
Promise.all(Object.entries(paths).map(async ([key,path])=>{try{const r=await fetch(path,{cache:"no-cache",credentials:"omit"});if(!r.ok)throw Error("fetch");const x=await r.json();if(key==="watch"?!Array.isArray(x.projects):x.schema!==1)throw Error("schema");data[key]=x;}catch{data[key]=null;}})).then(()=>{
 loaded=true;const missing=Object.keys(paths).filter(k=>!data[k]).length;
 $("watch-load").textContent=missing?"일부 공개 데이터를 불러오지 못했습니다. 다른 데이터는 계속 표시합니다.":"공개 운영 데이터 연결됨 · 각 항목에 확인 시각을 표시합니다.";
 render();
});
})();
