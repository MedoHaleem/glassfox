// Nova Liquid Glass — Managed Firefox 162.0 + Windows 11 Preferences
// Synced via scripts/sync-profile.mjs into profile user.js

// Core Chrome Customizations, Nova Titlebar & Wallpapers
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
user_pref("svg.context-properties.content.enabled", true);
user_pref("browser.tabs.inTitlebar", 1);
user_pref("layout.css.prefers-reduced-transparency.enabled", true);
user_pref("browser.newtabpage.activity-stream.newtabWallpapers.enabled", true);
user_pref("browser.newtabpage.activity-stream.newtabWallpapers.customWallpaper.enabled", true);
user_pref("browser.newtabpage.activity-stream.newtabWallpapers.customWallpaper.library.enabled", true);

// Windows 11 DWM Mica / Acrylic Compositing
user_pref("widget.windows.mica", true);
user_pref("widget.windows.mica.toplevel-backdrop", 2); // 0=Auto, 1=Mica, 2=Acrylic, 3=MicaAlt
user_pref("widget.windows.mica.popups", 1); // 0=off, 1=forced Acrylic, 2=Auto

// Live Glass Mode Toggles (flip in about:config without restarting)
user_pref("user.glass.clear-preset", false);
user_pref("user.glass.frosted-preset", true);
user_pref("user.glass.no-blur", false);
user_pref("user.glass.solid-mode", false);
user_pref("user.glass.specular-pointer", true);
user_pref("user.glass.tab-lens", true);
user_pref("user.glass.hover-pill", true);
user_pref("user.glass.toolbar-capsules", false);
user_pref("user.glass.open-motion", true);
user_pref("user.glass.adaptive", true);

// Apple-style smooth corners (chrome/smooth-corners.css, needs a restart)
// Off by default in Firefox 163.0 because the feature is unfinished. This also lets
// websites use it, so a site may look different or detect it. Set to false to undo:
// deleting the line leaves the value behind in prefs.js.
user_pref("layout.css.corner-shape.enabled", true);

// Privacy, Telemetry & AI Baseline (mirrors policies.json at per-profile tier)
user_pref("datareporting.usage.uploadEnabled", false);
user_pref("browser.ai.control.default", "blocked");
user_pref("browser.ai.control.translations", "available");
user_pref("dom.security.https_only_mode", true);
user_pref("privacy.fingerprintingProtection", true);

// Betterfox Smoothfox — MSD Spring-Physics Smooth Scrolling
user_pref("general.smoothScroll.msdPhysics.enabled", true);
user_pref("general.smoothScroll.msdPhysics.continuousMotionMaxDeltaMS", 12);
user_pref("general.smoothScroll.msdPhysics.motionBeginSpringConstant", 600);
user_pref("general.smoothScroll.msdPhysics.regularSpringConstant", 650);
user_pref("general.smoothScroll.msdPhysics.slowdownMinDeltaRatio", "2");
user_pref("general.smoothScroll.msdPhysics.slowdownSpringConstant", 250);
user_pref("mousewheel.default.delta_multiplier_y", 300);

// Session-Store SSD Write Reduction & SpiderMonkey Baseline JIT Warmup
user_pref("browser.sessionstore.interval", 60000);
user_pref("javascript.options.baselinejit.threshold", 50);

// Optional: Keep private windows translucent instead of forcing dark private theme
// user_pref("browser.theme.dark-private-windows", false);

// Optional: Browser Toolbox live DOM & Shadow DOM inspection
// user_pref("devtools.chrome.enabled", true);
// user_pref("devtools.debugger.remote-enabled", true);
// user_pref("devtools.inspector.showAllAnonymousContent", true);
// user_pref("devtools.debugger.prompt-connection", false);
