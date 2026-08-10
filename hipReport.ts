/* eslint-disable no-console */
import fs from "fs";
import path from "path";
import matter from "gray-matter";

interface SpecEntry {
  specPath: string;
  title: string;
  hips: number[];
}

interface HipEntry {
  hip: number;
  specs: Array<{
    specPath: string;
    title: string;
  }>;
}

interface HipReportOutput {
  generatedAt: string;
  specs: SpecEntry[];
  hips: HipEntry[];
}

interface Problem {
  specPath: string;
  level: "error" | "warning";
  message: string;
}

// Resolved from this file's location, not the working directory, so `specPath`
// values are repo-relative however the script is invoked.
const root = __dirname;
const specsRoot = path.join(root, "docs", "test-specifications");
const outputFile = path.join(root, "hip-report.json");

// A HIP is identified by a bare positive integer, matching the `hip:` field in
// the frontmatter of the HIP documents themselves
// (hiero-ledger/hiero-improvement-proposals). Keeping the same form here means a
// consumer joins on the number directly, with no prefix to strip.
//
// Enforced rather than normalised: the frontmatter is read directly by downstream
// consumers (the analytics dashboard parses these files over the GitHub API), so
// tolerating variants would push the same normalisation into every consumer.

// Recognised near-misses, used only to name the integer in the error message.
// Widening this does not widen what the script accepts.
const NEAR_MISS_HIP = /^(?:hip[-\s]?)?(\d+)$/i;

// The template placeholder, in any casing or length of X. Only for a better
// message — it is not an integer, so it is rejected regardless.
const PLACEHOLDER_HIP = /^hip[-\s]?x+$/i;

function relativeToRoot(fullPath: string): string {
  return path.relative(root, fullPath).replace(/\\/g, "/");
}

function isMarkdownFile(fileName: string): boolean {
  return fileName.toLowerCase().endsWith(".md");
}

function collectSpecFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSpecFiles(fullPath));
    } else if (entry.isFile() && isMarkdownFile(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

/**
 * Validate one `hip:` entry as a bare positive integer.
 *
 * Quoted and prefixed forms (`"904"`, `HIP-904`) are rejected rather than
 * coerced, so that every spec file carries the same form as the HIP documents.
 */
export function canonicalizeHip(
  raw: unknown,
  specPath: string,
  problems: Problem[],
): number | null {
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw <= 0) {
      problems.push({
        specPath,
        level: "error",
        message: `\`hip: ${raw}\` is not a valid HIP number. Expected a positive integer, e.g. \`904\`.`,
      });
      return null;
    }
    return raw;
  }

  if (typeof raw !== "string") {
    problems.push({
      specPath,
      level: "error",
      message: `\`hip:\` entry ${JSON.stringify(raw)} is not a number. Expected a positive integer, e.g. \`904\`.`,
    });
    return null;
  }

  const text = raw.trim();

  if (PLACEHOLDER_HIP.test(text)) {
    problems.push({
      specPath,
      level: "error",
      message:
        `\`hip: ${text}\` is the template placeholder. Replace it with a real ` +
        `HIP number, or remove the field if no HIP applies.`,
    });
    return null;
  }

  // Quoted, so a numeric string is visibly distinct from the integer it should be.
  const quoted = JSON.stringify(text);
  const nearMiss = NEAR_MISS_HIP.exec(text);
  problems.push({
    specPath,
    level: "error",
    message: nearMiss
      ? `\`hip: ${quoted}\` must be a bare number. Write \`${nearMiss[1]}\`.`
      : `\`hip: ${quoted}\` is not a HIP number. Expected a positive integer, e.g. \`904\`.`,
  });
  return null;
}

/**
 * Resolve a spec's `hip:` frontmatter to HIP numbers.
 *
 * An absent field is valid and silent — most specs have no associated HIP.
 *
 * A list is required even for a single HIP, so that consumers can read
 * `frontmatter.hip ?? []` without branching on the value's type.
 */
export function parseHips(
  value: unknown,
  specPath: string,
  problems: Problem[],
): number[] {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value)) {
    const suggestion = canonicalizeHip(value, specPath, []);
    problems.push({
      specPath,
      level: "error",
      message:
        suggestion === null
          ? "`hip:` must be a list of HIP numbers, e.g. `hip: [904]`."
          : `\`hip:\` must be a list. Write \`hip: [${suggestion}]\`.`,
    });
    return [];
  }

  const seen = new Set<number>();
  const hips: number[] = [];

  for (const entry of value) {
    const hip = canonicalizeHip(entry, specPath, problems);
    if (hip === null) {
      continue;
    }
    if (seen.has(hip)) {
      problems.push({
        specPath,
        level: "warning",
        message: `\`${hip}\` is listed more than once; duplicate ignored.`,
      });
      continue;
    }
    seen.add(hip);
    hips.push(hip);
  }

  return hips.sort((a, b) => a - b);
}

function buildReport(problems: Problem[]): HipReportOutput {
  const specs: SpecEntry[] = [];

  for (const fullPath of collectSpecFiles(specsRoot)) {
    const specPath = relativeToRoot(fullPath);
    const parsed = matter(fs.readFileSync(fullPath, "utf8"));
    const title =
      typeof parsed.data.title === "string"
        ? parsed.data.title
        : path.basename(fullPath);

    specs.push({
      specPath,
      title,
      hips: parseHips(parsed.data.hip, specPath, problems),
    });
  }

  const hipMap = new Map<number, HipEntry["specs"]>();
  for (const spec of specs) {
    for (const hip of spec.hips) {
      if (!hipMap.has(hip)) {
        hipMap.set(hip, []);
      }
      hipMap.get(hip)!.push({
        specPath: spec.specPath,
        title: spec.title,
      });
    }
  }

  const hips: HipEntry[] = Array.from(hipMap.entries()).map(
    ([hip, entries]) => ({ hip, specs: entries }),
  );
  hips.sort((a, b) => a.hip - b.hip);

  return {
    generatedAt: new Date().toISOString(),
    specs,
    hips,
  };
}

function main(): void {
  const problems: Problem[] = [];
  const report = buildReport(problems);

  for (const problem of problems) {
    console.warn(`${problem.level}: ${problem.specPath}: ${problem.message}`);
  }

  const errors = problems.filter((problem) => problem.level === "error");
  if (errors.length > 0) {
    console.warn(
      `\n${errors.length} invalid \`hip:\` value(s) found. No report written.`,
    );
    process.exit(1);
  }

  fs.writeFileSync(outputFile, JSON.stringify(report, null, 2), "utf8");

  const tagged = report.specs.filter((spec) => spec.hips.length > 0).length;
  console.log(`Wrote HIP linkage report to ${relativeToRoot(outputFile)}`);
  console.log(`Specs scanned:    ${report.specs.length}`);
  console.log(`Specs with hip:   ${tagged}`);
  console.log(`HIPs referenced:  ${report.hips.length}`);
}

// Guarded so the pure helpers above can be imported without running the report.
if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}
