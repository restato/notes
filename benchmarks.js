/* 정적 벤치마크 DB: 명시된 동일 출처/조건의 묶음만 차트로 보인다. */
(function(root){
  "use strict";
  const CATEGORY={speech:"음성 인식",coding:"코딩",general:"종합 지능",agent:"컴퓨터 사용",decision:"구조화 판단",serving:"GPU · 서빙"};
  const PROVENANCE={vendor:"제작사 발표",external:"외부 벤치마크",project:"프로젝트 측정",local:"노트 실측"};
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
  const field=v=>v==null||v===""?"미공개":String(v);
  const filterText=r=>[r.model,r.variant,r.benchmark,r.category,CATEGORY[r.category],r.metric,r.workload,r.conditions.gpu,r.conditions.engine,r.conditions.harness,r.conditions.reasoningEffort].filter(Boolean).join(" ").toLowerCase();
  function filterRecords(rows,filters={}) {
    const terms=(filters.q||"").trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter(r=>(!filters.category||r.category===filters.category)&&(!filters.benchmark||r.benchmark===filters.benchmark)&&(!filters.provenance||r.provenance===filters.provenance)&&terms.every(t=>filterText(r).includes(t)));
  }
  function fingerprint(r) {
    // 임의로 비슷한 이름의 benchmark를 병합하지 않음. 같은 묶음이라도 조건 키가 바뀌면 별도 그룹.
    const c=r.conditions||{};
    return JSON.stringify([r.category,r.benchmark,r.benchmarkVersion,r.metric,r.unit,r.direction,r.workload,r.provenance,r.sourceUrl,r.measuredAt,r.reportedAt,
      c.gpu,c.gpuCount,c.engine,c.engineVersion,c.precision,c.harness,c.reasoningEffort,c.language,c.datasetRevision,c.split,c.concurrency,c.inputTokens,c.outputTokens,c.runCount,c.conditionNote]);
  }
  function groupRecords(records) {
    const groups=new Map();
    records.forEach(r=>{
      // 비교 불가 행은 같은 benchmark/출처/태스크에서 세부 조건만 기록하며 그래프를 그리지 않는다.
      const key=r.comparisonGroup?"c:"+r.comparisonGroup+":"+fingerprint(r):"r:"+JSON.stringify([r.benchmark,r.benchmarkVersion,r.metric,r.unit,r.direction,r.sourceUrl,r.provenance,r.workload,r.category]);
      if(!groups.has(key))groups.set(key,{key,records:[],chart:false});
      groups.get(key).records.push(r);
    });
    for(const g of groups.values()){
      const a=g.records[0];
      g.chart=Boolean(a.comparisonGroup&&a.benchmarkVersion&&g.records.length>1&&g.records.every(r=>r.comparisonGroup===a.comparisonGroup&&fingerprint(r)===fingerprint(a)&&Number.isFinite(r.value)&&r.value>=0)&&g.records.some(r=>r.value>0));
      g.title=g.chart ? a.comparisonLabel : a.benchmark+(a.benchmarkVersion?" "+a.benchmarkVersion:"");
    }
    return Array.from(groups.values());
  }
  function valueLabel(r) {
    const formatted=new Intl.NumberFormat("ko-KR",{maximumFractionDigits:2,minimumFractionDigits:r.unit==="%"?2:0}).format(r.value);
    return (r.approximate?"약 ":"")+formatted+(r.unit==="%"?"%":" "+r.unit);
  }
  function summary(r) {
    const c=r.conditions;
    return [
      ["평가 버전",r.benchmarkVersion],["평가 데이터",c.split],["데이터 리비전",c.datasetRevision],["하네스",c.harness],
      ["추론 강도",c.reasoningEffort],["언어",c.language],["GPU",c.gpu ? c.gpu + (c.gpuCount?" × "+c.gpuCount:" · 장수 미공개") : null],
      ["엔진",c.engine],["엔진 버전",c.engineVersion],["정밀도",c.precision],["동시 요청",c.concurrency],["입력 토큰",c.inputTokens],
      ["출력 토큰",c.outputTokens],["반복 횟수",c.runCount],["측정일",r.measuredAt],["보고일",r.reportedAt],["확인일",r.checkedAt]
    ];
  }
  function renderGroup(g,index) {
    const first=g.records[0], maximum=Math.max(...g.records.map(r=>r.value),1);
    const direction=first.direction==="lower"?"낮을수록 좋음":"높을수록 좋음";
    const heading=g.chart&&first.comparisonLabel?first.comparisonLabel:g.title;
    const source=first.sourceUrl.startsWith("https://")?first.sourceUrl:"#";
    const article=/^[\w-]+\.html$/.test(first.article)?first.article:"";
    const cond=first.conditions.conditionNote||"세부 조건 미공개";
    const contextMarkup='<dl class="bench-context">'+summary(first).map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(field(v))+'</dd></div>').join("")+'</dl>';
    const different=!g.chart&&g.records.length>1;
    let rowMarkup=g.records.map(r=>{
      const width=g.chart ? (100*r.value/maximum).toFixed(2) : 0;
      return '<li class="bench-row '+(g.chart?"has-bar":"is-record")+'"><div class="bench-row-title"><span class="bench-model">'+esc(r.model)+'</span>'+
         (r.variant?'<span class="bench-variant">'+esc(r.variant)+'</span>':'')+
         (!g.chart&&r.conditions.harness?'<span class="bench-variant">'+esc(r.conditions.harness)+'</span>':'')+'</div>'+
         (g.chart?'<div class="bench-track" aria-hidden="true"><span style="width:'+width+'%"></span></div>':'')+
         '<strong class="bench-value">'+esc(valueLabel(r))+'</strong>'+
         (different?'<details class="bench-row-meta"><summary>이 항목의 세부 조건</summary><dl class="bench-context">'+summary(r).map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(field(v))+'</dd></div>').join("")+'</dl></details>':'')+'</li>';
    }).join("");
    return '<section class="bench-card" aria-labelledby="bench-group-'+index+'"><div class="bench-card-top"><div><p class="bench-kicker">'+esc(CATEGORY[first.category]||first.category)+' · '+esc(PROVENANCE[first.provenance]||first.provenance)+'</p>'+
      '<h2 id="bench-group-'+index+'">'+esc(heading)+'</h2></div><span class="bench-tag">'+(g.chart?'같은 평가 묶음':'기록만')+'</span></div>'+
      '<p class="bench-condition">'+esc(first.workload)+' · '+esc(first.metric)+' · '+direction+'</p><p class="bench-condition">'+esc(cond)+'</p>'+
      '<ul class="bench-rows" aria-label="공개 측정값">'+rowMarkup+'</ul>'+
      '<p class="bench-note">'+esc(first.notes||"세부 조건을 확인하세요.")+'</p>'+
      '<div class="bench-source"><a href="'+esc(source)+'" target="_blank" rel="noopener noreferrer">원문 · '+esc(first.sourceName)+'</a>'+(article?'<a href="'+esc(article)+'">관련 노트</a>':'')+'</div>'+
      (!different?'<details class="bench-details"><summary>메타데이터 · 측정 조건</summary>'+contextMarkup+'</details>':'')+'</section>';
  }
  function validateData(data) {
    if(!data||data.schemaVersion!==1||!Array.isArray(data.records))return false;
    const ids=new Set();
    return data.records.every(r=>{
      if(!r||!r.id||ids.has(r.id)||!r.model||!r.benchmark||!r.metric||!r.unit||!Number.isFinite(r.value)||
         !(r.direction==="higher"||r.direction==="lower")||!r.conditions||!CATEGORY[r.category]||!PROVENANCE[r.provenance]||
         typeof r.sourceUrl!=="string"||!r.sourceUrl.startsWith("https://")) return false;
      ids.add(r.id);return true;
    });
  }
  function start(doc, fetcher) {
    const get=id=>doc.getElementById(id), ids=["bench-q","bench-category","bench-select","bench-provenance","bench-clear"];
    let all=[], limit=8;
    function opt(el,value,label){const o=doc.createElement("option");o.value=value;o.textContent=label;el.appendChild(o);}
    function options(el,items,placeholder) {
      el.replaceChildren();opt(el,"",placeholder);items.forEach(([v,label])=>opt(el,v,label));
    }
    const filters=()=>({q:get("bench-q").value,category:get("bench-category").value,benchmark:get("bench-select").value,provenance:get("bench-provenance").value});
    function render(reset){
      if(reset)limit=8;
      const matched=filterRecords(all,filters()), groups=groupRecords(matched);
      get("bench-status").textContent=matched.length?matched.length+"개 측정값 · "+groups.length+"개 평가 묶음 (자료별 범위)":"조건에 맞는 측정값이 없습니다. 검색어나 필터를 바꿔보세요.";
      get("bench-results").innerHTML=groups.slice(0,limit).map(renderGroup).join("");
      get("bench-more").hidden=groups.length<=limit;
      get("bench-clear").disabled=!Object.values(filters()).some(Boolean);
    }
    function load(){
      get("bench-status").textContent="데이터를 불러오는 중…";get("bench-retry").hidden=true;
      fetcher("benchmark-data.json",{cache:"no-cache"}).then(res=>{if(!res.ok)throw Error("HTTP "+res.status);return res.json();}).then(data=>{
        if(!validateData(data))throw Error("invalid data");
        all=data.records;
        get("bench-count").textContent=String(all.length);
        get("bench-types").textContent=String(new Set(all.map(r=>r.benchmark)).size);
        get("bench-sources").textContent=String(new Set(all.map(r=>r.sourceUrl)).size);
        get("bench-date").textContent="자료 확인일 · "+field(data.checkedAt)+" · 공개 자료 스냅샷";
        options(get("bench-category"),Object.entries(CATEGORY).filter(([k])=>all.some(r=>r.category===k)),"전체 분류");
        options(get("bench-select"),Array.from(new Set(all.map(r=>r.benchmark))).sort().map(v=>[v,v]),"모든 벤치마크");
        options(get("bench-provenance"),Object.entries(PROVENANCE).filter(([k])=>all.some(r=>r.provenance===k)),"모든 출처");
        ids.forEach(id=>get(id).disabled=false);
        render(true);
      }).catch(()=>{get("bench-status").textContent="벤치마크 데이터를 불러오지 못했습니다. 다시 시도해주세요.";get("bench-retry").hidden=false;});
    }
    ids.slice(0,4).forEach(id=>get(id).addEventListener(id==="bench-q"?"input":"change",()=>render(true)));
    get("bench-clear").addEventListener("click",()=>{ids.slice(0,4).forEach(id=>get(id).value="");render(true);get("bench-q").focus();});
    get("bench-more").addEventListener("click",()=>{limit+=8;render(false);});
    get("bench-retry").addEventListener("click",load);load();
  }
  const api={filterRecords,groupRecords,valueLabel,validateData,renderGroup,start};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  else {root.Benchmarks=api;if(root.document)start(root.document,root.fetch.bind(root));}
})(typeof globalThis!=="undefined"?globalThis:this);
