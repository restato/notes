/* Compact, installed-app navigation. Normal browser pages keep their original UI. */
(function () {
  "use strict";

  const TABS = [
    { key: "feed", label: "피드", href: "/#feed", paths: ["M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z", "M8 9h8M8 13h8M8 17h5"] },
    { key: "explore", label: "탐색", href: "/explore.html", paths: ["M12 2.75a9.25 9.25 0 1 1 0 18.5 9.25 9.25 0 0 1 0-18.5Z", "m15.8 8.2-2.2 5.4-5.4 2.2 2.2-5.4 5.4-2.2Z"] },
    { key: "search", label: "검색", href: "/search.html", paths: ["M10.5 3.5a7 7 0 1 1 0 14 7 7 0 0 1 0-14Z", "m16 16 4.5 4.5"] },
    { key: "library", label: "보관함", href: "/offline.html", paths: ["M6 3.5h12a1 1 0 0 1 1 1v16l-7-4-7 4v-16a1 1 0 0 1 1-1Z"] }
  ];
  const SVG_NS = "http://www.w3.org/2000/svg";
  const BACK_PATHS = ["m14.5 5-7 7 7 7"];

  function sectionFor(pathname, { libraryPage = false, articlePage = false } = {}) {
    // The service worker may render the library document at any requested URL.
    // Its DOM is authoritative, not the stale navigation URL.
    if (libraryPage || pathname === "/offline.html") return "library";
    if (pathname === "/search.html") return "search";
    if (articlePage || pathname === "/" || pathname === "/index.html"
      || pathname === "/archive.html" || /^\/series-[a-z]+\.html$/.test(pathname)) return "feed";
    return "explore";
  }

  function exactSection(pathname, section, libraryPage = false) {
    if (section === "library") return libraryPage || pathname === "/offline.html";
    if (section === "feed") return pathname === "/" || pathname === "/index.html";
    if (section === "explore") return pathname === "/explore.html";
    return section === "search" && pathname === "/search.html";
  }

  function duplicateHeaderTab(href, base) {
    try {
      const url = new URL(href, base);
      if (url.origin !== new URL(base).origin) return false;
      if (url.pathname === "/" || url.pathname === "/index.html") return url.hash === "#feed";
      return ["/explore.html", "/search.html", "/offline.html"].includes(url.pathname);
    } catch (_) { return false; }
  }

  function useAppShell(standalone, iosStandalone, narrow, touch) {
    return (standalone === true || iosStandalone === true) && (narrow === true || touch === true);
  }

  function keyboardOpen(editing, visibleHeight, normalHeight, layoutHeight) {
    if (!editing || !Number.isFinite(visibleHeight)) return false;
    return Math.max(normalHeight, layoutHeight) - visibleHeight > 120;
  }

  function safeBackTarget(referrer, origin) {
    try {
      const url = new URL(referrer);
      return url.origin === origin ? url.href : null;
    } catch (_) { return null; }
  }

  function icon(document, paths) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.7");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    for (const d of paths) {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", d);
      svg.append(path);
    }
    return svg;
  }

  function createDock(document, active, exact) {
    const nav = document.createElement("nav");
    nav.className = "notes-app-dock";
    nav.setAttribute("aria-label", "앱 탐색");
    const items = document.createElement("div");
    items.className = "notes-app-items";
    for (const tab of TABS) {
      const link = document.createElement("a");
      link.href = tab.href;
      link.dataset.appTab = tab.key;
      if (tab.key === active) link.setAttribute("aria-current", exact ? "page" : "location");
      const glyph = document.createElement("span");
      glyph.className = "notes-app-icon";
      glyph.append(icon(document, tab.paths));
      const label = document.createElement("span");
      label.className = "notes-app-label";
      label.textContent = tab.label;
      link.append(glyph, label);
      items.append(link);
    }
    nav.append(items);
    return nav;
  }

  function initialize(window, document) {
    if (!window.matchMedia || !document.body) return;
    const standalone = window.matchMedia("(display-mode: standalone)");
    const narrow = window.matchMedia("(max-width: 900px)");
    const touch = window.matchMedia("(hover: none) and (pointer: coarse)");
    const root = document.documentElement;
    const header = document.querySelector(".site-header");
    const path = window.location.pathname;
    const libraryPage = !!document.querySelector(".offline-page, #offline-list");
    const articlePage = !libraryPage && !!document.querySelector(
      'meta[name="notes-offline-article"], meta[property="og:type"][content="article"]'
    );
    const active = sectionFor(path, { libraryPage, articlePage });
    let dock = null, back = null, observer = null, frame = null;
    let normalHeight = 0;
    const viewport = window.visualViewport;

    function measure() {
      if (header && dock) root.style.setProperty("--notes-app-header-height", header.offsetHeight + "px");
    }

    function updateKeyboard() {
      frame = null;
      if (!dock) return;
      const element = document.activeElement;
      const editing = !!(element && (
        (element.matches && element.matches("textarea, input:not([type]), input[type=text], input[type=search], input[type=tel], input[type=url], input[type=email], input[type=number], input[type=password]"))
        || element.isContentEditable
      ));
      const visibleHeight = viewport ? viewport.height : window.innerHeight;
      if (!editing) normalHeight = visibleHeight;
      const open = keyboardOpen(editing, visibleHeight, normalHeight, window.innerHeight);
      root.classList.toggle("notes-app-keyboard", open);
      // While hidden, do not expose invisible, overlapping navigation to keyboard users.
      if (open) dock.setAttribute("inert", "");
      else dock.removeAttribute("inert");
    }

    function queueKeyboard() {
      if (frame === null) frame = window.requestAnimationFrame(updateKeyboard);
    }

    function markDuplicateLinks() {
      if (header) {
        for (const a of header.querySelectorAll("nav a[href]")) {
          a.classList.toggle("notes-app-header-duplicate", duplicateHeaderTab(a.getAttribute("href"), window.location.href));
        }
      }
    }

    function mount() {
      if (dock) return;
      const next = createDock(document, active, exactSection(path, active, libraryPage));
      if (libraryPage && path !== "/offline.html") {
        // After a failed online navigation, the document is the library but
        // the address may still be /#feed, /explore.html or /search.html.
        // A same-document fragment jump would never retry the network.
        next.addEventListener("click", event => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          const link = event.target.closest("a[data-app-tab]");
          if (!link) return;
          const target = new URL(link.href);
          if (target.pathname !== path || target.origin !== window.location.origin) return;
          event.preventDefault();
          window.history.replaceState(window.history.state, "", target.href);
          window.location.reload();
        });
      }
      markDuplicateLinks();
      // In an installed app the browser controls may have no Back button.
      // Actual same-origin history returns to search results/reading lists.
      if (articlePage && header) {
        back = document.createElement("a");
        back.className = "notes-app-back";
        back.setAttribute("aria-label", "이전 화면");
        back.href = "/#feed";
        back.append(icon(document, BACK_PATHS));
        const previous = safeBackTarget(document.referrer, window.location.origin);
        if (previous) {
          back.href = previous;
          back.addEventListener("click", event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
              || window.history.length < 2) return;
            event.preventDefault();
            window.history.back();
          });
        }
        header.insertBefore(back, header.firstChild);
      }
      document.body.append(next);
      dock = next;
      root.classList.add("notes-app-shell");
      normalHeight = viewport ? viewport.height : window.innerHeight;
      measure();
      if (header && typeof window.ResizeObserver === "function") {
        observer = new window.ResizeObserver(measure);
        observer.observe(header);
      }
      queueKeyboard();
    }

    function unmount() {
      if (!dock) return;
      dock.remove();
      dock = null;
      if (back) { back.remove(); back = null; }
      if (observer) { observer.disconnect(); observer = null; }
      if (frame !== null) { window.cancelAnimationFrame(frame); frame = null; }
      root.classList.remove("notes-app-shell", "notes-app-keyboard");
      root.style.removeProperty("--notes-app-header-height");
      if (header) {
        for (const a of header.querySelectorAll(".notes-app-header-duplicate")) {
          a.classList.remove("notes-app-header-duplicate");
        }
      }
    }

    function sync() {
      if (useAppShell(standalone.matches, window.navigator.standalone, narrow.matches, touch.matches)) mount();
      else unmount();
      measure();
      queueKeyboard();
    }

    for (const query of [standalone, narrow, touch]) {
      if (query.addEventListener) query.addEventListener("change", sync);
      else if (query.addListener) query.addListener(sync);
    }
    window.addEventListener("resize", sync, { passive: true });
    window.addEventListener("pageshow", sync);
    document.addEventListener("focusin", queueKeyboard);
    document.addEventListener("focusout", queueKeyboard);
    if (viewport) viewport.addEventListener("resize", queueKeyboard, { passive: true });
    sync();
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { TABS, sectionFor, exactSection, duplicateHeaderTab, useAppShell, keyboardOpen, safeBackTarget, createDock };
  }
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => initialize(window, document), { once: true });
    else initialize(window, document);
  }
}());
