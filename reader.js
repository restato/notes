/* Reader preferences and reading history: on this device only. */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else if (root.document.readyState === "loading")
    root.document.addEventListener("DOMContentLoaded", () => api.setup(root), {once: true});
  else api.setup(root);
})(typeof window === "undefined" ? globalThis : window, function () {
  "use strict";
  const HISTORY_KEY = "notes:reader:history:v1";
  const SIZE_KEY = "notes:reader:size:v1";
  const LIMIT = 30;
  const SIZES = ["small", "normal", "large"];
  const PATH_PATTERN = /^\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.html$/;
  const IGNORED = ".eyebrow,.reading-time,.post-byline,.pwa-toolbar,.reader-controls,.takeaway,.toc-box,.subscribe,.related-posts,.prev-next,.share-box,.comments,.giscus,[data-static-post-links]";
  const BLOCK = /^(P|H[2-6]|PRE|TABLE|UL|OL|BLOCKQUOTE|FIGURE|IMG|DL|HR|SECTION|DIV)$/;
  function text(value, limit) {
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";
  }
  function size(value) { return SIZES.includes(value) ? value : "normal"; }
  function clamp(value) {
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(value, 1)) : 0;
  }
  function position(value) {
    if (!value || typeof value !== "object") return null;
    return {
      ratio: clamp(value.ratio),
      index: Number.isInteger(value.index) && value.index >= 0 && value.index < 10000 ? value.index : -1,
      signature: typeof value.signature === "string" && /^[a-z0-9:-]{1,64}$/i.test(value.signature) ? value.signature : "",
      offset: clamp(value.offset)
    };
  }
  function normalize(record) {
    if (!record || typeof record !== "object" || typeof record.path !== "string" || !PATH_PATTERN.test(record.path)) return null;
    const title = text(record.title, 220);
    const time = record.visitedAt;
    if (!title || typeof time !== "number" || !Number.isFinite(time) || time < 0) return null;
    return {path:record.path, title, visitedAt:time, position:position(record.position)};
  }
  function history(value) {
    const list = Array.isArray(value) ? value : [];
    const seen = new Set();
    return list.map(normalize).filter(Boolean).sort((a,b) => b.visitedAt-a.visitedAt)
      .filter(item => !seen.has(item.path) && seen.add(item.path)).slice(0,LIMIT);
  }
  function update(entries, record) {
    const item = normalize(record);
    if (!item) return history(entries);
    return history([item, ...history(entries).filter(x=>x.path!==item.path)]);
  }
  function fingerprint(tag, source) {
    const data = text(source, 240);
    let hash = 2166136261;
    for (let i=0; i<data.length; i++) {
      hash ^= data.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return String(tag).toLowerCase()+":"+(hash>>>0).toString(36);
  }
  function readPosition(boxes, cursor) {
    if (!boxes.length) return null;
    const start=boxes[0].top, last=boxes[boxes.length-1];
    const end=last.bottom;
    let index=0;
    for(let i=0;i<boxes.length;i++) {
      if (boxes[i].top<=cursor) index=i;
      else break;
    }
    const box=boxes[index];
    return {
      ratio:clamp((cursor-start)/Math.max(1,end-start)),
      index, signature:box.signature,
      offset:clamp((cursor-box.top)/Math.max(1,box.bottom-box.top))
    };
  }
  function resumePosition(boxes, saved) {
    const at=position(saved);
    if (!boxes.length || !at) return null;
    const matches=boxes.map((box,i)=>({box,i})).filter(x=>x.box.signature===at.signature);
    if (at.signature && matches.length) {
      matches.sort((a,b)=>Math.abs(a.i-at.index)-Math.abs(b.i-at.index));
      const {box}=matches[0];
      return box.top+at.offset*(box.bottom-box.top);
    }
    const start=boxes[0].top, end=boxes[boxes.length-1].bottom;
    return start+at.ratio*Math.max(1,end-start);
  }
  function setup(w) {
    const d=w.document;
    function get(key) { try { return w.localStorage.getItem(key); }catch(_){return null;} }
    function put(key,val) { try { w.localStorage.setItem(key,val); }catch(_){} }
    function readHistory() { try {return history(JSON.parse(get(HISTORY_KEY)));}catch(_){return [];} }
    function saveHistory(record) { put(HISTORY_KEY,JSON.stringify(update(readHistory(),record))); }
    function clearHistory() { try{w.localStorage.removeItem(HISTORY_KEY);}catch(_){} }
    function node(tag,cls,label) {
      const el=d.createElement(tag);
      if(cls)el.className=cls;
      if(label!=null)el.textContent=label;
      return el;
    }
    const article=d.querySelector('meta[name="notes-offline-article"]') && d.querySelector("article.post");
    const path=w.location.pathname;
    if (article && PATH_PATTERN.test(path)) {
      const titleNode=article.querySelector("h1");
      if(!titleNode)return;
      const articleTitle=text(titleNode.textContent,220);
      const previous=readHistory().find(item=>item.path===path);
      let last=previous?previous.position:null;
      let currentSize=size(get(SIZE_KEY));
      article.dataset.readerSize=currentSize;
      // Visit recency and position are separate: merely opening the top must not erase the resume point.
      saveHistory({path,title:articleTitle,visitedAt:Date.now(),position:last});
      const controls=node("div","reader-controls");
      const fontLabel=node("label","reader-size-label","글자 크기");
      const fontSelect=node("select","reader-size");
      fontSelect.setAttribute("aria-label","글자 크기");
      [["small","작게"],["normal","보통"],["large","크게"]].forEach(([key,label])=>{
        const opt=node("option","",label);opt.value=key;fontSelect.appendChild(opt);
      });
      fontSelect.value=currentSize;
      fontLabel.appendChild(fontSelect);controls.appendChild(fontLabel);
      let resume=null;
      if (last && last.ratio>=0.035 && last.ratio<0.985) {
        resume=node("button","reader-resume","이어 읽기 "+Math.round(last.ratio*100)+"%");
        resume.type="button";
        resume.setAttribute("aria-label","읽던 위치 이어 읽기 "+Math.round(last.ratio*100)+"%");
        controls.appendChild(resume);
      }
      // PWA saves keep their original controls; reuse their row when present.
      const pwa=article.querySelector(".pwa-toolbar");
      if(pwa)pwa.insertBefore(controls,pwa.querySelector(".pwa-status"));
      else (article.querySelector(".reading-time")||titleNode).after(controls);
      const candidates=Array.from(article.children).filter(el=>BLOCK.test(el.tagName)&&!el.matches(IGNORED));
      const blocks=candidates.map(el=>({
        el,
        signature:fingerprint(el.tagName, el.tagName==="IMG" ? el.getAttribute("alt")||el.getAttribute("src") : el.textContent)
      }));
      function rectangles() {
        return blocks.map(({el,signature})=>{
          const rect=el.getBoundingClientRect();
          return {top:rect.top+w.scrollY,bottom:rect.bottom+w.scrollY,signature};
        }).filter(x=>x.bottom>x.top);
      }
      function headerOffset(){
        const head=d.querySelector(".site-header");
        return (head?head.getBoundingClientRect().height:0)+12;
      }
      function capture(){
        return readPosition(rectangles(),w.scrollY+headerOffset());
      }
      function jump(target){
        const point=resumePosition(rectangles(),target);
        if(point===null)return;
        const y=Math.max(0,point-headerOffset());
        try{w.scrollTo({top:y,behavior:"instant"});}catch(_){w.scrollTo(0,y);}
      }
      let timer=0, pending=false, restingY=w.scrollY, touched=false, geometryChanging=false;
      function flush(){
        if(timer){w.clearTimeout(timer);timer=0;}
        if(!pending)return;
        pending=false;
        const at=capture();
        if(at && at.ratio>0){last=at;saveHistory({path,title:articleTitle,visitedAt:Date.now(),position:last});}
      }
      function markMoved(){touched=true;}
      // Wait for actual user interaction or a deliberate resume; layout shifts or hash
      // navigation on initial load do not overwrite the saved reading position.
      ["pointerdown","touchstart","wheel"].forEach(type=>w.addEventListener(type,markMoved,{passive:true}));
      w.addEventListener("keydown",e=>{
        if(["ArrowDown","ArrowUp","PageDown","PageUp","Home","End"," "].includes(e.key))markMoved();
      });
      w.addEventListener("scroll",()=>{
        if(Math.abs(w.scrollY-restingY)<10)return;
        restingY=w.scrollY;
        if(!touched||geometryChanging)return;
        // Keep a useful point when the reader opens a previously read article but leaves
        // without reaching the body. A completed article stays available in recent reads.
        const at=capture();if(!at||(!pending&&at.ratio===0))return;
        pending=true;
        if(timer)w.clearTimeout(timer);
        timer=w.setTimeout(flush,350);
      },{passive:true});
      w.addEventListener("pagehide",flush);
      d.addEventListener("visibilitychange",()=>{ if(d.visibilityState==="hidden")flush(); });
      if(resume) resume.addEventListener("click",()=>{
        const target=previous && previous.position;
        if(!target)return;
        touched=true;
        jump(target);
      });
      fontSelect.addEventListener("change",()=>{
        const at=w.scrollY>headerOffset()?capture():null;
        geometryChanging=true;
        currentSize=size(fontSelect.value);
        article.dataset.readerSize=currentSize;
        put(SIZE_KEY,currentSize);
        w.requestAnimationFrame(()=>{
          if(at && at.ratio>0)jump(at);
          w.requestAnimationFrame(()=>{restingY=w.scrollY;geometryChanging=false;});
        });
      });
      w.addEventListener("storage",e=>{
        if(e.key===SIZE_KEY) {
          currentSize=size(e.newValue);
          fontSelect.value=currentSize;
          article.dataset.readerSize=currentSize;
        }
      });
      return;
    }

    // Home gets a short recent list, library keeps the full bounded list.
    const library=d.querySelector(".offline-page");
    const home=!library && d.querySelector("body.home-page .home-shortcuts");
    if(!library&&!home)return;
    const section=node("section",library?"reader-history reader-library":"reader-history reader-home");
    section.setAttribute("aria-labelledby","reader-history-heading");
    const heading=node("div","reader-history-heading");
    const h2=node("h2","","최근 읽은 글");h2.id="reader-history-heading";
    heading.appendChild(h2);
    const list=node("ul","reader-history-list");
    const message=node("p","reader-history-message");
    message.setAttribute("role","status");
    if(library) {
      const clear=node("button","reader-clear","최근 기록 지우기");
      clear.type="button";
      clear.setAttribute("aria-label","최근 읽은 글 기록만 지우기");
      clear.addEventListener("click",()=>{clearHistory();render(true);message.textContent="최근 읽기 기록을 지웠어요. 오프라인에 저장한 글은 그대로입니다.";});
      heading.appendChild(clear);
    } else {
      const all=node("a","reader-history-all","더 보기");all.href="/offline.html#reader-history";
      heading.appendChild(all);
    }
    section.id="reader-history";section.append(heading,list,message);
    if(library) {
      const install=library.querySelector("#install");
      if(install)install.before(section);else library.appendChild(section);
    } else home.after(section);
    function render(initialClear){
      const items=readHistory().slice(0,library?LIMIT:3);
      section.hidden=!library&&!items.length;
      const clear=heading.querySelector(".reader-clear");
      if(clear)clear.hidden=!items.length;
      list.replaceChildren();
      const saved=library?new Set(Array.from(d.querySelectorAll("#offline-list a[href]")).map(link=>{
        try{return new URL(link.href,w.location.origin).pathname;}catch(_){return "";}
      })):new Set();
      const unavailable=library&&(w.navigator.onLine===false || path!=="/offline.html");
      for(const item of items) {
        const li=node("li","reader-history-item");
        const cached=saved.has(item.path);
        const entry=node(!unavailable||cached?"a":"span","reader-history-title",item.title);
        if(entry.tagName==="A"){entry.href=item.path;entry.setAttribute("aria-label","최근 읽기: "+item.title);}
        const at=item.position;
        const label=at&&at.ratio>0.035? (at.ratio>=0.985?"읽기 완료":Math.round(at.ratio*100)+"% 읽음"):"열어본 글";
        const note=node("small","reader-history-meta",label+(library?(cached?" · 오프라인 저장됨":" · 인터넷 필요"):""));
        li.append(entry,note);list.appendChild(li);
      }
      if(!initialClear)message.textContent=items.length?"":"아직 읽기 기록이 없어요.";
    }
    render(false);
    w.addEventListener("pageshow",()=>render(false));
    w.addEventListener("storage",e=>{if(e.key===HISTORY_KEY || e.key===null)render(false);});
    w.addEventListener("online",()=>render(false));
    w.addEventListener("offline",()=>render(false));
    const offlineList=d.querySelector("#offline-list");
    if(offlineList && w.MutationObserver) {
      new w.MutationObserver(()=>render(false)).observe(offlineList,{childList:true,subtree:true});
    }
  }
  return {HISTORY_KEY,SIZE_KEY,LIMIT,size,normalize,history,update,fingerprint,readPosition,resumePosition,setup};
});
