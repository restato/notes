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
    ".takeaway p{margin:0;color:var(--muted);line-height:1.65}"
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


  // 읽기 진행 바 (글 페이지)
  if (document.querySelector("article.post")) {
    var bar = document.createElement("div");
    bar.className = "reading-progress";
    document.body.appendChild(bar);
    var onScroll = function () {
      var h = document.documentElement;
      var max = h.scrollHeight - h.clientHeight;
      bar.style.width = (max > 0 ? (h.scrollTop / max) * 100 : 0) + "%";
    };
    document.addEventListener("scroll", onScroll, { passive: true });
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
    fetch("personas.json")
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

  // 이 글에서 얻은 것: meta description 요약 박스 (공유 박스 앞)
  var descMeta = document.querySelector('meta[name="description"]');
  if (descMeta && descMeta.content && !article.querySelector(".takeaway")) {
    var tk = document.createElement("section");
    tk.className = "takeaway";
    tk.setAttribute("aria-label", "이 글에서 얻은 것");
    var th = document.createElement("h2"); th.textContent = "이 글에서 얻은 것";
    var tp = document.createElement("p"); tp.textContent = descMeta.content;
    tk.appendChild(th); tk.appendChild(tp);
    article.appendChild(tk);
  }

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
