# Environment Baseline (`2026-11-26`)

Observed host, browser, profile, and tooling state recorded on `2026-11-26` (`nova-glass@2b43f76`).

## Host & Browser Installation (`2026-11-26`)

- **Operating System**: Windows 11.
- **Browser**: Firefox `162.0` installed at `C:\Program Files\Mozilla Firefox\firefox.exe`.
- **Omni Archives**:
  - Browser archive: `C:\Program Files\Mozilla Firefox\browser\omni.ja` (verified readable via `scripts/omni-inspect.mjs` on `2026-11-26`).
  - GRE archive: `C:\Program Files\Mozilla Firefox\omni.ja` (verified readable via `scripts/omni-inspect.mjs` on `2026-11-26`).

## Active Firefox Profile (`2026-11-26`)

- **Profile path**: `<profile>`.
- **Default selection**: Recorded on `2026-11-26` as the default profile under `installs.ini` section `[308046B0AF4A39CB]`.
- **Observed `prefs.js` state (`2026-11-26`)**:
  - `extensions.activeThemeID = "default-theme@mozilla.org"`
  - `toolkit.legacyUserProfileCustomizations.stylesheets = true`
  - `widget.windows.mica = true`
  - `sidebar.visibility = "hide-on-close"`
  - `TabsToolbar` customization includes `smartwindow-group-tabs-button` and `ai-window-toggle`.
- **Observed `chrome/` contents (`2026-11-26`)**:
  - Contains `JS/`, `resources/`, and `utils/` belonging to `fx-autoconfig` and `firefox-second-sidebar` (`#sb2-*`).
- **Observed `user.js` baseline (`2026-11-26`)**:
  - 91-line custom Necko/DNS/cache/WebRender performance configuration plus Section 7 (`STOCK FIREFOX NOVA`), which set:
    - `browser.nova.enabled = true`
    - `browser.newtabpage.activity-stream.nova.enabled = true`
    - `widget.windows.mica = true`
    - `widget.windows.mica.popups = 2`
    - `widget.windows.mica.toplevel-backdrop = 0`
    - `svg.context-properties.content.enabled = true`

## Development Tooling & Git Remote (`2026-11-26`)

- **Node.js**: `v25.6.1` (verified via `node -v` on `2026-11-26`).
- **Git branches (`2026-11-26`)**: `nova-glass` (bootstrapped at `2b43f76`, updated through `1f6c608` prior to Ticket 07), `mica-custom` (`f129f1e`), and `main`.
- **Git remote (`2026-11-26`)**: `origin` points to `https://github.com/Firnschnee/FoxOne.git` (fetch and push; upstream pushes disallowed by project rules).

## Live Deployment Record (`2026-11-26`)

- **Deployment command**: On `2026-11-26` (at `nova-glass@1f6c608`), `node scripts/sync-profile.mjs` deployed the theme non-destructively into `<profile>`.
- **Deployed stylesheets (`2026-11-26`)**: All 7 `chrome/*.css` files (`glass-tokens.css`, `os-backdrop.css`, `overlays-and-popups.css`, `sidebars.css`, `tabs-and-chrome.css`, `userChrome.css`, `userContent.css`) were copied into `<profile>\chrome\`.
- **Preserved `fx-autoconfig` & `second-sidebar` state (`2026-11-26`)**: `chrome/JS/`, `chrome/resources/`, and `chrome/utils/` remained intact and unmodified.
- **`user.js` backup & managed block (`2026-11-26`)**:
  - Backup created at `<profile>\user.js.bak.20261126-215224` (91 lines).
  - Lines `1–91` of `user.js` verified identical (0 diff lines) against the backup above the blank separator line (line `92`) and `// === BEGIN NOVA-GLASS MANAGED BLOCK ===` (line `93`), expanding `user.js` from `91` to `124` lines.
  - Subsequent `node scripts/sync-profile.mjs --dry-run` on `2026-11-26` reported `[dry-run] No changes needed.`
