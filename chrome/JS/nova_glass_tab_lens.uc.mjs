// ==UserScript==
// @name            Nova Liquid Glass Tab Lens
// @description     Slides an elevated Liquid Glass magnifying lens across Firefox 162 tabs on click, keyboard switch, and active-tab press-and-hold (inspired by moerat.dev GlassTabBar).
// @author          nova-glass
// @version         1.1.1
// @include         main
// ==/UserScript==

// Spring values, lift timing and rubber band adapted from unzoid/liquid-glass
// (motion/constants.ts, motion/lift.ts, core/rubber-band.ts), MIT License.
// See THIRD_PARTY_NOTICES.md.

const PREF_LENS = "user.glass.tab-lens";
const PREF_SOLID = "user.glass.solid-mode";

const ATTR_ACTIVE = "data-active";
const ATTR_HANDOFF = "data-glass-lens-handoff";
const ATTR_POP = "data-glass-lens-pop";
const PROP_ANGLE = "--glass-lens-angle";
const PROP_X = "--glass-lens-x";
const PROP_Y = "--glass-lens-y";

const REDUCED_QUERIES = [
  "(prefers-reduced-motion: reduce)",
  "(prefers-reduced-transparency: reduce)",
  "(prefers-contrast: more)",
  "(forced-colors: active)",
];

// `response` is the undamped period in seconds; a damping ratio of 1 never overshoots.
const makeSpring = (response, dampingRatio) => {
  const omega = (2 * Math.PI) / response;
  return { stiffness: omega * omega, damping: 2 * dampingRatio * omega };
};

const SPRING_SETTLE = makeSpring(0.4, 0.85);
const SPRING_FOLLOW = makeSpring(0.2, 0.85);
const SPRING_SIZE = makeSpring(0.25, 1);
const SPRING_LIFT = makeSpring(0.25, 1);
const SPRING_FADE = makeSpring(0.4, 1);

// The lens stays lifted at least this long, and until it is this close to its tab
const MIN_LIFT_MS = 220;
const RELEASE_DISTANCE = 8;

const PULL_LIMIT = 12;
const PULL_LIMIT_CROSS = 2;
const PULL_RESISTANCE = 0.55;

const MAX_DT = 0.032;
const SUBSTEP = 0.004;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Follows a short pull closely and approaches `limit` without ever reaching it
const rubberBand = (distance, limit) =>
  Math.sign(distance) *
  limit *
  (1 - 1 / ((Math.abs(distance) * PULL_RESISTANCE) / limit + 1));

const getBoolPref = (name, fallback) => {
  try {
    return globalThis.Services.prefs.getBoolPref(name, fallback);
  } catch {
    return fallback;
  }
};

const stepSpring = (value, velocity, target, { stiffness, damping }, dt) => {
  const force = -stiffness * (value - target) - damping * velocity;
  const nextVel = velocity + force * dt;
  const nextVal = value + nextVel * dt;
  return [nextVal, nextVel];
};

// Every visible tab is measured on every frame of a glide, so look its parts up only once
const tabParts = new WeakMap();

const getParts = (tab) => {
  let parts = tabParts.get(tab);
  if (!parts?.background?.isConnected) {
    const stack = tab.querySelector(":scope > .tab-stack");
    parts = {
      stack,
      background: stack?.querySelector(":scope > .tab-background"),
      icon: stack?.querySelector(":scope > .tab-content > .tab-icon-stack"),
      label: stack?.querySelector(":scope > .tab-content > .tab-label-container"),
    };
    tabParts.set(tab, parts);
  }
  return parts;
};

const initTabLens = () => {
  if (document.documentElement?.classList.contains("sb2-webpanels-window")) {
    return;
  }
  if (window.__novaGlassTabLensLoaded) {
    return;
  }

  const tabsEl = document.getElementById("tabbrowser-tabs");
  const arrowscrollbox = document.getElementById("tabbrowser-arrowscrollbox");
  if (!tabsEl || !document.body) {
    return;
  }
  window.__novaGlassTabLensLoaded = true;

  const lens = document.createElement("div");
  lens.className = "nova-glass-tab-lens";
  lens.setAttribute("aria-hidden", "true");
  document.body.appendChild(lens);

  const mediaQueries = REDUCED_QUERIES.map((q) => window.matchMedia(q));

  let enabled = false;
  let active = false;
  let rafId = 0;
  let lastTime = 0;
  let cachedIsRtl = false;

  // Spring state: lens center, un-lifted pill size, lift (its growth) and optics (how
  // much of the glass shows). Optics fade slower than the lens shrinks on landing.
  let x = 0;
  let y = 0;
  let w = 0;
  let h = 0;
  let lift = 0;
  let optics = 0;
  let vx = 0;
  let vy = 0;
  let vw = 0;
  let vh = 0;
  let vLift = 0;
  let vOptics = 0;

  let raised = false;
  let raisedAt = 0;
  // Only a lens gliding between tabs dims the pill it lands on, not a press in place
  let gliding = false;

  let targetTab = null;
  let handoffTab = null;
  let popTab = null;
  let pressingTab = null;
  let pressingStartX = 0;
  let pressingStartY = 0;
  let pressShiftX = 0;
  let pressShiftY = 0;

  // Track nodes with temporary inline transforms so teardown always restores cleanly
  const magnifiedIcons = new Set();
  const magnifiedLabels = new Set();
  const scaledStacks = new Set();

  const computeEnabled = () =>
    getBoolPref(PREF_LENS, true) &&
    !getBoolPref(PREF_SOLID, false) &&
    mediaQueries.every((mq) => !mq.matches);

  const isVertical = () => tabsEl.getAttribute("orient") === "vertical";

  const getTabRect = (tab) => {
    if (!tab || !tab.isConnected || tab.hidden) {
      return null;
    }
    const { background } = getParts(tab);
    if (!background) {
      return null;
    }
    const rect = background.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) {
      return null;
    }
    return rect;
  };

  const clearMagnification = () => {
    for (const el of magnifiedIcons) {
      el.style.removeProperty("transform");
      el.style.removeProperty("transform-origin");
    }
    magnifiedIcons.clear();

    for (const el of magnifiedLabels) {
      el.style.removeProperty("transform");
      el.style.removeProperty("transform-origin");
    }
    magnifiedLabels.clear();

    for (const el of scaledStacks) {
      el.style.removeProperty("scale");
    }
    scaledStacks.clear();
  };

  const setHandoffTab = (tab) => {
    if (handoffTab === tab) {
      return;
    }
    if (handoffTab) {
      handoffTab.removeAttribute(ATTR_HANDOFF);
    }
    handoffTab = tab || null;
    if (handoffTab) {
      handoffTab.setAttribute(ATTR_HANDOFF, "");
    }
  };

  const setPopTab = (tab) => {
    if (popTab === tab) {
      return;
    }
    if (popTab) {
      popTab.removeAttribute(ATTR_POP);
    }
    popTab = tab || null;
    if (popTab) {
      popTab.setAttribute(ATTR_POP, "");
    }
  };

  const raise = () => {
    raised = true;
    raisedAt = window.performance.now();
  };

  // Rest the lens on `rect`, un-lifted and invisible, ready to rise from there
  const placeAt = (rect) => {
    x = rect.left + rect.width / 2;
    y = rect.top + rect.height / 2;
    w = rect.width;
    h = rect.height;
    vx = 0;
    vy = 0;
    vw = 0;
    vh = 0;
    lift = 0;
    vLift = 0;
    optics = 0;
    vOptics = 0;
  };

  const stop = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    active = false;
    lastTime = 0;
    raised = false;
    gliding = false;
    pressShiftX = 0;
    pressShiftY = 0;
    pressingTab = null;
    targetTab = null;
    setHandoffTab(null);
    setPopTab(null);
    clearMagnification();
    lens.removeAttribute(ATTR_ACTIVE);
    lens.style.removeProperty("clip-path");
    lens.style.removeProperty("transform");
    lens.style.removeProperty("width");
    lens.style.removeProperty("height");
    lens.style.removeProperty("opacity");
  };

  const syncEnabled = () => {
    enabled = computeEnabled();
    if (!enabled) {
      stop();
    }
  };

  const getClipPath = (sbRect, lensLeft, lensTop, lensW, lensH, vertical) => {
    if (!sbRect || sbRect.width <= 0 || sbRect.height <= 0) {
      return "";
    }
    if (vertical) {
      const clipTop = Math.max(0, sbRect.top - lensTop);
      const clipBottom = Math.max(0, lensTop + lensH - sbRect.bottom);
      if (clipTop <= 0.5 && clipBottom <= 0.5) {
        return "";
      }
      return `inset(${clipTop.toFixed(1)}px -48px ${clipBottom.toFixed(1)}px -48px)`;
    }
    const clipLeft = Math.max(0, sbRect.left - lensLeft);
    const clipRight = Math.max(0, lensLeft + lensW - sbRect.right);
    if (clipLeft <= 0.5 && clipRight <= 0.5) {
      return "";
    }
    return `inset(-48px ${clipRight.toFixed(1)}px -48px ${clipLeft.toFixed(1)}px)`;
  };

  const readTabMetrics = () => {
    const visibleTabs =
      globalThis.gBrowser?.visibleTabs ||
      Array.from(tabsEl.querySelectorAll(".tabbrowser-tab:not([hidden])"));
    const metrics = [];
    for (const tab of visibleTabs) {
      const rect = getTabRect(tab);
      if (rect) {
        metrics.push({ tab, rect });
      }
    }
    const tabForScope = targetTab || pressingTab;
    const shouldClip =
      arrowscrollbox &&
      arrowscrollbox.hasAttribute("overflowing") &&
      !(tabForScope && tabForScope.closest("#pinned-tabs-container"));
    const sbRect = shouldClip ? arrowscrollbox.getBoundingClientRect() : null;
    return { metrics, sbRect };
  };

  const applyTabMagnification = (metrics, lensW, lensH, liftVisual, vertical) => {
    const nextIcons = new Set();
    const nextLabels = new Set();
    const nextStacks = new Set();

    const lensCenter = vertical ? y : x;
    const lensSpan = vertical ? lensH : lensW;
    const focusTab = pressingTab || targetTab;

    for (const { tab, rect } of metrics) {
      const tabCenter = vertical
        ? rect.top + rect.height / 2
        : rect.left + rect.width / 2;
      const tabSpan = vertical ? rect.height : rect.width;
      const dist = Math.abs(tabCenter - lensCenter);
      const radius = (lensSpan + tabSpan) * 0.44;
      const norm = radius > 0 ? dist / radius : 2;
      const prox = norm < 1 ? 0.5 * (1 + Math.cos(Math.PI * norm)) : 0;
      const amount = prox * liftVisual;

      if (amount > 0.008) {
        const { icon, label } = getParts(tab);
        if (icon) {
          const iconScale = 1 + amount * 0.24;
          icon.style.transformOrigin = "center center";
          icon.style.transform = `scale(${iconScale.toFixed(4)})`;
          nextIcons.add(icon);
        }

        if (label) {
          const labelScale = 1 + amount * 0.09;
          label.style.transformOrigin = cachedIsRtl ? "right center" : "left center";
          label.style.transform = `scale(${labelScale.toFixed(4)})`;
          nextLabels.add(label);
        }
      }

      if (tab === focusTab && liftVisual > 0.006) {
        const { stack } = getParts(tab);
        if (stack) {
          const maxPop = vertical ? 0.036 : 0.028;
          const stackScale = 1 + liftVisual * maxPop;
          stack.style.scale = stackScale.toFixed(4);
          nextStacks.add(stack);
        }
      }
    }

    for (const el of magnifiedIcons) {
      if (!nextIcons.has(el)) {
        el.style.removeProperty("transform");
        el.style.removeProperty("transform-origin");
      }
    }
    magnifiedIcons.clear();
    for (const el of nextIcons) {
      magnifiedIcons.add(el);
    }

    for (const el of magnifiedLabels) {
      if (!nextLabels.has(el)) {
        el.style.removeProperty("transform");
        el.style.removeProperty("transform-origin");
      }
    }
    magnifiedLabels.clear();
    for (const el of nextLabels) {
      magnifiedLabels.add(el);
    }

    for (const el of scaledStacks) {
      if (!nextStacks.has(el)) {
        el.style.removeProperty("scale");
      }
    }
    scaledStacks.clear();
    for (const el of nextStacks) {
      scaledStacks.add(el);
    }
  };

  const render = (metrics, sbRect, vertical, opacity) => {
    const liftVisual = Math.max(0, lift);
    const stretch = vertical
      ? clamp(Math.abs(vy) * 0.011, 0, 22)
      : clamp(Math.abs(vx) * 0.012, 0, 28);
    const squash = clamp(stretch * 0.14, 0, 3);

    const extraW = vertical
      ? liftVisual * 12 - squash
      : liftVisual * 16 + stretch;
    const extraH = vertical
      ? liftVisual * 14 + stretch
      : liftVisual * 14 - squash;

    const lensW = Math.max(24, w + extraW);
    const lensH = Math.max(24, h + extraH);
    const lensLeft = x - lensW / 2;
    const lensTop = y - lensH / 2;

    lens.style.width = `${lensW.toFixed(2)}px`;
    lens.style.height = `${lensH.toFixed(2)}px`;
    lens.style.transform = `translate3d(${lensLeft.toFixed(2)}px, ${lensTop.toFixed(2)}px, 0)`;
    lens.style.opacity = opacity.toFixed(3);

    // Tilt specular rim & inner sheen subtly into travel direction
    const travel = vertical ? vy : vx;
    const angle = 162 + clamp(travel * 0.028, -32, 32);
    const sheenX = vertical ? 50 : clamp(50 + vx * 0.02, 22, 78);
    const sheenY = vertical ? clamp(22 + vy * 0.02, 8, 70) : 14;
    lens.style.setProperty(PROP_ANGLE, `${angle.toFixed(1)}deg`);
    lens.style.setProperty(PROP_X, `${sheenX.toFixed(1)}%`);
    lens.style.setProperty(PROP_Y, `${sheenY.toFixed(1)}%`);

    const clipPath = getClipPath(sbRect, lensLeft, lensTop, lensW, lensH, vertical);
    if (clipPath) {
      lens.style.clipPath = clipPath;
    } else {
      lens.style.removeProperty("clip-path");
    }

    setHandoffTab(raised && gliding ? targetTab : null);

    applyTabMagnification(metrics, lensW, lensH, liftVisual, vertical);
  };

  const tick = (now) => {
    rafId = 0;
    if (!enabled || !active || tabsEl.hasAttribute("movingtab")) {
      stop();
      return;
    }
    if (document.documentElement.hasAttribute("inDOMFullscreen")) {
      stop();
      return;
    }

    // Batch all geometry reads before any style writes to prevent layout thrashing
    const focusTab = pressingTab || targetTab;
    const targetRect = getTabRect(focusTab);
    if (!targetRect) {
      stop();
      return;
    }
    const { metrics, sbRect } = readTabMetrics();

    const dtRaw = lastTime ? (now - lastTime) / 1000 : 1 / 60;
    lastTime = now;
    const dtTotal = clamp(dtRaw, 0.001, MAX_DT);
    const vertical = isVertical();

    const targetX =
      targetRect.left + targetRect.width / 2 + (pressingTab ? pressShiftX : 0);
    const targetY =
      targetRect.top + targetRect.height / 2 + (pressingTab ? pressShiftY : 0);
    const targetW = targetRect.width;
    const targetH = targetRect.height;

    const steps = Math.max(1, Math.ceil(dtTotal / SUBSTEP));
    const dt = dtTotal / steps;
    const travelSpring = pressingTab ? SPRING_FOLLOW : SPRING_SETTLE;

    for (let i = 0; i < steps; i++) {
      if (
        raised &&
        !pressingTab &&
        now - raisedAt >= MIN_LIFT_MS &&
        Math.hypot(targetX - x, targetY - y) < RELEASE_DISTANCE
      ) {
        raised = false;
      }
      const up = raised ? 1 : 0;

      [x, vx] = stepSpring(x, vx, targetX, travelSpring, dt);
      [y, vy] = stepSpring(y, vy, targetY, travelSpring, dt);
      [w, vw] = stepSpring(w, vw, targetW, SPRING_SIZE, dt);
      [h, vh] = stepSpring(h, vh, targetH, SPRING_SIZE, dt);
      [lift, vLift] = stepSpring(lift, vLift, up, SPRING_LIFT, dt);
      [optics, vOptics] = stepSpring(
        optics,
        vOptics,
        up,
        raised ? SPRING_LIFT : SPRING_FADE,
        dt,
      );
    }

    const dist = Math.hypot(targetX - x, targetY - y);
    const speed = Math.hypot(vx, vy);

    // The glass is fully there a quarter of the way up, so it never slides as a ghost
    const opacity = clamp(optics * 4, 0, 1);

    const settled =
      !raised &&
      dist < 0.5 &&
      speed < 6 &&
      Math.abs(w - targetW) < 0.6 &&
      Math.abs(h - targetH) < 0.6 &&
      Math.abs(lift) < 0.015 &&
      Math.abs(vLift) < 0.08 &&
      opacity < 0.025;

    if (settled) {
      stop();
      return;
    }

    render(metrics, sbRect, vertical, opacity);
    rafId = window.requestAnimationFrame(tick);
  };

  const ensureRunning = () => {
    if (!active) {
      cachedIsRtl = window.getComputedStyle(tabsEl).direction === "rtl";
      active = true;
      lens.setAttribute(ATTR_ACTIVE, "");
    }
    if (!rafId) {
      lastTime = 0;
      rafId = window.requestAnimationFrame(tick);
    }
  };

  const onTabSelect = (event) => {
    if (!enabled || tabsEl.hasAttribute("movingtab")) {
      return;
    }
    if (document.documentElement.hasAttribute("inDOMFullscreen")) {
      return;
    }

    const newTab = event.target;
    const prevTab = event.detail?.previousTab;
    if (!newTab || newTab.localName !== "tab") {
      return;
    }

    const toRect = getTabRect(newTab);
    if (!toRect) {
      stop();
      return;
    }

    pressingTab = null;
    pressShiftX = 0;
    pressShiftY = 0;

    if (!active) {
      const fromRect = prevTab && prevTab !== newTab ? getTabRect(prevTab) : null;
      if (!fromRect) {
        return;
      }
      placeAt(fromRect);
    }

    // A mid-flight redirect keeps the lens where it is, with its velocity
    raise();
    gliding = true;
    targetTab = newTab;
    setPopTab(newTab);
    setHandoffTab(newTab);
    ensureRunning();
  };

  const onPointerDown = (event) => {
    if (!enabled || event.button !== 0 || tabsEl.hasAttribute("movingtab")) {
      return;
    }
    if (document.documentElement.hasAttribute("inDOMFullscreen")) {
      return;
    }
    const target = event.target;
    if (
      !target ||
      typeof target.closest !== "function" ||
      target.closest(
        ".tab-close-button, .tab-icon-overlay, .tab-audio-button, .tab-mute-button",
      )
    ) {
      return;
    }

    const tab = target.closest(".tabbrowser-tab");
    if (!tab || !tab.hasAttribute("selected") || tab.hasAttribute("multiselected")) {
      return;
    }

    const rect = getTabRect(tab);
    if (!rect) {
      return;
    }

    pressingTab = tab;
    pressingStartX = event.clientX;
    pressingStartY = event.clientY;
    pressShiftX = 0;
    pressShiftY = 0;
    targetTab = tab;
    setPopTab(tab);

    if (!active) {
      placeAt(rect);
    }
    raise();
    gliding = false;

    ensureRunning();
  };

  const onPointerMove = (event) => {
    if (!pressingTab || !active) {
      return;
    }
    const dx = event.clientX - pressingStartX;
    const dy = event.clientY - pressingStartY;
    const vertical = isVertical();
    pressShiftX = rubberBand(dx, vertical ? PULL_LIMIT_CROSS : PULL_LIMIT);
    pressShiftY = rubberBand(dy, vertical ? PULL_LIMIT : PULL_LIMIT_CROSS);
  };

  const onPointerRelease = () => {
    if (!pressingTab) {
      return;
    }
    pressingTab = null;
    pressShiftX = 0;
    pressShiftY = 0;
  };

  const onDragStart = () => {
    stop();
  };

  const onTabClose = (event) => {
    if (event.target === targetTab || event.target === pressingTab) {
      stop();
    }
  };

  const onResizeOrScroll = () => {
    if (active && !pressingTab) {
      stop();
    }
  };

  const prefObserver = {
    observe() {
      syncEnabled();
    },
  };

  const onMediaChange = () => {
    syncEnabled();
  };

  const teardown = () => {
    stop();
    tabsEl.removeEventListener("TabSelect", onTabSelect, false);
    tabsEl.removeEventListener("pointerdown", onPointerDown, false);
    tabsEl.removeEventListener("dragstart", onDragStart, false);
    tabsEl.removeEventListener("TabClose", onTabClose, false);
    window.removeEventListener("pointermove", onPointerMove, false);
    window.removeEventListener("pointerup", onPointerRelease, false);
    window.removeEventListener("pointercancel", onPointerRelease, false);
    window.removeEventListener("blur", onPointerRelease, false);
    window.removeEventListener("resize", onResizeOrScroll, false);
    arrowscrollbox?.removeEventListener("scroll", onResizeOrScroll, false);
    window.removeEventListener("unload", teardown, false);
    try {
      globalThis.Services.prefs.removeObserver(PREF_LENS, prefObserver);
      globalThis.Services.prefs.removeObserver(PREF_SOLID, prefObserver);
    } catch {
      // Ignore if already removed during shutdown
    }
    for (const mq of mediaQueries) {
      mq.removeEventListener("change", onMediaChange);
    }
    lens.remove();
    window.__novaGlassTabLensLoaded = false;
  };

  syncEnabled();

  tabsEl.addEventListener("TabSelect", onTabSelect, false);
  tabsEl.addEventListener("pointerdown", onPointerDown, { passive: true });
  tabsEl.addEventListener("dragstart", onDragStart, { passive: true });
  tabsEl.addEventListener("TabClose", onTabClose, false);
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerup", onPointerRelease, { passive: true });
  window.addEventListener("pointercancel", onPointerRelease, { passive: true });
  window.addEventListener("blur", onPointerRelease, { passive: true });
  window.addEventListener("resize", onResizeOrScroll, { passive: true });
  arrowscrollbox?.addEventListener("scroll", onResizeOrScroll, { passive: true });
  window.addEventListener("unload", teardown, { once: true });

  globalThis.Services.prefs.addObserver(PREF_LENS, prefObserver);
  globalThis.Services.prefs.addObserver(PREF_SOLID, prefObserver);
  for (const mq of mediaQueries) {
    mq.addEventListener("change", onMediaChange);
  }
};

const runAfterStartup = () => {
  if (window.gBrowserInit?.delayedStartupFinished) {
    initTabLens();
  } else if (typeof delayedStartupPromise !== "undefined") {
    delayedStartupPromise.then(initTabLens);
  } else if (typeof UC_API !== "undefined") {
    UC_API.Runtime.startupFinished().then(initTabLens);
  } else {
    initTabLens();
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
