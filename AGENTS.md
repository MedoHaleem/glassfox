# GlassFox Agent Guide

Short navigation index for agents working on GlassFox (called Nova Glass until `2026-12-22`).

## Key Documents & Tools

- [wiki/index.md](wiki/index.md) — Categorized index of dated architectural decisions, environment facts, Firefox `162.0` ground truth, and the Nova Glass blueprint.
- [CODING_STANDARDS.md](CODING_STANDARDS.md) — Review-time judgement standards for CSS, scripts, and profile integration.
- [scripts/omni-inspect.mjs](scripts/omni-inspect.mjs) — Zero-dependency CLI (`list|read|grep <browser|gre> ... [--path <regex>]`) for Firefox `162.0` `omni.ja`.
- [scripts/check.mjs](scripts/check.mjs) — Automated validator for CSS syntax, pre-162 selectors/tokens, `.tab-background` layout, shadow guards, and token/pref drift.
- [scripts/sync-profile.mjs](scripts/sync-profile.mjs) — Non-destructive profile sync script. Uses `--profile`, then `.glassfox-profile`, then the only profile in `installs.ini`.
- [scripts/test-scripts.mjs](scripts/test-scripts.mjs) — Automated `node:test` suite covering `check.mjs` and `sync-profile.mjs` against isolated temporary fixtures.

## Core Rules

1. **Never push to `Firnschnee/FoxOne`**: Run `git remote -v` before pushing. In the original working copy `origin` points to upstream `Firnschnee/FoxOne.git`, and `glassfox` is the public GlassFox repository. Do not push branches, tags, or open issues upstream, and do not push the local `nova-glass`, `mica-custom`, or `main` branches to `glassfox`. They are local history only.
2. **Protect profile `fx-autoconfig` & perf config**: Never overwrite `fx-autoconfig` or Second Sidebar files in `<profile>\chrome\{JS,resources,utils}` or lines outside the managed block in `user.js`.
3. **Wiki historical dating**: Date every claim in `wiki/` (e.g., `2026-11-26`), cite commits/sources (`nova-glass@2b43f76`), and avoid timeless "currently"/"now" phrasing.
4. **Verify against live `omni.ja`**: Before targeting Firefox selectors or Nova CSS custom properties, verify exact names in Firefox `162.0` via `node scripts/omni-inspect.mjs`.
