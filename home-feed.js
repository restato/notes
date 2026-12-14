(function () {
  "use strict";

  var PAGE_SIZE = 18;
  var state = { filter: "all", limit: PAGE_SIZE, items: [] };
  var listEl = document.getElementById("feed-list");
  var statusEl = document.getElementById("feed-status");
  var moreEl = document.getElementById("feed-more");
  var filterEls = Array.prototype.slice.call(document.querySelectorAll("[data-feed-filter]"));

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function safeUrl(value, external) {
    var url = String(value || "").trim();
    if (external) return /^https:\/\//i.test(url) ? url : "#";
    return /^[a-z0-9][a-z0-9._-]*\.html(?:#[a-z0-9_-]+)?$/i.test(url) ? url : "#";
  }

  function safeThumb(value) {
    var url = String(value || "").trim();
    return /^images\/[a-z0-9][a-z0-9._-]*\.(svg|png|gif|webp)$/i.test(url) &&
      !/^images\/og-/i.test(url) ? url : "";
  }

  function dateParts(date) {
    var parts = String(date || "").split("-").map(Number);
    return parts.length === 3 && parts.every(Boolean) ? parts : null;
  }

  function dateLabel(date) {
    var parts = dateParts(date);
    if (!parts) return String(date || "");
    var today = new Date();
    var current = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    var target = new Date(parts[0], parts[1] - 1, parts[2]);
    var days = Math.round((current - target) / 86400000);
    if (days === 0) return "오늘";
    if (days === 1) return "어제";
    return parts[0] + "년 " + parts[1] + "월 " + parts[2] + "일";
  }

  function relativeLabel(date, time) {
    var parts = dateParts(date);
    if (!parts) return String(date || "");
    var hm = String(time || "").match(/^(\d{2}):(\d{2})$/);
    // 발행 시각은 한국 시간 기준이므로 보는 사람의 시간대와 무관하게 계산한다.
    var target = new Date(date + "T" + (hm ? time : "00:00") + ":00+09:00");
    var diffMin = Math.floor((Date.now() - target.getTime()) / 60000);
    if (hm && diffMin >= 0 && diffMin < 60) return diffMin <= 1 ? "방금 전" : diffMin + "분 전";
    if (hm && diffMin >= 60 && diffMin < 1440) return Math.floor(diffMin / 60) + "시간 전";
    var kstToday = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit"
    }).format(new Date()).split("-").map(Number);
    var days = Math.round((Date.UTC(kstToday[0], kstToday[1] - 1, kstToday[2]) -
      Date.UTC(parts[0], parts[1] - 1, parts[2])) / 86400000);
    if (days <= 0) return "오늘";
    if (days === 1) return "어제";
    if (days < 7) return days + "일 전";
    if (days < 35) return Math.floor(days / 7) + "주 전";
    return parts[0] + "년 " + parts[1] + "월 " + parts[2] + "일";
  }

  function timeFromUrl(url) {
    var match = String(url || "").match(/-(\d{2})(\d{2})\.html$/);
    return match ? match[1] + ":" + match[2] : "";
  }

  function difficultyClass(value) {
    return { "입문": "difficulty-intro", "실무": "difficulty-practical", "심화": "difficulty-advanced" }[value] || "";
  }

  function seriesClass(series) {
    return {
      "모델 뉴스": "kind-model", "스택 노트": "kind-stack", "기능 하나씩": "kind-feature",
      "팁": "kind-tip", "월간 회고": "kind-retro", "도구 탐구": "kind-tool",
      "논문 읽기": "kind-paper", "비교 분석": "kind-compare", "실무 노트": "kind-practice",
      "소개": "kind-intro"
    }[series] || "kind-post";
  }

  function readPosts() {
    try {
      var value = JSON.parse(localStorage.getItem("read-posts") || "[]");
      return Array.isArray(value) ? value : [];
    } catch (e) {
      return [];
    }
  }

  function personaBySeries(data) {
    var personas = data && Array.isArray(data.personas) ? data.personas : [];
    var byId = {};
    var bySeries = {};
    personas.forEach(function (persona) {
      if (!persona || !persona.id || !persona.name) return;
      var color = /^#[0-9a-f]{6}$/i.test(String(persona.color || "")) ? persona.color : "#0066cc";
      var normalized = {
        id: String(persona.id),
        name: String(persona.name),
        role: String(persona.role || ""),
        icon: typeof persona.icon === "string" ? persona.icon : "",
        color: color,
        profileUrl: safeUrl("personas.html#" + persona.id, false)
      };
      byId[normalized.id] = normalized;
      (Array.isArray(persona.series) ? persona.series : []).forEach(function (series) {
        bySeries[series] = normalized;
      });
    });
    bySeries.__fallback = byId[data && data.fallback] || personas.map(function (persona) {
      return byId[persona.id];
    }).filter(Boolean)[0] || null;
    return bySeries;
  }

  function personaForSeries(personas, series) {
    return personas[series] || personas.__fallback || null;
  }

  function postItems(posts, personas) {
    var read = readPosts();
    return (Array.isArray(posts) ? posts : []).filter(function (post) {
      return post && post.title && post.url && post.date;
    }).map(function (post, index) {
      var isTip = post.series === "팁";
      var isModel = post.series === "모델 뉴스";
      return {
        type: isTip ? "tip" : "post",
        categories: isTip ? ["tip"] : (isModel ? ["post", "model"] : ["post"]),
        chip: post.series || "글",
        chipClass: seriesClass(post.series),
        title: post.title,
        summary: post.summary || "",
        url: safeUrl(post.url, false),
        external: false,
        date: post.date,
        time: timeFromUrl(post.url),
        difficulty: post.difficulty || "",
        thumb: safeThumb(post.thumb),
        thumbAlt: post.thumbAlt || "",
        persona: personaForSeries(personas, post.series),
        source: "",
        importance: 2,
        order: index,
        read: read.indexOf(post.url) !== -1
      };
    });
  }

  function linkItems(links, personas) {
    return (Array.isArray(links) ? links : []).filter(function (link) {
      return link && link.title && link.url && link.date;
    }).map(function (link, index) {
      var isGpu = /\bGPU\b/i.test(link.title + " " + link.summary);
      var isModel = link.tag === "모델" || isGpu;
      return {
        type: "link",
        categories: isModel ? ["link", "model"] : ["link"],
        chip: "링크 · " + (isGpu ? "GPU" : (link.tag || "기타")),
        chipClass: isModel ? "kind-model" : "kind-link",
        title: link.title,
        summary: link.summary || "",
        url: safeUrl(link.url, true),
        external: true,
        date: link.date,
        time: "",
        difficulty: "",
        persona: personaForSeries(personas, "링크"),
        source: link.source || "",
        importance: Number(link.importance) || 1,
        order: 1000 - index,
        read: false
      };
    });
  }

  function modelItems(html, personas) {
    if (!html) return [];
    var match = html.match(/var MODELS = \[([\s\S]*?)\n  \];/);
    if (!match) return [];
    var items = [];
    var pattern = /\{\s*id:\s*"([^"]+)",\s*note:\s*"([^"]*)",\s*post:\s*"([^"]*)",\s*featured:\s*"([^"]*)"\s*\}/g;
    var found;
    while ((found = pattern.exec(match[1])) !== null) {
      if (!found[4]) continue;
      items.push({
        type: "model",
        categories: ["model"],
        chip: "새 모델",
        chipClass: "kind-model",
        title: found[1],
        summary: found[2],
        url: safeUrl(found[3] || "models.html", false),
        external: false,
        date: found[4],
        time: "",
        difficulty: "",
        persona: personaForSeries(personas, "모델 뉴스"),
        source: "모델 페이지",
        importance: 2,
        order: items.length,
        read: false
      });
    }
    return items;
  }


  function sortItems(items) {
    var typeOrder = { post: 5, tip: 4, model: 2, link: 1 };
    return items.sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date)) ||
        String(b.time).localeCompare(String(a.time)) ||
        ((typeOrder[b.type] || 0) - (typeOrder[a.type] || 0)) ||
        (b.importance - a.importance) ||
        (b.order - a.order) ||
        String(a.title).localeCompare(String(b.title), "ko");
    });
  }

  function filteredItems() {
    if (state.filter === "all") return state.items;
    return state.items.filter(function (item) {
      return item.categories.indexOf(state.filter) !== -1;
    });
  }

  function updateCounts() {
    filterEls.forEach(function (button) {
      var filter = button.getAttribute("data-feed-filter");
      var count = filter === "all" ? state.items.length : state.items.filter(function (item) {
        return item.categories.indexOf(filter) !== -1;
      }).length;
      var countEl = button.querySelector(".feed-filter-count");
      if (countEl) countEl.textContent = count;
      button.setAttribute("aria-pressed", filter === state.filter ? "true" : "false");
      button.classList.toggle("active", filter === state.filter);
    });
  }

  function itemHtml(item) {
    var linkAttrs = item.external ? ' target="_blank" rel="noopener noreferrer"' : "";
    var absoluteDate = dateLabel(item.date) + (item.time ? " " + item.time : "");
    var relative = relativeLabel(item.date, item.time);

    var persona = item.persona
      ? '<a class="persona-link" href="' + esc(item.persona.profileUrl) + '" aria-label="' +
        esc(item.persona.name) + ' 글쓴이 소개 보기">' +
        '<span class="persona-avatar" style="--persona:' + esc(item.persona.color) +
        '" aria-hidden="true">' + item.persona.icon + "</span>" +
        '<span class="feed-author-text">' +
          '<span class="feed-author-name">' + esc(item.persona.name) + "</span>" +
          (item.persona.role ? '<span class="feed-author-role">' + esc(item.persona.role) + "</span>" : "") +
          '<span class="feed-author-sub"><time datetime="' +
            esc(item.date + (item.time ? "T" + item.time : "")) + '" title="' + esc(absoluteDate) + '">' +
            esc(relative) + "</time> · " + esc(item.chip) + "</span>" +
        "</span></a>"
      : '<span class="feed-author-text"><span class="feed-author-name">노트</span>' +
        '<span class="feed-author-sub"><time datetime="' + esc(item.date) + '" title="' +
        esc(absoluteDate) + '">' + esc(relative) + "</time> · " + esc(item.chip) + "</span></span>";

    var side = [];
    if (item.difficulty) {
      side.push('<span class="difficulty ' + difficultyClass(item.difficulty) + '">' + esc(item.difficulty) + "</span>");
    }
    if (item.read) side.push('<span class="feed-read">읽음</span>');
    if (item.external) side.push('<span class="feed-chip">외부 링크</span>');

    var thumb = item.thumb
      ? '<a class="feed-thumb" href="' + esc(item.url) + '"' + linkAttrs +
        ' tabindex="-1" aria-hidden="true"><img src="' + esc(item.thumb) +
        '" alt="" loading="lazy"></a>'
      : "";

    var footerMeta = [];
    if (item.type === "tip") footerMeta.push("2~3분 읽기");
    else if (item.type === "link") footerMeta.push("오늘의 링크");
    else if (item.type === "model") footerMeta.push("새 모델");
    if (item.source) footerMeta.push(item.source);
    if (item.difficulty && item.type === "post") footerMeta.push(item.difficulty + " 난이도");
    if (item.read) footerMeta.push("읽은 글");

    var cta = item.external ? "열기 ↗" : (item.type === "model" ? "글 보기 ›" : "읽기 ›");

    return '<article class="feed-item ' + item.chipClass + '">' +
      '<header class="feed-author">' + persona +
        (side.length ? '<span class="feed-author-side">' + side.join("") + "</span>" : "") +
      "</header>" +
      '<div class="feed-body">' +
        '<h3><a href="' + esc(item.url) + '"' + linkAttrs + ">" + esc(item.title) + "</a></h3>" +
        (item.summary ? "<p>" + esc(item.summary) + "</p>" : "") +
      "</div>" +
      thumb +
      '<footer class="feed-actions">' +
        '<span class="feed-actions-meta">' + esc(footerMeta.join(" · ")) + "</span>" +
        '<a class="feed-cta" href="' + esc(item.url) + '"' + linkAttrs + ">" + cta + "</a>" +
      "</footer>" +
    "</article>";
  }

  function render() {
    var items = filteredItems();
    var visible = items.slice(0, state.limit);
    var html = visible.map(itemHtml).join("");

    listEl.innerHTML = html || '<p class="feed-empty">이 분류에는 아직 항목이 없습니다.</p>';
    statusEl.textContent = items.length ? items.length + "개 중 " + visible.length + "개를 보여주고 있어요." : "";
    moreEl.hidden = visible.length >= items.length;
    updateCounts();
  }

  function renderPopular(posts) {
    var target = document.getElementById("popular-list");
    if (!target) return;
    var preferred = ["모델 뉴스", "스택 노트", "기능 하나씩", "팁", "월간 회고"];
    var sorted = (Array.isArray(posts) ? posts : []).slice().sort(function (a, b) {
      return String(b.date || "").localeCompare(String(a.date || "")) ||
        String(b.url || "").localeCompare(String(a.url || ""));
    });
    var picked = [];
    preferred.forEach(function (series) {
      var post = sorted.find(function (item) { return item.series === series; });
      if (post) picked.push(post);
    });
    sorted.forEach(function (post) {
      if (picked.length < 5 && post.series !== "소개" && picked.indexOf(post) === -1) picked.push(post);
    });
    target.innerHTML = picked.slice(0, 5).map(function (post, index) {
      return '<li><span class="popular-rank" aria-label="' + (index + 1) + '번째">' + (index + 1) + "</span>" +
        '<p class="post-meta"><span class="tag">' + esc(post.series) + '</span> <time datetime="' + esc(post.date) + '">' +
        esc(dateLabel(post.date)) + "</time></p>" +
        '<h3><a href="' + esc(safeUrl(post.url, false)) + '">' + esc(post.title) + "</a></h3>" +
        '<p class="popular-summary">' + esc(post.summary) + "</p></li>";
    }).join("") || '<li class="popular-loading">아직 고른 글이 없습니다.</li>';
  }

  function fetchJson(url) {
    return fetch(url).then(function (response) {
      if (!response.ok) throw new Error(response.status);
      return response.json();
    });
  }

  function fetchText(url) {
    return fetch(url).then(function (response) {
      if (!response.ok) throw new Error(response.status);
      return response.text();
    });
  }

  filterEls.forEach(function (button) {
    button.addEventListener("click", function () {
      state.filter = button.getAttribute("data-feed-filter") || "all";
      state.limit = PAGE_SIZE;
      render();
    });
  });

  moreEl.addEventListener("click", function () {
    state.limit += PAGE_SIZE;
    render();
  });

  Promise.allSettled([
    fetchJson("search-index.json"),
    fetchJson("links.json"),
    fetchText("models.html"),
    fetchJson("personas.json")
  ]).then(function (results) {
    var posts = results[0].status === "fulfilled" ? results[0].value : [];
    var links = results[1].status === "fulfilled" ? results[1].value : [];
    var personas = personaBySeries(results[3] && results[3].status === "fulfilled" ? results[3].value : null);
    var models = results[2].status === "fulfilled" ? modelItems(results[2].value, personas) : [];

    state.items = sortItems(postItems(posts, personas).concat(linkItems(links, personas), models));
    render();
    renderPopular(posts);

    if (!state.items.length) {
      listEl.innerHTML = '<p class="feed-empty">피드를 불러오지 못했습니다. <a href="series-model.html">시리즈에서 글 보기</a></p>';
      statusEl.textContent = "";
    }
  });

  // 대시보드: 트렌딩 1위 모델
  fetch("https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=1")
    .then(function (response) { return response.ok ? response.json() : null; })
    .then(function (data) {
      if (!data || !data.length) return;
      var model = data[0];
      var link = document.getElementById("dash-trending-link");
      if (!link) return;
      link.textContent = model.id;
      link.href = "https://huggingface.co/" + model.id;
      var parts = [];
      if (model.pipeline_tag) parts.push(model.pipeline_tag);
      if (typeof model.downloads === "number") parts.push("다운로드 " + model.downloads.toLocaleString("ko-KR"));
      if (typeof model.likes === "number") parts.push("좋아요 " + model.likes.toLocaleString("ko-KR"));
      document.getElementById("dash-trending-sub").textContent = parts.join(" · ");
      document.getElementById("dash-trending").hidden = false;
    }).catch(function () {});

  // 대시보드: 도구 최신 릴리스
  var tools = [
    ["LiteLLM", "BerriAI/litellm", "tool-litellm.html"],
    ["Langfuse", "langfuse/langfuse", "tool-langfuse.html"],
    ["vLLM", "vllm-project/vllm", "tool-vllm.html"],
    ["Hermes Agent", "NousResearch/hermes-agent", "tool-hermes-agent.html"],
    ["LangGraph", "langchain-ai/langgraph", "tool-langgraph.html"],
    ["Claude Code", "anthropics/claude-code", "tool-claude-code.html"],
    ["RisingWave", "risingwavelabs/risingwave", "tool-risingwave.html"]
  ];
  var toolList = document.getElementById("dash-tool-list");
  if (toolList) {
    tools.forEach(function (tool) {
      fetch("https://api.github.com/repos/" + tool[1] + "/releases/latest")
        .then(function (response) { return response.ok ? response.json() : null; })
        .then(function (data) {
          if (!data || !data.tag_name) return;
          var li = document.createElement("li");
          var a = document.createElement("a");
          var span = document.createElement("span");
          a.href = tool[2];
          a.textContent = tool[0];
          span.textContent = data.tag_name;
          li.appendChild(a);
          li.appendChild(span);
          toolList.appendChild(li);
          document.getElementById("dash-tools").hidden = false;
        }).catch(function () {});
    });
  }
})();
