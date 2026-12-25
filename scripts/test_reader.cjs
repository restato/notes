const test=require("node:test"), assert=require("node:assert/strict"),fs=require("node:fs");
const R=require("../reader.js");
function entry(path,time,extra={}){return {path,title:"읽을 글 "+time,visitedAt:time,position:null,...extra}}
test("reader settings default and supported choices",()=>{
  assert.equal(R.size(null),"normal");
  assert.equal(R.size("large"),"large");
  assert.equal(R.size("small"),"small");
  assert.equal(R.size("x-small"),"normal");
});
test("normalize storage and never emit external/path traversal/history-script links",()=>{
  const valid=entry("/test-2026-12-25.html",20,{title:" title  with\n spaces ",position:{ratio:1.2,index:-1,signature:"<svg>",offset:-2}});
  assert.deepEqual(R.normalize(valid),{path:valid.path,title:"title with spaces",visitedAt:20,position:{ratio:1,index:-1,signature:"",offset:0}});
  for(const path of ["https://test.example","//test.example/a.html","/../a.html","/a.html?q=p","/a.html#x","javascript:alert(1)","/p/a.html"])assert.equal(R.normalize(entry(path,20)),null);
  assert.deepEqual(R.history(null),[]);
  assert.equal(R.normalize(entry("/a.html",NaN)),null);
  assert.equal(R.normalize(entry("/a.html",0,{title:""})),null);
});
test("history bounded, newest unique, revisits retain stored point when provided",()=>{
  const input=Array.from({length:40},(_,i)=>entry("/a-"+i+".html",i));
  assert.equal(R.history(input).length,R.LIMIT);
  assert.equal(R.history(input)[0].path,"/a-39.html");
  const point={ratio:.42,index:3,signature:"p:a",offset:.5};
  const revisited=R.update(input,entry("/a-1.html",100,{title:"재방문",position:point}));
  assert.equal(revisited.length,30);
  assert.deepEqual(revisited[0].position,point);
  assert.equal(revisited.filter(x=>x.path==="/a-1.html").length,1);
  assert.equal(R.history([entry("/a.html",1),entry("/a.html",2)])[0].visitedAt,2);
});
test("semantic resume withstands changed font or viewport/inserted blocks",()=>{
  const p1=R.fingerprint("P","내용 하나"),p2=R.fingerprint("P","내용 둘");
  const initial=[{top:200,bottom:300,signature:p1},{top:330,bottom:730,signature:p2}];
  const point=R.readPosition(initial,430);
  assert.deepEqual(point,{ratio:230/530,index:1,signature:p2,offset:.25});
  const scaled=[{top:300,bottom:480,signature:p1},{top:500,bottom:600,signature:"p:new"},{top:650,bottom:1250,signature:p2}];
  assert.equal(R.resumePosition(scaled,point),800);
  assert.equal(R.readPosition(initial,0).ratio,0);
  assert.equal(R.readPosition(initial,1000).ratio,1);
});
test("duplicates pick nearest index; content removal falls back to relative body position",()=>{
 const boxes=[{top:100,bottom:200,signature:"p:x"},{top:300,bottom:600,signature:"p:y"},{top:700,bottom:800,signature:"p:x"}];
 assert.equal(R.resumePosition(boxes,{ratio:.5,index:2,signature:"p:x",offset:.25}),725);
 assert.equal(R.resumePosition(boxes,{ratio:.5,index:2,signature:"p:removed",offset:.25}),450);
 assert.equal(R.resumePosition([],null),null);
});
test("existing saved library controls remain distinct from recent links and no network",()=>{
 const js=fs.readFileSync("reader.js","utf8"),css=fs.readFileSync("reader.css","utf8");
 assert.match(js,/setAttribute\("aria-label","최근 읽기: "\+item.title\)/);
 assert.match(js,/removeItem\(HISTORY_KEY\)/);
 assert.doesNotMatch(js,/caches\.|serviceWorker\.|fetch\s*\(|XMLHttpRequest|\.clear\(\)/);
 assert.match(css,/data-reader-size="large"/);
 assert.match(css,/reader-history\[hidden\]/);
 assert.match(js,/w\.navigator\.onLine===false/);
 assert.match(js,/!unavailable\|\|cached\?"a":"span"/);
});
