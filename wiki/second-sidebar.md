# `firefox-second-sidebar` (`#sb2-*`) Architecture (`2026-11-26`)

Read-only inventory of `firefox-second-sidebar` in the active profile `<profile>\chrome\JS\` (`second_sidebar.uc.mjs` and `second_sidebar/`) recorded on `2026-11-26` (`nova-glass@335ae44`). No files in the profile were modified.

## 1. Injection & DOM Hierarchy (`2026-11-26`)

As observed in `second_sidebar.uc.mjs`, `sidebar_injector.mjs`, `sidebar_elements.mjs`, and `xul/web_panels_browser.mjs` on `2026-11-26`:

- **Entry guard**: `second_sidebar.uc.mjs` aborts early if `document.documentElement.classList.contains("sb2-webpanels-window")` (preventing recursive injection inside the embedded web-panel browser document).
- **Primary tree appended to `#browser`**:
  - `#sb2-wrapper` (`div`, flex wrapper with `display: contents`)
    - `#sb2-main` (`toolbar.chrome-block`, `mode="icons"`, `customizable="true"`, `fullscreentoolbar="true"`, `context="sb2-main-menupopup"`)
      - Holds customizable widgets: `#sb2-collapse-button`, `#new-web-panel`, `toolbarspring`, and `.sb2-main-button.sb2-main-web-panel-button` buttons (each hosting `.sb2-sound-icon` and `.sb2-notification-badge` inside `.toolbarbutton-badge-stack`).
    - `#sb2-box-area` (`div`, positioned to match `#tabbrowser-tabbox` rect when floating, or `display: contents` when `#sb2-box` is hidden/pinned)
      - `#sb2-box` (`vbox`, holds the active web panel container)
        - `#sb2-toolbar` (`toolbar`, `mode="icons"`, `fullscreentoolbar="true"`)
          - `#sb2-toolbar-nav-buttons` (`.sb2-toolbar-button.toolbarbutton-1`: back, forward, `#sb2-toolbar-reload` + `#sb2-toolbar-periodic-reload`, home)
          - `#sb2-toolbar-title-wrapper` -> `#sb2-toolbar-title` (`label`)
          - `#sb2-toolbar-sidebar-buttons` (more, pin, close)
        - `.sb2-web-panels-browser` (`browser#sb2-web-panels-browser_<uuid>`, loads `chrome://browser/content/browser.xhtml` and tags its inner `:root` with `.sb2-webpanels-window`, injecting `.web-panel` tabs inside)
        - `#sb2-geometry-hint` (`label`)
        - `.sb2-resizer` (`div`, 8 edge/corner handles with `[type="top"|"left"|"right"|"bottom"|"topleft"|"topright"|"bottomleft"|"bottomright"]`)
      - `#sb2-splitter` (`splitter.sidebar-splitter`)
      - `#sb2-after-splitter` (`box`, hidden under `browser.nova.enabled`)
- **Popups & overlays**:
  - Appended to `#mainPopupSet`: `#sb2-web-panel-tooltip.sb2-tooltip`, `web_panel_menupopup`, `web_panel_popup_new` (`#sb2-web-panel-new`), `web_panel_popup_edit` (`#sb2-web-panel-edit`), `web_panel_popup_delete` (`#sb2-web-panel-delete`), `sidebar_main_menupopup`, and `#sb2-main-popup-settings.sb2-popup`.
  - `#sb2-main-popup-settings-backdrop` and `#sb2-web-panel-edit-backdrop` append directly to `:root` (`position: fixed; inset: 0; z-index: 2147483646`).
  - `SidebarDecorator.decorate()` injects a single `<style>` element in `<head>` concatenating 12 CSS modules (`css/common.mjs`, `sidebar_wrapper.mjs`, `sidebar_main.mjs`, `sidebar_box.mjs`, `sidebar_resizer.mjs`, `sidebar_splitter.mjs`, `web_panels_browser.mjs`, `web_panel.mjs`, `popups.mjs`, `context_item.mjs`, `containers.mjs`, `customization.mjs`).

## 2. State Attributes & Flex Ordering (`2026-11-26`)

Observed across `css/sidebar_wrapper.mjs`, `css/sidebar_main.mjs`, `css/sidebar_box.mjs`, `sidebar_decorator.mjs`, and `controllers/sidebar*.mjs` on `2026-11-26`:

- **`:root[sb2-nova-card-layout]`**: Toggled in `SidebarDecorator.#setNovaLayoutMode()` when `getComputedStyle(root).getPropertyValue("--chrome-block-radius").trim() !== ""`. Under Firefox `162.0` (`2026-11-26`), `--chrome-block-radius` is not defined, so `[sb2-nova-card-layout]` is **false/absent** (connected-layout branch active).
- **`#sb2-wrapper[position="left"|"right"]`**: Controls flex `order` of `#sb2-main` (`-23`/`23`), `#sb2-box` (`-22`/`22`), `#sb2-splitter` (`-21`/`21`), and `#sb2-after-splitter` (`-20`/`20`).
- **`#sb2-main`**:
  - `[overlay="true"]`: Set when `autoHideSidebar && autoHideSidebarBehavior === "overlay"`. Positions `#sb2-main` `position: absolute; z-index: 9999;`.
  - `[sb2-collapsed]`: Set when the rail is collapsed via negative `margin-left`/`margin-right`; sets `visibility: hidden` under `browser.nova.enabled` to suppress border/shadow bleed.
  - `[shouldAnimate]` / `[fullscreenShouldAnimate]` / `[nowindowdrag]`.
- **`#sb2-box`**:
  - `[pinned="true"|"false"]`: Pinned (`position: relative; height: 100%`) vs floating (`position: absolute; z-index: 20;` with inline `top`/`left`/`right`/`bottom`/`width`/`height`/`margin` and visible `.sb2-resizer` handles).
  - `[hidden="true"]`: Toggles `#sb2-box-area` `display: contents` via `#browser:has(#sb2-box[hidden="true"])`.
- **`#sb2-toolbar`**: `[shouldAnimate="true"]`; collapsed via negative inline `margin-top`.
- **`.sb2-main-web-panel-button[open]` / `[temporary="true"]` / `[loading]` / `[unloaded="true"]`**: Reflect panel active/temporary/loading/unloaded state on rail buttons.
- **`.sb2-container`**: Applied to elements carrying `--sb2-container-color-part` / `--sb2-container-borders-part` (`utils/containers.mjs`, `css/containers.mjs`).

## 3. Custom Properties & Built-in Nova Styling Hooks (`2026-11-26`)

Observed in `css/common.mjs`, `css/sidebar_main.mjs`, `css/sidebar_box.mjs`, `css/web_panel.mjs`, and `css/web_panels_browser.mjs` on `2026-11-26`:

- **Internal `#sb2-*` custom properties**:
  - `--sb2-main-padding` (defaults to `var(--space-small)`), `--sb2-main-web-panel-buttons-position` (`start`).
  - `--sb2-nova-window-gap` (`var(--chrome-window-gap, 0px)`), `--sb2-nova-radius` (`var(--chrome-block-radius, var(--border-radius-medium))`), `--sb2-nova-card-radius` (`var(--chrome-block-radius, 0px)`), `--sb2-nova-connected-radius`, `--sb2-nova-card-border-width`, `--sb2-nova-border-color` (`var(--chrome-content-separator-color, var(--sidebar-border-color))`), `--sb2-nova-sidebar-surface-color`.
  - `--sb2-box-top-left-radius`, `--sb2-box-top-right-radius`, `--sb2-box-bottom-right-radius`, `--sb2-box-bottom-left-radius` (all `var(--border-radius-medium)` by default; Nova sets top corners to `var(--sb2-nova-radius)` and bottom corners to `var(--sb2-nova-connected-radius)` when `[pinned="true"]`).
- **Surface & glass interaction notes under Firefox `162.0` + Windows 11 Mica (`2026-11-26`)**:
  - `#sb2-main:not([overlay="true"])` has no `background-color` rule in connected mode (inheriting `body`'s Mica/toolbox canvas), whereas `#sb2-main[overlay="true"]` paints `background-color: light-dark(#e8e8e8, #202020); background-image: var(--toolbox-background-gradient, image(transparent)), image(var(--toolbox-background-color, var(--toolbox-bgcolor)));`.
  - `#sb2-main .sb2-main-web-panel-button[open] > .toolbarbutton-badge-stack` matches Firefox's selected tab using `var(--tab-border-color-accent) border-box border-area, var(--tab-background-color-selected, var(--toolbarbutton-background-color-active)) padding-box`.
  - `#sb2-box` reads `background-color: var(--sidebar-background-color); color: var(--sidebar-text-color); border: 0.5px solid var(--sidebar-border-color);` (under Nova `[pinned="true"]`: `border: var(--border-width, 1px) solid var(--sb2-nova-border-color); box-shadow: none;`), and `#sb2-box #sb2-toolbar` forces `background-color: var(--sidebar-background-color)`.
  - `.sb2-web-panels-browser` and `.web-panel` clip bottom corners with `clip-path: inset(-1px 0 round 0 0 var(--sb2-box-bottom-right-radius, ...) var(--sb2-box-bottom-left-radius, ...))` and default to `background-color: var(--toolbar-background-color, var(--toolbar-bgcolor))`, while `WebPanelsBrowser.initWindow()` strips `.browserContainer` borders/radii/shadows inside `.sb2-webpanels-window`.
  - `css/common.mjs` teaches `#tabbrowser-tabpanels > :not(.split-view-panel) .browserContainer` to round its top-left or top-right corner and add a `1px` separator border whenever `#sb2-wrapper[position="left"|"right"]` has an uncollapsed non-overlay `#sb2-main` or visible pinned `#sb2-box` (`:not([sb2-nova-card-layout])`).
  - **Dark `[lwtheme]` `color-scheme` & top-badge clipping traps (verified `2026-11-26`)**: `gre/chrome/toolkit/skin/classic/global/global-shared.css:91-101` sets `:root[lwtheme] toolbar { color-scheme: light; }` unless `toolbar[brighttext]` is present. Under Adaptive Tab Bar Colour (`ATBC@EasonWong`) or dark `[lwtheme][lwtheme-brighttext]`, injected `<toolbar id="sb2-main">` and `<toolbar id="sb2-toolbar">` lack `[brighttext]` and evaluate `light-dark(...)` to light colors unless `color-scheme: dark` is restored via `:root[lwtheme][lwtheme-brighttext] :is(#sb2-main, #sb2-box, #sb2-toolbar)`. Separately, `css/sidebar_main.mjs:9-10` sets `#sb2-main { padding: 0 var(--sb2-main-padding) ...; overflow-y: scroll; }`, clipping `.sb2-notification-badge` (`top: calc(-1 * padding - 2px)`) on the topmost icon unless `#sb2-main` has top padding and badge offsets are pulled inward.
