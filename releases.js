(function(){
  "use strict";
  function verifiedURL(raw,repo,tag){
    try{
      const u=new URL(raw);
      if(u.protocol==="https:"&&u.hostname==="github.com"&&u.port===""&&!u.username&&!u.password&&decodeURIComponent(u.pathname)==="/"+repo+"/releases/tag/"+tag)return u.href;
    }catch(_){}
    return null;
  }
  function releaseRows(p){
    return (p.releases||[]).filter(r=>!r.reference&&verifiedURL(r.url,p.repo,r.tag)).slice().sort((a,b)=>b.date.localeCompare(a.date)||b.tag.localeCompare(a.tag,undefined,{numeric:true}));
  }
  if(typeof module==="object"&&module.exports){module.exports={releaseRows,verifiedURL};return;}
  const $=id=>document.getElementById(id), select=$("release-project"), fresh=$("release-fresh"), result=$("release-result"), error=$("release-error");
  let catalog;
  const node=(type,text,cls)=>{const el=document.createElement(type);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;};
  function dateLabel(t){if(!t)return "미확인";const d=new Date(t);return isNaN(d)?String(t):d.toLocaleString("ko-KR",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"});}
  function render(target){
    const p=catalog.projects.find(p=>p.repo===select.value);if(!p)return;
    const rows=releaseRows(p);
    fresh.textContent=(p.status==="fresh"?"수집 기준 ":p.status==="stale"?"이전 수집본 · 갱신 실패 · ":"수집 미확인 · ")+dateLabel(p.checked_at)+" KST · 정식 "+rows.length+"개";
    result.hidden=false;error.hidden=true;
    $("release-title").textContent=p.releases?.at(-1)?.tag||"수집된 정식 버전 없음";
    $("release-official").href="https://github.com/"+p.repo+"/releases";
    const list=$("release-versions");list.replaceChildren();
    if(!rows.length)list.append(node("p","수집된 릴리스가 없습니다. GitHub 공식 원문에서 확인하세요.","release-hint"));
    for(const r of rows){
      const a=node("a",null,"release-row");a.href=verifiedURL(r.url,p.repo,r.tag);a.target="_blank";a.rel="noopener noreferrer";
      a.append(node("strong",r.tag),node("span",r.date),node("span","공식 원문 ↗","release-row-link"));
      if(r.tag===target){a.classList.add("selected-release");a.id="selected-release";}
      list.append(a);
    }
    try{const url=new URL(location.href);url.searchParams.set("tool",p.repo);url.searchParams.delete("from");if(!target||target==="latest")url.searchParams.delete("to");else url.searchParams.set("to",target);history.replaceState(null,"",url);}catch(_){}
    if(target&&$("selected-release"))$("selected-release").scrollIntoView?.({block:"nearest"});
  }
  fetch("release-catalog.json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("unavailable");return r.json();}).then(data=>{
    if(!Array.isArray(data.projects)||!data.projects.length)throw Error("invalid catalog");
    catalog=data;select.replaceChildren(...data.projects.map(p=>{const opt=node("option",p.name);opt.value=p.repo;return opt;}));select.disabled=false;
    const params=new URLSearchParams(location.search), requested=params.get("tool");
    select.value=data.projects.some(p=>p.repo===requested)?requested:data.projects.some(p=>p.repo==="vllm-project/vllm")?"vllm-project/vllm":data.projects[0].repo;
    render(params.get("to"));
  }).catch(()=>{fresh.textContent="공식 릴리스 데이터를 불러오지 못했습니다.";error.hidden=false;error.textContent="도구 목록에서 공식 링크를 확인하거나 페이지를 새로고침해 주세요.";});
  select.addEventListener("change",()=>render(null));
})();
