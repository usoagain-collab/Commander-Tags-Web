// Keeps the docs readable (refactor M6): CLAUDE.md stays short (rules and pointers; history goes in docs/features/),
// every folder under src/ with 5 or more source files has a README.md, and the paths CLAUDE.md, the architecture
// doc and those READMEs name in backticks still exist.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const REPO = join(__dirname, "..");
const SRC = __dirname;
const MIN_FILES = 5;

function folders(dir: string): string[] {
  const out = [dir];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...folders(path));
  }
  return out;
}

function sourceCount(dir: string): number {
  return readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f)).length;
}

const featureFolders = folders(SRC).filter((d) => sourceCount(d) >= MIN_FILES);
const docs = [
  join(REPO, "CLAUDE.md"),
  join(REPO, "docs", "architecture.md"),
  join(REPO, "docs", "features", "README.md"),
  ...featureFolders.map((d) => join(d, "README.md")).filter(existsSync),
];

/** Backticked repo paths like `src/core/deck/model.ts` or `docs/features/` (globs and placeholders skipped). */
function namedPaths(text: string): string[] {
  const found = text.match(/`((?:src|docs|scripts|e2e|supabase|engine-cards|perf|prototype|\.github)\/[^`\s]*)`/g) ?? [];
  return found
    .map((m) => m.slice(1, -1).replace(/[:#].*$/, ""))
    .filter((p) => !/[*<>]/.test(p));
}

describe("docs", () => {
  it("CLAUDE.md is under 200 lines", () => {
    const lines = readFileSync(join(REPO, "CLAUDE.md"), "utf8").split("\n").length;
    expect(lines).toBeLessThan(200);
  });

  it("every folder with 5+ source files has a README", () => {
    const missing = featureFolders.filter((d) => !existsSync(join(d, "README.md"))).map((d) => relative(REPO, d));
    expect(missing).toEqual([]);
  });

  it("paths named in CLAUDE.md, the architecture doc and folder READMEs exist", () => {
    const broken: string[] = [];
    for (const doc of docs) {
      for (const p of namedPaths(readFileSync(doc, "utf8"))) {
        if (!existsSync(join(REPO, p)) && !existsSync(join(dirname(doc), p))) broken.push(`${relative(REPO, doc)}: ${p}`);
      }
    }
    expect(broken).toEqual([]);
  });
});
