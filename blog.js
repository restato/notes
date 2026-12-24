// 노트 블로그 공용 스크립트: 목차, 읽는 시간, 공유, 관련 글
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
    ".related-posts .related-meta{color:var(--faint);font-size:.85rem;margin-left:.5rem;font-weight:400}",
    ".share-box{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin-top:3rem;padding-top:1.5rem;border-top:1px solid var(--border)}",
    ".share-box .share-label{font-weight:700;font-size:.9rem;color:var(--muted);margin-right:.25rem}",
    ".share-btn{appearance:none;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:999px;padding:.45rem 1rem;font:inherit;font-size:.9rem;font-weight:600;cursor:pointer;transition:background .15s,color .15s,border-color .15s}",
    ".share-btn:hover{background:var(--accent-soft);color:var(--accent-strong);border-color:var(--accent)}",
    ".share-btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}",
    ".share-btn.copied{background:var(--accent-soft);color:var(--accent-strong);border-color:var(--accent)}",
    ".share-feedback{color:var(--accent-strong);font-size:.9rem;font-weight:600;opacity:0;transition:opacity .2s}",
    ".share-feedback.show{opacity:1}",
    ".read-badge{display:inline-block;background:var(--accent-soft);color:var(--accent-strong);border-radius:999px;padding:.1rem .6rem;font-size:.78rem;font-weight:700;margin-left:.5rem;vertical-align:middle}",
    ".series-progress{color:var(--muted);font-size:.95rem;margin:.5rem 0 0}",
    ".series-progress .bar{height:6px;background:var(--surface-muted);border-radius:999px;margin-top:.4rem;overflow:hidden}",
    ".series-progress .bar i{display:block;height:100%;background:var(--accent);border-radius:999px}",
    ".takeaway{background:var(--surface);border-radius:20px;padding:28px 32px;margin-top:3rem}",
    ".takeaway h2{font-size:1.05rem;margin:0 0 .5rem}",
    ".takeaway p{margin:0;color:var(--muted);line-height:1.65}",
    "article.article-ux{padding-top:52px}",
    ".article-ux .reading-time{margin:.25rem 0 1.25rem;color:var(--muted);font-size:.87rem}",
    ".article-ux .takeaway{margin:0 0 1rem;padding:14px 18px;background:var(--surface);border-radius:12px;border-left:3px solid var(--accent)}",
    ".article-ux .takeaway h2{font-size:.8rem;color:var(--accent-strong);letter-spacing:0;margin:0 0 4px}",
    ".article-ux .takeaway p{font-size:.98rem;line-height:1.6;color:var(--text)}",
    ".article-ux .takeaway.summary-is-lead p{font-size:1.06rem}",
    ".article-ux .toc-box{margin:0 0 1.5rem;padding:0;background:none;border-radius:12px;overflow:hidden}",
    ".article-ux .toc-box summary{display:flex;align-items:center;gap:.6rem;padding:11px 14px;cursor:pointer;min-height:44px;font-size:.9rem;font-weight:700;list-style:none;color:var(--text)}",
    ".article-ux .toc-box summary::-webkit-details-marker{display:none}",
    ".article-ux .toc-box summary::after{content:'';width:7px;height:7px;border-right:1.6px solid var(--muted);border-bottom:1.6px solid var(--muted);transform:rotate(45deg);margin:0 3px 4px 0;flex:none}",
    ".article-ux .toc-box[open] summary::after{transform:rotate(225deg);margin:4px 3px 0 0}",
    ".article-ux .toc-count{margin-left:auto;color:var(--muted);font-size:.76rem;font-weight:500;white-space:nowrap}",
    ".article-ux .toc-box nav{border-top:1px solid var(--border);padding:6px 10px 8px;max-height:min(40vh,280px);overflow:auto;overscroll-behavior:contain}",
    ".article-ux .toc-box ol{list-style:none;margin:0;padding:0;line-height:1.4}",
    ".article-ux .toc-box li{margin:0}",
    ".article-ux .toc-box li.toc-sub{margin:0 0 0 14px;font-size:.88rem}",
    ".article-ux .toc-box a{display:block;padding:7px 10px;border-radius:6px;font-size:.9rem;line-height:1.4;overflow-wrap:anywhere}",
    ".article-ux .toc-box a[aria-current='location']{background:var(--accent-soft);color:var(--accent-strong);font-weight:650}",
    ".article-ux .toc-box a:hover{background:var(--surface)}",
    ".article-ux .toc-box summary:focus-visible{outline:2px solid var(--accent);outline-offset:-3px}",
    ".article-ux .diagram-figure-tools{display:flex;justify-content:flex-end;margin:6px 0 0}",
    ".article-ux .diagram-open{display:inline-flex;align-items:center;gap:6px;padding:8px 12px;min-height:44px;background:var(--surface);border:1px solid var(--border);border-radius:8px;color:var(--text);text-decoration:none;font:inherit;font-size:.84rem;font-weight:600}",
    ".article-ux .diagram-open:hover{color:var(--accent-strong);border-color:var(--accent)}",
    ".article-ux .diagram-open svg{width:15px;height:15px;border-radius:0;background:none;display:inline;margin:0;flex:none}",
    ".diagram-dialog{width:min(1100px,calc(100% - 20px));max-width:none;max-height:90vh;max-height:90dvh;margin:auto;padding:0;border:1px solid var(--border);border-radius:12px;background:var(--bg);color:var(--text);box-shadow:var(--shadow);overflow:auto}",
    ".diagram-dialog::backdrop{background:rgba(0,0,0,.72)}",
    ".diagram-dialog .diagram-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:5px 8px;padding:10px 14px;background:var(--bg);border-bottom:1px solid var(--border);position:sticky;top:0;z-index:1}",
    ".diagram-dialog .diagram-title{font-size:.95rem;flex:1;margin:0;min-width:65px}",
    ".diagram-dialog .diagram-toolbar button,.diagram-dialog .diagram-toolbar a{font:inherit;font-size:.82rem;font-weight:600;min-height:44px;display:inline-flex;align-items:center;text-decoration:none;padding:8px 10px;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:8px;cursor:pointer;white-space:nowrap}",
    ".diagram-dialog .diagram-toolbar button:hover,.diagram-dialog .diagram-toolbar a:hover{color:var(--accent-strong);border-color:var(--accent)}",
    ".diagram-dialog .diagram-viewport{overflow:auto;max-height:calc(90vh - 100px);max-height:calc(90dvh - 100px);padding:8px;overscroll-behavior:contain;background:var(--surface-muted)}",
    ".diagram-dialog .diagram-viewport img{display:block;width:100%;height:auto;max-width:100%;background:var(--surface);margin:auto}",
    ".diagram-dialog .diagram-viewport.original img{max-width:none;width:auto;margin:0}",
    ".diagram-dialog .diagram-caption{padding:10px 14px;margin:0;font-size:.86rem;line-height:1.5;color:var(--muted)}",
    "@media(max-width:720px){article.article-ux{padding-top:32px}.article-ux .takeaway{padding:12px 14px}.article-ux .toc-box nav{max-height:240px}.diagram-dialog .diagram-toolbar{padding:8px}.diagram-dialog .diagram-toolbar button,.diagram-dialog .diagram-toolbar a{font-size:.77rem;padding:6px 8px}}",
    "@media print{.diagram-figure-tools,.diagram-dialog{display:none!important}.article-ux .toc-box{display:none}}"
  ].join("\n");
  document.head.appendChild(style);


  // 테마 토글: 헤더에 버튼 추가, 선택은 localStorage에 저장
  try {
    var saved = localStorage.getItem("theme");
    if (saved) document.documentElement.setAttribute("data-theme", saved);
  } catch (e) {}
  var nav = document.querySelector(".site-header nav");
  if (nav) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "theme-toggle";
    btn.setAttribute("aria-label", "다크 모드 전환");
    function currentDark() {
      var th = document.documentElement.getAttribute("data-theme");
      if (th) return th === "dark";
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
    function paint() {
      var dark = currentDark();
      btn.textContent = dark ? "☀" : "☾";
      btn.setAttribute("aria-pressed", dark ? "true" : "false");
    }
    function syncGiscus(theme) {
      var frame = document.querySelector("iframe.giscus-frame");
      if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage(
          { giscus: { setConfig: { theme: theme } } },
          "https://giscus.app"
        );
      }
    }
    paint();
    btn.addEventListener("click", function () {
      var next = currentDark() ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem("theme", next); } catch (e) {}
      paint();
      syncGiscus(next);
    });
    nav.appendChild(btn);
  }


  // 발행된 글만 상세 UX를 적용하고 허브/소개/검색 페이지는 기존 동작을 유지한다.
  var articleType = document.querySelector('meta[property="og:type"]');
  var editorialArticle = articleType && articleType.content === "article"
    ? document.querySelector("article.post") : null;
  var originalEnd = null;
  if (editorialArticle) {
    editorialArticle.classList.add("article-ux");
    originalEnd = document.createElement("span");
    originalEnd.setAttribute("aria-hidden", "true");
    originalEnd.style.display = "block";
    editorialArticle.appendChild(originalEnd);
  }

  // 읽기 진행 바 (발행 글은 공유/추천/댓글이 아닌 본문 범위 기준)
  if (document.querySelector("article.post")) {
    var bar = document.createElement("div");
    bar.className = "reading-progress";
    bar.setAttribute("aria-hidden", "true");
    document.body.appendChild(bar);
    var scrollFrame = 0;
    function updateProgress() {
      scrollFrame = 0;
      var h = document.documentElement;
      var max = h.scrollHeight - h.clientHeight;
      var ratio = max > 0 ? h.scrollTop / max : 0;
      if (editorialArticle && originalEnd) {
        var top = editorialArticle.getBoundingClientRect().top + window.scrollY;
        var end = originalEnd.getBoundingClientRect().bottom + window.scrollY;
        var header = document.querySelector(".site-header");
        var start = Math.max(0, top - (header ? header.offsetHeight : 0));
        var finish = Math.max(start + 1, end - window.innerHeight);
        ratio = (window.scrollY - start) / (finish - start);
      }
      bar.style.width = Math.min(100, Math.max(0, ratio * 100)) + "%";
    }
    var onScroll = function () {
      if (!scrollFrame) scrollFrame = requestAnimationFrame(updateProgress);
    };
    document.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    window.addEventListener("load", onScroll, { once: true });
    onScroll();
  }

  // 코드 하이라이트: 외부 라이브러리 없이 Python/YAML/JSON/bash/TOML만 가볍게
  // <code class="language-python">처럼 언어가 적혀 있으면 그걸 쓰고, 없으면 내용으로 감지합니다.
  // 토큰을 span으로 감싸기만 하므로 복사되는 텍스트는 원본과 같습니다.
  (function highlightCode() {
    var KEYWORDS = {
      python: "and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield",
      bash: "if then else elif fi for while do done case esac function in echo export local return set unset shift source alias",
      yaml: "true false null yes no on off",
      json: "true false null",
      toml: "true false"
    };
    var CONSTANTS = "True False None self cls";
    var COMMANDS = "pip pip3 python python3 curl wget git docker npm npx node vllm litellm claude codex uv uvx brew apt sudo chmod mkdir cd ls cat grep sed awk ssh scp rsync make cargo go java ollama huggingface-cli hf";

    function esc(s) {
      return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }
    function span(cls, s) { return '<span class="tok-' + cls + '">' + esc(s) + "</span>"; }

    function detect(text) {
      var t = text.replace(/^\s+/, "");
      if (/^[[{]/.test(t) && /"[^"\n]+"\s*:/.test(t)) return "json";
      if (/^\s*\[[^\]\n]+\]\s*$/m.test(text) && /^\s*[\w.-]+\s*=\s*["'\d[]/m.test(text)) return "toml";
      if (/^\s*(from\s+[\w.]+\s+import|import\s+[\w.]+|def\s+\w+\s*\(|class\s+\w+|async\s+def)\b/m.test(text) ||
          /^\s*(return|raise|yield|await|print)\b/m.test(text) ||
          /^\s*\w+\s*=\s*(\[|\{|[\w.]+\()/m.test(text)) return "python";
      if (/^\s*(-\s+)?[\w.-]+:\s*(\S.*)?$/m.test(text) &&
          !/^\s*(pip|curl|export|vllm|litellm)\b/m.test(text)) return "yaml";
      return "bash";
    }

    // 언어별 토큰 규칙: [클래스, 정규식(현재 위치에서만 매칭)]
    function rules(lang) {
      var comment = lang === "json" ? null : ["comment", /(?:^|\s)(#[^\n]*)/];
      var str = ["string", /(?:[rbfuRBFU]{0,2})?(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/];
      var num = ["number", /\b\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?\b/];
      var list = [];
      if (lang === "json") {
        list.push(["key", /"(?:\\.|[^"\\])*"(?=\s*:)/], str, num);
      } else if (lang === "yaml") {
        list.push(comment,
          ["key", /[\w.-]+(?=\s*:(?:\s|$))/],
          str, num,
          ["attr", /--?[\w-]+/]);
      } else if (lang === "toml") {
        list.push(comment,
          ["type", /^\s*\[[^\]\n]+\]/],
          ["key", /[\w.-]+(?=\s*=)/],
          str, num);
      } else if (lang === "bash") {
        list.push(comment,
          str,
          ["attr", /--[\w][\w-]*/],
          ["attr", /(?:^|\s)(-[a-zA-Z]\b)/],
          ["constant", /\$\{?\w+\}?/],
          ["key", /\b[A-Z][A-Z0-9_]{2,}(?==)/],
          num);
      } else { // python
        list.push(comment,
          ["attr", /@[\w.]+/],
          str, num);
      }
      return list.filter(Boolean);
    }

    function highlight(text, lang) {
      var kw = {};
      (KEYWORDS[lang] || "").split(" ").forEach(function (w) { kw[w] = 1; });
      var cons = {};
      CONSTANTS.split(" ").forEach(function (w) { cons[w] = 1; });
      var cmds = {};
      COMMANDS.split(" ").forEach(function (w) { cmds[w] = 1; });
      var pats = rules(lang).map(function (r) {
        return [r[0], new RegExp(r[1].source, "ym")];
      });
      var ident = /[A-Za-z_][\w-]*/y;
      var out = "", i = 0, expectName = false;
      while (i < text.length) {
        var matched = false;
        for (var p = 0; p < pats.length; p++) {
          var re = pats[p][1];
          re.lastIndex = i;
          var m = re.exec(text);
          if (!m) continue;
          // 주석/짧은 플래그는 앞 공백을 캡처에 포함하므로 공백은 그대로 둡니다.
          var tok = m[1] !== undefined ? m[1] : m[0];
          var lead = m[0].length - tok.length;
          if (lead > 0) out += esc(text.slice(i, i + lead));
          out += span(pats[p][0], tok);
          i += m[0].length;
          matched = true;
          expectName = false;
          break;
        }
        if (matched) continue;
        ident.lastIndex = i;
        var id = ident.exec(text);
        if (id) {
          var word = id[0];
          var rest = text.slice(i + word.length);
          var cls = null;
          if (expectName) cls = "function";
          else if (kw[word]) cls = "keyword";
          else if (lang === "python" && cons[word]) cls = "constant";
          else if (lang === "bash" && cmds[word] &&
                   /(?:^|\n)\s*$/.test(text.slice(Math.max(0, i - 40), i))) cls = "function";
          else if (/^\s*\(/.test(rest)) cls = "function";
          else if (lang === "python" && /^[A-Z][A-Z0-9_]+$/.test(word)) cls = "constant";
          else if (lang === "python" && /^[A-Z]/.test(word)) cls = "type";
          out += cls ? span(cls, word) : esc(word);
          expectName = lang === "python" && (word === "def" || word === "class");
          i += word.length;
          continue;
        }
        out += esc(text[i]);
        if (!/\s/.test(text[i])) expectName = false;
        i++;
      }
      return out;
    }

    document.querySelectorAll("pre").forEach(function (pre) {
      var code = pre.querySelector("code");
      if (!code || code.querySelector(".tok-keyword, .tok-string, .tok-comment")) return;
      var lang = null;
      var m = /(?:language|lang)-(\w+)/.exec(code.className + " " + pre.className);
      if (m) lang = m[1].toLowerCase();
      if (lang === "py") lang = "python";
      if (lang === "sh" || lang === "shell" || lang === "zsh") lang = "bash";
      if (lang === "yml") lang = "yaml";
      if (!KEYWORDS[lang]) lang = detect(code.textContent);
      code.setAttribute("data-lang", lang);
      code.innerHTML = highlight(code.textContent, lang);
    });
  })();

  // 코드 블록 복사 버튼
  document.querySelectorAll("pre").forEach(function (pre) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "code-copy";
    b.textContent = "복사";
    b.addEventListener("click", function () {
      var code = pre.querySelector("code");
      var text = code ? code.innerText : pre.innerText;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(function () {
          b.textContent = "복사됐어요";
          setTimeout(function () { b.textContent = "복사"; }, 2000);
        });
      }
    });
    pre.appendChild(b);
  });


  // 시리즈 완독 체크: 읽은 글 기록, 시리즈 페이지에 읽음 표시와 진행률
  var READ_KEY = "read-posts";
  function readSet() {
    try { return JSON.parse(localStorage.getItem(READ_KEY) || "[]"); } catch (e) { return []; }
  }
  if (/^series-/.test(location.pathname.split("/").pop() || "")) {
    var cards = Array.prototype.slice.call(document.querySelectorAll(".post-card"));
    var read = readSet();
    var done = 0;
    cards.forEach(function (card) {
      var a = card.querySelector("a[href]");
      if (!a) return;
      var file = a.getAttribute("href").split("/").pop().split("#")[0];
      if (read.indexOf(file) !== -1) {
        done++;
        var badge = document.createElement("span");
        badge.className = "read-badge";
        badge.textContent = "읽음";
        var title = card.querySelector("h2, h3") || a;
        title.appendChild(badge);
      }
    });
    if (cards.length) {
      var hero = document.querySelector(".hero") || document.querySelector("main");
      if (hero) {
        var prog = document.createElement("div");
        prog.className = "series-progress";
        prog.innerHTML = done + "/" + cards.length + " 읽음" +
          '<div class="bar"><i style="width:' + Math.round(done / cards.length * 100) + '%"></i></div>';
        hero.appendChild(prog);
      }
    }
  }

  var article = document.querySelector("article.post");
  if (!article) return;
  // Build-time links are present in raw HTML for crawlers and no-JS readers.
  // Remove temporarily so original reading time, headings, and progress are unaffected.
  var staticPostLinks = article.querySelector("[data-static-post-links]");
  if (staticPostLinks) staticPostLinks.remove();

  // 이 글을 읽음 기록
  try {
    var cur = location.pathname.split("/").pop();
    var set = readSet();
    if (cur && set.indexOf(cur) === -1) {
      set.push(cur);
      localStorage.setItem(READ_KEY, JSON.stringify(set));
    }
  } catch (e) {}

  // 글쓴이 페르소나: personas.json의 시리즈 매핑으로 자동 표시
  if (cur !== "about.html" && !article.querySelector(".post-byline")) {
    var eyebrow = article.querySelector(".eyebrow");
    var seriesName = eyebrow ? eyebrow.textContent.split("·")[0].trim() : "";
    fetch("personas.json", { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        var personas = data && Array.isArray(data.personas) ? data.personas : [];
        var persona = personas.filter(function (item) {
          return item && Array.isArray(item.series) && item.series.indexOf(seriesName) !== -1;
        })[0] || personas.filter(function (item) {
          return item && item.id === (data && data.fallback);
        })[0] || personas[0];
        if (!persona || !persona.id || !persona.name || article.querySelector(".post-byline")) return;

        var byline = document.createElement("p");
        byline.className = "post-byline";
        var link = document.createElement("a");
        link.className = "persona-link";
        link.href = "personas.html#" + encodeURIComponent(persona.id);
        link.setAttribute("aria-label", persona.name + " 글쓴이 소개 보기");
        var avatar = document.createElement("span");
        avatar.className = "persona-avatar";
        avatar.setAttribute("aria-hidden", "true");
        avatar.style.setProperty("--persona",
          /^#[0-9a-f]{6}$/i.test(String(persona.color || "")) ? persona.color : "#0066cc");
        avatar.innerHTML = typeof persona.icon === "string" ? persona.icon : "";
        if (/^images\/personas\/[a-z0-9-]+\.webp$/.test(String(persona.portrait || ""))) {
          avatar.style.setProperty("--portrait", "url(" + persona.portrait + ")");
        }
        var name = document.createElement("span");
        name.textContent = persona.name;
        link.appendChild(avatar);
        link.appendChild(name);
        byline.appendChild(link);
        if (seriesName) {
          var role = document.createElement("span");
          role.className = "post-byline-series";
          role.textContent = persona.role || (seriesName + " 담당");
          byline.appendChild(role);
        }
        var anchorEl = article.querySelector("time") || eyebrow;
        if (anchorEl) anchorEl.insertAdjacentElement("afterend", byline);
        else article.insertAdjacentElement("afterbegin", byline);
      })
      .catch(function () { /* 페르소나를 못 불러오면 조용히 생략 */ });
  }

  // 핵심 요약: 기존 글의 meta description만 사용하고 새 사실을 만들지 않는다.
  // 기존 글의 원래 section-N 앵커 번호를 지키기 위해 본문 뒤에 먼저 생성한다.
  var originalText = (article.innerText || "").replace(/\s+/g, "");
  var descMeta = document.querySelector('meta[name="description"]');
  var tk = null;
  if (descMeta && descMeta.content && !article.querySelector(".takeaway")) {
    tk = document.createElement("section");
    tk.className = "takeaway";
    tk.setAttribute("aria-label", editorialArticle ? "글 요약" : "이 글에서 얻은 것");
    var th = document.createElement("h2"); th.textContent = editorialArticle ? "한눈에 보기" : "이 글에서 얻은 것";
    var tp = document.createElement("p"); tp.textContent = descMeta.content;
    tk.appendChild(th); tk.appendChild(tp);
    article.appendChild(tk);
  }

  // 읽는 시간: 본문 원래 내용 기준, 한국어 분당 약 500자
  var text = editorialArticle ? originalText : (article.innerText || "").replace(/\s+/g, "");
  var minutes = Math.max(1, Math.round(text.length / 500));
  var h1 = article.querySelector("h1");
  var rt = null;
  if (h1) {
    rt = document.createElement("p");
    rt.className = "reading-time";
    rt.textContent = "읽는 데 약 " + minutes + "분";
    h1.insertAdjacentElement("afterend", rt);
  }

  // 먼저 기존 번호와 명시된 ID를 보존한다. 실제 글에서만 목차를 접고 펼칠 수 있다.
  var headings = Array.prototype.slice.call(article.querySelectorAll("h2, h3"));
  if (editorialArticle || headings.length >= 2) {
    headings.forEach(function (h, i) {
      if (h.id) return;
      var base = "section-" + (i + 1), id = base, suffix = 1;
      while (document.getElementById(id)) id = base + "-" + (++suffix);
      h.id = id;
    });
  }
  if (editorialArticle && tk && rt) {
    var lead = article.querySelector(".lead");
    // 소개문과 요약이 동일하면 기존 lead를 카드 안으로 옮긴다. 원문의 링크도 보존한다.
    function normalizeSummary(value) { return value.replace(/[\s.!?。！？]+/g, "").trim(); }
    if (lead && normalizeSummary(lead.textContent) === normalizeSummary(tp.textContent)) {
      tk.classList.add("summary-is-lead");
      lead.classList.remove("lead");
      tk.replaceChild(lead, tp);
    }
    rt.insertAdjacentElement("afterend", tk);
  }

  // 목차: 요약이나 추천 등 자동 생성한 UI를 본문 소제목으로 세지 않는다.
  var contentHeadings = editorialArticle ? headings.filter(function (h) {
    return !h.closest(".takeaway,.subscribe,.related-posts,.share-box,.comments") && h.textContent.trim();
  }) : headings;
  if (contentHeadings.length >= 2) {
    var box, listNav;
    if (editorialArticle) {
      box = document.createElement("details");
      box.className = "toc-box";
      box.open = window.matchMedia("(min-width: 721px)").matches && contentHeadings.length <= 6;
      var summary = document.createElement("summary");
      var titleLabel = document.createElement("span"); titleLabel.textContent = "목차";
      var countLabel = document.createElement("span"); countLabel.className = "toc-count";
      countLabel.textContent = contentHeadings.length + "개 소제목";
      summary.appendChild(titleLabel); summary.appendChild(countLabel);
      box.appendChild(summary);
      listNav = document.createElement("nav");
      listNav.setAttribute("aria-label", "글 목차");
    } else {
      box = document.createElement("nav");
      box.className = "toc-box";
      box.setAttribute("aria-label", "목차");
      var label = document.createElement("p");
      label.textContent = "목차";
      box.appendChild(label);
      listNav = box;
    }
    var ol = document.createElement("ol");
    var tocLinks = [];
    contentHeadings.forEach(function (h) {
      var li = document.createElement("li");
      if (h.tagName === "H3") li.className = "toc-sub";
      var a = document.createElement("a");
      a.href = "#" + encodeURIComponent(h.id);
      a.textContent = h.textContent.trim();
      tocLinks.push(a);
      li.appendChild(a);
      ol.appendChild(li);
    });
    listNav.appendChild(ol);
    if (editorialArticle) {
      box.appendChild(listNav);
      var intro = article.querySelector(".lead");
      if (intro && (intro.compareDocumentPosition(contentHeadings[0]) & Node.DOCUMENT_POSITION_FOLLOWING)) {
        intro.insertAdjacentElement("afterend", box);
      } else {
        (tk || rt || h1 || contentHeadings[0]).insertAdjacentElement("afterend", box);
      }
      var activeFrame = 0, activeIndex = -1;
      function updateActive() {
        activeFrame = 0;
        var next = -1;
        var header = document.querySelector(".site-header");
        var boundary = (header ? header.offsetHeight : 0) + 35;
        for (var i = 0; i < contentHeadings.length; i++) {
          if (contentHeadings[i].getBoundingClientRect().top <= boundary) next = i;
          else break;
        }
        if (activeIndex === next) return;
        if (activeIndex >= 0) tocLinks[activeIndex].removeAttribute("aria-current");
        if (next >= 0) tocLinks[next].setAttribute("aria-current", "location");
        activeIndex = next;
      }
      function queueActive() {
        if (!activeFrame) activeFrame = requestAnimationFrame(updateActive);
      }
      document.addEventListener("scroll", queueActive, { passive: true });
      window.addEventListener("resize", queueActive);
      box.addEventListener("toggle", queueActive);
      queueActive();
    } else {
      headings[0].insertAdjacentElement("beforebegin", box);
    }
  }

  // 이미지 확대: 기본은 기존 그림 원본으로 가는 링크, 지원하는 브라우저는 네이티브 대화상자.
  // 대화상자에서는 맞춤 보기와 원본 크기(가로/세로 스크롤)를 전환할 수 있다.
  if (editorialArticle) {
    var figureImages = article.querySelectorAll("figure img");
    if (figureImages.length) {
      var dialog = document.createElement("dialog");
      dialog.className = "diagram-dialog";
      dialog.setAttribute("aria-labelledby", "note-diagram-title");
      dialog.innerHTML =
        '<div class="diagram-toolbar"><h2 class="diagram-title" id="note-diagram-title">그림 확대</h2>' +
        '<button type="button" class="diagram-size" aria-pressed="false">원본 크기</button>' +
        '<a class="diagram-original" target="_blank" rel="noopener noreferrer">원본 열기</a>' +
        '<button type="button" class="diagram-close" autofocus>닫기</button></div>' +
        '<div class="diagram-viewport" tabindex="0" role="region" aria-label="확대한 그림"><img></div>' +
        '<p class="diagram-caption"></p>';
      var dialogImg = dialog.querySelector("img");
      var viewport = dialog.querySelector(".diagram-viewport");
      var sizeBtn = dialog.querySelector(".diagram-size");
      var closeBtn = dialog.querySelector(".diagram-close");
      var sourceLink = dialog.querySelector(".diagram-original");
      var caption = dialog.querySelector(".diagram-caption");
      var trigger = null;
      function resetZoom() {
        viewport.classList.remove("original");
        sizeBtn.textContent = "원본 크기";
        sizeBtn.setAttribute("aria-pressed", "false");
        viewport.scrollTop = viewport.scrollLeft = 0;
      }
      sizeBtn.addEventListener("click", function () {
        var zoomed = viewport.classList.toggle("original");
        sizeBtn.textContent = zoomed ? "화면에 맞춤" : "원본 크기";
        sizeBtn.setAttribute("aria-pressed", zoomed ? "true" : "false");
        viewport.scrollTop = viewport.scrollLeft = 0;
      });
      closeBtn.addEventListener("click", function () { dialog.close(); });
      dialog.addEventListener("click", function (event) {
        if (event.target === dialog) dialog.close();
      });
      dialog.addEventListener("close", function () {
        resetZoom();
        dialogImg.removeAttribute("src");
        if (trigger) trigger.focus({ preventScroll: true });
        trigger = null;
      });
      if (typeof dialog.showModal === "function") document.body.appendChild(dialog);
      figureImages.forEach(function (img, index) {
        if (img.closest("a") || !img.getAttribute("src")) return;
        var figure = img.closest("figure");
        var tools = document.createElement("div");
        tools.className = "diagram-figure-tools";
        var link = document.createElement("a");
        link.className = "diagram-open";
        link.href = img.src;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.setAttribute("aria-label", figureImages.length > 1 ? "그림 " + (index + 1) + " 확대" : "그림 확대");
        link.innerHTML = '<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="8" r="5.5"/><path d="m12 12 5 5M8 5.5v5M5.5 8h5"/></svg>그림 확대';
        var figCaption = figure.querySelector("figcaption");
        if (typeof dialog.showModal === "function") {
          link.setAttribute("aria-haspopup", "dialog");
          link.addEventListener("click", function (event) {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            var source = img.currentSrc || img.src;
            dialogImg.src = source;
            dialogImg.alt = img.alt || "";
            sourceLink.href = source;
            caption.textContent = figCaption ? figCaption.textContent.trim() : "";
            caption.hidden = !caption.textContent;
            trigger = link;
            resetZoom();
            try {
              dialog.showModal();
              event.preventDefault();
              closeBtn.focus();
            } catch (e) { /* 실패하면 원본 링크 기본 동작 */ }
          });
        }
        tools.appendChild(link);
        figure.appendChild(tools);
      });
    }
  }

  // 공유: 글 하단에 링크 복사 / (모바일) 공유하기 버튼
  // 관련 글은 비동기로 뒤에 붙으므로, 공유 박스가 관련 글 위에 옵니다.
  if (article.classList.contains("post")) {
    var shareBox = document.createElement("section");
    shareBox.className = "share-box";
    shareBox.setAttribute("aria-label", "이 글 공유하기");

    var shareLabel = document.createElement("span");
    shareLabel.className = "share-label";
    shareLabel.textContent = "이 글 공유하기";
    shareBox.appendChild(shareLabel);

    var feedback = document.createElement("span");
    feedback.className = "share-feedback";
    feedback.setAttribute("role", "status");
    feedback.setAttribute("aria-live", "polite");

    var feedbackTimer = null;
    function showFeedback(message) {
      feedback.textContent = message;
      feedback.classList.add("show");
      if (feedbackTimer) clearTimeout(feedbackTimer);
      feedbackTimer = setTimeout(function () {
        feedback.classList.remove("show");
      }, 2000);
    }

    var copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "share-btn";
    copyBtn.textContent = "링크 복사";
    copyBtn.addEventListener("click", function () {
      var url = location.href;
      function done() {
        copyBtn.textContent = "복사됐어요";
        copyBtn.classList.add("copied");
        showFeedback("링크가 복사됐어요");
        setTimeout(function () {
          copyBtn.textContent = "링크 복사";
          copyBtn.classList.remove("copied");
        }, 2000);
      }
      function fallback() {
        var ta = document.createElement("textarea");
        ta.value = url;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        try {
          if (document.execCommand("copy")) done();
          else showFeedback("복사에 실패했어요");
        } catch (e) {
          showFeedback("복사에 실패했어요");
        }
        document.body.removeChild(ta);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, fallback);
      } else {
        fallback();
      }
    });
    shareBox.appendChild(copyBtn);

    if (navigator.share) {
      var shareBtn = document.createElement("button");
      shareBtn.type = "button";
      shareBtn.className = "share-btn";
      shareBtn.textContent = "공유하기";
      shareBtn.addEventListener("click", function () {
        var data = { title: document.title, url: location.href };
        var desc = document.querySelector('meta[name="description"]');
        if (desc && desc.content) data.text = desc.content;
        navigator.share(data).catch(function () { /* 사용자가 취소하면 조용히 종료 */ });
      });
      shareBox.appendChild(shareBtn);
    }

    shareBox.appendChild(feedback);
    article.appendChild(shareBox);
  }

  // 이메일 구독: 글 하단에 follow.it 구독 폼 삽입 (댓글 섹션 위)
  if (article.classList.contains("post") && !article.querySelector(".subscribe")) {
    var sub = document.createElement("section");
    sub.className = "subscribe";
    sub.setAttribute("aria-label", "이메일 구독");
    sub.innerHTML =
      '<div class="subscribe-text"><h2>새 글을 이메일로 받아보세요</h2>' +
      '<p>모델 뉴스와 스택 노트, 기능 탐구를 하루 한 번 묶어서 보내드립니다. <span class="powered">Powered by follow.it</span></p></div>' +
      '<form action="https://api.follow.it/subscription-form/YlJGRm5URUZVUHRaL3h0cWRmcnFEUlMxUGJTMjJTdXo2WXdEWU5qS2JzSnJFRG9nbGpxaWNDNXVac2JxbnRlRFc4NWRDQkIvVFhlZkMvMkg2WGpiRjZpblptMi9DSDRjd3g1N2hGWUZjV2JIUTRKV3NOcTNKZEk4RmdRbkY0NFl8aHByTC9XcFhPbFlyUnRSaFcrV1pTN3lnbTRHdnRyZGkza0ptcUdPdFhjYz0=/8" method="post">' +
      '<input type="email" name="email" required placeholder="이메일 주소" aria-label="이메일 주소">' +
      '<button type="submit">구독하기</button>' +
      "</form>";
    article.appendChild(sub);
  }

  // Preserve one related/previous-next block, after the usual article controls.
  if (staticPostLinks) { article.appendChild(staticPostLinks); return; }
  // 관련 글: 같은 시리즈 또는 태그가 겹치는 다른 글
  var current = location.pathname.split("/").pop() || "index.html";
  fetch("search-index.json")
    .then(function (r) { return r.ok ? r.json() : []; })
    .then(function (posts) {
      var me = posts.filter(function (p) { return p.url === current; })[0];
      if (!me) return;

      // 이전/다음 글 (같은 시리즈, 날짜순)
      var same = posts.filter(function (p) { return p.series === me.series; })
        .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      var idx = same.map(function (p) { return p.url; }).indexOf(current);
      if (idx !== -1 && same.length > 1) {
        var pn = document.createElement("nav");
        pn.className = "prev-next";
        pn.setAttribute("aria-label", "이전 글과 다음 글");
        [["prev", same[idx - 1], "‹ 이전 글"], ["next", same[idx + 1], "다음 글 ›"]].forEach(function (x) {
          if (!x[1]) { pn.appendChild(document.createElement("span")); return; }
          var a = document.createElement("a");
          a.href = x[1].url;
          a.className = "pn-" + x[0];
          var l = document.createElement("span"); l.className = "pn-label"; l.textContent = x[2];
          var ti = document.createElement("span"); ti.className = "pn-title"; ti.textContent = x[1].title;
          a.appendChild(l); a.appendChild(ti); pn.appendChild(a);
        });
        article.appendChild(pn);
      }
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
