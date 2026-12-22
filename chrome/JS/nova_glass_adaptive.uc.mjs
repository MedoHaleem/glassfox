// ==UserScript==
// @name            Nova Liquid Glass Adaptive Tint
// @description     Marks glass that floats over the page as sitting on a light or a dark area, so the stylesheet can tint it to match.
// @author          nova-glass
// @version         1.0.0
// @include         main
// ==/UserScript==

const PREF_ADAPTIVE = "user.glass.adaptive";
const PREF_SOLID = "user.glass.solid-mode";

// "light" or "dark"; missing when the area behind is too mixed or could not be read. The
// address bar results also get "mostly-light" and "mostly-dark" (see EVEN_SHARE).
const ATTR_TONE = "data-glass-tone";

const REDUCED_QUERIES = [
  "(prefers-reduced-transparency: reduce)",
  "(prefers-contrast: more)",
  "(forced-colors: active)",
];

// The page is read as a picture about 50px wide, which takes a few milliseconds. It stays
// in memory, is only used for brightness, and is dropped with the next one.
const SNAPSHOT_SCALE = 0.04;
// Wait for scrolling to pause, and never read the page more often than this
const SETTLE_MS = 160;
const MIN_INTERVAL_MS = 500;
// Without any sign of a change, a picture is good for this long
const MAX_AGE_MS = 4000;

// Share of light pixels behind a surface that makes the area count as light or dark. The
// gap between the two keeps the tint from flipping back and forth.
const LIGHT_SHARE = 0.62;
const DARK_SHARE = 0.38;
// Results only let more of the page through where nearly all of it agrees: one dark block
// behind a thin light tint is enough to swallow a row's text
const EVEN_SHARE = 0.92;
const LIGHT_LUMA = 140;

const getBoolPref = (name, fallback) => {
  try {
    return globalThis.Services.prefs.getBoolPref(name, fallback);
  } catch {
    return fallback;
  }
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Each surface: the element that gets the tone, and the box it covers, if it is showing
const getSurfaces = () => {
  const surfaces = [];
  const add = (el, box = el, isLarge = false) => {
    const rect = box?.getBoundingClientRect();
    if (rect?.width > 0 && rect.height > 0) {
      surfaces.push({ el, rect, isLarge });
    }
  };

  const findbar = window.gBrowser.selectedBrowser
    .closest(".browserContainer")
    ?.querySelector(":scope > findbar:not([hidden])");
  if (findbar) {
    add(findbar);
  }
  const link = document.querySelector(
    "#statuspanel:not([inactive], [hidden]) > #statuspanel-label",
  );
  if (link) {
    add(link);
  }
  for (const view of document.querySelectorAll(
    ".urlbar:not([in-page]) > .urlbarView:popover-open",
  )) {
    add(view.parentElement, view, true);
  }
  return surfaces;
};

const readPage = async (browser) => {
  const { currentWindowGlobal } = browser.browsingContext ?? {};
  if (!currentWindowGlobal) {
    return null;
  }
  const bitmap = await currentWindowGlobal.drawSnapshot(
    null,
    SNAPSHOT_SCALE,
    "rgb(255,255,255)",
  );
  const { width, height } = bitmap;
  const canvas = new window.OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { width, height, data: context.getImageData(0, 0, width, height).data };
};

// Share of the pixels behind `rect` that are light, or null if it misses the page
const getLightShare = (picture, page, rect) => {
  const toX = (x) => ((x - page.left) / page.width) * picture.width;
  const toY = (y) => ((y - page.top) / page.height) * picture.height;
  const x0 = clamp(Math.floor(toX(rect.left)), 0, picture.width);
  const x1 = clamp(Math.ceil(toX(rect.right)), 0, picture.width);
  const y0 = clamp(Math.floor(toY(rect.top)), 0, picture.height);
  const y1 = clamp(Math.ceil(toY(rect.bottom)), 0, picture.height);
  if (x1 <= x0 || y1 <= y0) {
    return null;
  }

  let light = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * picture.width + x) * 4;
      const luma =
        0.2126 * picture.data[i] +
        0.7152 * picture.data[i + 1] +
        0.0722 * picture.data[i + 2];
      if (luma > LIGHT_LUMA) {
        light++;
      }
    }
  }
  return light / ((x1 - x0) * (y1 - y0));
};

// The tone for a share, or null to leave the surface as it is
const getTone = (share, isLarge) => {
  if (share > DARK_SHARE && share < LIGHT_SHARE) {
    // Results cover a lot of page; on a mixed one the normal tint is the safe choice
    return isLarge ? "" : null;
  }
  const tone = share >= LIGHT_SHARE ? "light" : "dark";
  const isEven = Math.max(share, 1 - share) >= EVEN_SHARE;
  return isLarge && !isEven ? `mostly-${tone}` : tone;
};

const initAdaptiveTint = () => {
  if (document.documentElement?.classList.contains("sb2-webpanels-window")) {
    return;
  }
  if (!window.gBrowser || window.__novaGlassAdaptiveLoaded) {
    return;
  }
  window.__novaGlassAdaptiveLoaded = true;

  const mediaQueries = REDUCED_QUERIES.map((q) => window.matchMedia(q));
  const statusPanel = document.getElementById("statuspanel");
  let enabled = false;
  let picture = null;
  let pictureTime = 0;
  // Set by anything that can change what is behind the glass
  let stale = true;
  let reading = false;
  let timer = 0;
  let lastRead = 0;

  const paint = () => {
    const page = window.gBrowser.selectedBrowser.getBoundingClientRect();
    if (!picture || !page.width || !page.height) {
      return;
    }
    for (const { el, rect, isLarge } of getSurfaces()) {
      const share = getLightShare(picture, page, rect);
      const tone = share === null ? "" : getTone(share, isLarge);
      if (tone) {
        el.setAttribute(ATTR_TONE, tone);
      } else if (tone === "") {
        el.removeAttribute(ATTR_TONE);
      }
    }
  };

  const update = async () => {
    timer = 0;
    if (!enabled || reading || !getSurfaces().length) {
      return;
    }
    const now = window.performance.now();
    if (!stale && picture && now - pictureTime < MAX_AGE_MS) {
      paint();
      return;
    }
    if (now - lastRead < MIN_INTERVAL_MS) {
      paint();
      schedule(MIN_INTERVAL_MS - (now - lastRead));
      return;
    }

    reading = true;
    stale = false;
    lastRead = now;
    const browser = window.gBrowser.selectedBrowser;
    try {
      const next = await readPage(browser);
      if (enabled && browser === window.gBrowser.selectedBrowser) {
        picture = next;
        pictureTime = window.performance.now();
        paint();
      }
    } catch {
      // The page went away or can't be read: glass keeps its normal tint
      picture = null;
    } finally {
      reading = false;
      if (stale) {
        schedule(SETTLE_MS);
      }
    }
  };

  const schedule = (delay) => {
    if (enabled && !timer) {
      timer = window.setTimeout(update, delay);
    }
  };

  // Scrolling, typing or clicking in the page can change what is behind the glass
  const onPageInput = (event) => {
    if (event.target?.localName !== "browser") {
      return;
    }
    stale = true;
    if (timer) {
      window.clearTimeout(timer);
      timer = 0;
    }
    schedule(SETTLE_MS);
  };

  const onPageChange = () => {
    stale = true;
    picture = null;
    schedule(SETTLE_MS);
  };

  const onSurfaceShown = () => schedule(0);

  const statusObserver = new window.MutationObserver(onSurfaceShown);

  const progressListener = {
    onLocationChange(webProgress) {
      if (webProgress.isTopLevel) {
        onPageChange();
      }
    },
    onStateChange(webProgress, _request, flags) {
      if (
        webProgress.isTopLevel &&
        flags & Ci.nsIWebProgressListener.STATE_STOP
      ) {
        onPageChange();
      }
    },
  };

  const INPUT_EVENTS = ["wheel", "keydown", "mouseup"];
  // Popover toggles don't bubble, so catch them on the way down
  const SHOWN_EVENTS = ["findbaropen", "toggle"];
  const passive = { capture: true, passive: true };

  const start = () => {
    for (const type of INPUT_EVENTS) {
      document.addEventListener(type, onPageInput, passive);
    }
    for (const type of SHOWN_EVENTS) {
      document.addEventListener(type, onSurfaceShown, passive);
    }
    window.gBrowser.tabContainer.addEventListener("TabSelect", onPageChange);
    window.gBrowser.addProgressListener(progressListener);
    if (statusPanel) {
      statusObserver.observe(statusPanel, {
        attributeFilter: ["inactive", "mirror", "type"],
      });
    }
    stale = true;
    schedule(0);
  };

  const stop = () => {
    window.clearTimeout(timer);
    timer = 0;
    picture = null;
    for (const type of INPUT_EVENTS) {
      document.removeEventListener(type, onPageInput, passive);
    }
    for (const type of SHOWN_EVENTS) {
      document.removeEventListener(type, onSurfaceShown, passive);
    }
    window.gBrowser?.tabContainer?.removeEventListener(
      "TabSelect",
      onPageChange,
    );
    window.gBrowser?.removeProgressListener?.(progressListener);
    statusObserver.disconnect();
    for (const el of document.querySelectorAll(`[${ATTR_TONE}]`)) {
      el.removeAttribute(ATTR_TONE);
    }
  };

  const syncEnabled = () => {
    const next =
      getBoolPref(PREF_ADAPTIVE, true) &&
      !getBoolPref(PREF_SOLID, false) &&
      mediaQueries.every((mq) => !mq.matches);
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
    if (enabled) {
      enabled = false;
      stop();
    }
    try {
      globalThis.Services.prefs.removeObserver(PREF_ADAPTIVE, prefObserver);
      globalThis.Services.prefs.removeObserver(PREF_SOLID, prefObserver);
    } catch {
      // Ignore if already removed during shutdown
    }
    for (const mq of mediaQueries) {
      mq.removeEventListener("change", syncEnabled);
    }
    window.__novaGlassAdaptiveLoaded = false;
  };

  window.addEventListener("unload", teardown, { once: true });
  globalThis.Services.prefs.addObserver(PREF_ADAPTIVE, prefObserver);
  globalThis.Services.prefs.addObserver(PREF_SOLID, prefObserver);
  for (const mq of mediaQueries) {
    mq.addEventListener("change", syncEnabled);
  }
  syncEnabled();
};

const runAfterStartup = () => {
  if (window.gBrowserInit?.delayedStartupFinished) {
    initAdaptiveTint();
  } else if (typeof delayedStartupPromise !== "undefined") {
    delayedStartupPromise.then(initAdaptiveTint);
  } else if (typeof UC_API !== "undefined") {
    UC_API.Runtime.startupFinished().then(initAdaptiveTint);
  } else {
    initAdaptiveTint();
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
