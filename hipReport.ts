/* eslint-disable no-console */
import fs from "fs";
import path from "path";
import matter from "gray-matter";

interface SectionEntry {
  section: string;
  hips: number[];
}

interface SpecEntry {
  specPath: string;
  title: string;
  // Whether anyone has decided which HIPs apply. A present `hip:` key means the
  // question was answered — `hip: []` answers "none apply". An absent key means
  // nobody has looked yet. Without this, a partly-backfilled repository is
  // indistinguishable from one where no HIP applies anywhere.
  adjudicated: boolean;
  // HIPs that the specification as a whole exists because of.
  hips: number[];
  // HIPs that introduced an individual property, keyed by its section heading.
  sections: SectionEntry[];
}

interface CoverageEntry {
  specPath: string;
  title: string;
  // null when the whole specification is attributed to the HIP.
  section: string | null;
}

interface HipEntry {
  hip: number;
  coverage: CoverageEntry[];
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

// A property section heading, e.g. `### **Max Automatic Associations**`.
const SECTION_HEADING = /^#{3,4}\s+(.+?)\s*$/;

// A section-level marker, placed on its own line inside a property section:
//
//     ### **Max Automatic Associations**
//
//     HIP: [904]
//
// Kept visible rather than hidden in an HTML comment so that spec authors and
// reviewers see it, and matched strictly for the same reason the frontmatter is:
// one form means no consumer has to normalise.
const SECTION_MARKER = /^HIP:\s*\[(\d+(?:\s*,\s*\d+)*)\]\s*$/;

// Anything that looks like an attempt at a marker, so a near-miss is an error
// rather than being silently treated as prose.
const SECTION_MARKER_ATTEMPT = /^HIPs?\s*[::]/i;

function sectionName(heading: string): string {
  return heading.replace(/\*\*/g, "").replace(/:\s*$/, "").trim();
}

function relativeToRoot(fullPath: string): string {
  return path.relative(root, fullPath).replace(/\\/g, "/");
}

/**
 * Whether a markdown file is a request specification, as opposed to a service
 * index, a shared-parameter document, or process documentation.
 *
 * Every request specification lives directly in a `*-service` directory. The
 * distinction keeps the adjudication counts honest: process docs cannot be
 * "not yet adjudicated", so counting them overstates the outstanding work.
 * Non-specifications are still validated — a stray marker anywhere is an error —
 * they are simply not attributable.
 */
function isRequestSpec(specPath: string): boolean {
  const segments = specPath.split("/");
  const parent = segments[segments.length - 2] ?? "";
  return (
    parent.endsWith("-service") && segments[segments.length - 1] !== "index.md"
  );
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

/**
 * Collect section-level HIP markers from a specification body.
 *
 * A marker attributes one property to the HIP that introduced it, which is finer
 * than the frontmatter's whole-specification claim. HIP-904, for example, created
 * the airdrop transactions outright but only added one field to
 * ContractCreateTransaction — tagging that whole spec would attribute all of its
 * tests to the HIP.
 */
export function parseSectionMarkers(
  body: string,
  specPath: string,
  problems: Problem[],
): SectionEntry[] {
  const sections: SectionEntry[] = [];
  let heading: string | null = null;
  let inFence = false;

  for (const line of body.split("\n")) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      continue;
    }

    const headingMatch = SECTION_HEADING.exec(line);
    if (headingMatch) {
      heading = sectionName(headingMatch[1]);
      continue;
    }

    const marker = SECTION_MARKER.exec(line.trim());
    if (!marker) {
      if (SECTION_MARKER_ATTEMPT.test(line.trim())) {
        problems.push({
          specPath,
          level: "error",
          message: `\`${line.trim()}\` is not a valid section marker. Expected \`HIP: [904]\`.`,
        });
      }
      continue;
    }

    if (heading === null) {
      problems.push({
        specPath,
        level: "error",
        message: `\`${line.trim()}\` appears before any property section. Move it under the section heading it applies to.`,
      });
      continue;
    }

    const hips = marker[1].split(",").map((part) => Number(part.trim()));
    const existing = sections.find((entry) => entry.section === heading);
    if (existing) {
      problems.push({
        specPath,
        level: "error",
        message: `section "${heading}" has more than one HIP marker. Combine them, e.g. \`HIP: [904, 1261]\`.`,
      });
      continue;
    }

    sections.push({
      section: heading,
      hips: [...new Set(hips)].sort((a, b) => a - b),
    });
  }

  return sections;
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

    const sections = parseSectionMarkers(parsed.content, specPath, problems);
    if (!isRequestSpec(specPath)) {
      // Validated above, but not a request specification, so nothing to attribute.
      continue;
    }
    specs.push({
      specPath,
      title,
      adjudicated:
        Object.prototype.hasOwnProperty.call(parsed.data, "hip") ||
        sections.length > 0,
      hips: parseHips(parsed.data.hip, specPath, problems),
      sections,
    });
  }

  const hipMap = new Map<number, CoverageEntry[]>();
  const attribute = (hip: number, entry: CoverageEntry): void => {
    if (!hipMap.has(hip)) {
      hipMap.set(hip, []);
    }
    hipMap.get(hip)!.push(entry);
  };

  for (const spec of specs) {
    for (const hip of spec.hips) {
      attribute(hip, {
        specPath: spec.specPath,
        title: spec.title,
        section: null,
      });
    }
    for (const section of spec.sections) {
      for (const hip of section.hips) {
        attribute(hip, {
          specPath: spec.specPath,
          title: spec.title,
          section: section.section,
        });
      }
    }
  }

  const hips: HipEntry[] = Array.from(hipMap.entries()).map(
    ([hip, coverage]) => ({ hip, coverage }),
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

  const wholeSpec = report.specs.filter((spec) => spec.hips.length > 0).length;
  const markedSections = report.specs.reduce(
    (sum, spec) => sum + spec.sections.length,
    0,
  );
  const pending = report.specs.filter((spec) => !spec.adjudicated).length;
  console.log(`Wrote HIP linkage report to ${relativeToRoot(outputFile)}`);
  console.log(`Specs scanned:        ${report.specs.length}`);
  console.log(`Specs attributed:     ${wholeSpec}`);
  console.log(`Sections attributed:  ${markedSections}`);
  console.log(`HIPs referenced:      ${report.hips.length}`);
  console.log(`Not yet adjudicated:  ${pending}`);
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
