#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ARCHIVE_ALIASES = {
  browser: "C:\\Program Files\\Mozilla Firefox\\browser\\omni.ja",
  gre: "C:\\Program Files\\Mozilla Firefox\\omni.ja",
};

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const EOCD_MIN_LEN = 22;
const EOCD_MAX_SEARCH = 65557;

function resolveArchivePath(target) {
  if (!target) {
    throw new Error("Missing archive argument (<browser|gre|path>).");
  }
  return ARCHIVE_ALIASES[target] ?? path.resolve(target);
}

function findEocdOffset(buf) {
  const minOffset = Math.max(0, buf.length - EOCD_MAX_SEARCH);
  for (let i = buf.length - EOCD_MIN_LEN; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      return i;
    }
  }
  throw new Error("EOCD signature (0x06054b50) not found in archive.");
}

function parseOmniArchive(filePath) {
  const buf = fs.readFileSync(filePath);
  const eocdOffset = findEocdOffset(buf);

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    throw new Error("ZIP64 archives are not supported by omni-inspect.");
  }

  const cdEnd = cdOffset + cdSize;
  if (cdOffset < 0 || cdEnd > buf.length) {
    throw new Error(
      `Invalid Central Directory bounds (offset=${cdOffset}, size=${cdSize}, fileLen=${buf.length}).`,
    );
  }

  const entries = [];
  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > cdEnd) {
      throw new Error(`Truncated Central Directory entry at index ${i}.`);
    }
    const sig = buf.readUInt32LE(pos);
    if (sig !== CD_SIG) {
      throw new Error(
        `Unexpected Central Directory signature 0x${sig.toString(16)} at offset ${pos}.`,
      );
    }

    const compressionMethod = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const uncompressedSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);

    const nameStart = pos + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd + extraLen + commentLen > cdEnd) {
      throw new Error(`Central Directory entry ${i} extends past CD end.`);
    }

    const fileName = buf.toString("utf8", nameStart, nameEnd);
    entries.push({
      fileName,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    pos = nameEnd + extraLen + commentLen;
  }

  return { buf, entries };
}

function readEntryBuffer(buf, entry) {
  const lh = entry.localHeaderOffset;
  if (lh < 0 || lh + 30 > buf.length) {
    throw new Error(
      `Invalid localHeaderOffset ${lh} for "${entry.fileName}".`,
    );
  }

  const sig = buf.readUInt32LE(lh);
  if (sig !== LOCAL_SIG) {
    throw new Error(
      `Unexpected local file header signature 0x${sig.toString(16)} at ${lh} for "${entry.fileName}".`,
    );
  }

  const localNameLen = buf.readUInt16LE(lh + 26);
  const localExtraLen = buf.readUInt16LE(lh + 28);
  const dataStart = lh + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + entry.compressedSize;

  if (dataEnd > buf.length) {
    throw new Error(
      `Entry data out of bounds for "${entry.fileName}" (${dataStart}..${dataEnd} > ${buf.length}).`,
    );
  }

  const compressedSlice = buf.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    return compressedSlice;
  }
  if (entry.compressionMethod === 8) {
    return zlib.inflateRawSync(compressedSlice);
  }
  throw new Error(
    `Unsupported compression method ${entry.compressionMethod} for "${entry.fileName}".`,
  );
}

function cmdList(args) {
  const [archiveArg, patternArg] = args;
  const archivePath = resolveArchivePath(archiveArg);
  const { entries } = parseOmniArchive(archivePath);
  const regex = patternArg ? new RegExp(patternArg) : null;

  const matched = entries
    .map((e) => e.fileName)
    .filter((name) => !regex || regex.test(name))
    .sort();

  for (const name of matched) {
    process.stdout.write(`${name}\n`);
  }
}

function cmdRead(args) {
  const [archiveArg, exactPath] = args;
  if (!exactPath) {
    throw new Error("Usage: read <browser|gre|path> <exact-entry-path>");
  }
  const archivePath = resolveArchivePath(archiveArg);
  const { buf, entries } = parseOmniArchive(archivePath);
  const entry = entries.find((e) => e.fileName === exactPath);
  if (!entry) {
    process.stderr.write(`Entry not found: ${exactPath}\n`);
    process.exit(1);
  }
  const content = readEntryBuffer(buf, entry);
  process.stdout.write(content.toString("utf8"));
}

function cmdGrep(args) {
  if (args.length < 2) {
    throw new Error(
      "Usage: grep <browser|gre|path> <regex> [--path <path-regex>] [--max <n=80>]",
    );
  }

  const archiveArg = args[0];
  let patternArg = null;
  let pathPattern = "\\.css$";
  let maxMatches = 80;

  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--path") {
      if (i + 1 >= args.length) {
        throw new Error("Missing value for --path.");
      }
      pathPattern = args[++i];
    } else if (arg === "--max") {
      if (i + 1 >= args.length) {
        throw new Error("Missing value for --max.");
      }
      maxMatches = Number.parseInt(args[++i], 10);
      if (!Number.isFinite(maxMatches) || maxMatches < 1) {
        throw new Error(`Invalid --max value: ${args[i]}`);
      }
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (patternArg === null) {
      patternArg = arg;
    } else {
      throw new Error(`Unexpected positional argument: ${arg}`);
    }
  }

  if (patternArg === null) {
    throw new Error("Missing search <regex> argument.");
  }

  const archivePath = resolveArchivePath(archiveArg);
  const { buf, entries } = parseOmniArchive(archivePath);
  const lineRegex = new RegExp(patternArg);
  const pathRegex = new RegExp(pathPattern);

  const sortedEntries = entries
    .filter((e) => !e.fileName.endsWith("/") && pathRegex.test(e.fileName))
    .sort((a, b) => a.fileName.localeCompare(b.fileName));

  let matchCount = 0;
  for (const entry of sortedEntries) {
    const text = readEntryBuffer(buf, entry).toString("utf8");
    const lines = text.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      if (lineRegex.test(line)) {
        process.stdout.write(`${entry.fileName}:${idx + 1}: ${line.trim()}\n`);
        matchCount++;
        if (matchCount >= maxMatches) {
          return;
        }
      }
    }
  }
}

function printUsage() {
  process.stderr.write(
    [
      "Usage:",
      "  node scripts/omni-inspect.mjs list <browser|gre|path> [regex]",
      "  node scripts/omni-inspect.mjs read <browser|gre|path> <exact-entry-path>",
      "  node scripts/omni-inspect.mjs grep <browser|gre|path> <regex> [--path <path-regex>] [--max <n=80>]",
      "",
    ].join("\n"),
  );
}

function main() {
  const [subcommand, ...rest] = process.argv.slice(2);
  if (!subcommand || subcommand === "-h" || subcommand === "--help") {
    printUsage();
    process.exit(subcommand ? 0 : 1);
  }

  switch (subcommand) {
    case "list":
      cmdList(rest);
      break;
    case "read":
      cmdRead(rest);
      break;
    case "grep":
      cmdGrep(rest);
      break;
    default:
      process.stderr.write(`Unknown subcommand: ${subcommand}\n`);
      printUsage();
      process.exit(1);
  }
}

process.stdout.on("error", (err) => {
  if (err.code === "EPIPE") {
    process.exit(0);
  }
  throw err;
});

try {
  main();
} catch (err) {
  process.stderr.write(`Error: ${err.message}\n`);
  process.exit(1);
}
