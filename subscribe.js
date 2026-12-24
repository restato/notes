(function(){
  "use strict";
  function feedPath(repo,kind){
    if(typeof repo!=="string")return null;
    var parts=repo.split("/");
    if(parts.length!==2||parts.some(function(p){return !/^[A-Za-z0-9_.-]+$/.test(p)||p==="."||p==="..";}))return null;
    return (kind==="security"?"rss/operations/security/":"rss/releases/")+parts.join("/").toLowerCase()+".xml";
  }
  function providerPath(kind,id){
    var valid={incidents:["openai","anthropic","google","aws","azure"],retirements:["openai","anthropic","google-cloud","google-open","aws"]};
    return valid[kind]&&valid[kind].indexOf(id)>=0?"rss/operations/"+kind+"/"+id+".xml":null;
  }
  if(typeof module==="object"&&module.exports){module.exports={feedPath:feedPath,providerPath:providerPath};return;}
  var list=document.getElementById("subscribe-tools"), status=document.getElementById("subscribe-load"),
      security=document.getElementById("subscribe-security"), securityStatus=document.getElementById("subscribe-security-load"),
      feedback=document.getElementById("subscribe-feedback"), fallback=document.getElementById("subscribe-copy-fallback"),
      address=document.getElementById("subscribe-address"), timeout;
  function element(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;}
  function row(project,path){
    var li=element("li","subscribe-row"),title=element("div"),actions=element("div","subscribe-actions");
    title.append(element("h3","",project.name),element("p","",typeof project.desc==="string"?project.desc:""));
    var open=element("a","subscribe-open","RSS 열기"), copy=element("button","","주소 복사");
    open.href=path;open.setAttribute("aria-label",project.name+" RSS 열기");
    copy.type="button";copy.dataset.copy=path;copy.setAttribute("aria-label",project.name+" RSS 주소 복사");
    actions.append(open,copy);li.append(title,actions);return li;
  }
  function render(data){
    if(!data||!Array.isArray(data.projects))throw new Error("watchlist");
    var seen=new Set();
    data.projects.forEach(function(project){
      if(!project||typeof project.name!=="string")return;
      var path=feedPath(project.repo);
      if(!path||seen.has(path))return;
      seen.add(path);list.append(row(project,path));
      security.append(row({name:project.name,desc:"공식 저장소 공개 보안 권고"},feedPath(project.repo,"security")));
    });
    status.textContent=seen.size?seen.size+"개 도구":"현재 등록된 도구가 없습니다.";
    securityStatus.textContent=status.textContent;
  }
  function announce(text){
    feedback.hidden=false;feedback.textContent=text;clearTimeout(timeout);
    timeout=setTimeout(function(){feedback.hidden=true;},3200);
  }
  function selectFallback(value){
    fallback.hidden=false;address.value=value;address.focus();address.select();
    fallback.scrollIntoView({block:"nearest"});
    announce("주소를 선택했습니다. 직접 복사해서 붙여 넣으세요.");
  }
  document.addEventListener("click",function(event){
    var button=event.target.closest("button[data-copy]");
    if(!button)return;
    var url=new URL(button.dataset.copy,"https://notes.restatolabs.com/").href;
    if(navigator.clipboard&&navigator.clipboard.writeText){
      navigator.clipboard.writeText(url).then(function(){fallback.hidden=true;announce("구독 주소를 복사했습니다.");}).catch(function(){selectFallback(url);});
    }else selectFallback(url);
  });
  document.getElementById("subscribe-dismiss").addEventListener("click",function(){fallback.hidden=true;});
  [
    ["incidents", [["openai","OpenAI"],["anthropic","Anthropic"],["google","Google Cloud"],["aws","AWS Bedrock"],["azure","Microsoft Azure"]]],
    ["retirements", [["openai","OpenAI API"],["anthropic","Anthropic API"],["google-cloud","Google Cloud 관리형 모델"],["google-open","Google Cloud MaaS"],["aws","AWS Bedrock"]]]
  ].forEach(function(group){
    var target=document.getElementById("subscribe-"+group[0]);
    group[1].forEach(function(entry){target.append(row({name:entry[1]},providerPath(group[0],entry[0])));});
  });
  var webcal=document.getElementById("subscribe-webcal");
  webcal.href="webcal://notes.restatolabs.com/calendar/model-retirements.ics";webcal.hidden=false;
  fetch("watchlist.json",{cache:"no-cache"}).then(function(r){if(!r.ok)throw new Error("watchlist");return r.json();})
    .then(render).catch(function(){status.textContent="도구 목록을 불러오지 못했습니다. 전체 도구 RSS는 위에서 열 수 있습니다.";securityStatus.textContent="도구 목록을 불러오지 못했습니다. 전체 보안 RSS를 이용할 수 있습니다.";});
})();
