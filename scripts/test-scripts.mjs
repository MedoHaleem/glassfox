import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { syncPolicies, validatePoliciesObject } from "./sync-policies.mjs";
import { resolveDefaultProfile } from "./sync-profile.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SYNC_SCRIPT = path.join(REPO_ROOT, "scripts", "sync-profile.mjs");
const SYNC_POLICIES_SCRIPT = path.join(REPO_ROOT, "scripts", "sync-policies.mjs");
const CHECK_SCRIPT = path.join(REPO_ROOT, "scripts", "check.mjs");

function runNode(scriptPath, args) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    encoding: "utf8",
  });
}

function make91LineUserJs() {
  const lines = [];
  for (let i = 1; i <= 91; i++) {
    lines.push(`user_pref("custom.perf.setting_${String(i).padStart(2, "0")}", ${i});`);
  }
  return lines.join("\n") + "\n";
}

function createFakeProfile(baseDir) {
  const profileDir = path.join(baseDir, "profile");
  const jsDir = path.join(profileDir, "chrome", "JS");
  const resDir = path.join(profileDir, "chrome", "resources");
  const utilsDir = path.join(profileDir, "chrome", "utils");

  fs.mkdirSync(jsDir, { recursive: true });
  fs.mkdirSync(resDir, { recursive: true });
  fs.mkdirSync(utilsDir, { recursive: true });

  const jsBytes = Buffer.from("// second_sidebar uc.mjs\nexport const x = 1;\n");
  const resBytes = Buffer.from("marker resource content\n");
  const utilsBytes = Buffer.from("var EXPORTED_SYMBOLS = ['boot'];\n");
  const extraCss = Buffer.from("/* user custom unrelated css */\n");
  const originalUserJs = make91LineUserJs();

  fs.writeFileSync(path.join(jsDir, "second_sidebar.uc.mjs"), jsBytes);
  fs.writeFileSync(path.join(resDir, "marker.txt"), resBytes);
  fs.writeFileSync(path.join(utilsDir, "boot.jsm"), utilsBytes);
  fs.writeFileSync(path.join(profileDir, "chrome", "unrelated-user.css"), extraCss);
  fs.writeFileSync(path.join(profileDir, "user.js"), originalUserJs, "utf8");

  return {
    profileDir,
    jsBytes,
    resBytes,
    utilsBytes,
    extraCss,
    originalUserJs,
  };
}

function createFakeRepo(baseDir) {
  const repoDir = path.join(baseDir, "repo");
  const chromeDir = path.join(repoDir, "chrome");
  fs.mkdirSync(chromeDir, { recursive: true });

  fs.writeFileSync(
    path.join(repoDir, "user-glass.js"),
    [
      'user_pref("widget.windows.mica", true);',
      'user_pref("user.glass.frosted-preset", false);',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(chromeDir, "glass-tokens.css"),
    ":root { --glass-bg: rgba(255, 255, 255, 0.72); }\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(chromeDir, "userChrome.css"),
    '@import url("glass-tokens.css");\n#nav-bar { background: var(--glass-bg); }\n',
    "utf8",
  );

  return repoDir;
}

describe("sync-profile.mjs", () => {
  let tmpRoot;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "glassfox-sync-test-"));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("finds the profile from installs.ini, refuses to guess, and prefers .glassfox-profile", () => {
    const repoDir = createFakeRepo(tmpRoot);
    const appDataDir = path.join(tmpRoot, "appdata");
    const firefoxDir = path.join(appDataDir, "Mozilla", "Firefox");
    const one = path.join(firefoxDir, "Profiles", "aaaa.default-release");
    const two = path.join(firefoxDir, "Profiles", "bbbb.default-beta");
    fs.mkdirSync(one, { recursive: true });
    fs.mkdirSync(two, { recursive: true });
    const writeInstalls = (...names) =>
      fs.writeFileSync(
        path.join(firefoxDir, "installs.ini"),
        names.map((n, i) => `[${i}]\r\nDefault=Profiles/${n}\r\nLocked=1\r\n`).join("\r\n"),
      );

    assert.throws(
      () => resolveDefaultProfile({ repoDir, appDataDir }),
      /No Firefox profile found/,
    );

    // The same profile twice and a deleted one still leave a single choice
    writeInstalls("aaaa.default-release", "aaaa.default-release", "gone.default");
    assert.equal(resolveDefaultProfile({ repoDir, appDataDir }), one);

    writeInstalls("aaaa.default-release", "bbbb.default-beta");
    assert.throws(
      () => resolveDefaultProfile({ repoDir, appDataDir }),
      /more than one Firefox profile[\s\S]*aaaa\.default-release[\s\S]*bbbb\.default-beta/,
    );

    fs.writeFileSync(path.join(repoDir, ".glassfox-profile"), `${two}\r\n`);
    assert.equal(resolveDefaultProfile({ repoDir, appDataDir }), two);
  });

  it("--dry-run leaves profile completely untouched", () => {
    const profile = createFakeProfile(tmpRoot);
    const repoDir = createFakeRepo(tmpRoot);

    const res = runNode(SYNC_SCRIPT, [
      "--profile",
      profile.profileDir,
      "--repo",
      repoDir,
      "--dry-run",
    ]);

    assert.equal(res.status, 0, res.stderr);
    assert.equal(
      fs.existsSync(path.join(profile.profileDir, "chrome", "glass-tokens.css")),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(profile.profileDir, "chrome", "userChrome.css")),
      false,
    );
    assert.equal(
      fs.readFileSync(path.join(profile.profileDir, "user.js"), "utf8"),
      profile.originalUserJs,
    );
    const backups = fs
      .readdirSync(profile.profileDir)
      .filter((f) => f.startsWith("user.js.bak."));
    assert.equal(backups.length, 0);
  });

  it("syncs CSS, preserves fx-autoconfig, backs up user.js, is idempotent, and uninstalls cleanly", () => {
    const profile = createFakeProfile(tmpRoot);
    const repoDir = createFakeRepo(tmpRoot);

    // First sync
    const first = runNode(SYNC_SCRIPT, [
      "--profile",
      profile.profileDir,
      "--repo",
      repoDir,
    ]);
    assert.equal(first.status, 0, first.stderr);

    // Copied CSS
    assert.equal(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "glass-tokens.css"), "utf8"),
      fs.readFileSync(path.join(repoDir, "chrome", "glass-tokens.css"), "utf8"),
    );
    assert.equal(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "userChrome.css"), "utf8"),
      fs.readFileSync(path.join(repoDir, "chrome", "userChrome.css"), "utf8"),
    );

    // Preserved fx-autoconfig & unrelated files byte-for-byte
    assert.deepEqual(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "JS", "second_sidebar.uc.mjs")),
      profile.jsBytes,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "resources", "marker.txt")),
      profile.resBytes,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "utils", "boot.jsm")),
      profile.utilsBytes,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "unrelated-user.css")),
      profile.extraCss,
    );

    // Timestamped backup created matching original 91 lines
    const backupsAfterFirst = fs
      .readdirSync(profile.profileDir)
      .filter((f) => /^user\.js\.bak\.\d{8}-\d{6}/.test(f));
    assert.equal(backupsAfterFirst.length, 1);
    assert.equal(
      fs.readFileSync(path.join(profile.profileDir, backupsAfterFirst[0]), "utf8"),
      profile.originalUserJs,
    );

    // Managed block appended after original 91 lines without altering prior lines
    const syncedUserJs = fs.readFileSync(path.join(profile.profileDir, "user.js"), "utf8");
    assert.equal(syncedUserJs.startsWith(profile.originalUserJs), true);
    assert.match(syncedUserJs, /\/\/ === BEGIN NOVA-GLASS MANAGED BLOCK ===/);
    assert.match(syncedUserJs, /\/\/ === END NOVA-GLASS MANAGED BLOCK ===/);

    // Second sync: idempotent (no duplicate block, no extra backup)
    const second = runNode(SYNC_SCRIPT, [
      "--profile",
      profile.profileDir,
      "--repo",
      repoDir,
    ]);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(
      fs.readFileSync(path.join(profile.profileDir, "user.js"), "utf8"),
      syncedUserJs,
    );
    const backupsAfterSecond = fs
      .readdirSync(profile.profileDir)
      .filter((f) => /^user\.js\.bak\.\d{8}-\d{6}/.test(f));
    assert.equal(backupsAfterSecond.length, 1);

    // Uninstall: removes only repo CSS & strips only managed block, restoring original 91 lines
    const uninstall = runNode(SYNC_SCRIPT, [
      "--profile",
      profile.profileDir,
      "--repo",
      repoDir,
      "--uninstall",
    ]);
    assert.equal(uninstall.status, 0, uninstall.stderr);

    assert.equal(
      fs.existsSync(path.join(profile.profileDir, "chrome", "glass-tokens.css")),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(profile.profileDir, "chrome", "userChrome.css")),
      false,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "unrelated-user.css")),
      profile.extraCss,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "JS", "second_sidebar.uc.mjs")),
      profile.jsBytes,
    );
    assert.equal(
      fs.readFileSync(path.join(profile.profileDir, "user.js"), "utf8"),
      profile.originalUserJs,
    );
  });

  it("updates managed block in place when user-glass.js changes", () => {
    const profile = createFakeProfile(tmpRoot);
    const repoDir = createFakeRepo(tmpRoot);

    assert.equal(
      runNode(SYNC_SCRIPT, ["--profile", profile.profileDir, "--repo", repoDir]).status,
      0,
    );

    fs.writeFileSync(
      path.join(repoDir, "user-glass.js"),
      'user_pref("widget.windows.mica", true);\nuser_pref("user.glass.frosted-preset", true);\n',
      "utf8",
    );

    const updated = runNode(SYNC_SCRIPT, [
      "--profile",
      profile.profileDir,
      "--repo",
      repoDir,
    ]);
    assert.equal(updated.status, 0, updated.stderr);

    const userJs = fs.readFileSync(path.join(profile.profileDir, "user.js"), "utf8");
    assert.equal(userJs.startsWith(profile.originalUserJs), true);
    assert.match(userJs, /user_pref\("user\.glass\.frosted-preset", true\);/);
    assert.equal(
      (userJs.match(/BEGIN NOVA-GLASS MANAGED BLOCK/g) ?? []).length,
      1,
    );
  });

  it("syncs repo chrome/JS/*.uc.mjs non-destructively, respects --no-js, and uninstalls only repo JS", () => {
    const profile = createFakeProfile(tmpRoot);
    const repoDir = createFakeRepo(tmpRoot);
    const repoJsDir = path.join(repoDir, "chrome", "JS");
    fs.mkdirSync(repoJsDir, { recursive: true });
    const repoJsContent =
      "// ==UserScript==\n// @name Test\n// ==/UserScript==\nconst a = 1;\n";
    fs.writeFileSync(path.join(repoJsDir, "nova_test.uc.mjs"), repoJsContent, "utf8");

    // --no-js skips copying chrome/JS
    const noJsRes = runNode(SYNC_SCRIPT, [
      "--profile",
      profile.profileDir,
      "--repo",
      repoDir,
      "--no-js",
    ]);
    assert.equal(noJsRes.status, 0, noJsRes.stderr);
    assert.equal(
      fs.existsSync(path.join(profile.profileDir, "chrome", "JS", "nova_test.uc.mjs")),
      false,
    );

    // Default sync copies chrome/JS/nova_test.uc.mjs without touching existing files
    const syncRes = runNode(SYNC_SCRIPT, [
      "--profile",
      profile.profileDir,
      "--repo",
      repoDir,
    ]);
    assert.equal(syncRes.status, 0, syncRes.stderr);
    assert.equal(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "JS", "nova_test.uc.mjs"), "utf8"),
      repoJsContent,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "JS", "second_sidebar.uc.mjs")),
      profile.jsBytes,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "resources", "marker.txt")),
      profile.resBytes,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "utils", "boot.jsm")),
      profile.utilsBytes,
    );

    // Second sync is idempotent
    const secondRes = runNode(SYNC_SCRIPT, [
      "--profile",
      profile.profileDir,
      "--repo",
      repoDir,
    ]);
    assert.equal(secondRes.status, 0, secondRes.stderr);
    assert.match(secondRes.stdout, /No changes needed\./);

    // Uninstall with --no-js leaves nova_test.uc.mjs in place
    const uninstallNoJs = runNode(SYNC_SCRIPT, [
      "--profile",
      profile.profileDir,
      "--repo",
      repoDir,
      "--no-js",
      "--uninstall",
    ]);
    assert.equal(uninstallNoJs.status, 0, uninstallNoJs.stderr);
    assert.equal(
      fs.existsSync(path.join(profile.profileDir, "chrome", "JS", "nova_test.uc.mjs")),
      true,
    );

    // Full uninstall removes only repo JS, keeping second_sidebar.uc.mjs, resources, utils
    const uninstallAll = runNode(SYNC_SCRIPT, [
      "--profile",
      profile.profileDir,
      "--repo",
      repoDir,
      "--uninstall",
    ]);
    assert.equal(uninstallAll.status, 0, uninstallAll.stderr);
    assert.equal(
      fs.existsSync(path.join(profile.profileDir, "chrome", "JS", "nova_test.uc.mjs")),
      false,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "JS", "second_sidebar.uc.mjs")),
      profile.jsBytes,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "resources", "marker.txt")),
      profile.resBytes,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(profile.profileDir, "chrome", "utils", "boot.jsm")),
      profile.utilsBytes,
    );
  });
});

function createValidCheckFixture(baseDir) {
  const repoDir = path.join(baseDir, "valid-repo");
  const chromeDir = path.join(repoDir, "chrome");
  fs.mkdirSync(chromeDir, { recursive: true });

  fs.writeFileSync(
    path.join(repoDir, "user-glass.js"),
    [
      'user_pref("user.glass.frosted-preset", false);',
      "// user_pref(\"user.glass.commented-out\", false);",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(chromeDir, "glass-tokens.css"),
    [
      ":root {",
      "  --glass-radius-pill: 9999px;",
      "  --glass-bg: rgba(255, 255, 255, 0.72);",
      "  --glass-shadow-floating: 0 12px 32px rgba(0, 0, 0, 0.3);",
      "}",
      "@media -moz-pref(\"user.glass.frosted-preset\") {",
      "  :root { --glass-bg: rgba(255, 255, 255, 0.85); }",
      "}",
      "@media (prefers-reduced-transparency: reduce) {",
      "  :root { --glass-bg: Canvas; }",
      "}",
      "@media (prefers-contrast: more) {",
      "  :root { --glass-bg: Canvas; }",
      "}",
      "@media (forced-colors: active) {",
      "  :root {",
      "    --glass-bg: Canvas;",
      "    --glass-shadow-floating: inset 0 0 0 1px CanvasText;",
      "  }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(chromeDir, "userChrome.css"),
    [
      '@import url("glass-tokens.css");',
      ".tabbrowser-tab {",
      "  border-radius: var(--glass-radius-pill);",
      "  background: var(--glass-bg);",
      "  backdrop-filter: none;",
      "}",
      "#sb2-panel {",
      "  box-shadow: var(--glass-shadow-floating);",
      "}",
      "menupopup {",
      "  -moz-window-shadow: none !important;",
      "  box-shadow: var(--glass-shadow-floating);",
      "}",
      "@media (-moz-windows-mica-popups) {",
      "  menupopup { box-shadow: none; }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  return repoDir;
}

describe("check.mjs", () => {
  let tmpRoot;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "glassfox-check-test-"));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("passes on a minimal valid fixture", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res.status, 0, res.stdout + res.stderr);
  });

  it("passes with --allow-empty-chrome when chrome/ has no CSS files", () => {
    const repoDir = path.join(tmpRoot, "empty-chrome");
    fs.mkdirSync(repoDir, { recursive: true });
    fs.writeFileSync(
      path.join(repoDir, "user-glass.js"),
      'user_pref("user.glass.frosted-preset", false);\n',
      "utf8",
    );

    const failWithoutFlag = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(failWithoutFlag.status, 1);

    const passWithFlag = runNode(CHECK_SCRIPT, [
      "--dir",
      repoDir,
      "--allow-empty-chrome",
    ]);
    assert.equal(passWithFlag.status, 0, passWithFlag.stdout + passWithFlag.stderr);
  });

  it("fails on unbalanced braces or unclosed comments", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(path.join(repoDir, "chrome", "userChrome.css"), "\n.broken { color: red;\n");
    const braceRes = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(braceRes.status, 1);
    assert.match(braceRes.stdout + braceRes.stderr, /FAIL:/);

    const repoDir2 = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(path.join(repoDir2, "chrome", "userChrome.css"), "\n/* unclosed\n");
    const commentRes = runNode(CHECK_SCRIPT, ["--dir", repoDir2]);
    assert.equal(commentRes.status, 1);
    assert.match(commentRes.stdout + commentRes.stderr, /FAIL:/);
  });

  it("fails on broken @import target", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir, "chrome", "userChrome.css"),
      '@import url("does-not-exist.css");\n',
    );
    const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res.status, 1);
    assert.match(res.stdout + res.stderr, /FAIL:/);
  });

  it("fails on backdrop-filter: url(#x)", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir, "chrome", "userChrome.css"),
      "#urlbar[open] { backdrop-filter: url(#x); }\n",
    );
    const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res.status, 1);
    assert.match(res.stdout + res.stderr, /FAIL:/);
  });

  it("fails on obsolete pre-162 selectors and tokens ([breakout], [tabsintitlebar], etc.)", () => {
    for (const snippet of [
      "#urlbar[breakout] { top: 0; }",
      ":root[tabsintitlebar] #nav-bar { opacity: 1; }",
      ":root { --newtab-pinnedsites-position-top: 10px; }",
      ".sidebar { appearance: -moz-mac-source-list; }",
      ":root { --chrome-block-radius: 8px; }",
      ":root { --chrome-window-gap: 4px; }",
      "#urlbar > #urlbar-background { background: Canvas; }",
      ":root { --arrowpanel-border-radius: 12px; }",
      "panel { --panel-background: Canvas; }",
      "panel { --panel-shadow: none; }",
    ]) {
      const caseDir = fs.mkdtempSync(path.join(tmpRoot, "obsolete-"));
      const repoDir = createValidCheckFixture(caseDir);
      fs.appendFileSync(path.join(repoDir, "chrome", "userChrome.css"), `\n${snippet}\n`);
      const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
      assert.equal(res.status, 1, `Expected failure for: ${snippet}`);
      assert.match(res.stdout + res.stderr, /FAIL:.*obsolete pre-162/);
    }
  });

  it("allows valid Firefox 162 tokens (--panel-background-color, --panel-box-shadow, --theme-arrowpanel-border-radius)", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir, "chrome", "userChrome.css"),
      [
        "panel {",
        "  -moz-window-shadow: none !important;",
        "  --panel-background-color: var(--glass-bg);",
        "  --panel-box-shadow: var(--glass-shadow-floating);",
        "  --theme-arrowpanel-border-radius: 4px;",
        "}",
        "",
      ].join("\n"),
    );
    const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res.status, 0, res.stdout + res.stderr);
  });

  it("fails on position: relative inside .tab-background blocks while allowing ::after and child rules", () => {
    for (const snippet of [
      ".tabbrowser-tab .tab-background { position: relative !important; }",
      ".tab-background { &:hover { position: relative; } }",
    ]) {
      const caseDir = fs.mkdtempSync(path.join(tmpRoot, "tab-pos-"));
      const repoDir = createValidCheckFixture(caseDir);
      fs.appendFileSync(path.join(repoDir, "chrome", "userChrome.css"), `\n${snippet}\n`);
      const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
      assert.equal(res.status, 1, `Expected failure for: ${snippet}`);
      assert.match(res.stdout + res.stderr, /FAIL:.*position: relative inside \.tab-background/);
    }

    const validDir = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(validDir, "chrome", "userChrome.css"),
      [
        ".tab-background::after { position: relative; }",
        ".tab-background > .tab-context-line { position: relative; }",
        "",
      ].join("\n"),
    );
    const validRes = runNode(CHECK_SCRIPT, ["--dir", validDir]);
    assert.equal(validRes.status, 0, validRes.stdout + validRes.stderr);
  });

  it("fails on hardcoded rgb()/rgba() box-shadow outside @media not (forced-colors: active)", () => {
    for (const snippet of [
      ".split-view-panel > .browserContainer { box-shadow: 0 2px 10px -2px light-dark(rgb(15 20 35 / 0.14), rgb(0 0 0 / 0.42)); }",
      "panel { -moz-window-shadow: none; --panel-box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3); }",
    ]) {
      const caseDir = fs.mkdtempSync(path.join(tmpRoot, "hardcoded-shadow-"));
      const repoDir = createValidCheckFixture(caseDir);
      fs.appendFileSync(path.join(repoDir, "chrome", "userChrome.css"), `\n${snippet}\n`);
      const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
      assert.equal(res.status, 1, `Expected failure for: ${snippet}`);
      assert.match(res.stdout + res.stderr, /FAIL:.*hardcoded rgb\(\)\/rgba\(\)/);
    }

    const validDir = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(validDir, "chrome", "userChrome.css"),
      "@media not (forced-colors: active) { .split-view-panel > .browserContainer { box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25); } }\n",
    );
    const validRes = runNode(CHECK_SCRIPT, ["--dir", validDir]);
    assert.equal(validRes.status, 0, validRes.stdout + validRes.stderr);
  });

  it("fails on backdrop-filter other than none inside .tabbrowser-tab or bookmark-item", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir, "chrome", "userChrome.css"),
      ".tabbrowser-tab[selected] { backdrop-filter: blur(8px); }\n",
    );
    const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res.status, 1);
    assert.match(res.stdout + res.stderr, /FAIL:.*\.tabbrowser-tab or bookmark-item/);

    const repoDir2 = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir2, "chrome", "userChrome.css"),
      "toolbarbutton.bookmark-item { backdrop-filter: blur(4px); }\n",
    );
    const res2 = runNode(CHECK_SCRIPT, ["--dir", repoDir2]);
    assert.equal(res2.status, 1);
    assert.match(res2.stdout + res2.stderr, /FAIL:.*\.tabbrowser-tab or bookmark-item/);
  });

  it("fails on backdrop-filter inside transition or @keyframes", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir, "chrome", "userChrome.css"),
      "#findbar { transition: backdrop-filter 150ms ease; }\n",
    );
    const res1 = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res1.status, 1);
    assert.match(res1.stdout + res1.stderr, /FAIL:.*backdrop-filter inside transition/);

    const repoDir2 = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir2, "chrome", "userChrome.css"),
      "@keyframes glassFade { from { backdrop-filter: blur(0px); } to { backdrop-filter: blur(8px); } }\n",
    );
    const res2 = runNode(CHECK_SCRIPT, ["--dir", repoDir2]);
    assert.equal(res2.status, 1);
    assert.match(res2.stdout + res2.stderr, /FAIL:.*backdrop-filter inside @keyframes/);
  });

  it("fails on rem units inside --glass-radius-*, --glass-bevel-*, or --glass-hairline-*", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    fs.writeFileSync(
      path.join(repoDir, "chrome", "glass-tokens.css"),
      fs
        .readFileSync(path.join(repoDir, "chrome", "glass-tokens.css"), "utf8")
        .replace("--glass-radius-pill: 9999px;", "--glass-radius-pill: 1.5rem;"),
      "utf8",
    );
    const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res.status, 1);
    assert.match(res.stdout + res.stderr, /FAIL:.*disallowed rem unit/);
  });

  it("fails when forced-colors: active (or other required a11y media queries) is missing", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    fs.writeFileSync(
      path.join(repoDir, "chrome", "glass-tokens.css"),
      fs
        .readFileSync(path.join(repoDir, "chrome", "glass-tokens.css"), "utf8")
        .replace("@media (forced-colors: active)", "@media (min-width: 1px)"),
      "utf8",
    );
    const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res.status, 1);
    assert.match(res.stdout + res.stderr, /FAIL:.*forced-colors: active/);
  });

  it("fails on dead --glass-* token (unless --allow-unused-tokens) and undefined var(--glass-*)", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir, "chrome", "glass-tokens.css"),
      ":root { --glass-unused-token: 12px; }\n",
    );
    const unusedRes = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(unusedRes.status, 1);
    assert.match(unusedRes.stdout + unusedRes.stderr, /FAIL:.*unused token --glass-unused-token/);
    assert.equal(
      runNode(CHECK_SCRIPT, ["--dir", repoDir, "--allow-unused-tokens"]).status,
      0,
    );

    const repoDir2 = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir2, "chrome", "userChrome.css"),
      "#nav-bar { color: var(--glass-does-not-exist); }\n",
    );
    const undefRes = runNode(CHECK_SCRIPT, ["--dir", repoDir2]);
    assert.equal(undefRes.status, 1);
    assert.match(undefRes.stdout + undefRes.stderr, /FAIL:.*undefined token var\(--glass-does-not-exist\)/);
  });

  it("fails on menupopup/panel custom shadow without -moz-window-shadow: none", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    fs.writeFileSync(
      path.join(repoDir, "chrome", "popups.css"),
      "menupopup { box-shadow: var(--glass-shadow-floating); }\n",
      "utf8",
    );
    const res1 = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res1.status, 1);
    assert.match(res1.stdout + res1.stderr, /FAIL:.*-moz-window-shadow: none/);

    const repoDir2 = createValidCheckFixture(tmpRoot);
    fs.writeFileSync(
      path.join(repoDir2, "chrome", "popups.css"),
      'panel[type="arrow"] { --panel-box-shadow: var(--glass-shadow-floating); }\n',
      "utf8",
    );
    const res2 = runNode(CHECK_SCRIPT, ["--dir", repoDir2]);
    assert.equal(res2.status, 1);
    assert.match(res2.stdout + res2.stderr, /FAIL:.*-moz-window-shadow: none/);
  });

  it("fails on user.glass.* pref drift between CSS and user-glass.js", () => {
    // CSS references undeclared pref
    const repoDir = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir, "chrome", "userChrome.css"),
      '@media -moz-pref("user.glass.undeclared") { #nav-bar { opacity: 0.9; } }\n',
    );
    const res1 = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res1.status, 1);
    assert.match(res1.stdout + res1.stderr, /FAIL:.*user\.glass\.undeclared/);

    // user-glass.js declares pref unused in CSS
    const repoDir2 = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir2, "user-glass.js"),
      'user_pref("user.glass.extra-unused", false);\n',
    );
    const res2 = runNode(CHECK_SCRIPT, ["--dir", repoDir2]);
    assert.equal(res2.status, 1);
    assert.match(res2.stdout + res2.stderr, /FAIL:.*user\.glass\.extra-unused/);
  });

  it("enforces findbar floating layout guards (position, contain, grid-area)", () => {
    const repoDir1 = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir1, "chrome", "userChrome.css"),
      ".browserContainer > findbar { position: fixed !important; }\n",
    );
    const res1 = runNode(CHECK_SCRIPT, ["--dir", repoDir1]);
    assert.equal(res1.status, 1);
    assert.match(res1.stdout + res1.stderr, /FAIL:.*disallowed position: fixed on findbar/);

    const repoDir2 = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir2, "chrome", "userChrome.css"),
      ".browserContainer > findbar { position: absolute !important; }\n",
    );
    const res2 = runNode(CHECK_SCRIPT, ["--dir", repoDir2]);
    assert.equal(res2.status, 1);
    assert.match(res2.stdout + res2.stderr, /FAIL:.*requires contain: none/);
    assert.match(res2.stdout + res2.stderr, /FAIL:.*requires grid-area: browserstack/);

    const repoDir3 = createValidCheckFixture(tmpRoot);
    fs.appendFileSync(
      path.join(repoDir3, "chrome", "userChrome.css"),
      ".browserContainer > findbar { position: absolute !important; grid-area: browserstack !important; contain: none !important; }\n",
    );
    const res3 = runNode(CHECK_SCRIPT, ["--dir", repoDir3]);
    assert.equal(res3.status, 0, res3.stdout + res3.stderr);
  });

  it("ignores commented-out violations and accepts tokens from os-backdrop.css", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    fs.writeFileSync(
      path.join(repoDir, "chrome", "os-backdrop.css"),
      ":root { --glass-os-tint: rgba(255, 255, 255, 0.2); }\n",
      "utf8",
    );
    fs.appendFileSync(
      path.join(repoDir, "chrome", "userChrome.css"),
      [
        "/* [breakout] backdrop-filter: url(#x); var(--glass-fake); */",
        "#main-window { background: var(--glass-os-tint); }",
        "",
      ].join("\n"),
    );
    const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res.status, 0, res.stdout + res.stderr);
  });

  it("passes on valid policies/policies.json", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    const policiesDir = path.join(repoDir, "policies");
    fs.mkdirSync(policiesDir, { recursive: true });
    fs.copyFileSync(
      path.join(REPO_ROOT, "policies", "policies.json"),
      path.join(policiesDir, "policies.json"),
    );
    const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res.status, 0, res.stdout + res.stderr);
  });

  it("fails on malformed policies/policies.json", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    const policiesDir = path.join(repoDir, "policies");
    fs.mkdirSync(policiesDir, { recursive: true });
    fs.writeFileSync(path.join(policiesDir, "policies.json"), "{ not json", "utf8");
    const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res.status, 1);
    assert.match(res.stdout + res.stderr, /FAIL: policies\/policies\.json invalid JSON/);
  });

  it("fails when policies/policies.json is missing top-level policies root", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    const policiesDir = path.join(repoDir, "policies");
    fs.mkdirSync(policiesDir, { recursive: true });
    fs.writeFileSync(
      path.join(policiesDir, "policies.json"),
      JSON.stringify({ DisableTelemetry: true }),
      "utf8",
    );
    const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res.status, 1);
    assert.match(res.stdout + res.stderr, /FAIL: policies\/policies\.json.*policies/);
  });

  it("fails on invalid AIControls value in policies/policies.json", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    const policiesDir = path.join(repoDir, "policies");
    fs.mkdirSync(policiesDir, { recursive: true });
    fs.writeFileSync(
      path.join(policiesDir, "policies.json"),
      JSON.stringify({
        policies: {
          AIControls: {
            Default: { Value: "disabled", Locked: true },
          },
        },
      }),
      "utf8",
    );
    const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res.status, 1);
    assert.match(res.stdout + res.stderr, /FAIL: policies\/policies\.json.*AIControls/);
  });

  it("fails on invalid HttpsOnlyMode in policies/policies.json", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    const policiesDir = path.join(repoDir, "policies");
    fs.mkdirSync(policiesDir, { recursive: true });
    fs.writeFileSync(
      path.join(policiesDir, "policies.json"),
      JSON.stringify({
        policies: {
          HttpsOnlyMode: "always",
        },
      }),
      "utf8",
    );
    const res = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(res.status, 1);
    assert.match(res.stdout + res.stderr, /FAIL: policies\/policies\.json.*HttpsOnlyMode/);
  });

  it("validates chrome/JS/*.uc.mjs headers and syntax", () => {
    const repoDir = createValidCheckFixture(tmpRoot);
    const jsDir = path.join(repoDir, "chrome", "JS");
    fs.mkdirSync(jsDir, { recursive: true });
    fs.writeFileSync(
      path.join(jsDir, "valid.uc.mjs"),
      "// ==UserScript==\n// @name Valid\n// ==/UserScript==\nconst ok = true;\n",
      "utf8",
    );
    const okRes = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(okRes.status, 0, okRes.stdout + okRes.stderr);

    fs.writeFileSync(
      path.join(jsDir, "no-header.uc.mjs"),
      "const missingHeader = true;\n",
      "utf8",
    );
    const noHeaderRes = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(noHeaderRes.status, 1);
    assert.match(noHeaderRes.stdout + noHeaderRes.stderr, /FAIL:.*no-header\.uc\.mjs.*UserScript/);

    fs.unlinkSync(path.join(jsDir, "no-header.uc.mjs"));
    fs.writeFileSync(
      path.join(jsDir, "bad.uc.mjs"),
      "// ==UserScript==\n// @name Bad\n// ==/UserScript==\nconst broken = (;\n",
      "utf8",
    );
    const badSyntaxRes = runNode(CHECK_SCRIPT, ["--dir", repoDir]);
    assert.equal(badSyntaxRes.status, 1);
    assert.match(badSyntaxRes.stdout + badSyntaxRes.stderr, /FAIL:.*bad\.uc\.mjs.*JS syntax error/);
  });
});

describe("sync-policies.mjs", () => {
  let tmpRoot;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "glassfox-policies-test-"));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("validatePoliciesObject accepts repo policies.json and rejects invalid shapes", () => {
    const repoPolicies = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, "policies", "policies.json"), "utf8"),
    );
    assert.deepEqual(validatePoliciesObject(repoPolicies), []);
    assert.ok(validatePoliciesObject({}).length > 0);
    assert.ok(
      validatePoliciesObject({
        policies: {
          AIControls: { Default: { Value: "available", Locked: "yes" } },
          EnableTrackingProtection: { Category: "invalid" },
        },
      }).length >= 2,
    );
    assert.ok(
      validatePoliciesObject({
        policies: {
          EnableTrackingProtection: { Category: "custom" },
        },
      }).length === 1,
    );
  });

  it("--dry-run does not create target file or parent directory", () => {
    const sourcePath = path.join(REPO_ROOT, "policies", "policies.json");
    const targetDir = path.join(tmpRoot, "Firefox", "distribution");
    const targetPath = path.join(targetDir, "policies.json");

    const res = runNode(SYNC_POLICIES_SCRIPT, [
      "--source",
      sourcePath,
      "--target",
      targetPath,
      "--dry-run",
    ]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /\[dry-run\] mkdir /);
    assert.match(res.stdout, /\[dry-run\] copy /);
    assert.equal(fs.existsSync(targetDir), false);
    assert.equal(fs.existsSync(targetPath), false);
  });

  it("deploys policies.json, is idempotent on second run, and uninstalls cleanly", () => {
    const sourcePath = path.join(REPO_ROOT, "policies", "policies.json");
    const targetPath = path.join(tmpRoot, "Firefox", "distribution", "policies.json");

    const first = runNode(SYNC_POLICIES_SCRIPT, [
      "--source",
      sourcePath,
      "--target",
      targetPath,
    ]);
    assert.equal(first.status, 0, first.stderr);
    assert.deepEqual(fs.readFileSync(targetPath), fs.readFileSync(sourcePath));

    const second = runNode(SYNC_POLICIES_SCRIPT, [
      "--source",
      sourcePath,
      "--target",
      targetPath,
    ]);
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /No changes needed\./);

    const uninstall = runNode(SYNC_POLICIES_SCRIPT, [
      "--target",
      targetPath,
      "--uninstall",
    ]);
    assert.equal(uninstall.status, 0, uninstall.stderr);
    assert.equal(fs.existsSync(targetPath), false);

    const uninstallAgain = runNode(SYNC_POLICIES_SCRIPT, [
      "--target",
      targetPath,
      "--uninstall",
    ]);
    assert.equal(uninstallAgain.status, 0, uninstallAgain.stderr);
    assert.match(uninstallAgain.stdout, /No changes needed\./);
  });

  it("refuses malformed JSON and invalid policy objects without writing target", () => {
    const targetPath = path.join(tmpRoot, "distribution", "policies.json");

    const badJsonPath = path.join(tmpRoot, "bad-json.json");
    fs.writeFileSync(badJsonPath, "{ broken", "utf8");
    const res1 = runNode(SYNC_POLICIES_SCRIPT, [
      "--source",
      badJsonPath,
      "--target",
      targetPath,
    ]);
    assert.equal(res1.status, 1);
    assert.match(res1.stderr, /Invalid JSON/);
    assert.equal(fs.existsSync(targetPath), false);

    const badPolicyPath = path.join(tmpRoot, "bad-policy.json");
    fs.writeFileSync(
      badPolicyPath,
      JSON.stringify({ policies: { HttpsOnlyMode: "bogus" } }),
      "utf8",
    );
    assert.throws(
      () => syncPolicies({ sourcePath: badPolicyPath, targetPath }),
      /HttpsOnlyMode/,
    );
    assert.equal(fs.existsSync(targetPath), false);
  });
});
