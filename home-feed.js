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

  function postItems(posts) {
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
        source: "",
        importance: 2,
        order: index,
        read: read.indexOf(post.url) !== -1
      };
    });
  }

  function linkItems(links) {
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
        source: link.source || "",
        importance: Number(link.importance) || 1,
        order: 1000 - index,
        read: false
      };
    });
  }

  function modelItems(html) {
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
        source: "모델 페이지",
        importance: 2,
        order: items.length,
        read: false
      });
    }
    return items;
  }


  function expertInitials(expert) {
    if (expert.initials) return expert.initials;
    var name = String(expert.name || "").replace(/\s*\([^)]*\)\s*/g, " ").trim();
    var words = name.split(/\s+/).filter(Boolean);
    if (!words.length) return "?";
    if (/^[가-힣]{2,}$/.test(words[0])) return words[0].slice(0, 2);
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
  }

  function expertItems(data) {
    if (!data || !Array.isArray(data.experts)) return [];
    var domains = {};
    (Array.isArray(data.domains) ? data.domains : []).forEach(function (domain) {
      if (domain && domain.id) domains[domain.id] = domain;
    });
    return data.experts.filter(function (expert) {
      return expert && expert.id && expert.name && (expert.lastActivity || (expert.latest && expert.latest.date));
    }).map(function (expert, index) {
      var latest = expert.latest || {};
      var external = /^https:\/\//i.test(String(latest.url || ""));
      var domain = domains[expert.domain] || {};
      var color = /^#[0-9a-f]{6}$/i.test(String(domain.color || "")) ? domain.color : "#175cd3";
      return {
        type: "expert",
        categories: ["expert"],
        chip: "참조",
        chipClass: "kind-expert",
        title: latest.title || (expert.name + " 최근 활동"),
        summary: latest.summary || expert.intro || "",
        url: external ? safeUrl(latest.url, true) : safeUrl("experts.html#" + expert.id, false),
        external: external,
        date: latest.date || expert.lastActivity,
        time: "",
        difficulty: "",
        source: expert.name,
        domainLabel: domain.label || "",
        avatar: {
          initials: expertInitials(expert),
          color: color,
          name: expert.name,
          profileUrl: safeUrl("experts.html#" + expert.id, false)
        },
        importance: 2,
        order: 2000 - index,
        read: false
      };
    });
  }

  function sortItems(items) {
    var typeOrder = { post: 5, tip: 4, expert: 3, model: 2, link: 1 };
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
    var meta = [];
    if (item.difficulty) {
      meta.push('<span class="difficulty ' + difficultyClass(item.difficulty) + '">' + esc(item.difficulty) + "</span>");
    }
    if (item.read) meta.push('<span class="feed-read">읽음</span>');
    if (item.source) meta.push('<span class="feed-source">' + esc(item.source) + "</span>");
    if (item.domainLabel) meta.push('<span class="feed-domain-chip">' + esc(item.domainLabel) + "</span>");
    if (item.external) meta.push('<span class="feed-external">외부 링크 ↗</span>');

    var dateText = dateLabel(item.date) + (item.time ? " " + item.time : "");
    var linkAttrs = item.external ? ' target="_blank" rel="noopener noreferrer"' : "";
    var avatar = item.avatar
      ? '<a class="feed-avatar" href="' + esc(item.avatar.profileUrl) + '" style="--avatar:' + esc(item.avatar.color) +
        '" aria-label="' + esc(item.avatar.name) + ' 프로필 보기">' + esc(item.avatar.initials) + "</a>"
      : "";
    var articleStyle = item.avatar ? ' style="--kind:' + esc(item.avatar.color) + '"' : "";

    return '<article class="feed-item ' + item.chipClass + (item.avatar ? " feed-item-expert" : "") + '"' + articleStyle + ">" +
      avatar +
      '<div class="feed-item-body">' +
        '<div class="feed-item-top">' +
          '<span class="feed-chip">' + esc(item.chip) + "</span>" +
          meta.join("") +
          '<time datetime="' + esc(item.date + (item.time ? "T" + item.time : "")) + '">' + esc(dateText) + "</time>" +
        "</div>" +
        '<h3><a href="' + esc(item.url) + '"' + linkAttrs + ">" + esc(item.title) + "</a></h3>" +
        (item.summary ? "<p>" + esc(item.summary) + "</p>" : "") +
      "</div>" +
    "</article>";
  }

  function render() {
    var items = filteredItems();
    var visible = items.slice(0, state.limit);
    var lastDate = "";
    var html = "";

    visible.forEach(function (item) {
      if (item.date !== lastDate) {
        lastDate = item.date;
        html += '<h3 class="feed-date">' + esc(dateLabel(item.date)) + "</h3>";
      }
      html += itemHtml(item);
    });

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
    fetchJson("experts.json")
  ]).then(function (results) {
    var posts = results[0].status === "fulfilled" ? results[0].value : [];
    var links = results[1].status === "fulfilled" ? results[1].value : [];
    var models = results[2].status === "fulfilled" ? modelItems(results[2].value) : [];
    var experts = results[3] && results[3].status === "fulfilled" ? expertItems(results[3].value) : [];

    state.items = sortItems(postItems(posts).concat(linkItems(links), models, experts));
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
