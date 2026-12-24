const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { buildDigest, validDay } = require("../trends.js");
const { latestFor } = require("../guides.js");

const read = (p) => JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", p), "utf8"));

test("trends are a seven-day window based on real content", () => {
  const digest = buildDigest(read("links.json"), read("search-index.json"), "all");
  assert.ok(digest.period);
  assert.equal((Date.parse(digest.period.end) - Date.parse(digest.period.start)) / 86400000, 6);
  assert.ok(digest.links.length > 0);
  assert.ok(digest.posts.length > 0);
  assert.equal(new Set(digest.links.map(x => new URL(x.url).href)).size, digest.links.length);
  assert.ok(digest.links.every(x => [2, 3].includes(Number(x.importance))));
  assert.ok(digest.posts.every(x => x.date >= digest.period.start && x.date <= digest.period.end));
  assert.equal(validDay("2026-02-30"), false);
});

test("trends exclude unsafe links and support topic filters", () => {
  const rows = [
    {date:"2026-12-24",title:"Model",url:"https://example.org/model",importance:3,tag:"모델"},
    {date:"2026-12-24",title:"Tool",url:"https://example.org/tool",importance:2,tag:"도구"},
    {date:"2026-12-24",title:"Unsafe",url:"javascript:alert(1)",importance:3,tag:"모델"},
    {date:"2026-12-17",title:"Old",url:"https://example.org/old",importance:3,tag:"모델"}
  ];
  assert.deepEqual(buildDigest(rows, [], "model").links.map(x => x.title), ["Model"]);
});

test("guides return at most two newest unique safe articles not already curated", () => {
  const posts = [
    {url:"first.html",date:"2026-12-24",title:"LiteLLM Gateway"},
    {url:"second.html",date:"2026-12-23",title:"LiteLLM 캐시"},
    {url:"second.html",date:"2026-12-23",title:"LiteLLM 캐시"},
    {url:"third.html",date:"2026-12-22",title:"API 비용"},
    {url:"https://example.org/unsafe",date:"2026-12-25",title:"LiteLLM"},
    {url:"unrelated.html",date:"2026-12-24",title:"유리창 청소"}
  ];
  assert.deepEqual(latestFor("gateway", posts, ["first.html"]).map(x=>x.url), ["second.html", "third.html"]);
  assert.deepEqual(latestFor("missing", posts, []), []);
});
