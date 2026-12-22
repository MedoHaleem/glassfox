#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Optional, gitignored: one line with the profile folder to use when --profile is not given
const LOCAL_PROFILE_FILE = ".glassfox-profile";
const DEFAULT_REPO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

export const BEGIN_MARKER = "// === BEGIN NOVA-GLASS MANAGED BLOCK ===";
export const END_MARKER = "// === END NOVA-GLASS MANAGED BLOCK ===";

function formatTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

function nextBackupPath(profileDir, date = new Date()) {
  const base = path.join(profileDir, `user.js.bak.${formatTimestamp(date)}`);
  if (!fs.existsSync(base)) {
    return base;
  }
  let suffix = 1;
  while (fs.existsSync(`${base}.${suffix}`)) {
    suffix++;
  }
  return `${base}.${suffix}`;
}

function detectEol(text) {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

function normalizeEol(text, eol) {
  return text.replace(/\r?\n/g, eol);
}

function buildManagedBlock(userGlassContent, eol) {
  const body = normalizeEol(userGlassContent.trimEnd(), eol);
  return `${BEGIN_MARKER}${eol}${body}${eol}${END_MARKER}`;
}

function findManagedBlockSpan(text) {
  const beginIdx = text.indexOf(BEGIN_MARKER);
  const endIdx = text.indexOf(END_MARKER);

  if (beginIdx === -1 && endIdx === -1) {
    return null;
  }
  if (beginIdx === -1 || endIdx === -1 || endIdx < beginIdx) {
    throw new Error(
      "Malformed Nova Glass managed block markers in profile user.js.",
    );
  }
  return {
    beginIdx,
    endIdx: endIdx + END_MARKER.length,
  };
}

export function applyManagedBlock(existingText, userGlassContent) {
  const eol = detectEol(existingText || userGlassContent);
  const block = buildManagedBlock(userGlassContent, eol);
  const span = findManagedBlockSpan(existingText);

  if (span) {
    return (
      existingText.slice(0, span.beginIdx) +
      block +
      existingText.slice(span.endIdx)
    );
  }

  if (existingText.length === 0) {
    return `${block}${eol}`;
  }
  if (existingText.endsWith("\n")) {
    return `${existingText}${eol}${block}${eol}`;
  }
  return `${existingText}${eol}${eol}${block}${eol}`;
}

export function stripManagedBlock(existingText) {
  const span = findManagedBlockSpan(existingText);
  if (!span) {
    return existingText;
  }

  let removeStart = span.beginIdx;
  if (removeStart > 0) {
    if (existingText.slice(removeStart - 2, removeStart) === "\r\n") {
      removeStart -= 2;
    } else if (existingText[removeStart - 1] === "\n") {
      removeStart -= 1;
    }
  }

  let removeEnd = span.endIdx;
  if (existingText.slice(removeEnd, removeEnd + 2) === "\r\n") {
    removeEnd += 2;
  } else if (existingText[removeEnd] === "\n") {
    removeEnd += 1;
  }

  return existingText.slice(0, removeStart) + existingText.slice(removeEnd);
}

function listRepoCssFiles(repoChromeDir) {
  if (!fs.existsSync(repoChromeDir)) {
    return [];
  }
  return fs
    .readdirSync(repoChromeDir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith(".css"))
    .map((d) => d.name)
    .sort();
}

function listRepoJsFiles(repoJsDir) {
  if (!fs.existsSync(repoJsDir)) {
    return [];
  }
  return fs
    .readdirSync(repoJsDir, { withFileTypes: true })
    .filter((d) => d.isFile() && /\.uc\.m?js$/i.test(d.name))
    .map((d) => d.name)
    .sort();
}

/** Existing default profiles of every installed Firefox, read from installs.ini. */
export function findDefaultProfiles(appDataDir = process.env.APPDATA) {
  if (!appDataDir) {
    return [];
  }
  const firefoxDir = path.join(appDataDir, "Mozilla", "Firefox");
  const installsIni = path.join(firefoxDir, "installs.ini");
  if (!fs.existsSync(installsIni)) {
    return [];
  }
  const found = new Set();
  for (const match of fs.readFileSync(installsIni, "utf8").matchAll(/^Default=(.+)$/gm)) {
    const dir = path.resolve(firefoxDir, match[1].trim());
    if (fs.existsSync(dir)) {
      found.add(dir);
    }
  }
  return [...found];
}

/** Pick the profile from the local file, or from installs.ini when there is only one choice. */
export function resolveDefaultProfile({
  repoDir = DEFAULT_REPO,
  appDataDir = process.env.APPDATA,
} = {}) {
  const localFile = path.join(repoDir, LOCAL_PROFILE_FILE);
  if (fs.existsSync(localFile)) {
    const saved = fs.readFileSync(localFile, "utf8").trim();
    if (saved) {
      return saved;
    }
  }

  const profiles = findDefaultProfiles(appDataDir);
  if (profiles.length === 1) {
    return profiles[0];
  }
  const hint =
    'Pass one with --profile "<folder>". ' +
    "To find it, open about:support in Firefox and look for Profile Folder.";
  if (profiles.length === 0) {
    throw new Error(`No Firefox profile found. ${hint}`);
  }
  throw new Error(
    `Found more than one Firefox profile:\n${profiles.map((p) => `  ${p}`).join("\n")}\n${hint}`,
  );
}

export function syncProfile({
  profileDir,
  repoDir = DEFAULT_REPO,
  dryRun = false,
  noUserJs = false,
  noJs = false,
  uninstall = false,
  log = (msg) => process.stdout.write(`${msg}\n`),
} = {}) {
  const resolvedRepo = path.resolve(repoDir);
  const resolvedProfile = path.resolve(
    profileDir ?? resolveDefaultProfile({ repoDir: resolvedRepo }),
  );

  if (!fs.existsSync(resolvedProfile)) {
    throw new Error(`Profile directory does not exist: ${resolvedProfile}`);
  }

  const profileChromeDir = path.join(resolvedProfile, "chrome");
  const profileJsDir = path.join(profileChromeDir, "JS");
  const repoChromeDir = path.join(resolvedRepo, "chrome");
  const repoJsDir = path.join(repoChromeDir, "JS");
  const cssFiles = listRepoCssFiles(repoChromeDir);
  const jsFiles = noJs ? [] : listRepoJsFiles(repoJsDir);
  const actions = [];

  log(`Profile: ${resolvedProfile}`);

  if (uninstall) {
    for (const fileName of cssFiles) {
      const dest = path.join(profileChromeDir, fileName);
      if (fs.existsSync(dest)) {
        actions.push(`remove ${dest}`);
        if (!dryRun) {
          fs.unlinkSync(dest);
        }
      }
    }

    for (const fileName of jsFiles) {
      const dest = path.join(profileJsDir, fileName);
      if (fs.existsSync(dest)) {
        actions.push(`remove ${dest}`);
        if (!dryRun) {
          fs.unlinkSync(dest);
        }
      }
    }

    if (!noUserJs) {
      const userJsPath = path.join(resolvedProfile, "user.js");
      if (fs.existsSync(userJsPath)) {
        const current = fs.readFileSync(userJsPath, "utf8");
        const next = stripManagedBlock(current);
        if (next !== current) {
          const backupPath = nextBackupPath(resolvedProfile);
          actions.push(`backup ${userJsPath} -> ${backupPath}`);
          actions.push(`strip managed block from ${userJsPath}`);
          if (!dryRun) {
            fs.writeFileSync(backupPath, current, "utf8");
            fs.writeFileSync(userJsPath, next, "utf8");
          }
        }
      }
    }
  } else {
    if (!fs.existsSync(profileChromeDir)) {
      actions.push(`mkdir ${profileChromeDir}`);
      if (!dryRun) {
        fs.mkdirSync(profileChromeDir, { recursive: true });
      }
    }

    for (const fileName of cssFiles) {
      const src = path.join(repoChromeDir, fileName);
      const dest = path.join(profileChromeDir, fileName);
      const srcBuf = fs.readFileSync(src);
      const destBuf = fs.existsSync(dest) ? fs.readFileSync(dest) : null;
      if (!destBuf || Buffer.compare(srcBuf, destBuf) !== 0) {
        actions.push(`copy ${src} -> ${dest}`);
        if (!dryRun) {
          fs.writeFileSync(dest, srcBuf);
        }
      }
    }

    if (jsFiles.length > 0) {
      if (!fs.existsSync(profileJsDir)) {
        actions.push(`mkdir ${profileJsDir}`);
        if (!dryRun) {
          fs.mkdirSync(profileJsDir, { recursive: true });
        }
      }

      for (const fileName of jsFiles) {
        const src = path.join(repoJsDir, fileName);
        const dest = path.join(profileJsDir, fileName);
        const srcBuf = fs.readFileSync(src);
        const destBuf = fs.existsSync(dest) ? fs.readFileSync(dest) : null;
        if (!destBuf || Buffer.compare(srcBuf, destBuf) !== 0) {
          actions.push(`copy ${src} -> ${dest}`);
          if (!dryRun) {
            fs.writeFileSync(dest, srcBuf);
          }
        }
      }
    }

    if (!noUserJs) {
      const userGlassPath = path.join(resolvedRepo, "user-glass.js");
      if (!fs.existsSync(userGlassPath)) {
        throw new Error(`Missing user-glass.js at ${userGlassPath}`);
      }
      const userGlassContent = fs.readFileSync(userGlassPath, "utf8");
      const userJsPath = path.join(resolvedProfile, "user.js");
      const exists = fs.existsSync(userJsPath);
      const current = exists ? fs.readFileSync(userJsPath, "utf8") : "";
      const next = applyManagedBlock(current, userGlassContent);

      if (next !== current) {
        if (exists) {
          const backupPath = nextBackupPath(resolvedProfile);
          actions.push(`backup ${userJsPath} -> ${backupPath}`);
          if (!dryRun) {
            fs.writeFileSync(backupPath, current, "utf8");
          }
        }
        actions.push(`update managed block in ${userJsPath}`);
        if (!dryRun) {
          fs.writeFileSync(userJsPath, next, "utf8");
        }
      }
    }
  }

  if (actions.length === 0) {
    log(dryRun ? "[dry-run] No changes needed." : "No changes needed.");
  } else {
    const prefix = dryRun ? "[dry-run] " : "";
    for (const action of actions) {
      log(`${prefix}${action}`);
    }
  }

  return actions;
}

function parseArgs(argv) {
  const opts = {
    profileDir: undefined,
    repoDir: DEFAULT_REPO,
    dryRun: false,
    noUserJs: false,
    noJs: false,
    uninstall: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--no-userjs") {
      opts.noUserJs = true;
    } else if (arg === "--no-js") {
      opts.noJs = true;
    } else if (arg === "--uninstall") {
      opts.uninstall = true;
    } else if (arg === "--profile") {
      if (i + 1 >= argv.length) {
        throw new Error("Missing value for --profile.");
      }
      opts.profileDir = argv[++i];
    } else if (arg === "--repo") {
      if (i + 1 >= argv.length) {
        throw new Error("Missing value for --repo.");
      }
      opts.repoDir = argv[++i];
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
      "  node scripts/sync-profile.mjs [--dry-run] [--profile <dir>] [--repo <dir>] [--no-userjs] [--no-js] [--uninstall]",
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
    syncProfile(opts);
  } catch (err) {
    process.stderr.write(`Error: ${err.message}\n`);
    process.exit(1);
  }
}
