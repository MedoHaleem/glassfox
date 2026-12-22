# Firefox 162.0 Nova Ground Truth (`2026-11-26`)

Verified CSS rules, design tokens, custom properties, Shadow DOM parts, and `@media -moz-pref(...)` gates inspected on `2026-11-26` (`nova-glass@335ae44`) directly from `C:\Program Files\Mozilla Firefox\browser\omni.ja` (`browser`) and `C:\Program Files\Mozilla Firefox\omni.ja` (`gre`) using `node scripts/omni-inspect.mjs`.

## 1. Nova Design Tokens & Pref Gates (`2026-11-26`)

- **Default preference gates (`defaults/preferences/firefox.js`, `defaults/pref/PdfJsDefaultPrefs.js`, verified `2026-11-26`)**:
  - `browser.nova.enabled`: `true, locked` (in `browser`).
  - `browser.newtabpage.activity-stream.nova.enabled`: `true, locked` (in `browser`).
  - `browser.settings-redesign.enabled`: `true, locked` (in `browser`).
  - `browser.privateWindowRedesign.enabled`: `false` (in `browser`).
  - `sidebar.revamp`: `true` (in `browser`).
  - `pdfjs.enableNova`: `true` (in `gre`).
- **CSS `@layer` order (`tokens-shared.css`, `tokens-brand.css`, `tokens-platform.css`, `tab.tokens.css`, `urlbar.tokens.css`, `urlbarview.tokens.css`, `moz-page-nav.tokens.css`, verified `2026-11-26`)**:
  - Declared as: `tokens-foundation, tokens-browser-theme, tokens-foundation-brand, tokens-foundation-nova, tokens-browser-theme-nova, tokens-foundation-brand-nova, tokens-prefers-contrast, tokens-prefers-contrast-nova, tokens-forced-colors, tokens-forced-colors-nova`.
- **How `tokens-foundation` vs `theme-in-app` / `lwtheme` / `default-theme` works (`2026-11-26`)**:
  - In `gre/modules/LightweightThemeConsumer.sys.mjs`, `root.toggleAttribute("theme-in-app", isDefaultOrInApp)` sets `[theme-in-app]` on `:root` when `themeId === DEFAULT_THEME_ID` (`default-theme@mozilla.org`) or `BuiltInThemeConfig.get(themeId)?.inApp` (including AI Window theme substitution, and Private Browsing dark theme substitution when `browser.nova.enabled` and `isDefaultOrInApp` hold). `root.toggleAttribute("builtintheme", !!builtinThemeConfig)` marks built-in themes.
  - Base tokens in `tokens-shared.css` / `tokens-platform.css` live in `@layer tokens-foundation-nova` on `:root, :host(.anonymous-content-host)` (or `:root, :host` in component/chrome token sheets).
  - Browser-theme overrides in `tokens-platform.css`, `tab.tokens.css`, `urlbar.tokens.css`, and `urlbarview.tokens.css` live in `@layer tokens-browser-theme-nova` scoped to `:root:is([theme-in-app], :not([lwtheme])), :host` inside `@media not ((forced-colors) or (-moz-native-theme))`. Third-party AMO themes (`[lwtheme]:not([theme-in-app])`) therefore keep foundation Nova structural tokens without receiving the violet/desaturated-violet in-app palette.
- **Key Nova token values under `@media -moz-pref("browser.nova.enabled")` (`2026-11-26`)**:
  - **Radii (`tokens-shared.css`)**: `--border-radius-xsmall: 4px`, `--border-radius-small: 8px`, `--border-radius-medium: 12px`, `--border-radius-large: 16px` (inherited from `tokens-foundation`), `--border-radius-xlarge: 24px`, `--border-radius-circle: 9999px`, `--button-border-radius: var(--border-radius-xlarge)`, `--popup-border-radius: var(--border-radius-xlarge)`, `--panel-menuitem-border-radius: var(--border-radius-large)`, `--urlbar-border-radius: var(--popup-border-radius)` (`urlbar.tokens.css`).
  - **Colors & Backgrounds (`tokens-shared.css`, `tokens-brand.css`, `tokens-platform.css`)**:
    - `--color-accent-primary: light-dark(var(--color-violet-50), var(--color-violet-30))` (`#764edd` / `#b89cff`), `--color-accent-attention: light-dark(var(--color-green-50), var(--color-green-20))`.
    - `--text-color: light-dark(var(--color-violet-desaturated-90), var(--color-violet-desaturated-0))` (`#180e30` / `#f2f0f8`).
    - `--toolbox-background-color: light-dark(var(--color-white), var(--color-gray-70))` (`#ffffff` / `#252428`), `--toolbox-background-color-inactive: transparent` (under `tokens-browser-theme-nova`), and `--toolbox-background-gradient: linear-gradient(96deg, color-mix(var(--toolbox-background-gradient-leading) 50%, transparent) 39.84%, color-mix(var(--toolbox-background-gradient-trailing) 50%, transparent) 101.72%)`.
    - `--toolbar-background-color: light-dark(rgba(255, 255, 255, 0.4), rgba(0, 0, 0, 0.2))` (overridden under Windows 11 Mica in `browser.css`).
    - `--toolbar-field-background-color: light-dark(var(--color-white-alpha-40), var(--color-black-alpha-20))`, `--toolbar-field-background-color-focus: var(--background-color-box)`.
    - In `tokens-brand.css` (`tokens-foundation-brand-nova`): `--background-color-box: light-dark(var(--color-white), var(--color-gray-70))`, `--background-color-canvas: light-dark(var(--color-gray-05), var(--color-gray-85))` (`#f7f6fb` / `#131215`).
  - **Borders & Shadows (`tokens-shared.css`, `browser-colors.css`)**:
    - `--border-width: 1px`, `--border-color-deemphasized: color-mix(in srgb, currentColor 24%, transparent)`.
    - `--chrome-content-separator-color: light-dark(rgba(201, 192, 227, 0.5), rgba(63, 62, 66, 0.5))` on `:root:is([theme-in-app], :not([lwtheme]))` (`browser-colors.css`).
    - `--box-shadow-level-1..4` keep level shadows with softened Nova `lighter-layer` alphas (`0.02`/`0.04` light, `0.06`/`0.12` dark).
  - **Sizes & Spaces (`tokens-shared.css`)**: `--size-item-xsmall..xlarge` (`12/16/24/32/48px`), `--space-xxsmall..xxlarge` (`0.125rem..2rem`, root-`rem`-dependent).
  - **Contrast / Forced Colors (`tokens-shared.css`, `tokens-brand.css`, `tab.tokens.css`)**: `@layer tokens-prefers-contrast-nova` resets `--text-color: CanvasText`, `--toolbar-field-background-color: Field`, `--info-bar-border-color: CanvasText`; `@layer tokens-forced-colors-nova` sets `--toolbox-background-gradient: image(transparent)`, `--toolbar-background-color: Canvas`, `--box-shadow-color-*-layer-*: transparent`, and system colors (`ButtonFace`, `ButtonText`, `SelectedItem`, `SelectedItemText`).

## 2. Window, Toolbox & Windows 11 Mica Rules (`2026-11-26`)

- **Windows 11 Mica (`browser/skin/classic/browser/browser.css`, verified `2026-11-26`)**:
  - `:root[customtitlebar]:not([lwtheme], [builtintheme])` with `@media (-moz-windows-mica)` sets:
    - `background-color: transparent;` (and `light-dark(var(--color-white-alpha-60), var(--color-black-alpha-60))` when `@media -moz-pref("widget.windows.mica.toplevel-backdrop", 2)` for Acrylic).
    - `--toolbar-background-color: light-dark(var(--color-white-alpha-60), var(--color-white-alpha-20));`
    - `--toolbox-background-image: image(transparent);` (plus system titlebar colors `ActiveCaption`/`CaptionText`/`InactiveCaption`/`InactiveCaptionText`).
  - Under `@media (-moz-windows-accent-color-in-titlebar) and ((-moz-windows-mica) or -moz-pref("browser.theme.windows.accent-color-in-tabs.enabled"))`, `body` overrides `--toolbarbutton-icon-fill: currentColor` and `--toolbar-field-text-color: currentColor`.
- **Toolbox & Wallpaper Image Routing (`browser-shared.css`, verified `2026-11-26`)**:
  - Under `@media -moz-pref("browser.nova.enabled")`, `:root` sets `--toolbox-background-image: var(--toolbox-background-gradient)`.
  - `:root:not([theme-image-in-toolbox]) body` and `:root[theme-image-in-toolbox] #navigator-toolbox` paint `--toolbox-background-image` (`LightweightThemeConsumer.sys.mjs` sets `[theme-image-in-toolbox]` for Nova default theme and y-aligned themes).
  - `--window-border-radius` on `:root` resolves to `4px` on Windows and `8px` under `@media (-moz-windows-mica)`.
- **Chrome Containers (`browser-shared.css`, `tabbrowser/content-area.css`, verified `2026-11-26`)**:
  - `#navigator-toolbox`: `z-index: var(--browser-area-z-index-toolbox); overflow: clip;` and `border-bottom-style: none` under `@media -moz-pref("sidebar.verticalTabs") or -moz-pref("browser.nova.enabled")`.
  - `#TabsToolbar`: `min-height: 0; padding: 0;`.
  - `#nav-bar`: `.browser-toolbar:not(.browser-titlebar)` sets `background-color: var(--toolbar-background-color); color: var(--toolbar-text-color);`.
  - `#PersonalToolbar`: `min-height: 0; padding-inline: var(--space-small); overflow: clip;` (`--space-xxsmall` when `[uidensity="compact"]`).
  - `#browser` & `#tabbrowser-tabbox`: under `browser.nova.enabled`, `#browser { display: flex; box-sizing: border-box; }` and `#tabbrowser-tabbox { flex: 1; box-sizing: border-box; }`.
  - `.browserContainer`: under `browser.nova.enabled` (for `:not(.split-view-panel)`), uses `--content-area-start-radius: var(--border-radius-medium); outline: none; box-shadow: none; border-block-start: var(--border-width) solid var(--chrome-content-separator-color);` (zeroed in `[inDOMFullscreen]` / `[fullscreenNavToolboxHidden]`), and adds `border-inline-start` + `border-start-start-radius` or `border-inline-end` + `border-start-end-radius` only on edges facing an open sidebar (`[sidebar-shown]`, `[sidebar-panel-open]`) or `[ai-window-open]`.
  - **Connected layout (no window gap)**: Firefox `162.0` `omni.ja` has no `--chrome-window-gap` or `--chrome-block-radius` tokens; the content area sits flush against the window/toolbox in a connected layout.

## 3. Tabs, Tab Groups, Split View, Density & AI/SmartWindow (`2026-11-26`)

- **Tabs (`tab.tokens.css`, `tabbrowser/tabs.css`, verified `2026-11-26`)**:
  - `--tab-min-height: 32px` (`28px` in `:root[uidensity="compact"]`, `41px` in `touch`); `--tab-margin-block: 6px` (`4px` compact, `2px` vertical compact).
  - `.tab-background`: `border-radius: var(--tab-border-radius)` (`24px` pill), `border: 1px solid transparent; background-clip: border-box;`. Under `@media -moz-pref("browser.nova.enabled") and (not ((prefers-contrast) or (-moz-native-theme)))`, `:root[theme-in-app] &:is([selected]:not([multiselected]))` paints `background: var(--tab-border-color-accent) border-box border-area, var(--tab-background-color-selected) padding-box;` (96deg gradient from `--color-violet-30` to `--color-orange-30`).
  - `--tab-label-mask-size`: defaults to `1em` and widens to `2em` on horizontal tab hover when the close button is shown.
- **Container Line (`.tab-context-line`, `tabs.css`, verified `2026-11-26`)**:
  - Under `browser.nova.enabled`, `.tab-context-line` is `position: absolute` outside `.tab-background` (`--tab-context-line-thickness: 2px`, `--tab-context-line-gap: 2px`, `--tab-context-line-inline-offset: 8px`, `--tab-context-line-short-length: 16px`), painted with `background: var(--identity-color) border-box border-box;`, and overrides `--tab-border-color-selected-leading` / `-trailing` to `var(--identity-color)`.
- **Tab Groups (`.tab-group-label`, `tabs.css`, verified `2026-11-26`)**:
  - Under `browser.nova.enabled`, uses `--tab-group-label-size: var(--tab-min-height)`, `--tab-group-label-padding: 8px`, `border-radius: calc(var(--tab-group-label-size) / 2); border-end-start-radius: calc(var(--tab-group-label-size) / 8);` with `--tab-group-background-color` and `--tab-group-text-color` (`tab.tokens.css` defines `--tab-group-{blue,cyan,gray,green,orange,pink,purple,red,yellow}` + `-hover`, `-invert`, `-text`).
- **Split View (`tab-split-view-wrapper` in `tabs.css` & `.split-view-panel` in `content-area.css`, verified `2026-11-26`)**:
  - In the tab strip, `tab-split-view-wrapper` lays out two tabs side-by-side in horizontal mode (`grid-template-columns: 1fr 1fr` when expanded `>= 211px`, `1fr` when `<= 210px` or `[sidebar-expand-on-hover]`).
  - In `#tabbrowser-tabpanels[splitview]`, `.split-view-panel.split-view-panel-active` has `margin: var(--space-xsmall)`, `.browserContainer` has `border-radius: var(--border-radius-medium); border: var(--border-width) solid var(--chrome-content-separator-color);`, `.deck-selected > .browserContainer` sets `border-color: var(--focus-outline-color)`, `.deck-selected::after` draws `outline: var(--focus-outline); outline-offset: calc(-1 * var(--border-width));`, and `.split-view-splitter` is `4px` wide (`2px` in `[uidensity="compact"]`).
- **AI Window & SmartWindow Buttons (`browser-shared.css`, `smartwindowGroupTabs.css`, `aiwindow-theme-nova.css`, verified `2026-11-26`)**:
  - `#ai-window-toggle`: under `browser.nova.enabled and (not (forced-colors))`, `[cui-areatype="toolbar"]:not([overflowedItem])` uses `--toolbarbutton-padding-inner-touch-narrow` and draws a 26px circular `::before` border (`var(--toolbarbutton-background-color-hover)`) when not hovered/open.
  - `#smartwindow-group-tabs-button`: pairs with `#smartwindow-group-tabs-panel` / `#smartwindow-group-tabs-flyout` (`.swgt-card`, `.swgt-row`, `.swgt-note` with `kit-meditating.svg`).
  - `chrome/browser/content/builtin-themes/aiwindow-nova/aiwindow-theme-nova.css`: sets `--tabpanel-background-color: transparent`, `--chrome-content-separator-color: light-dark(var(--color-violet-desaturated-20), var(--color-violet-desaturated-50))`, and `#navigator-toolbox { background-color: color-mix(in srgb, var(--ai-background-color) 80%, transparent) !important; }`.

## 4. Revamped Nova Sidebar & Vertical Tabs (`2026-11-26`)

- **`sidebar-main` Shadow DOM (`chrome/browser/content/browser/sidebar/sidebar-main.mjs` & `sidebar-main.css`, verified `2026-11-26`)**:
  - Custom element `<sidebar-main id="sidebar-main">` links `sidebar.css` and `sidebar-main.css`.
  - Shadow tree: `<div class="wrapper">` containing `<slot name="tabstrip">`, optional `#sidebar-tools-and-extensions-splitter`, and `<div class="buttons-wrapper">` with `<button-group class="tools-and-extensions actions-list">`, `.bottom-actions.actions-list`, and `<button-group class="tools-and-extensions actions-list overflow-button" part="overflow-button">` housing `<moz-button class="more-tools-button">` (`part="button"`, `part="moz-button-label"` on `moz-button`).
- **Sidebar Chrome Containers (`browser/skin/classic/browser/sidebar.css`, verified `2026-11-26`)**:
  - `#sidebar-box`: `width: 340px` (`280px` in `[uidensity="compact"]`). Under `browser.nova.enabled`, `#sidebar-box` takes `--sidebar-box-start-start-radius` / `--sidebar-box-start-end-radius: var(--border-radius-medium)`, `border: var(--border-width) solid var(--chrome-content-separator-color); border-block-end: none;`, while `#sidebar` resets `border-radius: 0; box-shadow: none; outline: none;`.
  - `#sidebar-container`: under `:root[sidebar-expand-on-hover] #sidebar-container[sidebar-launcher-expanded]`, paints `background-color: light-dark(#e8e8e8, #202020); background-image: var(--toolbox-background-gradient), image(var(--toolbox-background-color));` to guarantee an opaque Mica fallback behind the expanded hover overlay, plus `--sidebar-launcher-border: var(--border-width) solid var(--chrome-content-separator-color)`.
  - `#sidebar-launcher-splitter`: `--splitter-width: 4px`, `border-radius: var(--border-radius-large)`.
- **Vertical Tabs (`#tabbrowser-tabs[orient="vertical"]` in `tabs.css`, `sidebar.css`, verified `2026-11-26`)**:
  - Collapsed vertical strip is held at `50px` (`32px` background + `2 * 9px` `--tab-margin-inline-inner` in normal density; `28px + 2 * 11px` in `[uidensity="compact"]`, with `--tab-collapsed-scrollbar-extra: 2px` when non-overlay scrollbars are active).

## 5. Floating Surfaces & Popups (`2026-11-26`)

- **Urlbar (`urlbar/urlbar.css`, `urlbar/view.css`, `urlbar/view-nova.css`, `urlbar/variables.css`, verified `2026-11-26`)**:
  - Uses HTML Popover + CSS Anchor Positioning: `.urlbar` sets `anchor-scope: --urlbar-anchor`, `.urlbar-input-container` sets `anchor-name: --urlbar-anchor`, and `.urlbarView:popover-open` docks via `position: fixed; position-anchor: --urlbar-anchor; position-area: block-end center;`.
  - `.urlbar[popover-open] > .urlbar-background` overhangs by `--urlbar-background-overhang-open: 8px` (`0px` in `[uidensity="compact"]`) and joins `.urlbarView-background` across the seam via `clip-path: inset(...)` and `--urlbar-background-box-shadow-open: 0 0 14px 0 var(--chrome-box-shadow)`.
  - `view.css` conditionally `@import`s `view-nova.css` under `-moz-pref("browser.nova.enabled")` (`--urlbarview-row-gutter: var(--space-xsmall)`, `background-clip: content-box`).
- **Findbar (`gre/chrome/toolkit/skin/classic/global/findbar.css`, verified `2026-11-26`; layout verified `2026-12-14`)**:
  - `gre/chrome/toolkit/content/global/xul.css:635-638` sets `findbar { overflow-x: hidden; contain: inline-size; }`, and `browser/chrome/browser/skin/classic/browser/tabbrowser/content-area.css:308-310` assigns `.browserContainer > findbar { grid-area: findbar; }` inside `.browserContainer`'s CSS grid (`position: relative`). Floating a findbar out-of-flow with `position: absolute` therefore requires both `contain: none` (otherwise `contain: inline-size` collapses shrink-to-fit width to `min-width: 1px` and clips the textbox/controls) and `grid-area: browserstack` (otherwise the out-of-flow grid area `findbar` collapses to `0px` at the bottom of `.browserContainer`).
  - `xul|findbar`: `--findbar-container-height: 32px`, `--findbar-padding-block: 6px`, `border-top: var(--findbar-border-top-width) solid var(--chrome-content-separator-color); background-color: var(--toolbar-background-color);`.
  - `.findbar-textbox`: pill shape (`border-radius: var(--border-radius-xlarge)` = `24px`), `min-height: 28px`; `.findbar-find-previous` / `.findbar-find-next` use `border-radius: var(--border-radius-circle)`.
- **Menus & Panels (`popup.css`, `menu.css`, `panelUI-shared.css`, `design-system/panel.css`, `tab-hover-preview.css`, `unified-extensions.css`, verified `2026-11-26`)**:
  - `:is(menupopup, panel)::part(content)` styles the inner popup box (`background: var(--panel-background-color); border-radius: var(--panel-border-radius); border: 1px solid var(--panel-border-color); box-shadow: var(--panel-box-shadow); margin: var(--panel-box-shadow-margin); overflow: clip;`).
  - Under `@media (-moz-windows-mica-popups)`, `menupopup` sets `appearance: auto; -moz-default-appearance: menupopup; --panel-border-color: transparent; --panel-box-shadow-margin: 0px; --panel-border-radius: 0px;` (DWM Acrylic supplies native rounding/shadow).
  - `#tab-preview-panel`: under `browser.nova.enabled`, sets `--panel-padding: 0 var(--space-small) var(--space-small); --panel-border-radius: var(--border-radius-large);` (`16px`).
  - `#unified-extensions-panel`: `#unified-extensions-view` width `var(--menu-panel-width-wide)`, items `unified-extensions-item` with `--uei-icon-size: var(--icon-size-xlarge)` (`--icon-size-large` in compact).

## 6. Internal `about:` Pages (`2026-11-26`)

- **`about:newtab` / `about:home` (`chrome/browser/builtin-addons/newtab/data/css/nova/activity-stream.css`, verified `2026-11-26`)**:
  - Gated by `.nova-enabled` on the outer container when `browser.newtabpage.activity-stream.nova.enabled` is true.
  - `moz-urlbar`: `--urlbar-height: 52px`; `.nova-outer-wrapper.search-has-own-row::after` anchors a rounded card (`--border-radius-xlarge`, `var(--newtab-background-card)`) via `anchor-name: --newtab-search-anchor`. `.nova-enabled .search-wrapper` becomes sticky (`position: sticky; inset-block-start: 0`) at `@media (height > 700px)`, with `.nova-outer-wrapper.stuck-search::before` painting `--newtab-overlay-color`.
  - `.top-site-outer .tile`: `64px` (`calc(var(--size-item-large) * 2)`), `border-radius: var(--border-radius-large)`, `background: var(--newtab-background-card); border: var(--card-border); box-shadow: var(--card-box-shadow);`.
  - `.nova-enabled .weather-widget`: `background: var(--newtab-background-card)`, `border: var(--card-border)`, `border-radius: var(--border-radius-large)`, `box-shadow: var(--card-box-shadow)`.
  - Story grids: `.nova-enabled :is(.content, .content-full-width) .ds-card-grid-container` / `.ds-section-wrapper` use `grid-template-columns: repeat(auto-fill, calc(4 * var(--col-width) + 3 * var(--space-medium)))`.
  - Wallpaper hooks: `:root.lightWallpaper` and `:root.darkWallpaper` set `--newtab-background-card: color-mix(in srgb, var(--card-background-color) 80%, transparent)` and `--newtab-wallpaper` / `--newtab-wallpaper-color`.
- **`about:privatebrowsing` (`chrome/browser/skin/classic/browser/privatebrowsing/aboutPrivateBrowsing.css`, verified `2026-11-26`)**:
  - `html.private` styles `content-search-handoff-ui` and `.info-border` / `.info`. Additional redesign rules sit under `@media -moz-pref("browser.privateWindowRedesign.enabled")` (which defaults to `false` in `firefox.js` on `2026-11-26`), while `content-area.css` sets `--tabpanel-background-color: light-dark(var(--color-gray-0), var(--color-gray-90)) !important` under `browser.nova.enabled` to prevent purple flash.
- **`about:preferences` / `about:settings` (`preferences/preferences.css`, `setting-pane.css`, `moz-card.css`, `moz-page-nav.css`, `moz-page-nav.tokens.css`, verified `2026-11-26`)**:
  - Controlled by `browser.settings-redesign.enabled` (`true, locked` in `firefox.js`).
  - Sets `--background-color-canvas: light-dark(var(--color-gray-0), var(--color-gray-90))`, uses `<html:moz-page-nav id="categories">` (pill nav buttons `--page-nav-button-border-radius: var(--border-radius-circle)`, active fill `--button-background-color-primary`), `<setting-pane>`, and `<moz-card>` (`--card-border`, `--card-border-radius`, `--card-background-color`, `--card-box-shadow`).
- **`about:addons` (`gre/chrome/toolkit/content/mozapps/extensions/aboutaddons.css`, verified `2026-11-26`)**:
  - Adds `aboutaddons-themes-mode` / `aboutaddons-themes-picker` and `.addon-card-message` / `.update-postponed-bar` Nova spacing under `@media -moz-pref("browser.nova.enabled")`.
- **`about:firefoxview` (`browser/content/browser/firefoxview/firefoxview.css`, verified `2026-11-26`)**:
  - Uses `@media not -moz-pref("browser.nova.enabled")` to bypass legacy button-hover and `fxview-empty-state` margin overrides so Nova design tokens apply cleanly.

## 7. Discrepancies vs Research Blueprint (`2026-11-26`)

Compared against [Nova Glass Research Blueprint](nova-research-blueprint.md) (`nova-glass@2b43f76`) on `2026-11-26` (`nova-glass@335ae44`):

1. **Urlbar breakout selectors replaced by Popover API + Anchor Positioning**: The blueprint listed `#urlbar[open]` / `[breakout][breakout-extend][open]`; in Firefox `162.0` `urlbar.css`, `[breakout]` and `[breakout-extend]` CSS rules are absent (only a legacy comment remains in `SmartbarInput.mjs`). Open state uses `.urlbar[popover-open]` and `.urlbarView:popover-open` anchored via `--urlbar-anchor`, with `.urlbar-background` and `.urlbarView-background` stitched via `clip-path: inset(...)`.
2. **No `sidebar.revamp.round-content-area` pref and no `--chrome-window-gap` / `--chrome-block-radius` tokens**: Neither `sidebar.revamp.round-content-area` nor `--chrome-window-gap` / `--chrome-block-radius` exists in Firefox `162.0` `omni.ja`. Content-area rounding (`.browserContainer` / `#sidebar-box`) is unconditional under `browser.nova.enabled` using `--border-radius-medium` (`12px`) and `--chrome-content-separator-color` in a flush connected layout.
3. **`@layer tokens-browser-theme-nova` requires `[theme-in-app]` or `:not([lwtheme])`**: Nova palette tokens in `tokens-platform.css`, `tab.tokens.css`, `urlbar.tokens.css`, and `urlbarview.tokens.css` only activate for `:root:is([theme-in-app], :not([lwtheme]))` when `not ((forced-colors) or (-moz-native-theme))`, and selected-tab gradient borders in `tabs.css` require `:root[theme-in-app]`.
4. **Expanded hover sidebar Mica fallback**: `chrome/browser/skin/classic/browser/sidebar.css` explicitly paints `background-color: light-dark(#e8e8e8, #202020)` beneath `var(--toolbox-background-gradient), image(var(--toolbox-background-color))` on `#sidebar-container[sidebar-launcher-expanded]` to compensate for translucent Mica toolbox tokens.
5. **Private Browsing redesign split**: `browser.privateWindowRedesign.enabled` defaults to `false` in `162.0`, even though `browser.nova.enabled` (`true, locked`) already switches `--tabpanel-background-color` in `content-area.css` and `LightweightThemeConsumer.sys.mjs` substitutes `privateThemeData` for in-app themes.
6. **Popup backdrop behavior**: Under `@media (-moz-windows-mica-popups)`, `menupopup` already delegates native border/radius/shadow to DWM (`--panel-border-radius: 0px; --panel-border-color: transparent; --panel-box-shadow-margin: 0px`), whereas XUL `panel[type="arrow"]` sets `appearance: none; background-color: transparent` and draws `--panel-*` on `::part(content)`.
