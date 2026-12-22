#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const DEFAULT_REPO = path.resolve(path.dirname(SCRIPT_PATH), "..");
const DEFAULT_SOURCE = path.join(DEFAULT_REPO, "policies", "policies.json");
const DEFAULT_TARGET =
  "C:\\Program Files\\Mozilla Firefox\\distribution\\policies.json";

const VALID_AI_VALUES = new Set(["available", "blocked"]);
const VALID_HTTPS_ONLY_MODES = new Set([
  "allowed",
  "disallowed",
  "enabled",
  "force_enabled",
]);
const VALID_TRACKING_CATEGORIES = new Set(["standard", "strict"]);

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validate a parsed policies.json object against Firefox Enterprise Policy rules.
 * Returns an array of human-readable error strings (empty when valid).
 */
export function validatePoliciesObject(obj) {
  const errors = [];

  if (!isPlainObject(obj) || !isPlainObject(obj.policies)) {
    errors.push('top-level "policies" must be a non-null plain object');
    return errors;
  }

  const policies = obj.policies;

  if (policies.AIControls !== undefined) {
    if (!isPlainObject(policies.AIControls)) {
      errors.push('"policies.AIControls" must be a non-null plain object');
    } else {
      for (const [name, entry] of Object.entries(policies.AIControls)) {
        if (!isPlainObject(entry)) {
          errors.push(`"policies.AIControls.${name}" must be a non-null plain object`);
          continue;
        }
        if (!VALID_AI_VALUES.has(entry.Value)) {
          errors.push(
            `"policies.AIControls.${name}.Value" must be "available" or "blocked"`,
          );
        }
        if (entry.Locked !== undefined && typeof entry.Locked !== "boolean") {
          errors.push(`"policies.AIControls.${name}.Locked" must be a boolean`);
        }
      }
    }
  }

  if (
    policies.HttpsOnlyMode !== undefined &&
    !VALID_HTTPS_ONLY_MODES.has(policies.HttpsOnlyMode)
  ) {
    errors.push(
      '"policies.HttpsOnlyMode" must be one of "allowed", "disallowed", "enabled", "force_enabled"',
    );
  }

  if (policies.EnableTrackingProtection !== undefined) {
    if (!isPlainObject(policies.EnableTrackingProtection)) {
      errors.push(
        '"policies.EnableTrackingProtection" must be a non-null plain object',
      );
    } else if (
      policies.EnableTrackingProtection.Category !== undefined &&
      !VALID_TRACKING_CATEGORIES.has(policies.EnableTrackingProtection.Category)
    ) {
      errors.push(
        '"policies.EnableTrackingProtection.Category" must be "standard" or "strict"',
      );
    }
  }

  return errors;
}

function readAndValidateSource(sourcePath) {
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Source policies file does not exist: ${sourcePath}`);
  }

  const rawBuf = fs.readFileSync(sourcePath);
  let parsed;
  try {
    parsed = JSON.parse(rawBuf.toString("utf8"));
  } catch (err) {
    throw new Error(`Invalid JSON in ${sourcePath}: ${err.message}`);
  }

  const errors = validatePoliciesObject(parsed);
  if (errors.length > 0) {
    throw new Error(`Invalid policies in ${sourcePath}: ${errors.join("; ")}`);
  }

  return rawBuf;
}

function formatPermissionError(err, operation, targetPath, uninstall) {
  const flag = uninstall ? " --uninstall" : "";
  const psCmd =
    `Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -Command "node ${SCRIPT_PATH}${flag}"'`;
  return new Error(
    `Permission denied (${err.code}) during ${operation} on ${targetPath}.\n` +
      `Run with elevation:\n` +
      `  node scripts/sync-policies.mjs --elevate${flag}\n` +
      `Or from PowerShell:\n` +
      `  ${psCmd}`,
  );
}

function isPermissionError(err) {
  return err && (err.code === "EACCES" || err.code === "EPERM");
}

function runElevated({ sourcePath, targetPath, uninstall }) {
  const psSingleQuote = (str) => `'${str.replace(/'/g, "''")}'`;
  const childArgs = [
    SCRIPT_PATH,
    "--source",
    sourcePath,
    "--target",
    targetPath,
    ...(uninstall ? ["--uninstall"] : []),
  ];
  const argList = childArgs
    .map((arg) => `"${arg.replace(/"/g, '\\"')}"`)
    .join(" ");
  const psCommand =
    `$p = Start-Process -FilePath ${psSingleQuote(process.execPath)} ` +
    `-ArgumentList ${psSingleQuote(argList)} -Wait -Verb RunAs -PassThru; ` +
    `exit $p.ExitCode`;

  const res = spawnSync("powershell", ["-NoProfile", "-Command", psCommand], {
    stdio: "inherit",
  });

  if (res.error) {
    throw new Error(`Failed to launch elevated PowerShell: ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(
      `Elevated policy sync failed with exit code ${res.status ?? "unknown"}.`,
    );
  }
}

export function syncPolicies({
  sourcePath = DEFAULT_SOURCE,
  targetPath = DEFAULT_TARGET,
  dryRun = false,
  uninstall = false,
  elevate = false,
  log = (msg) => process.stdout.write(`${msg}\n`),
} = {}) {
  const resolvedSource = path.resolve(sourcePath);
  const resolvedTarget = path.resolve(targetPath);

  const srcBuf = uninstall ? null : readAndValidateSource(resolvedSource);

  if (elevate && !dryRun) {
    runElevated({
      sourcePath: resolvedSource,
      targetPath: resolvedTarget,
      uninstall,
    });
    const action = uninstall
      ? `elevated uninstall ${resolvedTarget}`
      : `elevated copy ${resolvedSource} -> ${resolvedTarget}`;
    log(action);
    return [action];
  }

  const actions = [];

  if (uninstall) {
    if (fs.existsSync(resolvedTarget)) {
      actions.push(`remove ${resolvedTarget}`);
      if (!dryRun) {
        try {
          fs.unlinkSync(resolvedTarget);
        } catch (err) {
          if (isPermissionError(err)) {
            throw formatPermissionError(err, "unlink", resolvedTarget, true);
          }
          throw err;
        }
      }
    }
  } else {
    const targetDir = path.dirname(resolvedTarget);
    if (!fs.existsSync(targetDir)) {
      actions.push(`mkdir ${targetDir}`);
      if (!dryRun) {
        try {
          fs.mkdirSync(targetDir, { recursive: true });
        } catch (err) {
          if (isPermissionError(err)) {
            throw formatPermissionError(err, "mkdir", targetDir, false);
          }
          throw err;
        }
      }
    }

    const destBuf = fs.existsSync(resolvedTarget)
      ? fs.readFileSync(resolvedTarget)
      : null;
    if (!destBuf || Buffer.compare(srcBuf, destBuf) !== 0) {
      actions.push(`copy ${resolvedSource} -> ${resolvedTarget}`);
      if (!dryRun) {
        try {
          fs.writeFileSync(resolvedTarget, srcBuf);
        } catch (err) {
          if (isPermissionError(err)) {
            throw formatPermissionError(err, "write", resolvedTarget, false);
          }
          throw err;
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
    sourcePath: DEFAULT_SOURCE,
    targetPath: DEFAULT_TARGET,
    dryRun: false,
    uninstall: false,
    elevate: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--uninstall") {
      opts.uninstall = true;
    } else if (arg === "--elevate") {
      opts.elevate = true;
    } else if (arg === "--source") {
      if (i + 1 >= argv.length) {
        throw new Error("Missing value for --source.");
      }
      opts.sourcePath = argv[++i];
    } else if (arg === "--target") {
      if (i + 1 >= argv.length) {
        throw new Error("Missing value for --target.");
      }
      opts.targetPath = argv[++i];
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
      "  node scripts/sync-policies.mjs [--dry-run] [--source <path>] [--target <path>] [--uninstall] [--elevate]",
      "",
    ].join("\n"),
  );
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(SCRIPT_PATH);

if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      printUsage();
      process.exit(0);
    }
    syncPolicies(opts);
  } catch (err) {
    process.stderr.write(`Error: ${err.message}\n`);
    process.exit(1);
  }
}
