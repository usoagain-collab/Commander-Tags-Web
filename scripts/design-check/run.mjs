// Design check: runs the unslop-anything detector (detect.cjs, vendored, MIT)
// over src/ and reports only the findings a change adds.
//
//   node scripts/design-check/run.mjs                 every finding in src/ (local look)
//   node scripts/design-check/run.mjs --base origin/main   only findings new since that ref
//
// New critical or noticeable findings fail the check (exit 1). New minor ones are
// warnings. Old findings never fail it, so the check can go on before the old ones
// are cleaned up. Silence a checked false positive with a comment on the line or the
// line above: unslop-anything-ignore <rule-id>. Project-wide exceptions live in
// .unslop-anything/config.json.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const detector = path.join(here, "detect.cjs");
const FAILS = new Set(["critical", "noticeable"]);

function scan(dir) {
  let out;
  try {
    out = execFileSync(process.execPath, [detector, "src", "--platform", "web", "--json"], {
      cwd: dir,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (e) {
    // Exit 2 means "findings", which is the normal case here.
    if (e.status !== 2) throw e;
    out = e.stdout;
  }
  const parsed = JSON.parse(out);
  return (parsed.findings ?? parsed).map((f) => ({ ...f, file: f.file.split(path.sep).join("/") }));
}

// A finding is the same finding when its rule, file and line text match, so moving
// code up or down a file doesn't make it new. A second pass ignores the file, so code
// moved to another file (a split) doesn't make it new either, as long as the old copy is gone.
const key = (f) => `${f.rule}|${f.file}|${f.snippet.trim().replace(/\s+/g, " ")}`;
const looseKey = (f) => `${f.rule}|${f.snippet.trim().replace(/\s+/g, " ")}`;

function take(pool, keyOf) {
  const left = new Map();
  for (const f of pool) left.set(keyOf(f), (left.get(keyOf(f)) ?? 0) + 1);
  return {
    left,
    has(f) {
      const n = left.get(keyOf(f)) ?? 0;
      if (n === 0) return false;
      left.set(keyOf(f), n - 1);
      return true;
    },
  };
}

function newSince(base, head) {
  const exact = take(base, key);
  const unmatched = head.filter((f) => !exact.has(f));
  // Base findings no exact match used up, available for moved code.
  const rest = base.filter((f) => {
    const n = exact.left.get(key(f)) ?? 0;
    if (n > 0) {
      exact.left.set(key(f), n - 1);
      return true;
    }
    return false;
  });
  const moved = take(rest, looseKey);
  return unmatched.filter((f) => !moved.has(f));
}

const esc = (s) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");

function report(findings, label) {
  if (!findings.length) {
    console.log(`Design check: no ${label}findings.`);
    return;
  }
  console.log(`Design check: ${findings.length} ${label}finding${findings.length === 1 ? "" : "s"}.\n`);
  for (const f of findings) {
    console.log(`${f.severity.padEnd(10)} ${f.rule.padEnd(20)} ${f.file}:${f.line}`);
    console.log(`           ${f.message}`);
    console.log(`           Fix: ${f.fix}\n`);
    if (process.env.GITHUB_ACTIONS) {
      const level = FAILS.has(f.severity) ? "error" : "warning";
      console.log(`::${level} file=${f.file},line=${f.line},title=${esc(`Design: ${f.rule}`)}::${esc(`${f.message} Fix: ${f.fix}`)}`);
    }
  }
}

const baseAt = process.argv.indexOf("--base");
const head = scan(root);

if (baseAt === -1) {
  report(head, "");
  process.exit(0);
}

const ref = process.argv[baseAt + 1];
const tmp = mkdtempSync(path.join(tmpdir(), "design-base-"));
let base;
try {
  execFileSync("git", ["worktree", "add", "--detach", "--quiet", tmp, ref], { cwd: root, stdio: "inherit" });
  base = scan(tmp);
} finally {
  execFileSync("git", ["worktree", "remove", "--force", tmp], { cwd: root, stdio: "inherit" });
  rmSync(tmp, { recursive: true, force: true });
}

const added = newSince(base, head);
report(added, "new ");
console.log(`(${head.length} findings in src/ now, ${base.length} on ${ref}.)`);
process.exit(added.some((f) => FAILS.has(f.severity)) ? 1 : 0);
