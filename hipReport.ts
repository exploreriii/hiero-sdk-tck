/* eslint-disable no-console */
import fs from "fs";
import path from "path";
import matter from "gray-matter";

interface SpecReport {
  specPath: string;
  title: string;
  hips: string[];
}

interface HipReport {
  hip: string;
  specs: Array<{
    specPath: string;
    title: string;
  }>;
}

interface HipReportOutput {
  generatedAt: string;
  specs: SpecReport[];
  hips: HipReport[];
}

const root = process.cwd();
const specsRoot = path.join(root, "docs", "test-specifications");
const outputFile = path.join(root, "hip-report.json");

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

function normalizeHips(value: unknown): string[] {
  if (typeof value === "string") {
    return [value.trim()];
  }
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim());
  }
  return [];
}

function buildReport(): HipReportOutput {
  const files = collectSpecFiles(specsRoot);
  const specs: SpecReport[] = [];

  for (const fullPath of files) {
    const content = fs.readFileSync(fullPath, "utf8");
    const parsed = matter(content);
    const title =
      typeof parsed.data.title === "string"
        ? parsed.data.title
        : path.basename(fullPath);
    const hips = normalizeHips(parsed.data.hip);
    specs.push({
      specPath: path.relative(root, fullPath).replace(/\\/g, "/"),
      title,
      hips,
    });
  }

  const hipMap = new Map<string, HipReport["specs"]>();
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

  const hips: HipReport[] = Array.from(hipMap.entries()).map(
    ([hip, specs]) => ({ hip, specs }),
  );
  hips.sort((a, b) => a.hip.localeCompare(b.hip, undefined, { numeric: true }));

  return {
    generatedAt: new Date().toISOString(),
    specs,
    hips,
  };
}

function main(): void {
  const report = buildReport();
  fs.writeFileSync(outputFile, JSON.stringify(report, null, 2), "utf8");
  console.log(`✅ Wrote HIP report to ${outputFile}`);
  console.log(`📄 Specs scanned: ${report.specs.length}`);
  console.log(`💡 HIPs found: ${report.hips.length}`);
}

try {
  main();
} catch (error) {
  console.error(error);
  process.exit(1);
}
