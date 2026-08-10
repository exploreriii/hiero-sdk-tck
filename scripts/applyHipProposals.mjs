#!/usr/bin/env node
/**
 * Apply a reviewed HIP attribution batch to the test specifications.
 *
 * Step three of the loop described in docs/test-specifications/HipLinkage.md:
 * a draft batch is generated, a human verifies and edits it, then this script
 * writes the declarations into the specifications. Editing the batch and
 * re-running is the supported way to correct a claim — nothing here decides
 * anything, it only transcribes what the batch says.
 *
 * Usage:
 *   npm run apply-hip-proposals -- [--dry-run] [--confidence high] [batch.json ...]
 *
 * With no files, every batch in hip-attribution/ is applied.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const BATCH_DIR = path.join(REPO_ROOT, "hip-attribution");
const RANK = { low: 0, medium: 1, high: 2 };

function parseArgs(argv) {
  const opts = { dryRun: false, minConfidence: null, files: [] };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--dry-run") opts.dryRun = true;
    else if (argv[i] === "--confidence") opts.minConfidence = argv[++i];
    else opts.files.push(argv[i]);
  }
  if (opts.files.length === 0 && existsSync(BATCH_DIR)) {
    opts.files = readdirSync(BATCH_DIR)
      .filter((f) => f.endsWith(".json"))
      .map((f) => path.join(BATCH_DIR, f));
  }
  return opts;
}

/** Normalise a heading the way hipReport.ts does. */
function sectionName(heading) {
  return heading.replace(/\*\*/g, "").replace(/:\s*$/, "").trim();
}

const mergeHips = (a, b) => [...new Set([...a, ...b])].sort((x, y) => x - y);
const renderList = (hips) => `[${hips.join(", ")}]`;

function applyFrontmatter(text, hips) {
  const fm = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!fm) throw new Error("no frontmatter");
  const existing = /^hip:\s*\[([^\]]*)\]\s*$/m.exec(fm[1]);
  const have = existing ? (existing[1].match(/\d+/g)?.map(Number) ?? []) : [];
  const line = `hip: ${renderList(mergeHips(have, hips))}`;
  const block = existing
    ? fm[1].slice(0, existing.index) +
      line +
      fm[1].slice(existing.index + existing[0].length)
    : fm[1].replace(/^(title:[^\n]*)$/m, `$1\n${line}`);
  return (
    text.slice(0, fm.index + 4) +
    block +
    text.slice(fm.index + 4 + fm[1].length)
  );
}

function applySection(text, section, hips) {
  const lines = text.split("\n");
  const target = sectionName(section);
  let headingAt = -1;
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*```/.test(lines[i])) inFence = !inFence;
    if (inFence) continue;
    const m = /^#{3,4}\s+(.+?)\s*$/.exec(lines[i]);
    if (m && sectionName(m[1]) === target) {
      headingAt = i;
      break;
    }
  }
  if (headingAt === -1) return { text, applied: false };

  // An existing marker anywhere before the next heading belongs to this section.
  for (let i = headingAt + 1; i < lines.length; i += 1) {
    if (/^#{2,4}\s/.test(lines[i])) break;
    const marker = /^HIP:\s*\[([^\]]*)\]\s*$/.exec(lines[i].trim());
    if (marker) {
      const have = marker[1].match(/\d+/g)?.map(Number) ?? [];
      lines[i] = `HIP: ${renderList(mergeHips(have, hips))}`;
      return { text: lines.join("\n"), applied: true };
    }
  }

  // Blank lines either side, so the marker is its own paragraph and any table
  // that follows still starts a table.
  const insert = ["", `HIP: ${renderList(hips)}`, ""];
  const after = lines[headingAt + 1];
  lines.splice(
    headingAt + 1,
    after !== undefined && after.trim() === "" ? 1 : 0,
    ...insert,
  );
  return { text: lines.join("\n"), applied: true };
}

const opts = parseArgs(process.argv.slice(2));
if (opts.files.length === 0) {
  console.error("no batch files found in hip-attribution/");
  process.exit(2);
}

const frontmatter = new Map(); // spec -> hips
const sections = new Map(); // `spec\0section` -> hips
let skipped = 0;

for (const file of opts.files) {
  const batch = JSON.parse(readFileSync(file, "utf8"));
  for (const proposal of batch.proposals ?? [batch]) {
    if (
      opts.minConfidence &&
      RANK[proposal.confidence] < RANK[opts.minConfidence]
    ) {
      skipped += 1;
      console.log(
        `skip HIP-${proposal.hip} (confidence ${proposal.confidence} below ${opts.minConfidence})`,
      );
      continue;
    }
    for (const claim of proposal.creates ?? []) {
      frontmatter.set(
        claim.spec,
        mergeHips(frontmatter.get(claim.spec) ?? [], [proposal.hip]),
      );
    }
    for (const claim of proposal.modifies ?? []) {
      const key = `${claim.spec}\0${sectionName(claim.section)}`;
      sections.set(key, mergeHips(sections.get(key) ?? [], [proposal.hip]));
    }
  }
}

let changed = 0;
let missing = 0;

for (const [spec, hips] of [...frontmatter].sort()) {
  const file = path.join(REPO_ROOT, spec);
  const next = applyFrontmatter(readFileSync(file, "utf8"), hips);
  if (!opts.dryRun) writeFileSync(file, next, "utf8");
  console.log(`hip: ${renderList(hips)}  ${spec}`);
  changed += 1;
}

for (const [key, hips] of [...sections].sort()) {
  const [spec, section] = key.split("\0");
  const file = path.join(REPO_ROOT, spec);
  const { text, applied } = applySection(
    readFileSync(file, "utf8"),
    section,
    hips,
  );
  if (!applied) {
    console.log(`MISSING SECTION  ${spec} § ${section}`);
    missing += 1;
    continue;
  }
  if (!opts.dryRun) writeFileSync(file, text, "utf8");
  console.log(`HIP: ${renderList(hips)}  ${spec} § ${section}`);
  changed += 1;
}

console.log(
  `\n${opts.dryRun ? "would apply" : "applied"} ${changed} declaration(s)` +
    `${skipped ? `, skipped ${skipped} proposal(s) by confidence` : ""}` +
    `${missing ? `, ${missing} SECTION(S) NOT FOUND` : ""}`,
);
console.log("Run `npm run hip-report` to verify.");
process.exit(missing > 0 ? 1 : 0);
