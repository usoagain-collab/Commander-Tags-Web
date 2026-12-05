// Turns a feature module of plain functions (db, ...args) into methods with the client already filled in, so
// screens write api.decks.load(id) and never see the client.
import type { Db } from "./db";

type Fn = (db: Db, ...args: never[]) => unknown;
export type Bound<M> = { [K in keyof M]: M[K] extends (db: Db, ...args: infer A) => infer R ? (...args: A) => R : never };

export function bind<M extends Record<string, Fn>>(module: M, db: Db): Bound<M> {
  const out: Record<string, unknown> = {};
  for (const [name, fn] of Object.entries(module)) out[name] = (...args: never[]) => fn(db, ...args);
  return out as Bound<M>;
}
