/* Install and read offline without an account. No tracking or AI calls. */
(function () {
  "use strict";
  let promptEvent;
  const installButton = () => document.getElementById("pwa-install-btn");
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault(); promptEvent=e;
    if(installButton()) installButton().hidden=false;
  });
  window.addEventListener("appinstalled", () => {
    promptEvent=null;
    if(installButton()) installButton().hidden=true;
    const message=document.getElementById("installed-message");
    if(message) {message.textContent="노트가 설치되었습니다.";message.hidden=false;}
  });
  async function setup() {
    const list=document.getElementById("offline-list");
    const status=document.getElementById("offline-status");
    const count=document.getElementById("saved-count");
    const fallback=document.getElementById("offline-fallback");
    if(fallback && location.pathname!=="/offline.html") fallback.hidden=false;
    if(window.matchMedia("(display-mode: standalone)").matches || navigator.standalone) {
      const installed=document.getElementById("installed-message");
      if(installed) installed.hidden=false;
    }
    if(installButton()) installButton().onclick=async()=>{
      if(!promptEvent)return;
      await promptEvent.prompt(); promptEvent=null; installButton().hidden=true;
    };
    if(!("serviceWorker" in navigator) || !window.isSecureContext) {
      if(status) status.textContent="이 브라우저에서는 오프라인 저장을 지원하지 않습니다.";
      return;
    }
    const article=document.querySelector('meta[name="notes-offline-article"]') && document.querySelector("article.post h1");
    let button, note;
    if(article){
      const toolbar=document.createElement("div");toolbar.className="pwa-toolbar";
      button=document.createElement("button");button.type="button";button.className="pwa-action";
      button.textContent="오프라인 저장";button.disabled=true;
      const link=document.createElement("a");link.href="/offline.html";link.textContent="보관함";
      note=document.createElement("p");note.className="pwa-status";note.setAttribute("role","status");
      toolbar.append(button,link,note);article.after(toolbar);
    }
    try {
      // An existing registration remains usable offline; do not force a network update.
      const existing=await navigator.serviceWorker.getRegistration();
      if(!existing)await navigator.serviceWorker.register("/sw.js");
      const reg=await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_,reject)=>setTimeout(()=>reject(new Error("오프라인 기능을 준비하지 못했습니다. 연결 후 다시 시도해 주세요.")),15000))
      ]);
      const send=(type,params={})=>new Promise((resolve,reject)=>{
        const worker=navigator.serviceWorker.controller||reg.active;
        if(!worker)return reject(new Error("준비 중입니다. 다시 시도해 주세요."));
        const channel=new MessageChannel(), timer=setTimeout(()=>{channel.port1.close();reject(new Error("요청 시간이 지났습니다. 보관함에서 저장 여부를 확인해 주세요."));},90000);
        channel.port1.onmessage=e=>{
          clearTimeout(timer);channel.port1.close();
          if(e.data && e.data.ok)resolve(e.data.value);
          else reject(new Error((e.data&&e.data.error)||"요청을 처리하지 못했습니다."));
        };
        worker.postMessage({type,...params},[channel.port2]);
      });
      let saved=await send("list");
      const articlePath=location.pathname;
      function render(){
        if(button){
          button.textContent=saved.some(x=>x.path===articlePath)?"저장됨 · 삭제":"오프라인 저장";
          button.disabled=false;
        }
        if(!list)return;
        list.replaceChildren();count.textContent=saved.length+" / 20";
        status.textContent=saved.length?"":"아직 저장한 글이 없어요. 글 상단에서 오프라인 저장을 눌러 보세요.";
        for(const item of saved){
          const li=document.createElement("li"), info=document.createElement("div"), anchor=document.createElement("a"), meta=document.createElement("small"), del=document.createElement("button");
          anchor.href=item.path;anchor.textContent=item.title;
          meta.textContent="저장 "+new Date(item.savedAt).toLocaleDateString("ko-KR");
          del.type="button";del.className="pwa-action";del.textContent="삭제";del.setAttribute("aria-label",item.title+" 삭제");
          del.onclick=async()=>{del.disabled=true;try{await send("remove",{path:item.path});saved=await send("list");render();}catch(e){del.disabled=false;status.textContent=e.message;}};
          info.append(anchor,meta);li.append(info,del);list.append(li);
        }
      }
      render();
      if(button)button.onclick=async()=>{
        const removing=saved.some(x=>x.path===articlePath);
        button.disabled=true;note.textContent=removing?"삭제 중…":"본문과 이미지 저장 중…";
        try {await send(removing?"remove":"save",{path:articlePath});saved=await send("list");render();note.textContent=removing?"보관함에서 삭제했어요.":"저장 완료. 인터넷 없이도 보관함에서 읽을 수 있어요.";}
        catch(e){button.disabled=false;note.textContent=e.message;}
      };
    } catch(e) {
      if(note)note.textContent=e.message;
      if(status)status.textContent=e.message;
    }
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",setup,{once:true});
  else setup();
}());
