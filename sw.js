/* Notes PWA: network first; explicitly saved articles are the only cached content. */
"use strict";
const CONFIG = /* PWA_CONFIG_START */ {"version":"development","shell":["/offline.html"]} /* PWA_CONFIG_END */;
const SHELL_PREFIX="notes-pwa-shell-";
const SHELL=SHELL_PREFIX+CONFIG.version;
const ARTICLE_PREFIX="notes-pwa-saved-v1-";
const META="/_notes-offline-metadata";
const LIMIT=20, MAX_BYTES=12*1024*1024;
let queue=Promise.resolve();
function originURL(raw) {
  const u=new URL(raw,self.location.origin);
  if(u.origin!==self.location.origin||u.username||u.password||u.hash)throw new Error("지원하지 않는 URL입니다.");
  return u;
}
function articleURL(raw) {
  const u=originURL(raw);
  if(u.search||!/^\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.html$/.test(u.pathname)||u.pathname==="/offline.html")throw new Error("저장할 수 없는 글입니다.");
  return u;
}
function assetURL(raw) {
  const u=originURL(raw);
  if(!/^\/(?:[a-zA-Z0-9._/-]+)\.(?:css|js|png|jpe?g|webp|avif|gif|svg|ico|woff2?|webmanifest)$/i.test(u.pathname)) throw new Error("지원하지 않는 파일입니다.");
  return u.href;
}
function cacheBase(path){return ARTICLE_PREFIX+encodeURIComponent(path)+"::";}
async function cachedArticles() {
  const items=[];
  for(const name of await caches.keys()){
    if(!name.startsWith(ARTICLE_PREFIX))continue;
    const cache=await caches.open(name);
    try{
      const metadata=await cache.match(META);
      if(!metadata)continue; // an incomplete save is not shown
      const item=await metadata.json();
      if(item.path && name.startsWith(cacheBase(item.path)) && await cache.match(item.path))items.push({...item,cacheName:name});
    }catch(_){}
  }
  items.sort((a,b)=>b.savedAt.localeCompare(a.savedAt));
  return items.filter((item,index)=>items.findIndex(x=>x.path===item.path)===index);
}
async function list(){return (await cachedArticles()).map(({cacheName,...item})=>item);}
async function save(raw){
  const path=articleURL(raw).pathname;
  const old=await cachedArticles();
  if(!old.some(x=>x.path===path)&&old.length>=LIMIT)throw new Error("보관함이 가득 찼어요. 글을 삭제한 후 다시 저장해 주세요.");
  const res=await fetch("/offline-catalog.json",{cache:"no-store",redirect:"error"});
  if(!res.ok)throw new Error("글 목록을 불러오지 못했어요.");
  const catalog=await res.json(), entry=catalog.articles?.[path];
  if(!entry||!Array.isArray(entry.assets)||typeof entry.title!=="string"||entry.assets.length>120)throw new Error("이 페이지는 오프라인 저장을 지원하지 않아요.");
  const urls=[new URL(path,self.location.origin).href,...new Set(entry.assets.map(assetURL))];
  const name=cacheBase(path)+Date.now()+"-"+Math.random().toString(16).slice(2);
  const cache=await caches.open(name);let bytes=0;
  try {
    for(const url of urls){
      const response=await fetch(url,{cache:"reload",redirect:"error"});
      if(!response.ok||response.type==="opaque")throw new Error("본문 또는 이미지 다운로드에 실패했어요. 연결 후 다시 시도해 주세요.");
      const buffer=await response.clone().arrayBuffer();bytes+=buffer.byteLength;
      if(bytes>MAX_BYTES)throw new Error("이 글은 저장 용량(12MB)을 초과했어요.");
      if(url===urls[0] && !/name="notes-offline-article"/.test(new TextDecoder().decode(buffer)))throw new Error("글이 업데이트 중입니다. 잠시 후 다시 시도해 주세요.");
      await cache.put(url,response);
    }
    await cache.put(META,new Response(JSON.stringify({path,title:entry.title,savedAt:new Date().toISOString(),bytes}),{headers:{"Content-Type":"application/json"}}));
  }catch(e){await caches.delete(name);throw e;}
  for(const key of await caches.keys())if(key!==name&&key.startsWith(cacheBase(path)))await caches.delete(key);
}
async function remove(raw){
  const path=articleURL(raw).pathname;
  for(const key of await caches.keys())if(key.startsWith(cacheBase(path)))await caches.delete(key);
}
self.addEventListener("install",e=>e.waitUntil((async()=>{
  // Verify every shell file before activating a new cache. Keep article caches separate.
  const cache=await caches.open(SHELL);
  try{await cache.addAll(CONFIG.shell.map(u=>new Request(u,{cache:"reload"})));}
  catch(e){await caches.delete(SHELL);throw e;}
  await self.skipWaiting();
})()));
self.addEventListener("activate",e=>e.waitUntil((async()=>{
  for(const name of await caches.keys()){
    if(name.startsWith(SHELL_PREFIX)&&name!==SHELL)await caches.delete(name);
    // Do not touch article caches during activation: an earlier worker may be saving one.
  }
  await self.clients.claim();
})()));
self.addEventListener("message",e=>{
  if(!e.ports[0]||!e.source||new URL(e.source.url).origin!==self.location.origin)return;
  const {type,path}=e.data||{};
  const task=queue.then(async()=>{
    if(type==="list")return list();
    if(type==="save"){await save(path);return true;}
    if(type==="remove"){await remove(path);return true;}
    throw new Error("지원하지 않는 요청입니다.");
  });
  queue=task.catch(()=>{});
  e.waitUntil(task.then(value=>e.ports[0].postMessage({ok:true,value}),err=>e.ports[0].postMessage({ok:false,error:err.message||"저장하지 못했습니다."})));
});
async function savedMatch(request){
  for(const item of await cachedArticles()){
    const cache=await caches.open(item.cacheName);
    const response=await cache.match(request);
    if(response)return response;
  }
}
self.addEventListener("fetch",e=>{
  const request=e.request,u=new URL(request.url);
  if(request.method!=="GET"||u.origin!==self.location.origin)return;
  if(request.mode==="navigate"){
    e.respondWith((async()=>{
      try{return await fetch(request);}
      catch(_){
        // Query strings do not change an editorial article. Never show stale live dashboards.
        const saved=await savedMatch(u.pathname);if(saved)return saved;
        const shell=await caches.open(SHELL);
        return await shell.match("/offline.html")||new Response("오프라인입니다. 연결 후 다시 시도해 주세요.",{status:503,headers:{"Content-Type":"text/plain; charset=utf-8"}});
      }
    })());
  } else if(["style","script","image","font","manifest"].includes(request.destination)){
    e.respondWith((async()=>{
      try{return await fetch(request);}
      catch(_){
        const shell=await caches.open(SHELL);
        return await shell.match(request)||await savedMatch(request)||Response.error();
      }
    })());
  }
  // API/JSON requests are not cached, so old prices and incidents never appear as live data.
});
