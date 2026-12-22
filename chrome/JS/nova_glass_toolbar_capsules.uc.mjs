// ==UserScript==
// @name            Nova Liquid Glass Toolbar Capsules
// @description     Draws one shared glass capsule behind each run of neighbouring navigation toolbar buttons, whatever buttons are there.
// @author          nova-glass
// @version         1.0.0
// @include         main
// ==/UserScript==

const PREF_CAPSULES = "user.glass.toolbar-capsules";

// Set on the toolbar; the stylesheet then insets each button's own highlight
const ATTR_HOST = "data-glass-capsules";
const CAPSULE_CLASS = "nova-glass-capsule";

// The parts of a button that show its highlight
const HIGHLIGHT =
  ":scope > :is(.toolbarbutton-badge-stack, .toolbarbutton-icon, .toolbarbutton-text)";

// Fields and bookmarks have a surface of their own, so they end a run
const OWN_SURFACE =
  "#urlbar-container, #search-container, #personal-bookmarks, .titlebar-buttonbox-container";

const getBoolPref = (name, fallback) => {
  try {
    return globalThis.Services.prefs.getBoolPref(name, fallback);
  } catch {
    return fallback;
  }
};

const isVisible = (rect) => rect.width > 0 && rect.height > 0;

const union = (a, b) =>
  a
    ? {
        left: Math.min(a.left, b.left),
        top: Math.min(a.top, b.top),
        right: Math.max(a.right, b.right),
        bottom: Math.max(a.bottom, b.bottom),
      }
    : { left: b.left, top: b.top, right: b.right, bottom: b.bottom };

// The visible button highlights inside one toolbar item, or null if it has none
const getButtonsRect = (item) => {
  if (item.matches(OWN_SURFACE)) {
    return null;
  }
  const buttons = item.matches(".toolbarbutton-1")
    ? [item]
    : item.querySelectorAll(".toolbarbutton-1");
  let bounds = null;
  for (const button of buttons) {
    for (const part of button.querySelectorAll(HIGHLIGHT)) {
      const rect = part.getBoundingClientRect();
      if (isVisible(rect)) {
        bounds = union(bounds, rect);
      }
    }
  }
  return bounds;
};

const initCapsules = () => {
  if (document.documentElement?.classList.contains("sb2-webpanels-window")) {
    return;
  }
  const toolbar = document.getElementById("nav-bar");
  const target = document.getElementById("nav-bar-customization-target");
  if (!toolbar || !target || window.__novaGlassCapsulesLoaded) {
    return;
  }
  window.__novaGlassCapsulesLoaded = true;

  const capsules = [];
  let enabled = false;

  // Toolbar items in reading order, with the customizable ones in place of their wrapper
  const getItems = () =>
    [...toolbar.children]
      .flatMap((child) => (child === target ? [...target.children] : child))
      .filter((child) => !child.classList.contains(CAPSULE_CLASS));

  const getRuns = () => {
    const runs = [];
    let run = null;
    for (const item of getItems()) {
      if (!isVisible(item.getBoundingClientRect())) {
        continue;
      }
      const rect = getButtonsRect(item);
      if (!rect) {
        // A spacer or a field: the next button starts a new capsule
        run = null;
        continue;
      }
      if (run) {
        Object.assign(run, union(run, rect));
      } else {
        run = union(null, rect);
        runs.push(run);
      }
    }
    return runs;
  };

  const layout = () => {
    if (!enabled) {
      return;
    }
    // Customize mode shows its own outlines around every item
    const runs = document.documentElement.hasAttribute("customizing")
      ? []
      : getRuns();
    const origin = toolbar.getBoundingClientRect();
    const originLeft = origin.left + toolbar.clientLeft;
    const originTop = origin.top + toolbar.clientTop;

    while (capsules.length < runs.length) {
      const el = document.createElement("div");
      el.className = CAPSULE_CLASS;
      el.setAttribute("aria-hidden", "true");
      toolbar.append(el);
      capsules.push(el);
    }
    while (capsules.length > runs.length) {
      capsules.pop().remove();
    }
    runs.forEach((run, i) => {
      const { style } = capsules[i];
      style.left = `${run.left - originLeft}px`;
      style.top = `${run.top - originTop}px`;
      style.width = `${run.right - run.left}px`;
      style.height = `${run.bottom - run.top}px`;
    });
    toolbar.toggleAttribute(ATTR_HOST, runs.length > 0);
  };

  // Runs after layout and before paint, so capsules never trail their buttons. A button
  // that shows, hides or moves always resizes itself, a spacer or the address bar.
  const sizeObserver = new window.ResizeObserver(layout);
  const observeSizes = () => {
    sizeObserver.disconnect();
    sizeObserver.observe(toolbar);
    for (const item of getItems()) {
      sizeObserver.observe(item);
    }
  };

  const itemObserver = new window.MutationObserver((records) => {
    const changed = records.some((record) =>
      [...record.addedNodes, ...record.removedNodes].some(
        (node) => !node.classList?.contains(CAPSULE_CLASS),
      ),
    );
    if (changed) {
      observeSizes();
      layout();
    }
  });
  const modeObserver = new window.MutationObserver(layout);

  const start = () => {
    itemObserver.observe(toolbar, { childList: true });
    itemObserver.observe(target, { childList: true });
    modeObserver.observe(document.documentElement, {
      attributeFilter: ["customizing", "uidensity"],
    });
    observeSizes();
    layout();
  };

  const stop = () => {
    itemObserver.disconnect();
    modeObserver.disconnect();
    sizeObserver.disconnect();
    for (const el of capsules.splice(0)) {
      el.remove();
    }
    toolbar.removeAttribute(ATTR_HOST);
  };

  const syncEnabled = () => {
    const next = getBoolPref(PREF_CAPSULES, false);
    if (next === enabled) {
      return;
    }
    enabled = next;
    if (enabled) {
      start();
    } else {
      stop();
    }
  };

  const prefObserver = {
    observe() {
      syncEnabled();
    },
  };

  const teardown = () => {
    stop();
    try {
      globalThis.Services.prefs.removeObserver(PREF_CAPSULES, prefObserver);
    } catch {
      // Ignore if already removed during shutdown
    }
    window.__novaGlassCapsulesLoaded = false;
  };

  window.addEventListener("unload", teardown, { once: true });
  globalThis.Services.prefs.addObserver(PREF_CAPSULES, prefObserver);
  syncEnabled();
};

const runAfterStartup = () => {
  if (window.gBrowserInit?.delayedStartupFinished) {
    initCapsules();
  } else if (typeof delayedStartupPromise !== "undefined") {
    delayedStartupPromise.then(initCapsules);
  } else if (typeof UC_API !== "undefined") {
    UC_API.Runtime.startupFinished().then(initCapsules);
  } else {
    initCapsules();
  }
};

if (
  document.readyState === "loading" &&
  typeof delayedStartupPromise === "undefined"
) {
  window.addEventListener("DOMContentLoaded", runAfterStartup, { once: true });
} else {
  runAfterStartup();
}
