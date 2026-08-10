#!/usr/bin/env node
/**
 * Validate a HIP attribution proposal against the source documents.
 *
 * A proposal is only as good as its evidence, so every claim must cite a verbatim
 * quote from the HIP, and every property claim must name a section heading that
 * really exists in the target specification. Both are checked mechanically here,
 * so a reviewer never spends time on a hallucinated mapping or an invented
 * heading — only on genuine judgement calls.
 *
 * See docs/test-specifications/HipLinkage.md for the attribution rules, and
 * .claude/skills/hip-attribution/ for the procedure that produces proposals.
 *
 * Usage:
 *   npm run validate-hip-proposal -- --hips <hip-repo>/HIP proposal.json [...]
 *
 * `--tck` defaults to the repository root, so it is only needed when validating
 * against a checkout other than this one.
 *
 * Exits non-zero if any claim fails.
 */
import { readFileSync, existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MIN_QUOTE_CHARS = 25;
const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

function parseArgs(argv) {
  const opts = { hips: null, tck: REPO_ROOT, files: [] };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--hips") opts.hips = argv[++i];
    else if (argv[i] === "--tck") opts.tck = argv[++i];
    else opts.files.push(argv[i]);
  }
  if (!opts.hips || opts.files.length === 0) {
    console.error(
      "usage: npm run validate-hip-proposal -- --hips <hip-repo>/HIP proposal.json [...]",
    );
    process.exit(2);
  }
  return opts;
}

/** Collapse whitespace so a quote survives the HIP's line wrapping. */
function flatten(text) {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Normalise a heading the way hipReport.ts does, so names compare equal. */
function sectionName(heading) {
  return heading.replace(/\*\*/g, "").replace(/:\s*$/, "").trim();
}

function headingsOf(markdown) {
  const headings = [];
  let inFence = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^#{3,4}\s+(.+?)\s*$/.exec(line);
    if (m) headings.push(sectionName(m[1]));
  }
  return headings;
}

/** Every request specification, repo-relative. */
function collectSpecs(tckRoot) {
  const specsRoot = path.join(tckRoot, "docs", "test-specifications");
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".md") && entry.name !== "index.md") {
        found.push(path.relative(tckRoot, full).replace(/\\/g, "/"));
      }
    }
  };
  walk(specsRoot);
  return found;
}

/**
 * Words in a specification or message name, minus the noise.
 *
 * TCK filenames do not match HAPI message names — HAPI's `TokenClaimAirdrop` is
 * `TokenAirdropClaimTransaction.md` here — so comparing word sets finds the file
 * where comparing strings does not. That keeps the alias knowledge in one place
 * instead of a mapping table that would drift.
 */
function nameTokens(name) {
  return new Set(
    path
      .basename(name, ".md")
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t && t !== "transaction" && t !== "query"),
  );
}

function nearestSpecs(wanted, specs) {
  const want = nameTokens(wanted);
  return specs
    .map((spec) => ({
      spec,
      overlap: [...nameTokens(spec)].filter((t) => want.has(t)).length,
    }))
    .filter((entry) => entry.overlap >= 2)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 3)
    .map((entry) => entry.spec);
}

function frontmatterHip(markdown) {
  const m = /^---\n([\s\S]*?)\n---/.exec(markdown);
  if (!m) return null;
  const hip = /^hip:\s*(\d+)\s*$/m.exec(m[1]);
  return hip ? Number(hip[1]) : null;
}

function validate(proposal, opts) {
  const failures = [];
  const checks = [];
  const hipFile = path.join(opts.hips, `hip-${proposal.hip}.md`);

  if (!existsSync(hipFile)) {
    return { failures: [`HIP file not found: ${hipFile}`], checks };
  }
  const hipText = readFileSync(hipFile, "utf8");
  const hipFlat = flatten(hipText);

  const declared = frontmatterHip(hipText);
  if (declared !== null && declared !== proposal.hip) {
    failures.push(
      `hip ${proposal.hip} does not match the document's own hip: ${declared}`,
    );
  }

  const claims = [
    ...(proposal.creates ?? []).map((c) => ({ ...c, scope: "creates" })),
    ...(proposal.modifies ?? []).map((c) => ({ ...c, scope: "modifies" })),
  ];

  if (claims.length === 0) {
    checks.push("no claims — recorded as having no TCK surface");
  }

  for (const claim of claims) {
    const label = `${claim.scope} ${path.basename(claim.spec ?? "?")}${
      claim.section ? ` § ${claim.section}` : ""
    }`;

    // 1. the specification must exist
    const specFile = path.join(opts.tck, claim.spec ?? "");
    if (!claim.spec || !existsSync(specFile)) {
      const near = claim.spec
        ? nearestSpecs(claim.spec, collectSpecs(opts.tck))
        : [];
      failures.push(
        `${label}: spec not found: ${claim.spec}${
          near.length ? `. Did you mean: ${near.join(" | ")}` : ""
        }`,
      );
      continue;
    }

    // 2. the quote must appear verbatim in the HIP
    if (!claim.quote || claim.quote.length < MIN_QUOTE_CHARS) {
      failures.push(
        `${label}: quote missing or shorter than ${MIN_QUOTE_CHARS} characters`,
      );
    } else if (!hipFlat.includes(flatten(claim.quote))) {
      failures.push(`${label}: quote not found in hip-${proposal.hip}.md`);
    } else {
      checks.push(`${label}: quote verified`);
    }

    // 3. a property claim must name a real section heading
    if (claim.scope === "modifies") {
      if (!claim.section) {
        failures.push(`${label}: modifies claim needs a section`);
      } else {
        const headings = headingsOf(readFileSync(specFile, "utf8"));
        if (!headings.includes(sectionName(claim.section))) {
          const near = headings.filter((h) =>
            flatten(h).includes(flatten(claim.section).split(" ")[0] ?? ""),
          );
          failures.push(
            `${label}: no such section. ${
              near.length
                ? `Did you mean: ${near.join(" | ")}`
                : `Headings: ${headings.slice(0, 6).join(" | ")}`
            }`,
          );
        } else {
          checks.push(`${label}: section verified`);
        }
      }
    } else if (claim.section) {
      failures.push(
        `${label}: a creates claim covers the whole spec, so it must not name a section`,
      );
    }
  }

  return { failures, checks };
}

const opts = parseArgs(process.argv.slice(2));
let failed = 0;

for (const file of opts.files) {
  const proposal = JSON.parse(readFileSync(file, "utf8"));
  const { failures, checks } = validate(proposal, opts);
  const status = failures.length === 0 ? "PASS" : "FAIL";
  console.log(
    `\n${status}  HIP-${proposal.hip}  (${path.basename(file)})  confidence=${proposal.confidence ?? "?"}`,
  );
  for (const c of checks) console.log(`   ok    ${c}`);
  for (const f of failures) console.log(`   FAIL  ${f}`);
  if (failures.length > 0) failed += 1;
}

console.log(
  `\n${opts.files.length - failed}/${opts.files.length} proposal(s) passed validation`,
);
process.exit(failed > 0 ? 1 : 0);
