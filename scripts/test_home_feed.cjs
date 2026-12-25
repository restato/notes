const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const script = fs.readFileSync(path.join(__dirname, '..', 'home-feed.js'), 'utf8');
const posts = [
  { title: '모델 글', url: 'model.html', date: '2020-12-18', series: '모델 뉴스', summary: '설명', thumb: 'images/model.svg', difficulty: '실무' },
  { title: '팁 글', url: 'tip.html', date: '2020-12-17', series: '팁', summary: '팁 설명' },
  ...Array.from({length: 18}, (_, i) => ({ title: '옛 글 ' + i, url: 'story-' + i + '.html', date: '2020-12-01', series: '실무 노트' }))
];
const links = [
  { title: 'GPU 외부 링크', url: 'https://example.test', date: '2020-12-19', tag: '도구', summary: 'GPU 시장', source: 'Example', importance: 2 },
  { title: '기타 외부 링크', url: 'https://example.test/2', date: '2020-12-19', tag: '기타', summary: '기타', importance: 1 }
];
const models = [{ id: '모델 A', note: '모델 메모', post: 'model.html', featured: '2020-12-18' }];
const personas = { fallback: 'a', personas: [{ id: 'a', name: '작성자', role: '담당', icon: '<svg></svg>', color: '#0066cc', portrait: 'images/personas/a.webp', series: ['모델 뉴스', '실무 노트', '팁', '링크'] }] };
const projection = { schema: 1, posts, links, models, personas };
const modelsHtml = '\n  var MODELS = [\n    { id: "모델 A", note: "모델 메모", post: "model.html", featured: "2020-12-18" }\n  ];';
const responses = { 'search-index.json': posts, 'links.json': links, 'models.html': modelsHtml, 'personas.json': personas };
function fakeElement(html='') {
  const events = {};
  return {
    innerHTML: html, hidden: false, textContent: '',
    addEventListener(type, handler) { events[type] = handler; },
    click() { return events.click(); },
    setAttribute() {},
    classList: { toggle() {} }
  };
}
async function openHome(data, legacyEnabled=true) {
  let requests = [];
  let list = fakeElement('<a href="archive.html">전체 글</a>'), status = fakeElement(), more = fakeElement(), popular = fakeElement();
  const elements = {'feed-list': list, 'feed-status': status, 'feed-more': more, 'popular-list': popular};
  const filters = ['all','post','tip','link','model'].map(filter => {
    const item = fakeElement();
    item.countEl = fakeElement();
    item.getAttribute = () => filter;
    item.querySelector = () => item.countEl;
    return item;
  });
  const document = { getElementById: id => elements[id], querySelectorAll: () => filters };
  const localStorage = { getItem: () => '["model.html"]' };
  const fetch = async (url) => {
    requests.push(url);
    const value = url === 'home-feed-data.json' ? data : (legacyEnabled ? responses[url] : undefined);
    return { ok: value !== undefined, json: async () => value, text: async () => value };
  };
  vm.runInNewContext(script, {document, localStorage, fetch, Intl, Date});
  await new Promise(resolve => setImmediate(resolve));
  return { requests, list, status, popular, more, filters };
}
test('compact home has one request, exact categories, all pagination and normal rendering', async () => {
  const home = await openHome(projection);
  assert.deepEqual(home.requests, ['home-feed-data.json']);
  assert.equal(home.status.textContent, '23개 중 18개를 보여주고 있어요.');
  assert.match(home.list.innerHTML, /GPU 외부 링크/);
  assert.match(home.list.innerHTML, /읽음/);
  assert.match(home.list.innerHTML, /loading="lazy" decoding="async"/);
  home.more.click();
  assert.equal(home.status.textContent, '23개 중 23개를 보여주고 있어요.');
  assert.equal(home.more.hidden, true);
  home.filters[4].click();
  assert.equal(home.filters[4].countEl.textContent, 3);
  assert.match(home.list.innerHTML, /모델 글/);
  assert.match(home.list.innerHTML, /모델 A/);
  assert.match(home.list.innerHTML, /GPU 외부 링크/);
  home.filters[2].click();
  assert.equal(home.filters[2].countEl.textContent, 1);
  assert.match(home.list.innerHTML, /팁 글/);
  assert.doesNotMatch(home.list.innerHTML, /모델 글/);
});
test('malformed or missing projection uses legacy sources without rendering different results', async () => {
  const compact = await openHome(projection);
  for (const invalid of [undefined, {schema: 1, posts, links, models: {}, personas}]) {
    const home = await openHome(invalid);
    assert.deepEqual(home.requests, ['home-feed-data.json','search-index.json','links.json','models.html','personas.json']);
    assert.equal(home.list.innerHTML, compact.list.innerHTML);
    assert.equal(home.status.textContent, compact.status.textContent);
    assert.equal(home.popular.innerHTML, compact.popular.innerHTML);
  }
});
test('all failed requests preserve static SEO fallback', async () => {
  const home = await openHome(undefined, false);
  assert.equal(home.list.innerHTML, '<a href="archive.html">전체 글</a>');
});
