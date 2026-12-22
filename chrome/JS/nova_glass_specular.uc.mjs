// ==UserScript==
// @name            Nova Liquid Glass Pointer Specular
// @description     Turns Liquid Glass specular rim lighting on Firefox 162 chrome surfaces towards the cursor, easing in and back to rest.
// @author          nova-glass
// @version         1.4.0
// @include         main
// ==/UserScript==

// Two-ended light axis and its easing adapted from unzoid/liquid-glass
// (scene/light.ts), MIT License. See THIRD_PARTY_NOTICES.md.

const PREF_SPECULAR = "user.glass.specular-pointer";
const PREF_SOLID = "user.glass.solid-mode";

const ATTR_SPECULAR = "data-glass-specular";
const PROP_ANGLE = "--glass-light-angle";
const PROP_X = "--glass-specular-x";
const PROP_Y = "--glass-specular-y";
const PROP_GLOW = "--glass-specular-glow";

const PILL = ":scope > .nova-glass-hover-pill";
const PILL_TABS =
  ":not([selected], [multiselected], tab-split-view-wrapper *)";

// Matches the static --glass-light-angle in glass-tokens.css
const REST_ANGLE = 162;
// Seconds for the light to cover 63% of the way to where it is heading
const LIGHT_TIME_CONSTANT = 0.09;
const ANGLE_EPSILON = 0.25;
const GLOW_EPSILON = 0.01;

const REDUCED_QUERIES = [
  "(prefers-reduced-motion: reduce)",
  "(prefers-reduced-transparency: reduce)",
  "(prefers-contrast: more)",
  "(forced-colors: active)",
];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const roundHalf = (value) => Math.round(value * 2) / 2;

// Both ends of the rim gradients are lit alike, so half a turn looks identical and the
// light never has to turn more than 90 degrees.
const shortestTurn = (from, to) => {
  const turn = (to - from) % 180;
  if (turn > 90) {
    return turn - 180;
  }
  return turn < -90 ? turn + 180 : turn;
};

const getBoolPref = (name, fallback) => {
  try {
    return globalThis.Services.prefs.getBoolPref(name, fallback);
  } catch {
    return fallback;
  }
};

const makeDiv = (className) => {
  const el = document.createElement("div");
  el.className = className;
  return el;
};

// Moving glass is drawn in a stage: a scrollable box, which WebRender gives compositor tiles
// of its own. Moving something in it repaints nothing underneath, above all no blur. The one
// in the results is shared with nova_glass_hover_pill.uc.mjs.
const getStage = (host, below) => {
  let stage = host.querySelector(":scope > .nova-glass-stage");
  if (!stage) {
    stage = makeDiv("nova-glass-stage");
    stage.setAttribute("aria-hidden", "true");
    stage.tabIndex = -1;
    if (below) {
      below.after(stage);
    } else {
      host.append(stage);
    }
  }
  return stage;
};

// The spot, and the rim if there is one, for a surface that is lit from a stage. They go
// below any hover pill.
const makeFixture = ({ host, below, hasRim }) => {
  const stage = getStage(host, below);
  const glow = makeDiv("nova-glass-glow");
  const spot = makeDiv("nova-glass-spot");
  const rim = hasRim ? makeDiv("nova-glass-rim") : null;
  glow.append(spot);
  stage.prepend(...(rim ? [glow, rim] : [glow]));
  return {
    glow,
    spot,
    rim,
    remove() {
      glow.remove();
      rim?.remove();
      if (!stage.firstElementChild) {
        stage.remove();
      }
    },
  };
};

const resolveGlassTarget = (node) => {
  if (!node || typeof node.closest !== "function") {
    return null;
  }

  const tab = node.closest(".tabbrowser-tab");
  if (tab) {
    const frame = tab.querySelector(":scope > .tab-stack > .tab-background");
    if (!frame) {
      return null;
    }
    // nova_glass_hover_pill.uc.mjs draws the highlight for these tabs, so light its pill,
    // but aim within the tab: the pill may still be on its way there
    const pill = tab.matches(PILL_TABS)
      ? tab.closest("#tabbrowser-tabs")?.querySelector(PILL)
      : null;
    return { owner: tab, surface: pill ?? frame, frame };
  }

  const groupLabel = node.closest(".tab-group-label, .tab-group-overflow-count");
  if (groupLabel) {
    return { owner: groupLabel, surface: groupLabel };
  }

  const urlbarView = node.closest(".urlbarView:popover-open");
  if (urlbarView) {
    const surface = urlbarView.querySelector(":scope > .urlbarView-background");
    return surface
      ? { owner: urlbarView, surface, stage: { host: urlbarView } }
      : null;
  }

  const urlbar = node.closest(".urlbar:not([in-page])");
  if (urlbar) {
    const surface = urlbar.querySelector(":scope > .urlbar-background");
    // Right above its background, which leaves it below the input
    const stage = { host: urlbar, below: surface, hasRim: true };
    return surface ? { owner: urlbar, surface, stage } : null;
  }

  // Capsules sit behind the buttons and take no events, so find the one under the button
  const navButton = node.closest(
    "#nav-bar[data-glass-capsules] .toolbarbutton-1",
  );
  if (navButton) {
    const button = navButton.getBoundingClientRect();
    const center = button.left + button.width / 2;
    const owner = navButton.closest("#nav-bar");
    for (const surface of owner.querySelectorAll(
      ":scope > .nova-glass-capsule",
    )) {
      const { left, right } = surface.getBoundingClientRect();
      if (center > left && center < right) {
        return { owner, surface };
      }
    }
    return null;
  }

  const findbar = node.closest("findbar");
  if (findbar) {
    return { owner: findbar, surface: findbar };
  }

  const sb2Button = node.closest("#sb2-main .sb2-main-button");
  if (sb2Button) {
    const surface = sb2Button.querySelector(
      ":scope > .toolbarbutton-badge-stack, :scope > .toolbarbutton-icon",
    );
    return surface ? { owner: sb2Button, surface } : null;
  }

  const sb2Toolbar = node.closest("#sb2-toolbar");
  if (sb2Toolbar) {
    return { owner: sb2Toolbar, surface: sb2Toolbar };
  }

  const sb2Overlay = node.closest('#sb2-main[overlay="true"]');
  if (sb2Overlay) {
    return { owner: sb2Overlay, surface: sb2Overlay };
  }

  return null;
};

const initSpecularTracker = () => {
  if (document.documentElement?.classList.contains("sb2-webpanels-window")) {
    return;
  }
  if (window.__novaGlassSpecularLoaded) {
    return;
  }
  window.__novaGlassSpecularLoaded = true;

  // The surface under the pointer. Surfaces it has left stay in `lights` until they
  // have eased back to rest.
  let activeOwner = null;
  let activeSurface = null;
  // What the pointer's position is measured against, usually the surface itself
  let activeFrame = null;
  // The stage to light the surface from, or null to light it through its own style
  let activeStage = null;
  let pointerNode = null;
  let pointerX = 0;
  let pointerY = 0;
  let rafId = 0;
  let lastTime = 0;
  let enabled = false;

  const lights = new Map();
  const mediaQueries = REDUCED_QUERIES.map((q) => window.matchMedia(q));

  const schedule = () => {
    if (!rafId) {
      rafId = window.requestAnimationFrame(tick);
    }
  };

  const clearSurface = (surface) => {
    lights.get(surface)?.fixture?.remove();
    surface.removeAttribute(ATTR_SPECULAR);
    for (const prop of [PROP_ANGLE, PROP_X, PROP_Y, PROP_GLOW]) {
      surface.style.removeProperty(prop);
    }
    lights.delete(surface);
  };

  // Let go of the surface under the pointer; its light eases back to rest
  const release = () => {
    activeOwner?.removeEventListener("pointerleave", release, false);
    const light = lights.get(activeSurface);
    if (light) {
      light.targetAngle = REST_ANGLE;
      schedule();
    }
    activeOwner = null;
    activeSurface = null;
    activeFrame = null;
    activeStage = null;
    pointerNode = null;
  };

  const clearAll = () => {
    release();
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastTime = 0;
    for (const surface of lights.keys()) {
      clearSurface(surface);
    }
  };

  const computeEnabled = () =>
    getBoolPref(PREF_SPECULAR, true) &&
    !getBoolPref(PREF_SOLID, false) &&
    mediaQueries.every((mq) => !mq.matches);

  const syncEnabled = () => {
    enabled = computeEnabled();
    if (!enabled) {
      clearAll();
    }
  };

  const aimAtPointer = () => {
    const rect = activeFrame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }

    let light = lights.get(activeSurface);
    if (!light) {
      light = { angle: REST_ANGLE, glow: 0 };
      if (activeStage) {
        light.fixture = makeFixture(activeStage);
      }
      activeSurface.setAttribute(ATTR_SPECULAR, "");
      lights.set(activeSurface, light);
    }

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = (pointerX - cx) / (rect.width / 2);
    const dy = (pointerY - cy) / (rect.height / 2);
    light.targetAngle = (Math.atan2(dy, dx) * 180) / Math.PI + 270;
    if (light.fixture) {
      const { glow } = light.fixture;
      const { left, top } = glow.getBoundingClientRect();
      light.x = clamp(pointerX, rect.left, rect.right) - left - glow.clientLeft;
      light.y = clamp(pointerY, rect.top, rect.bottom) - top - glow.clientTop;
      return;
    }
    light.x = clamp(((pointerX - rect.left) / rect.width) * 100, 0, 100);
    light.y = clamp(((pointerY - rect.top) / rect.height) * 100, 0, 100);
  };

  const followPointer = () => {
    const target = resolveGlassTarget(pointerNode);
    if (activeSurface && target?.surface !== activeSurface) {
      release();
    }
    pointerNode = null;
    if (!target) {
      return;
    }
    if (!activeSurface) {
      activeOwner = target.owner;
      activeSurface = target.surface;
      activeStage = target.stage ?? null;
      activeOwner.addEventListener("pointerleave", release, { passive: true });
    }
    activeFrame = target.frame ?? target.surface;
    aimAtPointer();
  };

  const writeFixture = ({ spot, rim }, light) => {
    const angle = `${roundHalf(light.angle)}deg`;
    if (rim && light.writtenAngle !== angle) {
      light.writtenAngle = angle;
      rim.style.setProperty(PROP_ANGLE, angle);
    }
    const position = `translate(${light.x.toFixed(2)}px, ${light.y.toFixed(2)}px)`;
    if (light.writtenPosition !== position) {
      light.writtenPosition = position;
      spot.style.transform = position;
    }
    const glow = light.glow.toFixed(2);
    if (light.writtenGlow !== glow) {
      light.writtenGlow = glow;
      spot.style.opacity = glow;
    }
  };

  const writeLight = (surface, light) => {
    if (light.fixture) {
      writeFixture(light.fixture, light);
      return;
    }
    const angle = `${roundHalf(light.angle)}deg`;
    // Half a percent of a wide results list is about 10px, enough for the spot to stutter
    const specX = `${light.x.toFixed(2)}%`;
    const specY = `${light.y.toFixed(2)}%`;
    const glow = light.glow.toFixed(2);

    const written = `${angle} ${specX} ${specY} ${glow}`;
    if (light.written === written) {
      return;
    }
    light.written = written;

    surface.style.setProperty(PROP_ANGLE, angle);
    surface.style.setProperty(PROP_X, specX);
    surface.style.setProperty(PROP_Y, specY);
    surface.style.setProperty(PROP_GLOW, glow);
  };

  const tick = (now) => {
    rafId = 0;
    const dt = lastTime ? Math.max(0, now - lastTime) / 1000 : 1 / 60;
    lastTime = now;
    const progress = 1 - Math.exp(-dt / LIGHT_TIME_CONSTANT);

    if (pointerNode) {
      followPointer();
    }

    let moving = false;
    for (const [surface, light] of lights) {
      const lit = surface === activeSurface;
      const turn = shortestTurn(light.angle, light.targetAngle);
      const fade = (lit ? 1 : 0) - light.glow;
      const arrived =
        Math.abs(turn) < ANGLE_EPSILON && Math.abs(fade) < GLOW_EPSILON;

      if (!surface.isConnected || (arrived && !lit)) {
        clearSurface(surface);
        continue;
      }
      light.angle += arrived ? turn : turn * progress;
      light.glow += arrived ? fade : fade * progress;
      moving ||= !arrived;
      writeLight(surface, light);
    }

    if (moving) {
      schedule();
    } else {
      lastTime = 0;
    }
  };

  // A fast mouse sends many of these per frame, so only note the last one
  const onPointerMove = (event) => {
    if (!enabled) {
      return;
    }
    pointerNode = event.target;
    pointerX = event.clientX;
    pointerY = event.clientY;
    schedule();
  };

  const onPointerOut = (event) => {
    if (!event.relatedTarget || event.relatedTarget.localName === "browser") {
      release();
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
    clearAll();
    document.removeEventListener("pointermove", onPointerMove, false);
    document.removeEventListener("pointerout", onPointerOut, false);
    document.removeEventListener("pointerleave", release, false);
    window.removeEventListener("blur", release, false);
    window.removeEventListener("unload", teardown, false);
    try {
      globalThis.Services.prefs.removeObserver(PREF_SPECULAR, prefObserver);
      globalThis.Services.prefs.removeObserver(PREF_SOLID, prefObserver);
    } catch {
      // Ignore if already removed during shutdown
    }
    for (const mq of mediaQueries) {
      mq.removeEventListener("change", onMediaChange);
    }
    window.__novaGlassSpecularLoaded = false;
  };

  syncEnabled();

  document.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("pointerout", onPointerOut, { passive: true });
  document.addEventListener("pointerleave", release, { passive: true });
  window.addEventListener("blur", release, { passive: true });
  window.addEventListener("unload", teardown, { once: true });

  globalThis.Services.prefs.addObserver(PREF_SPECULAR, prefObserver);
  globalThis.Services.prefs.addObserver(PREF_SOLID, prefObserver);
  for (const mq of mediaQueries) {
    mq.addEventListener("change", onMediaChange);
  }
};

const runAfterStartup = () => {
  if (window.gBrowserInit?.delayedStartupFinished) {
    initSpecularTracker();
  } else if (typeof delayedStartupPromise !== "undefined") {
    delayedStartupPromise.then(initSpecularTracker);
  } else if (typeof UC_API !== "undefined") {
    UC_API.Runtime.startupFinished().then(initSpecularTracker);
  } else {
    initSpecularTracker();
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
