/* eslint-disable no-console */
import fs from "fs";
import path from "path";
import matter from "gray-matter";

interface SpecEntry {
  specPath: string;
  title: string;
  hips: string[];
}

interface HipEntry {
  hip: string;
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

// The only accepted value form. Enforced rather than normalised: the frontmatter
// is read directly by downstream consumers (the analytics dashboard parses these
// files over the GitHub API), so tolerating variants here would push the same
// normalisation into every consumer. One form in the source keeps `HIP-\d+` the
// whole contract.
const CANONICAL_HIP = /^HIP-\d+$/;

// Recognised near-misses, used only to suggest the canonical form in the error
// message. Widening this does not widen what the script accepts.
const NEAR_MISS_HIP = /^(?:hip[-\s]?)?(\d+)$/i;

// The template placeholder, in any casing or length of X. Also only for a better
// message — it fails `CANONICAL_HIP` regardless.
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

export function compareHips(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true });
}

/**
 * Resolve one `hip:` entry to its canonical `HIP-<number>` form.
 *
 * YAML types matter here: `hip: 904` parses to a number, not a string, so
 * numeric entries must be accepted rather than filtered out.
 */
export function canonicalizeHip(
  raw: unknown,
  specPath: string,
  problems: Problem[],
): string | null {
  if (typeof raw !== "string" && typeof raw !== "number") {
    problems.push({
      specPath,
      level: "error",
      message: `\`hip:\` entry ${JSON.stringify(raw)} is neither a string nor a number.`,
    });
    return null;
  }

  const text = String(raw).trim();

  if (text === "") {
    problems.push({
      specPath,
      level: "error",
      message: "`hip:` entry is empty. Remove the field if no HIP applies.",
    });
    return null;
  }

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

  if (CANONICAL_HIP.test(text)) {
    return text;
  }

  const nearMiss = NEAR_MISS_HIP.exec(text);
  problems.push({
    specPath,
    level: "error",
    message: nearMiss
      ? `\`hip: ${text}\` is not canonical. Write \`HIP-${nearMiss[1]}\`.`
      : `\`hip: ${text}\` is not a recognised HIP reference. Expected \`HIP-904\`.`,
  });
  return null;
}

/**
 * Resolve a spec's `hip:` frontmatter to canonical HIP references.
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
): string[] {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value)) {
    const suggestion = canonicalizeHip(value, specPath, []);
    problems.push({
      specPath,
      level: "error",
      message: suggestion
        ? `\`hip:\` must be a list. Write \`hip: [${suggestion}]\`.`
        : "`hip:` must be a list, e.g. `hip: [HIP-904]`.",
    });
    return [];
  }

  const entries = value;
  const seen = new Set<string>();
  const hips: string[] = [];

  for (const entry of entries) {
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

  return hips.sort(compareHips);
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

  const hipMap = new Map<string, HipEntry["specs"]>();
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
  hips.sort((a, b) => compareHips(a.hip, b.hip));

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
