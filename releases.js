(function(root){
  "use strict";
  const categories={breaking:"호환성",config:"설정",performance:"성능·비용",security:"보안",feature:"기능",fix:"수정"};
  const tagPattern=/^v?(\d+)\.(\d+)\.(\d+)(?:-?rc[.\-]?\d+)?$/i;
  function version(t){const m=tagPattern.exec(t||"");return m?m.slice(1,4).map(Number):null;}
  function cmp(a,b){const u=version(a),v=version(b);if(!u||!v)return 0;for(let i=0;i<3;i++){if(u[i]!==v[i])return u[i]-v[i];}return 0;}
  // Aliases follow the refreshed official catalog instead of freezing a version in the URL.
  function resolveSelection(project,from,to){
    const releases=project.releases||[];
    to=to==="latest"||!to?releases.at(-1)?.tag:to;
    if(from==="previous"||!from)from=releases.filter(x=>cmp(x.tag,to)<0).at(-1)?.tag;
    return {from,to};
  }
  function selectRange(project,from,to){
    const releases=project.releases||[];
    ({from,to}=resolveSelection(project,from,to));
    const start=releases.find(x=>x.tag===from), end=releases.find(x=>x.tag===to);
    if(!start||!end||cmp(from,to)>=0)return null;
    const all=releases.concat(project.reference_releases||[]).filter(x=>version(x.tag)&&cmp(x.tag,from)>0&&cmp(x.tag,to)<=0);
    const excluded=all.filter(x=>x.date>end.date);
    const rows=all.filter(x=>x.date<=end.date).sort((a,b)=>cmp(b.tag,a.tag)||b.date.localeCompare(a.date));
    const metrics=Object.fromEntries(Object.keys(categories).map(k=>[k,0]));
    rows.filter(r=>!r.reference).forEach(r=>(r.signals||[]).forEach(s=>{if(Object.hasOwn(metrics,s.category)&&Number.isInteger(s.count)&&s.count>=0)metrics[s.category]+=s.count;}));
    return {start,end,rows,excluded,metrics,uncertain:rows.filter(x=>x.notes!=="notes").length,reverseDate:start.date>end.date};
  }
  function verifiedURL(u,repo){
    try{const p=new URL(u);if(p.protocol==="https:"&&p.hostname==="github.com"&&p.pathname.toLowerCase().startsWith("/"+repo.toLowerCase()+"/"))return p.href;}catch(_){}
    return null;
  }
  function walkReviewed(range,curated,repo){
    const entries=[];
    range.rows.forEach(r=>{
      const vals=curated[repo]?.[r.tag];
      if(!Array.isArray(vals))return;
      vals.forEach(x=>{if(x&&Object.hasOwn(categories,x.category)&&typeof x.summary==="string"&&typeof x.check==="string"&&verifiedURL(x.source,repo))entries.push({...x,tag:r.tag,reference:!!r.reference});});
    });
    return entries;
  }
  if(typeof module==="object"&&module.exports){module.exports={version,cmp,selectRange,resolveSelection,walkReviewed,verifiedURL};return;}
  if(typeof document==="undefined")return;
  const $=id=>document.getElementById(id), projectEl=$("release-project"), fromEl=$("release-from"), toEl=$("release-to");
  const result=$("release-result"), err=$("release-error"), fresh=$("release-fresh");
  let catalog, curated={}, reviewState={}, reviewQueue={pending:[]};
  const node=(tag,text,cls)=>{const x=document.createElement(tag);if(text!=null)x.textContent=text;if(cls)x.className=cls;return x;};
  function link(text,url,repo){const safe=verifiedURL(url,repo);if(!safe)return node("span",text);const a=node("a",text);a.href=safe;a.target="_blank";a.rel="noopener noreferrer";return a;}
  function setOptions(el,items){el.replaceChildren(...items.map(o=>{const opt=node("option",o.text);opt.value=o.value;return opt;}));}
  function dateLabel(t){if(!t)return "미확인";const d=new Date(t);return isNaN(d)?String(t):d.toLocaleString("ko-KR",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"});}
  const selected=()=>catalog.projects.find(p=>p.repo===projectEl.value);
  function prepareVersions(requestedFrom,requestedTo){
    const p=selected();if(!p)return;
    const releases=p.releases||[], opts=releases.slice().reverse().map(r=>({value:r.tag,text:r.tag+" · "+r.date}));
    const latest=releases.at(-1);
    setOptions(toEl,[...(latest?[{value:"latest",text:"최신 정식 버전 ("+latest.tag+")"}]:[]),...opts]);
    setOptions(fromEl,[{value:"previous",text:"직전 정식 버전"},...opts]);
    fromEl.disabled=toEl.disabled=releases.length<2;
    toEl.value=(requestedTo==="latest"||releases.some(r=>r.tag===requestedTo))?requestedTo:"latest";
    fromEl.value=(requestedFrom==="previous"||releases.some(r=>r.tag===requestedFrom))?requestedFrom:"previous";
    render();
  }
  function render(){
    const p=selected();if(!p)return;
    fresh.textContent=(p.status==="fresh"?"수집 기준 ":p.status==="stale"?"이전 수집본 · 갱신 실패 · ":"수집 미확인 · ")+dateLabel(p.checked_at)+" KST · 정식 "+(p.releases||[]).length+"개 · 최근 API "+(p.scanned||0)+"개 조회";
    const resolved=resolveSelection(p,fromEl.value,toEl.value);
    const prev=resolveSelection(p,"previous",toEl.value).from;
    if(fromEl.options[0]?.value==="previous")fromEl.options[0].textContent="직전 정식 버전"+(prev?" ("+prev+")":"");
    $("release-latest").disabled=(p.releases||[]).length<2||toEl.value==="latest";
    const range=selectRange(p,resolved.from,resolved.to);
    if(!range){result.hidden=true;err.hidden=false;err.textContent="비교할 정식 버전 두 개를 선택하세요. 현재 버전보다 목표 버전이 높아야 합니다.";return;}
    err.hidden=true;result.hidden=false;
    const reviewed=walkReviewed(range,curated,p.repo);
    const stable=range.rows.filter(r=>!r.reference).length, refs=range.rows.length-stable;
    const reviewMeta=reviewState.reviews?.[p.repo]||{};
    const pending=new Set((reviewQueue.pending||[]).filter(r=>r.repo===p.repo).map(r=>r.tag));
    const pendingCount=range.rows.filter(r=>pending.has(r.tag)).length;
    const insufficientCount=range.rows.filter(r=>reviewMeta[r.tag]?.status==="insufficient").length;
    $("release-range").textContent=p.name+" · "+range.start.tag+" → "+range.end.tag;
    $("release-coverage").textContent="정식 "+stable+"개"+(refs?" · 참고 RC "+refs+"개":"")+" · 확인된 주요 변경 "+reviewed.length+"건"+(pendingCount?" · 원문 검토 대기 "+pendingCount+"개":"")+(insufficientCount?" · 상세 확인 불가 "+insufficientCount+"개":"")+(range.uncertain?" · 원문 상세 부족 "+range.uncertain+"개":"")+(range.excluded.length?" · 목표 발행 이후 제외 "+range.excluded.length+"개":"")+(range.reverseDate?" · 현재 버전의 발행일이 목표보다 늦습니다. 브랜치 확인 필요.":"");
    const diff=$("release-diff");diff.href="https://github.com/"+p.repo+"/compare/"+encodeURIComponent(range.start.tag)+"..."+encodeURIComponent(range.end.tag);
    $("release-metrics").replaceChildren(...Object.entries(categories).map(([k,label])=>{const d=node("div",null,"release-stat");d.append(node("span",label),node("b",String(range.metrics[k])));return d;}));
    const reviewBox=$("release-reviewed");reviewBox.replaceChildren();
    if(!reviewed.length)reviewBox.append(node("p","이 범위에 별도로 검토한 변경이 아직 없습니다. 아래 공식 릴리스와 자동 검토 신호를 확인하세요.","release-hint"));
    reviewed.forEach(x=>{
      const item=node("article",null,"release-change"),meta=node("div"),body=node("div");
      meta.append(node("span",categories[x.category],"release-label"),node("p",x.tag+(x.reference?" · RC 참고":"")));
      body.append(node("p",x.summary),node("p","검증: "+x.check,"release-check"));
      const source=node("p",null,"release-source");source.append(link("공식 근거 ↗",x.source,p.repo));
      const metaState=reviewMeta[x.tag];
      if(metaState?.reviewed_at)source.append(document.createTextNode(" · 자동 원문 검토 "+String(metaState.reviewed_at).slice(0,10)));
      if(pending.has(x.tag))source.append(document.createTextNode(" · 원문 재검토 대기"));
      body.append(source);item.append(meta,body);reviewBox.append(item);
    });
    const versionBox=$("release-versions");versionBox.replaceChildren();
    range.rows.forEach((r,i)=>{
      const d=node("details",null,"release-version"), s=node("summary");
      s.append(node("strong",r.tag+(r.reference?" (RC 참고)":"")),node("span",r.date),node("span",r.notes==="notes"?"원문 있음":"상세 변경 미공개/부족"));
      const checked=reviewMeta[r.tag];
      if(pending.has(r.tag))s.append(node("span","원문 검토 대기","release-review-tag"));
      else if(checked?.status==="reviewed")s.append(node("span","자동 원문 검토 완료","release-review-tag"));
      else if(checked?.status==="insufficient")s.append(node("span","상세 확인 불가","release-review-tag"));
      else if(Array.isArray(curated[p.repo]?.[r.tag])&&curated[p.repo][r.tag].length)s.append(node("span","공식 근거 요약","release-review-tag"));
      d.append(s);d.open=i===0;
      if(checked?.status==="insufficient"&&checked.reason)d.append(node("p",checked.reason));
      const lead=node("p",null);lead.append(link("공식 릴리스 원문 ↗",r.url,p.repo));d.append(lead);
      if(r.signals?.length){
        const list=node("ul");
        r.signals.forEach(sig=>{
          if(!Object.hasOwn(categories,sig.category))return;
          const li=node("li",categories[sig.category]+" "+sig.count+"개 후보"+(sig.terms?.length?" · "+sig.terms.join(", "):""));
          (sig.links||[]).forEach((u,j)=>{li.append(document.createTextNode(" · "),link("PR "+(j+1),u,p.repo));});list.append(li);
        });d.append(list);
      }else d.append(node("p","자동 키워드 후보를 찾지 못했습니다. 변경 없음 또는 안전함을 뜻하지 않습니다."));
      versionBox.append(d);
    });
    try{const url=new URL(location.href);url.searchParams.set("tool",p.repo);url.searchParams.set("from",fromEl.value);url.searchParams.set("to",toEl.value);history.replaceState(null,"",url);}catch(_){}
  }
  function read(url){return fetch(url,{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("unavailable");return r.json();});}
  Promise.all([read("release-catalog.json"),read("release-curated.json").catch(()=>({})),read("release-review-state.json").catch(()=>({})),read("release-review-queue.json").catch(()=>({pending:[]}))]).then(([data,cur,state,queue])=>{
    if(!Array.isArray(data.projects)||!data.projects.length)throw Error("invalid catalog");
    catalog=data;curated=cur;reviewState=state;reviewQueue=queue;
    setOptions(projectEl,data.projects.map(p=>({value:p.repo,text:p.name})));projectEl.disabled=false;
    const params=new URLSearchParams(location.search),requested=params.get("tool");
    projectEl.value=(data.projects.some(p=>p.repo===requested)?requested:data.projects.some(p=>p.repo==="vllm-project/vllm")?"vllm-project/vllm":data.projects[0].repo);
    prepareVersions(params.get("from"),params.get("to"));
  }).catch(()=>{fresh.textContent="공식 릴리스 데이터를 불러오지 못했습니다.";err.hidden=false;err.textContent="도구 목록에서 공식 링크를 확인하거나 페이지를 새로고침해 주세요.";});
  projectEl.addEventListener("change",()=>prepareVersions());
  fromEl.addEventListener("change",render);toEl.addEventListener("change",render);
  $("release-latest").addEventListener("click",()=>{
    const p=selected();if(!p)return;
    toEl.value="latest";
    const r=resolveSelection(p,fromEl.value,toEl.value);
    if(!r.from||cmp(r.from,r.to)>=0)fromEl.value="previous";
    render();
  });
})(typeof globalThis!=="undefined"?globalThis:this);
