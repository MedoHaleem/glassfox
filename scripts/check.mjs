#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validatePoliciesObject } from "./sync-policies.mjs";

const DEFAULT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const BANNED_PRE_162_PATTERNS = [
  { name: "[tabsintitlebar]", regex: /\[tabsintitlebar\]/i },
  { name: "[breakout]", regex: /\[breakout(?:-extend)?\]/i },
  {
    name: "--newtab-pinnedsites-position-top",
    regex: /--newtab-pinnedsites-position-top\b/,
  },
  { name: "-moz-mac-source-list", regex: /-moz-mac-source-list\b/ },
  { name: "--chrome-block-radius", regex: /--chrome-block-radius\b/ },
  { name: "--chrome-window-gap", regex: /--chrome-window-gap\b/ },
  { name: "#urlbar-background", regex: /#urlbar-background\b/ },
  {
    name: "--arrowpanel-border-radius",
    regex: /(?<![a-zA-Z0-9_-])--arrowpanel-border-radius\b/,
  },
  {
    name: "--panel-background",
    regex: /(?<![a-zA-Z0-9_-])--panel-background(?!-color)/,
  },
  {
    name: "--panel-shadow",
    regex: /(?<![a-zA-Z0-9_-])--panel-shadow\b/,
  },
];

const POPUP_ELEMENT_SELECTOR_RE =
  /(?:^|[\s>+~,(|])(?:menupopup|panel)(?=$|[\s.#:[>+~,){\/])/i;
const TAB_OR_BOOKMARK_SELECTOR_RE = /\.tabbrowser-tab\b|bookmark-item/i;
const REM_UNIT_RE = /(?:^|[^a-zA-Z0-9_-])(?:\d+\.?\d*|\.\d+)rem\b/i;
const HARDCODED_RGB_RE = /\brgba?\s*\(/i;
const NOT_FORCED_COLORS_ACTIVE_RE = /not\s*\(\s*forced-colors\s*:\s*active\s*\)/i;

function stripCssCommentsAndCheckBalance(cssText, relFile) {
  const errors = [];
  const out = [];
  const braceStack = [];
  let inString = null;
  let commentStartLine = null;
  let line = 1;

  for (let i = 0; i < cssText.length; i++) {
    const ch = cssText[i];
    const next = cssText[i + 1];

    if (commentStartLine !== null) {
      if (ch === "*" && next === "/") {
        out.push("  ");
        i++;
        commentStartLine = null;
      } else if (ch === "\n") {
        out.push("\n");
        line++;
      } else {
        out.push(" ");
      }
      continue;
    }

    if (inString !== null) {
      out.push(ch);
      if (ch === "\\" && i + 1 < cssText.length) {
        out.push(next);
        if (next === "\n") {
          line++;
        }
        i++;
      } else if (ch === inString) {
        inString = null;
      } else if (ch === "\n") {
        line++;
      }
      continue;
    }

    if (ch === "/" && next === "*") {
      commentStartLine = line;
      out.push("  ");
      i++;
      continue;
    }

    if (ch === "*" && next === "/") {
      errors.push(`FAIL: ${relFile}:${line} unmatched closing comment "*/"`);
      out.push("  ");
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inString = ch;
      out.push(ch);
      continue;
    }

    if (ch === "{") {
      braceStack.push(line);
    } else if (ch === "}") {
      if (braceStack.length === 0) {
        errors.push(`FAIL: ${relFile}:${line} unmatched closing brace "}"`);
      } else {
        braceStack.pop();
      }
    } else if (ch === "\n") {
      line++;
    }

    out.push(ch);
  }

  if (commentStartLine !== null) {
    errors.push(
      `FAIL: ${relFile}:${commentStartLine} unclosed comment "/*"`,
    );
  }
  for (const openLine of braceStack) {
    errors.push(`FAIL: ${relFile}:${openLine} unclosed brace "{"`);
  }

  return { stripped: out.join(""), errors };
}

function parseCss(strippedText) {
  const stack = [];
  const declarations = [];
  const atRules = [];
  let buffer = "";
  let bufferStartLine = 1;
  let line = 1;
  let inString = null;
  let parenDepth = 0;

  function recordDeclaration(raw, declLine) {
    const colonIdx = raw.indexOf(":");
    if (colonIdx === -1) {
      return;
    }
    const prop = raw.slice(0, colonIdx).trim().toLowerCase();
    const value = raw.slice(colonIdx + 1).trim();
    if (!prop) {
      return;
    }
    declarations.push({
      prop,
      value,
      line: declLine,
      ancestors: stack.map((b) => ({ kind: b.kind, prelude: b.prelude })),
    });
  }

  for (let i = 0; i < strippedText.length; i++) {
    const ch = strippedText[i];

    if (inString !== null) {
      buffer += ch;
      if (ch === "\\" && i + 1 < strippedText.length) {
        const next = strippedText[i + 1];
        buffer += next;
        if (next === "\n") {
          line++;
        }
        i++;
      } else if (ch === inString) {
        inString = null;
      } else if (ch === "\n") {
        line++;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      if (buffer.trim().length === 0) {
        bufferStartLine = line;
      }
      inString = ch;
      buffer += ch;
      continue;
    }

    if (ch === "(") {
      if (buffer.trim().length === 0) {
        bufferStartLine = line;
      }
      parenDepth++;
      buffer += ch;
      continue;
    }

    if (ch === ")") {
      if (parenDepth > 0) {
        parenDepth--;
      }
      buffer += ch;
      continue;
    }

    if (parenDepth === 0 && ch === "{") {
      const header = buffer.trim();
      let kind = "rule";
      if (/^@(?:-webkit-)?keyframes\b/i.test(header)) {
        kind = "keyframes";
      } else if (header.startsWith("@")) {
        kind = "at";
        atRules.push({ prelude: header, line: bufferStartLine });
      }
      stack.push({ kind, prelude: header, line: bufferStartLine });
      buffer = "";
      bufferStartLine = line;
      continue;
    }

    if (parenDepth === 0 && ch === ";") {
      const stmt = buffer.trim();
      if (stmt.startsWith("@")) {
        atRules.push({ prelude: stmt, line: bufferStartLine });
      } else if (stmt && stack.length > 0) {
        recordDeclaration(stmt, bufferStartLine);
      }
      buffer = "";
      bufferStartLine = line;
      continue;
    }

    if (parenDepth === 0 && ch === "}") {
      const trailing = buffer.trim();
      if (trailing && !trailing.startsWith("@") && stack.length > 0) {
        recordDeclaration(trailing, bufferStartLine);
      }
      if (stack.length > 0) {
        stack.pop();
      }
      buffer = "";
      bufferStartLine = line;
      continue;
    }

    if (ch === "\n") {
      line++;
    }
    if (buffer.trim().length === 0 && !/\s/.test(ch)) {
      bufferStartLine = line;
    }
    buffer += ch;
  }

  return { declarations, atRules };
}

function stripJsComments(jsText) {
  const out = [];
  let inString = null;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < jsText.length; i++) {
    const ch = jsText[i];
    const next = jsText[i + 1];

    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        out.push("\n");
      } else {
        out.push(" ");
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        out.push("  ");
        i++;
      } else if (ch === "\n") {
        out.push("\n");
      } else {
        out.push(" ");
      }
      continue;
    }

    if (inString !== null) {
      out.push(ch);
      if (ch === "\\" && i + 1 < jsText.length) {
        out.push(next);
        i++;
      } else if (ch === inString) {
        inString = null;
      }
      continue;
    }

    if (ch === "/" && next === "/") {
      inLineComment = true;
      out.push("  ");
      i++;
      continue;
    }

    if (ch === "/" && next === "*") {
      inBlockComment = true;
      out.push("  ");
      i++;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === "`") {
      inString = ch;
    }
    out.push(ch);
  }

  return out.join("");
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text[i] === "\n") {
      line++;
    }
  }
  return line;
}

function normalizeImportant(value) {
  return value.replace(/\s*!important\s*$/i, "").trim().toLowerCase();
}

function splitTopLevel(text, separator) {
  const parts = [];
  let start = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let inString = null;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString !== null) {
      if (ch === "\\" && i + 1 < text.length) {
        i++;
      } else if (ch === inString) {
        inString = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
    } else if (ch === "(") {
      parenDepth++;
    } else if (ch === ")" && parenDepth > 0) {
      parenDepth--;
    } else if (ch === "[") {
      bracketDepth++;
    } else if (ch === "]" && bracketDepth > 0) {
      bracketDepth--;
    } else if (parenDepth === 0 && bracketDepth === 0 && ch === separator) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean);
}

function getRightmostCompound(selector) {
  let lastCombinatorEnd = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let inString = null;

  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (inString !== null) {
      if (ch === "\\" && i + 1 < selector.length) {
        i++;
      } else if (ch === inString) {
        inString = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
    } else if (ch === "(") {
      parenDepth++;
    } else if (ch === ")" && parenDepth > 0) {
      parenDepth--;
    } else if (ch === "[") {
      bracketDepth++;
    } else if (ch === "]" && bracketDepth > 0) {
      bracketDepth--;
    } else if (
      parenDepth === 0 &&
      bracketDepth === 0 &&
      /[\s>+~]/.test(ch)
    ) {
      lastCombinatorEnd = i + 1;
    }
  }
  return selector.slice(lastCombinatorEnd).trim();
}

function compoundTargetsTabBackground(compound) {
  if (!compound || compound.includes("::")) {
    return false;
  }
  const withoutHas = compound.replace(/:has\([^)]*\)/gi, "");
  return /\.tab-background(?![a-zA-Z0-9_-])/.test(withoutHas);
}

function ruleTargetsTabBackground(ruleAncestors) {
  function checkAt(idx) {
    if (idx < 0) {
      return false;
    }
    const branches = splitTopLevel(ruleAncestors[idx].prelude, ",");
    for (const branch of branches) {
      const rightmost = getRightmostCompound(branch);
      if (compoundTargetsTabBackground(rightmost)) {
        return true;
      }
      if (
        rightmost.startsWith("&") &&
        !rightmost.includes("::") &&
        checkAt(idx - 1)
      ) {
        return true;
      }
    }
    return false;
  }
  return checkAt(ruleAncestors.length - 1);
}

function compoundTargetsFindbar(compound) {
  if (!compound || compound.includes("::")) {
    return false;
  }
  const withoutHas = compound.replace(/:has\([^)]*\)/gi, "");
  return /(?:^|\|)findbar(?=$|[:[.])/.test(withoutHas);
}

function ruleTargetsFindbar(ruleAncestors) {
  function checkAt(idx) {
    if (idx < 0) {
      return false;
    }
    const branches = splitTopLevel(ruleAncestors[idx].prelude, ",");
    for (const branch of branches) {
      const rightmost = getRightmostCompound(branch);
      if (compoundTargetsFindbar(rightmost)) {
        return true;
      }
      if (
        rightmost.startsWith("&") &&
        !rightmost.includes("::") &&
        checkAt(idx - 1)
      ) {
        return true;
      }
    }
    return false;
  }
  return checkAt(ruleAncestors.length - 1);
}

function checkPoliciesJson(rootDir, errors) {
  const policiesPath = path.join(rootDir, "policies", "policies.json");
  if (!fs.existsSync(policiesPath)) {
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(policiesPath, "utf8"));
  } catch (err) {
    errors.push(`FAIL: policies/policies.json invalid JSON: ${err.message}`);
    return;
  }

  for (const err of validatePoliciesObject(parsed)) {
    errors.push(`FAIL: policies/policies.json ${err}`);
  }
}

function checkChromeJsScripts(rootDir, errors) {
  const jsDir = path.join(rootDir, "chrome", "JS");
  if (!fs.existsSync(jsDir)) {
    return 0;
  }

  const jsFileNames = fs
    .readdirSync(jsDir, { withFileTypes: true })
    .filter((d) => d.isFile() && /\.uc\.m?js$/i.test(d.name))
    .map((d) => d.name)
    .sort();

  for (const fileName of jsFileNames) {
    const filePath = path.join(jsDir, fileName);
    const relFile = path.join("chrome", "JS", fileName);
    const raw = fs.readFileSync(filePath, "utf8");

    if (!raw.includes("// ==UserScript==") || !raw.includes("// ==/UserScript==")) {
      errors.push(
        `FAIL: ${relFile} missing required fx-autoconfig // ==UserScript== ... // ==/UserScript== header`,
      );
    }

    const syntax = spawnSync(process.execPath, ["--check", filePath], {
      encoding: "utf8",
    });
    if (syntax.status !== 0) {
      const detail = (syntax.stderr || syntax.stdout || "").trim().split(/\r?\n/)[0];
      errors.push(
        `FAIL: ${relFile} JS syntax error: ${detail || `exit ${syntax.status}`}`,
      );
    }
  }

  return jsFileNames.length;
}

export function runChecks({
  dir = DEFAULT_DIR,
  allowEmptyChrome = false,
  allowUnusedTokens = false,
} = {}) {
  const rootDir = path.resolve(dir);
  const errors = [];

  const userGlassPath = path.join(rootDir, "user-glass.js");
  if (!fs.existsSync(userGlassPath)) {
    errors.push(`FAIL: Missing user-glass.js in ${rootDir}`);
    return { ok: false, errors, checkedFiles: 0 };
  }

  const userGlassStripped = stripJsComments(
    fs.readFileSync(userGlassPath, "utf8"),
  );
  const jsGlassPrefs = new Set();
  for (const m of userGlassStripped.matchAll(
    /user_pref\(\s*["'](user\.glass\.[a-zA-Z0-9_.-]+)["']\s*,/g,
  )) {
    jsGlassPrefs.add(m[1]);
  }

  checkPoliciesJson(rootDir, errors);
  const checkedJsFiles = checkChromeJsScripts(rootDir, errors);

  const chromeDir = path.join(rootDir, "chrome");
  const cssFileNames = fs.existsSync(chromeDir)
    ? fs
        .readdirSync(chromeDir, { withFileTypes: true })
        .filter((d) => d.isFile() && d.name.endsWith(".css"))
        .map((d) => d.name)
        .sort()
    : [];

  if (cssFileNames.length === 0) {
    if (!allowEmptyChrome) {
      errors.push(
        `FAIL: No .css files found in ${chromeDir} (pass --allow-empty-chrome to allow)`,
      );
      return { ok: false, errors, checkedFiles: 0 };
    }
    return { ok: errors.length === 0, errors, checkedFiles: 0 };
  }

  const definedGlassTokens = new Map();
  const usedGlassTokens = new Map();
  const cssGlassPrefs = new Set();

  for (const fileName of cssFileNames) {
    const filePath = path.join(chromeDir, fileName);
    const relFile = path.join("chrome", fileName);
    const raw = fs.readFileSync(filePath, "utf8");

    const { stripped, errors: balanceErrors } =
      stripCssCommentsAndCheckBalance(raw, relFile);
    errors.push(...balanceErrors);

    const { declarations, atRules } = parseCss(stripped);

    // 2. Verify @import targets resolve inside chrome/
    for (const atRule of atRules) {
      const importMatch = atRule.prelude.match(
        /^@import\s+(?:url\(\s*["']?([^"')]+)["']?\s*\)|["']([^"']+)["'])/i,
      );
      if (!importMatch) {
        continue;
      }
      const target = (importMatch[1] ?? importMatch[2]).trim();
      if (/^(?:https?:|chrome:|resource:|data:)/i.test(target)) {
        continue;
      }
      const resolved = path.resolve(chromeDir, target);
      const relToChrome = path.relative(chromeDir, resolved);
      if (
        relToChrome.startsWith("..") ||
        path.isAbsolute(relToChrome) ||
        !fs.existsSync(resolved) ||
        !fs.statSync(resolved).isFile()
      ) {
        errors.push(
          `FAIL: ${relFile}:${atRule.line} @import target not found in chrome/: ${target}`,
        );
      }
    }

    // 3. Collect --glass-* token definitions & references
    if (fileName === "glass-tokens.css" || fileName === "os-backdrop.css") {
      for (const decl of declarations) {
        if (decl.prop.startsWith("--glass-")) {
          if (!definedGlassTokens.has(decl.prop)) {
            definedGlassTokens.set(decl.prop, `${relFile}:${decl.line}`);
          }
        }
      }
    }

    for (const m of stripped.matchAll(
      /var\(\s*(--glass-[a-zA-Z0-9_-]+)\s*(?:,|\))/g,
    )) {
      if (!usedGlassTokens.has(m[1])) {
        usedGlassTokens.set(
          m[1],
          `${relFile}:${lineNumberAt(stripped, m.index)}`,
        );
      }
    }

    // 4b. Obsolete pre-162 selectors/tokens
    for (const banned of BANNED_PRE_162_PATTERNS) {
      const match = banned.regex.exec(stripped);
      if (match) {
        errors.push(
          `FAIL: ${relFile}:${lineNumberAt(stripped, match.index)} obsolete pre-162 pattern ${banned.name}`,
        );
      }
    }

    const hasMozWindowShadowNone = declarations.some(
      (d) =>
        d.prop === "-moz-window-shadow" &&
        normalizeImportant(d.value) === "none",
    );
    const hasFindbarContainNone = declarations.some(
      (d) =>
        d.prop === "contain" &&
        normalizeImportant(d.value) === "none" &&
        ruleTargetsFindbar(d.ancestors.filter((a) => a.kind === "rule")),
    );
    const hasFindbarBrowserstackArea = declarations.some(
      (d) =>
        d.prop === "grid-area" &&
        normalizeImportant(d.value) === "browserstack" &&
        ruleTargetsFindbar(d.ancestors.filter((a) => a.kind === "rule")),
    );

    // 4a, 4c, 4d, 4e, 4f per declaration
    for (const decl of declarations) {
      const valNorm = normalizeImportant(decl.value);
      const ruleAncestors = decl.ancestors.filter((a) => a.kind === "rule");
      const atAncestors = decl.ancestors.filter((a) => a.kind === "at");
      const inKeyframes = decl.ancestors.some((a) => a.kind === "keyframes");

      if (
        decl.prop === "backdrop-filter" ||
        decl.prop === "-webkit-backdrop-filter"
      ) {
        if (/url\s*\(/i.test(decl.value)) {
          errors.push(
            `FAIL: ${relFile}:${decl.line} disallowed ${decl.prop}: url(...) (Bug 1972363)`,
          );
        }

        if (inKeyframes) {
          errors.push(
            `FAIL: ${relFile}:${decl.line} disallowed ${decl.prop} inside @keyframes`,
          );
        }

        if (
          valNorm !== "none" &&
          ruleAncestors.some((r) => TAB_OR_BOOKMARK_SELECTOR_RE.test(r.prelude))
        ) {
          errors.push(
            `FAIL: ${relFile}:${decl.line} disallowed ${decl.prop} on .tabbrowser-tab or bookmark-item`,
          );
        }
      }

      if (
        (decl.prop === "transition" ||
          decl.prop === "transition-property" ||
          decl.prop === "-webkit-transition" ||
          decl.prop === "-webkit-transition-property") &&
        /\bbackdrop-filter\b/i.test(decl.value)
      ) {
        errors.push(
          `FAIL: ${relFile}:${decl.line} disallowed backdrop-filter inside ${decl.prop}`,
        );
      }

      if (
        /^--glass-(?:radius|bevel|hairline)-/.test(decl.prop) &&
        REM_UNIT_RE.test(decl.value)
      ) {
        errors.push(
          `FAIL: ${relFile}:${decl.line} disallowed rem unit in ${decl.prop} (use literal px)`,
        );
      }

      if (
        decl.prop === "position" &&
        valNorm === "relative" &&
        ruleTargetsTabBackground(ruleAncestors)
      ) {
        errors.push(
          `FAIL: ${relFile}:${decl.line} disallowed position: relative inside .tab-background (keeps .tab-background static so .tab-context-line is not trapped)`,
        );
      }

      if (decl.prop === "position" && ruleTargetsFindbar(ruleAncestors)) {
        if (valNorm === "fixed") {
          errors.push(
            `FAIL: ${relFile}:${decl.line} disallowed position: fixed on findbar (escapes .browserContainer over window controls and breaks Split View; use position: absolute + grid-area: browserstack + contain: none)`,
          );
        } else if (valNorm === "absolute") {
          if (!hasFindbarContainNone) {
            errors.push(
              `FAIL: ${relFile}:${decl.line} position: absolute on findbar requires contain: none (toolkit xul.css sets contain: inline-size, collapsing shrink-to-fit width to 1px)`,
            );
          }
          if (!hasFindbarBrowserstackArea) {
            errors.push(
              `FAIL: ${relFile}:${decl.line} position: absolute on findbar requires grid-area: browserstack (content-area.css pins findbar to a collapsed 0px bottom grid row)`,
            );
          }
        }
      }

      const isShadowDeclaration =
        decl.prop === "box-shadow" ||
        (decl.prop.startsWith("--") &&
          !decl.prop.startsWith("--glass-") &&
          /shadow/i.test(decl.prop));
      if (
        isShadowDeclaration &&
        HARDCODED_RGB_RE.test(decl.value) &&
        !atAncestors.some((a) => NOT_FORCED_COLORS_ACTIVE_RE.test(a.prelude))
      ) {
        errors.push(
          `FAIL: ${relFile}:${decl.line} hardcoded rgb()/rgba() in ${decl.prop} outside @media not (forced-colors: active) (prefer var(--glass-shadow-*))`,
        );
      }

      if (
        (decl.prop === "box-shadow" || decl.prop === "--panel-box-shadow") &&
        valNorm !== "none"
      ) {
        const inMicaPopups = atAncestors.some((a) =>
          /-moz-windows-mica-popups/i.test(a.prelude),
        );
        const isPopupRule = ruleAncestors.some((r) =>
          POPUP_ELEMENT_SELECTOR_RE.test(r.prelude),
        );
        if (!inMicaPopups && isPopupRule && !hasMozWindowShadowNone) {
          errors.push(
            `FAIL: ${relFile}:${decl.line} custom ${decl.prop} on menupopup/panel requires -moz-window-shadow: none in ${relFile}`,
          );
        }
      }
    }

    // 5. Required accessibility media queries in chrome/glass-tokens.css
    if (fileName === "glass-tokens.css") {
      const mediaPreludes = atRules
        .filter((a) => /^@media\b/i.test(a.prelude))
        .map((a) => a.prelude)
        .join("\n");
      const requiredA11y = [
        {
          label: "prefers-reduced-transparency: reduce",
          regex: /prefers-reduced-transparency\s*:\s*reduce/i,
        },
        { label: "prefers-contrast: more", regex: /prefers-contrast\s*:\s*more/i },
        { label: "forced-colors: active", regex: /forced-colors\s*:\s*active/i },
      ];
      for (const req of requiredA11y) {
        if (!req.regex.test(mediaPreludes)) {
          errors.push(
            `FAIL: ${relFile} missing required @media (${req.label}) block`,
          );
        }
      }
    }

    // 6. Collect @media -moz-pref("user.glass.*")
    for (const atRule of atRules) {
      if (!/^@media\b/i.test(atRule.prelude)) {
        continue;
      }
      for (const m of atRule.prelude.matchAll(
        /-moz-pref\(\s*["'](user\.glass\.[a-zA-Z0-9_.-]+)["']\s*(?:,|\))/g,
      )) {
        cssGlassPrefs.add(m[1]);
      }
    }
  }

  // 3b. Verify --glass-* token parity
  for (const [token, loc] of usedGlassTokens.entries()) {
    if (!definedGlassTokens.has(token)) {
      errors.push(
        `FAIL: ${loc} references undefined token var(${token}) (missing from glass-tokens.css / os-backdrop.css)`,
      );
    }
  }
  if (!allowUnusedTokens) {
    for (const [token, loc] of definedGlassTokens.entries()) {
      if (!usedGlassTokens.has(token)) {
        errors.push(
          `FAIL: ${loc} defines unused token ${token} (pass --allow-unused-tokens to skip)`,
        );
      }
    }
  }

  // 6b. Verify user.glass.* pref parity
  for (const pref of cssGlassPrefs) {
    if (!jsGlassPrefs.has(pref)) {
      errors.push(
        `FAIL: chrome/*.css uses -moz-pref("${pref}") without an uncommented user_pref in user-glass.js`,
      );
    }
  }
  for (const pref of jsGlassPrefs) {
    if (!cssGlassPrefs.has(pref)) {
      errors.push(
        `FAIL: user-glass.js declares "${pref}" without a matching @media -moz-pref("${pref}") in chrome/*.css`,
      );
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    checkedFiles: cssFileNames.length,
    checkedJsFiles,
  };
}

function parseArgs(argv) {
  const opts = {
    dir: DEFAULT_DIR,
    allowEmptyChrome: false,
    allowUnusedTokens: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--allow-empty-chrome") {
      opts.allowEmptyChrome = true;
    } else if (arg === "--allow-unused-tokens") {
      opts.allowUnusedTokens = true;
    } else if (arg === "--dir") {
      if (i + 1 >= argv.length) {
        throw new Error("Missing value for --dir.");
      }
      opts.dir = argv[++i];
    } else if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

function printUsage() {
  process.stderr.write(
    [
      "Usage:",
      "  node scripts/check.mjs [--dir <path>] [--allow-empty-chrome] [--allow-unused-tokens]",
      "",
    ].join("\n"),
  );
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      printUsage();
      process.exit(0);
    }
    const result = runChecks(opts);
    if (!result.ok) {
      for (const err of result.errors) {
        process.stderr.write(`${err}\n`);
      }
      process.exit(1);
    }
    const jsSuffix =
      result.checkedJsFiles > 0
        ? `, ${result.checkedJsFiles} JS script(s),`
        : "";
    process.stdout.write(
      `PASS: Checked ${result.checkedFiles} CSS file(s)${jsSuffix} and user-glass.js in ${path.resolve(opts.dir)}.\n`,
    );
  } catch (err) {
    process.stderr.write(`Error: ${err.message}\n`);
    process.exit(1);
  }
}
