const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {
  TABS, sectionFor, exactSection, duplicateHeaderTab, useAppShell,
  keyboardOpen, safeBackTarget, createDock
} = require("../app-shell.js");

test("normal mobile/desktop browsers keep current navigation; Safari and Android standalone use app shell only when compact", () => {
  assert.equal(useAppShell(false, false, true, true), false);
  assert.equal(useAppShell(false, undefined, true, false), false);
  assert.equal(useAppShell(false, true, true, true), true);
  assert.equal(useAppShell(true, false, true, false), true);
  assert.equal(useAppShell(true, false, false, true), true);
  assert.equal(useAppShell(true, false, false, false), false);
  assert.equal(useAppShell(false, "true", true, true), false);
});

test("active section follows the served library document rather than the originally requested offline URL", () => {
  for (const path of ["/", "/index.html", "/search.html", "/explore.html", "/missed-article.html"]) {
    assert.equal(sectionFor(path, { libraryPage: true }), "library", path);
    assert.equal(exactSection(path, "library", true), true);
  }
  assert.equal(sectionFor("/offline.html"), "library");
  assert.equal(sectionFor("/search.html"), "search");
  assert.equal(sectionFor("/explore.html"), "explore");
  assert.equal(sectionFor("/gpus.html"), "explore");
  assert.equal(sectionFor("/links.html"), "explore");
  assert.equal(sectionFor("/series-model.html"), "feed");
  assert.equal(sectionFor("/archive.html"), "feed");
  assert.equal(sectionFor("/agent-theater-2026-12-25.html", { articlePage: true }), "feed");
  assert.equal(exactSection("/archive.html", "feed"), false);
  assert.equal(exactSection("/index.html", "feed"), true);
  assert.equal(exactSection("/gpus.html", "explore"), false);
});

test("only duplicate top tab links hide; utility Links, logo, external and theme stay", () => {
  const base = "https://notes.restatolabs.com/agent-theater-2026-12-25.html";
  for (const url of ["index.html#feed", "/#feed", "explore.html", "/search.html", "/offline.html"]) {
    assert.equal(duplicateHeaderTab(url, base), true, url);
  }
  for (const url of ["./", "/", "links.html", "about.html", "https://example.com/search.html", "https://example.com/#feed"]) {
    assert.equal(duplicateHeaderTab(url, base), false, url);
  }
  assert.equal(safeBackTarget("https://notes.restatolabs.com/search.html?q=GPU", "https://notes.restatolabs.com"), "https://notes.restatolabs.com/search.html?q=GPU");
  assert.equal(safeBackTarget("https://other.example/search.html", "https://notes.restatolabs.com"), null);
  assert.equal(safeBackTarget("", "https://notes.restatolabs.com"), null);
});

class FakeElement {
  constructor(tag) { this.tag = tag; this.children = []; this.attributes = {}; this.dataset = {}; }
  setAttribute(key, value) { this.attributes[key] = value; }
  append(...nodes) { this.children.push(...nodes); }
}

test("dock is exactly four normal navigation links with accessible labels and one active marker", () => {
  const doc = { createElement: tag => new FakeElement(tag), createElementNS: (_, tag) => new FakeElement(tag) };
  const nav = createDock(doc, "library", true);
  assert.equal(nav.tag, "nav");
  assert.equal(nav.attributes["aria-label"], "앱 탐색");
  const links = nav.children[0].children;
  assert.equal(links.length, 4);
  assert.deepEqual(links.map(a => a.children[1].textContent), ["피드", "탐색", "검색", "보관함"]);
  assert.deepEqual(links.map(a => a.href), ["/#feed", "/explore.html", "/search.html", "/offline.html"]);
  assert.deepEqual(links.map(a => a.dataset.appTab), TABS.map(tab => tab.key));
  assert.deepEqual(links.map(a => a.attributes["aria-current"]), [undefined, undefined, undefined, "page"]);
  for (const a of links) {
    assert.equal(a.tag, "a");
    const svg = a.children[0].children[0];
    assert.equal(svg.attributes["aria-hidden"], "true");
    assert.equal(svg.attributes.focusable, "false");
  }
  const nested = createDock(doc, "feed", false).children[0].children;
  assert.equal(nested[0].attributes["aria-current"], "location");
});

test("keyboard hide requires text editing AND a clear viewport reduction", () => {
  assert.equal(keyboardOpen(false, 390, 844, 844), false);
  assert.equal(keyboardOpen(true, 800, 844, 844), false);
  assert.equal(keyboardOpen(true, 480, 844, 844), true);
  assert.equal(keyboardOpen(true, 480, 844, 480), true);
  assert.equal(keyboardOpen(true, 844, 844, 844), false);
});

test("native layout reserves bottom safe area, respects focus, and has no global web overrides", () => {
  const css = fs.readFileSync(require.resolve("../app-shell.css"), "utf8");
  assert.match(css, /env\(safe-area-inset-bottom, 0px\)/);
  assert.match(css, /html\.notes-app-shell body \{ padding-bottom: var\(--notes-app-dock-space\); \}/);
  assert.match(css, /html\.notes-app-shell \.notes-app-items a:focus-visible/);
  assert.match(css, /html\.notes-app-shell\.notes-app-keyboard \.notes-app-dock/);
  assert.match(css, /grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.doesNotMatch(css, /(?:^|\n)\.site-header|(?:^|\n)body \{/);
});
