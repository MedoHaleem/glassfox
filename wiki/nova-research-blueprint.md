# Nova Glass Research Blueprint (`2026-11-26`)

Summary of Firefox Nova internals, Windows 11 DWM integration, optical CSS architecture, and WebRender constraints documented on `2026-11-26` (`nova-glass@2b43f76`).

## 1. Firefox 162.0 Nova Token Architecture (`2026-11-26`)

- **Token sources**: As observed in Firefox `162.0` design-system stylesheets on `2026-11-26` (`chrome/toolkit/skin/classic/global/design-system/tokens-shared.css` in GRE `omni.ja`), Firefox builds Nova tokens from `background`, `border`, `box-shadow`, `color`, `size`, and `text.nova.tokens.json` sources and declares CSS `@layer` ordering (`tokens-foundation`, `tokens-browser-theme`, `tokens-foundation-brand`, `tokens-foundation-nova`, `tokens-browser-theme-nova`, `tokens-foundation-brand-nova`, `tokens-prefers-contrast`, `tokens-prefers-contrast-nova`, `tokens-forced-colors`, `tokens-forced-colors-nova`).
- **Pref gating**: Nova token overrides in Firefox `162.0` (`2026-11-26`) activate via `@media -moz-pref("browser.nova.enabled")` (and `browser.newtabpage.activity-stream.nova.enabled` for New Tab).
- **Layer separation**: `tokens-foundation` defines base primitives while in-app/theme layers map semantic surfaces onto chrome and `about:` content.
- **Root `rem` divergence**: As noted on `2026-11-26`, Browser Chrome uses OS `message-box` font sizing (`~11–12px` per `1rem`), whereas Web Content and `about:` pages use `16px` per `1rem`. Optical radii, borders, and offsets must therefore use literal `px` values for uniform appearance across `userChrome.css` and `userContent.css`.

## 2. Windows 11 DWM Backdrop Prefs & Caveats (`2026-11-26`)

- **Primary DWM prefs**:
  - `widget.windows.mica = true` — enables Windows 11 DWM composition behind the Firefox window.
  - `widget.windows.mica.toplevel-backdrop` — `0` = Auto, `1` = Mica, `2` = Acrylic, `3` = MicaAlt.
  - `widget.windows.mica.popups` — `0` = off, `1` = forced Acrylic, `2` = auto.
- **Windows OS caveats (`2026-11-26`)**: DWM translucency requires Windows Settings -> Personalization -> Colors -> Transparency effects to be enabled, and enabling "Show accent color on title bars and window borders" tints or overrides Mica titlebar surfaces.

## 3. Optical Glass Stacks (`2026-11-26`)

- **Liquid Glass (default preset as of `2026-11-26`)**:
  - Base backdrop: `blur(8px) saturate(160%)` on floating overlays paired with translucent surface tinting.
  - **3-layer lens stack**:
    1. Multi-layer inset `box-shadow` specular rim (top/left bright highlight + subtle dark inner depth shadow).
    2. Overhead radial sheen (`background-image` soft top-down specular gradient).
    3. `::after` 1px gradient bevel using `mask-composite: exclude` (`padding-box` / `border-box` mask cutout) so the bevel does not occlude interior content.
- **Frosted Glass (`user.glass.frosted-preset`, `2026-11-26`)**:
  - Switches floating overlay blur to a heavier `20px` matte diffusion with muted specular contrast.

## 4. Gecko & WebRender Constraints (`2026-11-26`)

- **Bug 1972363**: Gecko drops `feImage` and `feDisplacementMap` primitives inside `backdrop-filter: url(...)`; custom glass refraction must use pure CSS rather than SVG filter URLs.
- **Backdrop Root ("Empty Blur") isolation**: Ancestor elements with opacity `< 1`, `transform`, `filter`, `clip-path`, or nested `backdrop-filter` create a new Backdrop Root that blocks child `backdrop-filter` elements from sampling underlying chrome/content. Keep chrome containers free of stacked `backdrop-filter` and isolate `backdrop-filter` to top-level floating overlays (`#urlbar[open]`, findbar, `about:newtab` tiles/search).
- **Popup shadows**: Native `menupopup` and `panel` elements under Windows 11 Acrylic require `-moz-window-shadow: none !important;` when applying custom rounded glass borders/shadows to prevent rectangular DWM/Gecko shadow halos.
- **Bug 2090471**: Nested elements with `overflow: hidden` and rounded `border` can lose border segments under WebRender; prefer inset `box-shadow` hairlines for inner glass borders.
- **Hardware & accessibility caveats (`2026-11-26`)**:
  - HDR displays and NVIDIA Optimus hybrid-GPU compositions can shift translucent alpha luminance or fallback behavior.
  - Respect `layout.css.prefers-reduced-transparency.enabled` (`prefers-reduced-transparency: reduce`) and `@media (forced-colors: active)` high-contrast overrides.

## 5. Planned Modular File Architecture & Live Debugging (`2026-11-26`)

- **Planned deliverables**:
  - `user.js` (managed Nova Glass block merged non-destructively into profile `user.js`).
  - `chrome/glass-tokens.css` (shared optical tokens & `@media -moz-pref(...)` preset/toggle overrides).
  - `chrome/os-backdrop.css` (Windows 11 Mica/Acrylic window/popup transparency & `#sb2-*` alignment).
  - `chrome/userChrome.css` (browser UI, tabs, `#urlbar[open]`, findbar, sidebars, popups).
  - `chrome/userContent.css` (`about:newtab` tiles/search and internal `about:` pages).
- **Browser Toolbox live-debugging prefs (`2026-11-26`)**: `devtools.chrome.enabled = true` and `devtools.debugger.remote-enabled = true` enable inspecting live Firefox chrome DOM, Shadow DOM parts, and computed Nova tokens.
