# GlassFox Coding Standards

Review-time judgement rules for CSS, scripts, and profile integration.

> **Scope note**: Mechanical checks (`backdrop-filter: url()`, balanced braces, pre-162 selectors/tokens, `.tab-background { position: relative }`, popup `-moz-window-shadow: none`, unguarded `rgb()`/`rgba()` `box-shadow`, and token/pref drift) are enforced by `scripts/check.mjs` rather than manual prose checklists.

## 1. Optical Consistency Across Chrome & Content

- Use literal `px` values for optical radii, border hairlines, and sheen offsets across both `userChrome.css` and `userContent.css`; never scale optical geometry with `rem` (Browser Chrome `rem` is `~11–12px` vs. Content `16px`).
- Prefer inset `box-shadow` hairlines over nested rounded `border` rules inside `overflow: hidden` / `overflow: clip` containers (avoids Gecko Bug 2090471 border clipping), and use `border-box border-area` backgrounds rather than `position: relative` + `::after` on `.tab-background` so `.tab-context-line` is never trapped.
- Add every new rounded surface to the list in `chrome/smooth-corners.css`, and take its radius from `--glass-radius-*` so the larger smooth-corner radii reach it. Leave circles off the list.
- Keep specular rims, overhead sheens, and directional bevels consistent with the active preset (`Liquid Glass` default, `user.glass.frosted-preset`, `user.glass.no-blur`, `user.glass.solid-mode`).

## 2. Legibility, Scrim Alpha Bands & Accessibility

- Maintain WCAG contrast for primary chrome labels, URL bar results, and active tab titles over arbitrary desktop wallpapers showing through Mica/Acrylic.
- Keep active surface scrims (focused tab, `.urlbar[popover-open]`, active panels) within the `0.68–0.78` alpha band so glass depth remains visible without washing out foreground text. Dialogs and the link preview use the denser `--glass-scrim-dense` because they sit on dimmed or arbitrary page colors. `--glass-scrim-adapted` may go thinner than the band only over a page area that is almost evenly the theme's own brightness.
- Honor `prefers-reduced-transparency` and `@media (forced-colors: active)` fallbacks cleanly using semantic system colors (`Canvas`, `ButtonFace`, `SelectedItem`, `CanvasText`) rather than hardcoded alpha overrides.

## 3. Windows 11 Mica/Acrylic & Backdrop Root Harmony

- Reserve `backdrop-filter` for single-layer floating overlays (`.urlbar[popover-open]`, findbar, link preview, dialogs, `about:newtab` tiles/search); never stack nested `backdrop-filter` containers or place `opacity < 1` / `transform` / `filter` ancestors that create Backdrop Root ("Empty Blur") isolation.
- Put glass that follows the pointer or moves on its own over a `backdrop-filter` surface in a `.nova-glass-stage`, never in that surface's own background: any repaint next to a blur blurs the whole window again (measured in `163.0` on `2026-12-22`). Do not use a stage in the tab strip, where it gains nothing and can cost tab titles their ClearType antialiasing.
- Preserve native Windows 11 DWM Mica/Acrylic `menupopup` delegation inside `@media (-moz-windows-mica-popups)` while styling non-Mica `menupopup` and `panel` surfaces through their `--panel-*` tokens.
- Treat `firefox-second-sidebar` (`#sb2-*`) surfaces as first-class chrome surfaces aligned with native Mica/Acrylic window rules.

## 4. Shadow DOM & Token-Piercing Discipline

- Override Firefox Nova and Toolkit appearance via verified `--*` design tokens from [wiki/nova-162-ground-truth.md](wiki/nova-162-ground-truth.md) before resorting to deep descendant chains, and never add defensive legacy aliases alongside verified Firefox `162.0` selectors.
- Never use `::part(...)` in `userChrome.css` or `userContent.css` imports: Firefox ignores it in user sheets (verified in `163.0` on `2026-12-21`).
- Add `!important` to any property or token Firefox sets on the same element, because its own styles beat plain user-sheet rules.

## 5. Non-Destructive Profile Sync

- Any deployment to a Firefox profile must preserve existing `fx-autoconfig` directories (`chrome/JS/`, `chrome/resources/`, `chrome/utils/`) and preserve the user's pre-existing `user.js` performance configuration outside a clearly delimited managed section.
