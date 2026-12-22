// ==UserScript==
// @name            Nova Liquid Glass Hover Pill
// @description     Glides one glass highlight between hovered tabs, URL bar results, and menu panel rows, instead of lighting each one separately.
// @author          nova-glass
// @version         1.2.0
// @include         main
// ==/UserScript==

// Slide, fade and leading-edge stretch adapted from unzoid/liquid-glass
// (motion/highlight.ts, motion/constants.ts), MIT License. See THIRD_PARTY_NOTICES.md.

const PREF_PILL = "user.glass.hover-pill";
const PREF_SOLID = "user.glass.solid-mode";

// Set on the pill's container; the stylesheet then drops the per-item hover highlight
const ATTR_HOST = "data-glass-hover-pill";
const ATTR_ACTIVE = "data-active";

const REDUCED_QUERIES = [
  "(prefers-reduced-motion: reduce)",
  "(prefers-reduced-transparency: reduce)",
  "(prefers-contrast: more)",
  "(forced-colors: active)",
];

// Items that get the pill. Selected ones keep their own, stronger highlight. Keep in step
// with the rules that drop the per-item highlight in the stylesheets.
const HIGHLIGHTABLE =
  ".tabbrowser-tab:hover:not([selected], [multiselected]), " +
  ".urlbarView-row[row-selectable]:hover:not([selected], [menu-trigger]), " +
  "panelview .subviewbutton:hover:not([disabled]), " +
  "panel-item:hover:not([disabled])";
const HIGHLIGHT_ATTRIBUTES = [
  "selected",
  "multiselected",
  "row-selectable",
  "menu-trigger",
  "disabled",
];

// `response` is the undamped period in seconds; a damping ratio of 1 never overshoots.
const makeSpring = (response, dampingRatio) => {
  const omega = (2 * Math.PI) / response;
  return { stiffness: omega * omega, damping: 2 * dampingRatio * omega };
};

const SPRING_SLIDE = makeSpring(0.15, 0.9);
const SPRING_FADE_TABS = makeSpring(0.16, 1);
const SPRING_FADE_ROWS = makeSpring(0.28, 1);

// The leading edge runs ahead of the pill by this much time, capped by the pill's size
const LEAD_SECONDS = 0.012;
const MAX_LEAD = 0.18;

// How long to keep following an item once something that can move it starts to animate
const FOLLOW_MS = 400;
const MOVING_PROPERTIES = /width|height|margin|padding|scale/;

const MAX_DT = 0.032;
const SUBSTEP = 0.004;

const getBoolPref = (name, fallback) => {
  try {
    return globalThis.Services.prefs.getBoolPref(name, fallback);
  } catch {
    return fallback;
  }
};

const makeAxis = () => ({ value: 0, velocity: 0, target: 0 });

const stepAxis = (axis, { stiffness, damping }, dt) => {
  const force =
    -stiffness * (axis.value - axis.target) - damping * axis.velocity;
  axis.velocity += force * dt;
  axis.value += axis.velocity * dt;
};

const isAtRest = (axis, distance, speed) =>
  Math.abs(axis.value - axis.target) < distance &&
  Math.abs(axis.velocity) < speed;

const getLead = (axis, size) => {
  const distance = axis.target - axis.value;
  if (axis.velocity * distance <= 0) {
    return 0;
  }
  return (
    Math.sign(distance) *
    Math.min(
      Math.abs(distance),
      Math.abs(axis.velocity) * LEAD_SECONDS,
      size * MAX_LEAD,
    )
  );
};

const resolveHover = (node) => {
  if (!node || typeof node.closest !== "function") {
    return null;
  }
  const item = node.closest(
    ".tabbrowser-tab, .urlbarView-row, panelview .subviewbutton, panel-item",
  );
  // A split view paints its own background, which would cover a pill behind its tabs. The
  // small buttons in a combined row, such as zoom, keep their own round highlight.
  if (
    !item ||
    item.closest("tab-split-view-wrapper, .toolbaritem-combined-buttons")
  ) {
    return null;
  }
  const host = item.closest(
    "#tabbrowser-tabs, .urlbar:not([in-page]) > .urlbarView, " +
      "panelview, .searchmode-switcher-panel-list",
  );
  return host ? { item, host } : null;
};

// The part of the item that shows its highlight, in viewport px, or null if none is visible
const getHighlightRect = (item) => {
  const background =
    item.querySelector(":scope > .tab-stack > .tab-background") ??
    // <panel-item> draws its highlight on a button in its shadow tree
    (item.localName === "panel-item"
      ? item.shadowRoot?.querySelector("button")
      : null);
  let { left, top, right, bottom } = (
    background ?? item
  ).getBoundingClientRect();

  if (!background && item.classList.contains("urlbarView-row")) {
    // A result row's padding is the gap between rows, outside its highlight
    const style = window.getComputedStyle(item);
    left += parseFloat(style.paddingLeft);
    top += parseFloat(style.paddingTop);
    right -= parseFloat(style.paddingRight);
    bottom -= parseFloat(style.paddingBottom);
  }

  const scroller = item.closest(
    "arrowscrollbox, .urlbarView-results, .panel-subview-body, panel-list",
  );
  if (scroller) {
    const view = (scroller.scrollbox ?? scroller).getBoundingClientRect();
    left = Math.max(left, view.left);
    top = Math.max(top, view.top);
    right = Math.min(right, view.right);
    bottom = Math.min(bottom, view.bottom);
  }

  const width = right - left;
  const height = bottom - top;
  return width > 1 && height > 1 ? { left, top, width, height } : null;
};

// Moving glass is drawn in a stage: a scrollable box, which WebRender gives compositor tiles
// of its own. Moving something in it repaints nothing underneath, above all no blur. Shared
// with nova_glass_specular.uc.mjs.
const getStage = (host) => {
  let stage = host.querySelector(":scope > .nova-glass-stage");
  if (!stage) {
    stage = document.createElement("div");
    stage.className = "nova-glass-stage";
    stage.setAttribute("aria-hidden", "true");
    stage.tabIndex = -1;
    host.append(stage);
  }
  return stage;
};

const createPill = (host) => {
  // Not for tabs: nothing is blurred behind them, and in a window with an opaque background
  // the tab titles above a stage can lose their ClearType antialiasing
  const stage = host.id === "tabbrowser-tabs" ? null : getStage(host);
  const el = document.createElement("div");
  el.className = "nova-glass-hover-pill";
  el.setAttribute("aria-hidden", "true");
  (stage ?? host).append(el);
  host.setAttribute(ATTR_HOST, "");

  const fadeSpring =
    host.id === "tabbrowser-tabs" ? SPRING_FADE_TABS : SPRING_FADE_ROWS;

  // Position and size relative to the pill's containing block, and opacity
  const x = makeAxis();
  const y = makeAxis();
  const w = makeAxis();
  const h = makeAxis();
  const alpha = makeAxis();
  const box = [x, y, w, h];

  let item = null;
  // The item the pill last headed for, so an item that moves takes the pill with it
  let aimedItem = null;
  let writtenLeft = 0;
  let writtenTop = 0;
  let rafId = 0;
  let lastTime = 0;
  let followUntil = 0;

  const schedule = () => {
    if (!rafId) {
      rafId = window.requestAnimationFrame(tick);
    }
  };

  const hide = () => {
    el.removeAttribute(ATTR_ACTIVE);
    for (const prop of ["transform", "width", "height", "opacity"]) {
      el.style.removeProperty(prop);
    }
    writtenLeft = 0;
    writtenTop = 0;
    lastTime = 0;
  };

  const aimAt = (rect) => {
    // Works out where the containing block starts, whichever ancestor that is
    const drawn = el.getBoundingClientRect();
    const targets = [
      rect.left - (drawn.left - writtenLeft),
      rect.top - (drawn.top - writtenTop),
      rect.width,
      rect.height,
    ];

    if (alpha.target === 0 && alpha.value < 0.01) {
      // Appear in place; never slide in from wherever it was last seen
      box.forEach((axis, i) => {
        axis.value = targets[i];
        axis.velocity = 0;
      });
    } else if (aimedItem === item) {
      x.value += targets[0] - x.target;
      y.value += targets[1] - y.target;
    }
    box.forEach((axis, i) => {
      axis.target = targets[i];
    });
  };

  const draw = () => {
    const leadX = getLead(x, w.value);
    const leadY = getLead(y, h.value);
    writtenLeft = x.value + Math.min(leadX, 0);
    writtenTop = y.value + Math.min(leadY, 0);
    el.style.transform = `translate(${writtenLeft}px, ${writtenTop}px)`;
    el.style.width = `${w.value + Math.abs(leadX)}px`;
    el.style.height = `${h.value + Math.abs(leadY)}px`;
    el.style.opacity = Math.min(1, Math.max(0, alpha.value)).toFixed(3);
  };

  const tick = (now) => {
    rafId = 0;
    const dtTotal = lastTime
      ? Math.min(MAX_DT, Math.max(0, now - lastTime) / 1000)
      : 1 / 60;
    lastTime = now;

    const rect =
      item?.matches(HIGHLIGHTABLE) && !host.hasAttribute("movingtab")
        ? getHighlightRect(item)
        : null;
    if (rect) {
      el.setAttribute(ATTR_ACTIVE, "");
      aimAt(rect);
    }
    aimedItem = rect ? item : null;
    alpha.target = rect ? 1 : 0;

    const steps = Math.max(1, Math.ceil(dtTotal / SUBSTEP));
    for (let i = 0; i < steps; i++) {
      for (const axis of box) {
        stepAxis(axis, SPRING_SLIDE, dtTotal / steps);
      }
      stepAxis(alpha, fadeSpring, dtTotal / steps);
    }

    const settled =
      box.every((axis) => isAtRest(axis, 0.1, 5)) &&
      isAtRest(alpha, 0.005, 0.05);
    if (settled) {
      for (const axis of [...box, alpha]) {
        axis.value = axis.target;
        axis.velocity = 0;
      }
    }

    if (settled && !rect) {
      hide();
      return;
    }
    draw();
    if (!settled || now < followUntil) {
      schedule();
    } else {
      lastTime = 0;
    }
  };

  const sizeObserver = new window.ResizeObserver(schedule);
  const stateObserver = new window.MutationObserver(schedule);

  // The item also moves when a neighbour opens, closes or resizes, and swells when pressed
  const onTransition = (event) => {
    if (item && MOVING_PROPERTIES.test(event.propertyName)) {
      followUntil = window.performance.now() + FOLLOW_MS;
      schedule();
    }
  };
  host.addEventListener("transitionrun", onTransition);
  host.addEventListener("transitionend", onTransition);

  // Results drop into place when the address bar opens, with no transition to announce it
  const onAnimation = () => {
    if (item) {
      followUntil = window.performance.now() + FOLLOW_MS;
      schedule();
    }
  };
  host.addEventListener("animationstart", onAnimation);

  return {
    hover(next) {
      if (next === item) {
        // Reopened results can put the same row back under a pointer that never moved
        if (item && alpha.target === 0) {
          schedule();
        }
        return;
      }
      item = next;
      sizeObserver.disconnect();
      stateObserver.disconnect();
      if (item) {
        sizeObserver.observe(item);
        stateObserver.observe(item, { attributeFilter: HIGHLIGHT_ATTRIBUTES });
      }
      schedule();
    },
    onScroll(scroller) {
      if (item && scroller.contains?.(item)) {
        schedule();
      }
    },
    destroy() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      sizeObserver.disconnect();
      stateObserver.disconnect();
      host.removeEventListener("transitionrun", onTransition);
      host.removeEventListener("transitionend", onTransition);
      host.removeEventListener("animationstart", onAnimation);
      host.removeAttribute(ATTR_HOST);
      el.remove();
      if (stage && !stage.firstElementChild) {
        stage.remove();
      }
    },
  };
};

const initHoverPill = () => {
  if (document.documentElement?.classList.contains("sb2-webpanels-window")) {
    return;
  }
  if (window.__novaGlassHoverPillLoaded) {
    return;
  }
  window.__novaGlassHoverPillLoaded = true;

  const mediaQueries = REDUCED_QUERIES.map((q) => window.matchMedia(q));
  // One pill per container, made the first time one of its items is hovered
  const pills = new Map();
  let enabled = false;

  const hover = (next) => {
    if (next && !pills.has(next.host)) {
      pills.set(next.host, createPill(next.host));
    }
    for (const [host, pill] of pills) {
      pill.hover(host === next?.host ? next.item : null);
    }
  };

  const destroyAll = () => {
    for (const pill of pills.values()) {
      pill.destroy();
    }
    pills.clear();
  };

  const syncEnabled = () => {
    enabled =
      getBoolPref(PREF_PILL, true) &&
      !getBoolPref(PREF_SOLID, false) &&
      mediaQueries.every((mq) => !mq.matches);
    if (!enabled) {
      destroyAll();
    }
  };

  // mouseover also fires when the item under a still pointer changes, unlike pointermove
  const onMouseOver = (event) => {
    if (enabled) {
      hover(resolveHover(event.target));
    }
  };

  const onMouseOut = (event) => {
    if (!event.relatedTarget) {
      hover(null);
    }
  };

  const onDragStart = () => {
    hover(null);
  };

  // Scroll events don't bubble, so catch them on the way down
  const onScroll = (event) => {
    for (const pill of pills.values()) {
      pill.onScroll(event.target);
    }
  };

  const prefObserver = {
    observe() {
      syncEnabled();
    },
  };

  const teardown = () => {
    destroyAll();
    document.removeEventListener("mouseover", onMouseOver, false);
    document.removeEventListener("mouseout", onMouseOut, false);
    document.removeEventListener("dragstart", onDragStart, true);
    document.removeEventListener("scroll", onScroll, true);
    try {
      globalThis.Services.prefs.removeObserver(PREF_PILL, prefObserver);
      globalThis.Services.prefs.removeObserver(PREF_SOLID, prefObserver);
    } catch {
      // Ignore if already removed during shutdown
    }
    for (const mq of mediaQueries) {
      mq.removeEventListener("change", syncEnabled);
    }
    window.__novaGlassHoverPillLoaded = false;
  };

  syncEnabled();

  document.addEventListener("mouseover", onMouseOver, { passive: true });
  document.addEventListener("mouseout", onMouseOut, { passive: true });
  document.addEventListener("dragstart", onDragStart, {
    capture: true,
    passive: true,
  });
  document.addEventListener("scroll", onScroll, {
    capture: true,
    passive: true,
  });
  window.addEventListener("unload", teardown, { once: true });

  globalThis.Services.prefs.addObserver(PREF_PILL, prefObserver);
  globalThis.Services.prefs.addObserver(PREF_SOLID, prefObserver);
  for (const mq of mediaQueries) {
    mq.addEventListener("change", syncEnabled);
  }
};

const runAfterStartup = () => {
  if (window.gBrowserInit?.delayedStartupFinished) {
    initHoverPill();
  } else if (typeof delayedStartupPromise !== "undefined") {
    delayedStartupPromise.then(initHoverPill);
  } else if (typeof UC_API !== "undefined") {
    UC_API.Runtime.startupFinished().then(initHoverPill);
  } else {
    initHoverPill();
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
