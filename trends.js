/* Read the existing curation and article index: no new network sources or ranking claims. */
(function () {
  "use strict";
  var linkTopics = {"모델":"model","도구":"stack","인프라":"stack","논문":"research","기타":"practice"};
  var postTopics = {"모델 뉴스":"model","스택 노트":"stack","도구 탐구":"stack","기능 하나씩":"stack","논문 읽기":"research","비교 분석":"practice","실무 노트":"practice","월간 회고":"practice"};
  function validDay(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var d = new Date(value + "T00:00:00Z");
    return !isNaN(d.getTime()) && d.toISOString().slice(0,10) === value;
  }
  function compare(a,b){return a < b ? -1 : a > b ? 1 : 0;}
  function safeSource(value){
    try {var url=new URL(value);return url.protocol==="https:"||url.protocol==="http:"?url.href:null;}
    catch(_){return null;}
  }
  function safePost(value){return typeof value==="string" && /^[a-z0-9-]+\.html$/i.test(value)?value:null;}
  function clean(data,kind){
    return (Array.isArray(data)?data:[]).filter(function (item) {
      return item && validDay(item.date) && typeof item.title==="string" && item.title.trim() &&
        (kind==="link"?safeSource(item.url):(safePost(item.url)&&postTopics[item.series]));
    });
  }
  function windowFor(links,posts){
    var dates=links.concat(posts).map(function(x){return x.date;}).sort();
    if(!dates.length)return null;
    var end=dates[dates.length-1], start=new Date(end+"T00:00:00Z");
    start.setUTCDate(start.getUTCDate()-6);
    return {start:start.toISOString().slice(0,10),end:end};
  }
  function importance(item){return [1,2,3].indexOf(Number(item.importance))!==-1 ? Number(item.importance):0;}
  function buildDigest(rawLinks,rawPosts,topic){
    var allLinks=clean(rawLinks,"link"), allPosts=clean(rawPosts,"post");
    var period=windowFor(allLinks,allPosts);
    if(!period)return {period:null,links:[],posts:[]};
    function inRange(item){return item.date>=period.start && item.date<=period.end;}
    function unique(items,key){var seen=new Set();return items.filter(function(item){var id=key(item);if(seen.has(id))return false;seen.add(id);return true;});}
    var links=unique(allLinks.filter(function(x){return inRange(x)&&importance(x)>=2 && (topic==="all"||(linkTopics[x.tag]||"practice")===topic);})
      .sort(function(a,b){return importance(b)-importance(a)||compare(b.date,a.date)||compare(a.title,b.title);}),function(x){return safeSource(x.url);});
    var posts=unique(allPosts.filter(function(x){return inRange(x)&&(topic==="all"||postTopics[x.series]===topic);})
      .sort(function(a,b){return compare(b.date,a.date)||compare(b.datetime||"",a.datetime||"")||compare(a.title,b.title);}),function(x){return x.url;});
    return {period:period,links:links,posts:posts};
  }
  // Expose the pure transformation for the repository's offline smoke tests.
  if (typeof module==="object" && module.exports) {
    module.exports={buildDigest:buildDigest,validDay:validDay};
    return;
  }
  if(typeof document==="undefined")return;
  var links=[],posts=[],topic="all",keyLimit=6,noteLimit=6,keyFailed=false,noteFailed=false;
  function get(id){return document.getElementById(id);}
  function element(tag,className,value){
    var e=document.createElement(tag);if(className)e.className=className;if(value!==undefined)e.textContent=value;return e;
  }
  function itemView(item,kind){
    var li=element("li","trends-entry"),meta=element("p","trends-entry-meta");
    meta.append(element("span","trends-entry-topic",kind==="link"?(item.tag||"기타"):item.series));
    if(kind==="link"){
      if(importance(item)===3)meta.append(element("span","trends-entry-priority","핵심"));
      if(typeof item.source==="string"&&item.source)meta.append(element("span","",item.source));
    }
    var time=element("time","",item.date);
    time.dateTime=item.date;
    meta.append(time);
    var h=element("h3","trends-entry-title"),a=element("a","",item.title);
    a.href=kind==="link"?safeSource(item.url):safePost(item.url);
    if(kind==="link"){a.target="_blank";a.rel="noopener noreferrer";}
    h.append(a);
    li.append(meta,h);
    if(typeof item.summary==="string"&&item.summary.trim())li.append(element("p","trends-entry-summary",item.summary));
    return li;
  }
  function renderList(items,kind,limit,list,status,more,failed){
    list.replaceChildren();
    if(failed){status.textContent="데이터를 불러오지 못했습니다. 위의 아카이브에서 확인하세요.";more.hidden=true;return;}
    status.textContent=items.length ? items.length+"개 중 "+Math.min(items.length,limit)+"개 표시" : "이 기간에 해당하는 소식이 없습니다.";
    items.slice(0,limit).forEach(function(item){list.append(itemView(item,kind));});
    more.hidden=items.length<=limit;
  }
  function render(){
    var digest=buildDigest(links,posts,topic),period=digest.period;
    get("trends-range").textContent=period ? "데이터 기준 "+period.end+" · "+period.start+"부터 7일" : "표시할 데이터가 없습니다.";
    renderList(digest.links,"link",keyLimit,get("trends-keys"),get("key-status"),get("trends-more-keys"),keyFailed);
    renderList(digest.posts,"post",noteLimit,get("trends-notes"),get("notes-status"),get("trends-more-notes"),noteFailed);
  }
  function read(url){return fetch(url,{cache:"no-cache"}).then(function(response){if(!response.ok)throw new Error(response.status);return response.json();}).then(function(data){if(!Array.isArray(data))throw new Error("invalid data");return data;});}
  get("trends-filters").addEventListener("click",function(event){
    var button=event.target.closest("button[data-topic]");if(!button)return;
    topic=button.dataset.topic;keyLimit=noteLimit=6;
    Array.prototype.forEach.call(get("trends-filters").querySelectorAll("button"),function(item){item.setAttribute("aria-pressed",String(item===button));});
    render();
  });
  get("trends-more-keys").addEventListener("click",function(){keyLimit+=6;render();});
  get("trends-more-notes").addEventListener("click",function(){noteLimit+=6;render();});
  Promise.all([
    read("links.json").then(function(data){links=data;}).catch(function(){keyFailed=true;}),
    read("search-index.json").then(function(data){posts=data;}).catch(function(){noteFailed=true;})
  ]).then(render);
})();
