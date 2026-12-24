/* 주제별 최신 추가 읽기: 편집된 정적 경로는 항상 먼저 표시합니다. */
(function () {
  "use strict";

  // 제목·요약만 사용한다. 태그는 여러 도구를 언급한 글에서 과도하게 매칭될 수 있다.
  var topics = {
    gateway: /litellm|게이트웨이|api 비용|토큰.*비용|프롬프트 캐싱|finops/i,
    serving: /vllm|\bkv 캐시|gpu.*서빙|텐서 병렬|양자화/i,
    evaluation: /평가|가드레일|레드팀|\bdeepeval\b|promptfoo|garak|inspect ai|\bjev(?:eval)?\b/i,
    memory: /에이전트 메모리|mem0|langmem|graphiti|pgvector|벡터 db|\brag\b|기억만|기억 방식|하네스.*수정 이유/i,
    mcp: /\bmcp\b|샌드박스|browser use|행동 계약|도구 최소 패턴|plugin sdk/i,
    workflow: /langgraph|langfuse|opentelemetry|\btemporal\b|워크플로|체크포인터|트레이싱/i
  };
  var articleUrl = /^[a-z0-9][a-z0-9._-]*\.html$/i;
  var datePattern = /^\d{4}-\d{2}-\d{2}$/;

  function latestFor(topic, posts, excluded) {
    if (!Object.prototype.hasOwnProperty.call(topics, topic) || !Array.isArray(posts)) return [];
    var seen = new Set(excluded || []);
    return posts.filter(function (p) {
      return p && typeof p.url === "string" && articleUrl.test(p.url) &&
        typeof p.title === "string" && p.title.trim() &&
        typeof p.date === "string" && datePattern.test(p.date) &&
        topics[topic].test(p.title + " " + (typeof p.summary === "string" ? p.summary : ""));
    }).slice().sort(function (a,b) {
      return String(b.datetime || b.date).localeCompare(String(a.datetime || a.date)) ||
        a.url.localeCompare(b.url);
    }).filter(function (p) {
      if (seen.has(p.url)) return false;
      seen.add(p.url);
      return true;
    }).slice(0, 2);
  }

  function render(posts) {
    // A linked primary reading in any path isn't presented again in a latest list.
    var fixed = Array.from(document.querySelectorAll(".guide-grid a[href]")).map(function (a) {
      return a.getAttribute("href").split("#")[0];
    });
    document.querySelectorAll("[data-guide]").forEach(function (card) {
      var target = card.querySelector("[data-latest]");
      var matches = latestFor(card.dataset.guide, posts, fixed);
      if (!target || !matches.length) return;
      var heading = document.createElement("h3");
      heading.textContent = "최근 관련 글";
      var list = document.createElement("ul");
      matches.forEach(function (p) {
        var row = document.createElement("li");
        var link = document.createElement("a");
        link.href = p.url;
        link.textContent = p.title;
        var date = document.createElement("time");
        date.dateTime = p.date;
        date.textContent = p.date.slice(5).replace("-", ".");
        row.append(link, date);
        list.append(row);
      });
      target.replaceChildren(heading, list);
      target.hidden = false;
    });
  }

  // Pure selection also exported in Node for a small regression test.
  if (typeof module === "object" && module.exports) module.exports = { latestFor: latestFor };
  if (typeof document === "undefined" || typeof fetch !== "function") return;
  fetch("search-index.json", { cache: "no-cache" })
    .then(function (response) {
      if (!response.ok) throw new Error("index unavailable");
      return response.json();
    }).then(render).catch(function () { /* curated links still work */ });
}());
