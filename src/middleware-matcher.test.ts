// Middleware only runs where the server reads who is signed in (refactor M2). This keeps that list honest: every
// page or route that reads the user must be matched (or an expired session isn't refreshed there), and the pages
// meant to be cached for everyone must not be (or Vercel can't serve them from its edge).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "app");
const READS_USER = /getCurrentUser|getProfileLook|cookies\(\)|serverApi\(|@\/api\/supabase\/server/;

/** Must stay cached for everyone: no middleware, no user reads. */
const PUBLIC = ["/", "/guide", "/terms", "/privacy", "/login", "/try", "/precons", "/browse", "/market", "/commanders/[id]", "/api/browse", "/api/tag-tree"];

function matchers(): RegExp[] {
  const src = readFileSync(join(__dirname, "middleware.ts"), "utf8");
  const list = src.slice(src.indexOf("matcher:"));
  return [...list.matchAll(/"(\/[^"]*)"/g)].map(([, m]) => {
    const body = m.endsWith("/:path*") ? `${m.slice(0, -"/:path*".length)}(?:/.*)?` : m;
    return new RegExp(`^${body}$`);
  });
}

function routes(dir = ROOT): { path: string; file: string }[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return routes(full);
    if (!/^(page|route)\.tsx?$/.test(name)) return [];
    const path = "/" + relative(ROOT, dir).split(/[\\/]/).filter((s) => s && !s.startsWith("(")).join("/");
    return [{ path: path === "/" ? "/" : path.replace(/\/$/, ""), file: full }];
  });
}

const sample = (path: string) => path.replace(/\[[^\]]+\]/g, "0b5b5b5b-1111-4222-8333-444455556666");

describe("middleware matcher", () => {
  const ms = matchers();
  const matched = (path: string) => ms.some((m) => m.test(sample(path)));

  it("covers every page and route that reads the user", () => {
    const missing = routes()
      .filter((r) => READS_USER.test(readFileSync(r.file, "utf8")))
      .filter((r) => !matched(r.path))
      .map((r) => r.path);
    expect(missing).toEqual([]);
  });

  it("leaves the cached public pages alone", () => {
    const all = new Set(routes().map((r) => r.path));
    for (const path of PUBLIC) {
      expect(all.has(path), `${path} exists`).toBe(true);
      expect(matched(path), `${path} skips middleware`).toBe(false);
      const file = routes().find((r) => r.path === path)!.file;
      expect(READS_USER.test(readFileSync(file, "utf8")), `${path} reads no cookies`).toBe(false);
    }
  });
});
