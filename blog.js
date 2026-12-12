// 노트 블로그 공용 스크립트: 목차, 읽는 시간, 관련 글
// 글 페이지에 <script src="blog.js" defer></script> 한 줄만 넣으면 동작합니다.
(function () {
  "use strict";

  var style = document.createElement("style");
  style.textContent = [
    ".toc-box{background:var(--surface-muted);border:1px solid var(--border);border-radius:var(--radius,12px);padding:1rem 1.25rem;margin:1.5rem 0}",
    ".toc-box p{margin:0 0 .5rem;font-weight:700;font-size:.9rem;color:var(--muted)}",
    ".toc-box ol{margin:0;padding-left:1.2rem}",
    ".toc-box li{margin:.25rem 0}",
    ".toc-box li.toc-sub{margin-left:1rem;list-style:none}",
    ".toc-box a{color:var(--text);text-decoration:none}",
    ".toc-box a:hover{color:var(--accent-strong);text-decoration:underline}",
    ".reading-time{color:var(--faint);font-size:.9rem;margin:.25rem 0 0}",
    ".related-posts{margin-top:3rem;padding-top:1.5rem;border-top:1px solid var(--border)}",
    ".related-posts h2{font-size:1.15rem;margin:0 0 .75rem}",
    ".related-posts ul{list-style:none;margin:0;padding:0}",
    ".related-posts li{margin:.5rem 0}",
    ".related-posts a{color:var(--text);text-decoration:none;font-weight:600}",
    ".related-posts a:hover{color:var(--accent-strong);text-decoration:underline}",
    ".related-posts .related-meta{color:var(--faint);font-size:.85rem;margin-left:.5rem;font-weight:400}"
  ].join("\n");
  document.head.appendChild(style);

  var article = document.querySelector("article.post") || document.querySelector("main");
  if (!article) return;

  // 읽는 시간: 한국어 기준 분당 약 500자
  var text = (article.innerText || "").replace(/\s+/g, "");
  var minutes = Math.max(1, Math.round(text.length / 500));
  var h1 = article.querySelector("h1");
  if (h1) {
    var rt = document.createElement("p");
    rt.className = "reading-time";
    rt.textContent = "읽는 데 약 " + minutes + "분";
    h1.insertAdjacentElement("afterend", rt);
  }

  // 목차: h2/h3가 2개 이상일 때 첫 소제목 앞에 삽입
  var headings = Array.prototype.slice.call(article.querySelectorAll("h2, h3"));
  if (headings.length >= 2) {
    var box = document.createElement("nav");
    box.className = "toc-box";
    box.setAttribute("aria-label", "목차");
    var label = document.createElement("p");
    label.textContent = "목차";
    box.appendChild(label);
    var ol = document.createElement("ol");
    headings.forEach(function (h, i) {
      if (!h.id) h.id = "section-" + (i + 1);
      var li = document.createElement("li");
      if (h.tagName === "H3") li.className = "toc-sub";
      var a = document.createElement("a");
      a.href = "#" + h.id;
      a.textContent = h.textContent.trim();
      li.appendChild(a);
      ol.appendChild(li);
    });
    box.appendChild(ol);
    headings[0].insertAdjacentElement("beforebegin", box);
  }

  // 관련 글: 같은 시리즈 또는 태그가 겹치는 다른 글
  var current = location.pathname.split("/").pop() || "index.html";
  fetch("search-index.json")
    .then(function (r) { return r.ok ? r.json() : []; })
    .then(function (posts) {
      var me = posts.filter(function (p) { return p.url === current; })[0];
      if (!me) return;
      var scored = posts
        .filter(function (p) { return p.url !== current; })
        .map(function (p) {
          var score = 0;
          if (p.series === me.series) score += 2;
          (p.tags || []).forEach(function (t) {
            if ((me.tags || []).indexOf(t) !== -1) score += 1;
          });
          return { post: p, score: score };
        })
        .filter(function (x) { return x.score > 0; })
        .sort(function (a, b) {
          return b.score - a.score || (a.post.date < b.post.date ? 1 : -1);
        })
        .slice(0, 3);
      if (!scored.length) return;
      var section = document.createElement("section");
      section.className = "related-posts";
      var title = document.createElement("h2");
      title.textContent = "관련 글";
      section.appendChild(title);
      var ul = document.createElement("ul");
      scored.forEach(function (x) {
        var li = document.createElement("li");
        var a = document.createElement("a");
        a.href = x.post.url;
        a.textContent = x.post.title;
        var meta = document.createElement("span");
        meta.className = "related-meta";
        meta.textContent = x.post.series + " · " + x.post.date;
        li.appendChild(a);
        li.appendChild(meta);
        ul.appendChild(li);
      });
      section.appendChild(ul);
      article.appendChild(section);
    })
    .catch(function () { /* 인덱스를 못 불러오면 조용히 생략 */ });
})();
