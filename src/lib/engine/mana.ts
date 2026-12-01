// Mana costs, pools and payment.
// Pays generic, colored, colorless ({C}), hybrid ({W/B}) and Phyrexian ({W/P}) symbols, and {X} once X is chosen.
// A Phyrexian symbol is parsed as its colored mana (107.4f); paying 2 life for it instead is decided at the
// payment step (play.ts, `withPhyrexianLife`). Snow costs are refused as "not yet" until a card needs them.

import type { Color, ManaPool, ManaType } from "./types";

export const COLORS: Color[] = ["W", "U", "B", "R", "G"];
export const MANA_TYPES: ManaType[] = ["W", "U", "B", "R", "G", "C"];

export type ParsedCost = {
  generic: number;
  symbols: Record<ManaType, number>; // colored and {C} symbols
  hybrid: ManaType[][]; // one entry per hybrid symbol: the colors that can pay it
  /** 107.4e (engine 0.33.0): monocolored hybrid symbols ({2/B}): each is paid with one mana of its color or two generic. */
  twoHybrid?: ManaType[];
  x: number; // how many {X} symbols (X is chosen while casting, 601.2b)
  unsupported: string[]; // symbols this engine can't pay yet
};

export function emptyPool(): ManaPool {
  return { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
}

export function poolTotal(pool: ManaPool): number {
  return MANA_TYPES.reduce((n, t) => n + pool[t], 0);
}

export function parseCost(cost: string | null): ParsedCost {
  const out: ParsedCost = { generic: 0, symbols: emptyPool(), hybrid: [], x: 0, unsupported: [] };
  if (!cost) return out;
  for (const m of cost.matchAll(/\{([^}]+)\}/g)) {
    const sym = m[1];
    if (/^\d+$/.test(sym)) out.generic += Number(sym);
    else if ((MANA_TYPES as string[]).includes(sym)) out.symbols[sym as ManaType] += 1;
    else if (sym === "X") out.x += 1;
    else if (/^[WUBRG]\/[WUBRG]$/.test(sym)) out.hybrid.push(sym.split("/") as ManaType[]);
    else if (/^2\/[WUBRG]$/.test(sym)) out.twoHybrid = [...(out.twoHybrid ?? []), sym[2] as ManaType];
    // 107.4f: paid with mana, one of its color(s); the 2-life way is taken off the cost string first
    else if (/^[WUBRG](\/[WUBRG])?\/P$/.test(sym)) {
      const colors = sym.split("/").slice(0, -1) as ManaType[];
      if (colors.length === 1) out.symbols[colors[0]] += 1;
      else out.hybrid.push(colors);
    }
    else out.unsupported.push(`{${sym}}`);
  }
  return out;
}

/** 107.4f: how many Phyrexian mana symbols a cost has. */
export function phyrexianCount(cost: string): number {
  return (cost.match(/\{[WUBRG](\/[WUBRG])?\/P\}/g) ?? []).length;
}

/** The cost with its first `n` Phyrexian symbols taken out (each is paid with 2 life instead, 107.4f). */
export function withPhyrexianLife(cost: string, n: number): string {
  let left = n;
  return cost.replace(/\{[WUBRG](\/[WUBRG])?\/P\}/g, (m) => (left-- > 0 ? "" : m));
}

/** The cost with X replaced by its value (107.3a), as a cost string. */
export function costWithX(cost: string, x: number): string {
  if (!cost.includes("{X}")) return cost;
  const xs = (cost.match(/\{X\}/g) ?? []).length;
  const rest = cost.replace(/\{X\}/g, "");
  return addGeneric(rest, x * xs);
}

/** Adds (or with a negative amount, removes) generic mana from a cost string; generic never goes below 0. */
export function addGeneric(cost: string, amount: number): string {
  const p = parseCost(cost);
  const generic = Math.max(0, p.generic + amount);
  const others = cost.replace(/\{\d+\}/g, "");
  return (generic > 0 ? `{${generic}}` : "") + others;
}

/**
 * 609.4b (engine 0.18.0): spending mana as though it were mana of any color. Any mana can then pay a colored
 * or colored-hybrid symbol, which is the same as paying generic; {C} still needs colorless mana (107.4c).
 */
export function anyColorCost(p: ParsedCost): ParsedCost {
  const symbols = { ...p.symbols };
  let generic = p.generic;
  for (const c of COLORS) {
    generic += symbols[c];
    symbols[c] = 0;
  }
  // hybrid symbols are all of colors ({W/U}, a Phyrexian {G/U/P}), so each becomes one generic too
  const { twoHybrid: two, ...rest } = p;
  return { ...rest, generic: generic + p.hybrid.length + (two?.length ?? 0), symbols, hybrid: [] };
}

/** 609.4b (engine 0.26.0): "mana of any type can be spent": every symbol, {C} included, can be paid by any mana. */
export function anyTypeCost(p: ParsedCost): ParsedCost {
  const c = anyColorCost(p);
  return { ...c, generic: c.generic + c.symbols.C, symbols: { ...c.symbols, C: 0 } };
}

export function isFreeCost(p: ParsedCost): boolean {
  return p.generic === 0 && p.hybrid.length === 0 && !p.twoHybrid?.length && Object.values(p.symbols).every((n) => n === 0);
}

/** Mana value (202.3): X counts 0, hybrid {2/W} counts its largest part. */
export function manaValue(cost: string | null): number {
  if (!cost) return 0;
  let total = 0;
  for (const m of cost.matchAll(/\{([^}]+)\}/g)) {
    const sym = m[1];
    if (/^\d+$/.test(sym)) total += Number(sym);
    else if (sym === "X" || sym === "Y" || sym === "Z") total += 0;
    else {
      const parts = sym.split("/").map((p) => (/^\d+$/.test(p) ? Number(p) : 1));
      total += Math.max(...parts);
    }
  }
  return total;
}

/** 305.6: a land with a basic land type has "{T}: Add [that mana]". One ability per type, in WUBRG order. */
const BASIC_TYPE_MANA: Record<string, Color> = { Plains: "W", Island: "U", Swamp: "B", Mountain: "R", Forest: "G" };

export function intrinsicMana(subtypes: string[]): ManaType[] {
  return COLORS.filter((c) => subtypes.some((t) => BASIC_TYPE_MANA[t] === c));
}

/**
 * Pays `cost` from a fixed pool. Colored and {C} symbols first, then hybrid symbols (trying each way, so a
 * payment is found whenever one exists), then generic from what's left ({C} first, then WUBRG).
 */
export function payFromPool(pool: ManaPool, cost: ParsedCost): ManaPool | null {
  for (const v of costVariants(cost)) {
    const r = payFromPoolOne(pool, v);
    if (r) return r;
  }
  return null;
}

/**
 * 107.4e (engine 0.33.0): the plain costs a cost with monocolored hybrid symbols stands for, the colored way first
 * ({2/B}{2/B}: {B}{B}, {2}{B}, {4}). A cost without them is its own only variant.
 */
export function costVariants(cost: ParsedCost): ParsedCost[] {
  const two = cost.twoHybrid ?? [];
  if (!two.length) return [cost];
  const { twoHybrid: _t, ...base } = cost;
  void _t;
  let out: ParsedCost[] = [base];
  for (const c of two) out = out.flatMap((v) => [{ ...v, symbols: { ...v.symbols, [c]: v.symbols[c] + 1 } }, { ...v, generic: v.generic + 2 }]);
  return out;
}

function payFromPoolOne(pool: ManaPool, cost: ParsedCost): ManaPool | null {
  if (cost.unsupported.length) return null;
  const left = { ...pool };
  for (const t of MANA_TYPES) {
    left[t] -= cost.symbols[t];
    if (left[t] < 0) return null;
  }
  const payHybrid = (i: number, p: ManaPool): ManaPool | null => {
    if (i === cost.hybrid.length) return payGeneric(p, cost.generic);
    for (const c of cost.hybrid[i]) {
      if (p[c] <= 0) continue;
      const r = payHybrid(i + 1, { ...p, [c]: p[c] - 1 });
      if (r) return r;
    }
    return null;
  };
  return payHybrid(0, left);
}

function payGeneric(pool: ManaPool, amount: number): ManaPool | null {
  const left = { ...pool };
  let generic = amount;
  for (const t of ["C", ...COLORS] as ManaType[]) {
    const use = Math.min(generic, left[t]);
    left[t] -= use;
    generic -= use;
  }
  return generic === 0 ? left : null;
}

/** One way an object can make mana by tapping: an ability index and the mana it adds. */
export type ManaOption = {
  ability: number;
  bundle: ManaType[];
  /** The mana the ability costs besides {T} (a Signet's {1}, a filter land's {W/U}), paid from the pool (605). */
  cost?: string;
  /** The ability does something else as it resolves (a pain land's damage): auto-pay uses it only when it must. */
  effect?: boolean;
};

/**
 * An untapped object that can help pay. `options` are its mana abilities whose only cost is {T}
 * (auto-pay never sacrifices anything). `convoke` is set for creatures that can be tapped for convoke
 * (702.51a): the colors they can pay; a colorless creature pays generic only.
 */
export type ManaSource = { object: number; options: ManaOption[]; convoke?: Color[] };

/** One source in a payment plan. `paid` is the mana taken from the pool for the ability's own cost, if it has one. */
export type PayStep = { object: number; ability: number; bundle: ManaType[]; convoke?: boolean; paid?: ManaPool };

type Slot = { source: number; colors: ManaType[] };

/**
 * Auto-pay (engine-design.md section 4): which sources to tap, and for which mana, so the pool plus that
 * mana pays the cost. Mana already in the pool is used first; the fewest sources are tapped; convoke
 * creatures are used only when lands and rocks aren't enough.
 * Returns null when no choice of sources pays the cost.
 */
export function planAutoPay(pool: ManaPool, cost: ParsedCost, sources: ManaSource[]): PayStep[] | null {
  for (const v of costVariants(cost)) {
    const r = planAutoPayOne(pool, v, sources);
    if (r) return r;
  }
  return null;
}

function planAutoPayOne(pool: ManaPool, cost: ParsedCost, sources: ManaSource[]): PayStep[] | null {
  if (cost.unsupported.length) return null;
  const only = (keep: (o: ManaOption) => boolean) => sources.map((src) => ({ ...src, options: src.options.filter(keep) }));
  // Abilities that only add mana first; then ones that also do something (pain lands, Talismans); then mana
  // abilities that cost mana (Signets, filter lands), which turn mana from other sources into other mana.
  const plain = basicPlan(pool, cost, only((o) => !o.cost && !o.effect));
  if (plain) return plain;
  const free = only((o) => !o.cost);
  if (sources.some((src) => src.options.some((o) => o.effect && !o.cost))) {
    const r = basicPlan(pool, cost, free);
    if (r) return r;
  }
  const filters: { source: number; option: ManaOption }[] = [];
  sources.forEach((src, i) => src.options.forEach((o) => o.cost && filters.push({ source: i, option: o })));
  if (!filters.length) return null;
  const sets: (typeof filters)[] = filters.map((f) => [f]);
  for (let a = 0; a < filters.length; a++) for (let b = a + 1; b < filters.length; b++) if (filters[a].source !== filters[b].source) sets.push([filters[a], filters[b]]);
  for (const set of sets) {
    const used = new Set(set.map((f) => f.source));
    const rest = free.filter((_, i) => !used.has(i));
    let pool2 = pool;
    let cost2 = cost;
    for (const f of set) {
      pool2 = addToPool(pool2, f.option.bundle);
      cost2 = sumCosts(cost2, parseCost(f.option.cost!));
    }
    const base = basicPlan(pool2, cost2, rest);
    if (!base) continue;
    // The plan holds only if each ability's own cost can be paid when it is activated: base mana first, then
    // the filters in some order, each paid from what's in the pool at that moment.
    let after = pool;
    for (const st of base) after = addToPool(after, st.bundle);
    for (const order of set.length === 2 ? [set, [set[1], set[0]]] : [set]) {
      const paid = activateInOrder(after, order.map((f) => ({ cost: parseCost(f.option.cost!), bundle: f.option.bundle })), cost);
      if (!paid) continue;
      return [...base, ...order.map((f, k) => ({ object: sources[f.source].object, ability: f.option.ability, bundle: f.option.bundle, paid: paid[k] }))];
    }
  }
  return null;
}

/** Adds two costs together (an ability's own cost on top of the cost being paid). */
export function sumCosts(a: ParsedCost, b: ParsedCost): ParsedCost {
  const symbols = { ...a.symbols };
  for (const t of MANA_TYPES) symbols[t] += b.symbols[t];
  const two = [...(a.twoHybrid ?? []), ...(b.twoHybrid ?? [])];
  return { generic: a.generic + b.generic, symbols, hybrid: [...a.hybrid, ...b.hybrid], x: a.x + b.x, unsupported: [...a.unsupported, ...b.unsupported], ...(two.length ? { twoHybrid: two } : {}) };
}

/** Every pool that can be left after paying `cost` from `pool` (each different way to pay), deduplicated. */
export function paymentsFrom(pool: ManaPool, cost: ParsedCost): ManaPool[] {
  if (cost.twoHybrid?.length) return costVariants(cost).flatMap((v) => paymentsFrom(pool, v));
  if (cost.unsupported.length) return [];
  const left = { ...pool };
  for (const t of MANA_TYPES) {
    left[t] -= cost.symbols[t];
    if (left[t] < 0) return [];
  }
  const dedupe = (pools: ManaPool[]) => {
    const seen = new Set<string>();
    return pools.filter((p) => {
      const k = MANA_TYPES.map((t) => p[t]).join(",");
      return seen.has(k) ? false : (seen.add(k), true);
    });
  };
  let pools: ManaPool[] = [left];
  for (const h of cost.hybrid) pools = dedupe(pools.flatMap((p) => h.filter((c) => p[c] > 0).map((c) => ({ ...p, [c]: p[c] - 1 }))));
  for (let g = 0; g < cost.generic; g++) pools = dedupe(pools.flatMap((p) => MANA_TYPES.filter((c) => p[c] > 0).map((c) => ({ ...p, [c]: p[c] - 1 }))));
  return pools;
}

/** Activates mana abilities with their own costs in order, then checks the final cost can be paid. Returns what each paid. */
function activateInOrder(pool: ManaPool, steps: { cost: ParsedCost; bundle: ManaType[] }[], cost: ParsedCost): ManaPool[] | null {
  if (!steps.length) return payFromPool(pool, cost) ? [] : null;
  const [first, ...rest] = steps;
  for (const left of paymentsFrom(pool, first.cost)) {
    const tail = activateInOrder(addToPool(left, first.bundle), rest, cost);
    if (tail) {
      const paid = { ...pool };
      for (const t of MANA_TYPES) paid[t] = pool[t] - left[t];
      return [paid, ...tail];
    }
  }
  return null;
}

function basicPlan(pool: ManaPool, cost: ParsedCost, sources: ManaSource[]): PayStep[] | null {
  const mana = sources.filter((s) => s.options.length > 0);
  const convoke = sources.filter((s) => s.convoke);
  return plan(pool, cost, mana, false) ?? (convoke.length ? plan(pool, cost, [...mana, ...convoke.filter((c) => !mana.includes(c))], true) : null);
}

function plan(pool: ManaPool, cost: ParsedCost, sources: ManaSource[], useConvoke: boolean): PayStep[] | null {
  // What the pool covers first.
  const left = { ...pool };
  const reqs: ManaType[][] = [];
  for (const t of MANA_TYPES) {
    const fromPool = Math.min(left[t], cost.symbols[t]);
    left[t] -= fromPool;
    for (let i = fromPool; i < cost.symbols[t]; i++) reqs.push([t]);
  }
  for (const h of cost.hybrid) {
    const c = h.filter((x) => left[x] > 0).sort((a, b) => left[b] - left[a])[0];
    if (c) left[c] -= 1;
    else reqs.push(h);
  }
  const leftover = MANA_TYPES.reduce((n, t) => n + left[t], 0);
  const genericNeed = Math.max(0, cost.generic - leftover);

  // Slots: one per mana a source can add. A source with several single-mana options is one slot of any of
  // those colors; a fixed bundle ({C}{C}) is one slot per mana.
  const slots: Slot[] = [];
  const isConvoke = (i: number) => useConvoke && !!sources[i].convoke && sources[i].options.length === 0;
  sources.forEach((src, i) => {
    if (isConvoke(i)) {
      slots.push({ source: i, colors: src.convoke ?? [] });
      return;
    }
    if (src.options.length === 1) for (const m of src.options[0].bundle) slots.push({ source: i, colors: [m] });
    else if (src.options.every((o) => o.bundle.length === 1)) slots.push({ source: i, colors: [...new Set(src.options.map((o) => o.bundle[0]))] });
    else for (const m of src.options[0].bundle) slots.push({ source: i, colors: [m] });
  });

  // Bipartite matching: each colored requirement gets its own slot (augmenting paths).
  const ownerOf = new Array<number>(slots.length).fill(-1);
  let seen: boolean[] = [];
  const fits = (slot: Slot, r: number) => slot.colors.some((c) => reqs[r].includes(c));
  const assign = (r: number): boolean => {
    for (let k = 0; k < slots.length; k++) {
      if (seen[k] || !fits(slots[k], r)) continue;
      seen[k] = true;
      if (ownerOf[k] === -1 || assign(ownerOf[k])) {
        ownerOf[k] = r;
        return true;
      }
    }
    return false;
  };
  for (let r = 0; r < reqs.length; r++) {
    seen = new Array<boolean>(slots.length).fill(false);
    if (!assign(r)) return null;
  }

  const tapped = new Set<number>();
  slots.forEach((sl, k) => ownerOf[k] >= 0 && tapped.add(sl.source));
  // Generic: free slots of sources already tapped, then more sources, biggest first.
  let generic = genericNeed;
  slots.forEach((sl, k) => {
    if (generic > 0 && ownerOf[k] === -1 && tapped.has(sl.source)) {
      ownerOf[k] = -2;
      generic--;
    }
  });
  if (generic > 0) {
    const bySource = new Map<number, number[]>();
    slots.forEach((sl, k) => {
      if (ownerOf[k] === -1 && !tapped.has(sl.source)) bySource.set(sl.source, [...(bySource.get(sl.source) ?? []), k]);
    });
    // Least waste first (a {C}{C} rock isn't tapped for one generic), then the bigger source, then in order.
    const need = generic;
    const waste = (n: number) => Math.max(0, n - need);
    const order = [...bySource.entries()].sort((a, b) => Number(isConvoke(a[0])) - Number(isConvoke(b[0])) || waste(a[1].length) - waste(b[1].length) || b[1].length - a[1].length || a[0] - b[0]);
    for (const [src, ks] of order) {
      if (generic <= 0) break;
      tapped.add(src);
      for (const k of ks) {
        if (generic <= 0) break;
        ownerOf[k] = -2;
        generic--;
      }
    }
  }
  if (generic > 0) return null;

  const out: PayStep[] = [];
  for (const i of [...tapped].sort((a, b) => a - b)) {
    const src = sources[i];
    const mySlots = slots.map((sl, k) => [sl, k] as const).filter(([sl]) => sl.source === i);
    if (isConvoke(i)) {
      const [sl, k] = mySlots[0];
      const r = ownerOf[k];
      const color = r >= 0 ? sl.colors.find((c) => reqs[r].includes(c))! : "C";
      out.push({ object: src.object, ability: -1, bundle: [color], convoke: true });
      continue;
    }
    if (src.options.length > 1 && src.options.every((o) => o.bundle.length === 1)) {
      const [sl, k] = mySlots[0];
      const r = ownerOf[k];
      const color = r >= 0 ? sl.colors.find((c) => reqs[r].includes(c))! : sl.colors[0];
      const opt = src.options.find((o) => o.bundle[0] === color)!;
      out.push({ object: src.object, ability: opt.ability, bundle: opt.bundle });
    } else out.push({ object: src.object, ability: src.options[0].ability, bundle: src.options[0].bundle });
  }
  return out;
}

export function addToPool(pool: ManaPool, bundle: ManaType[]): ManaPool {
  const out = { ...pool };
  for (const m of bundle) out[m] += 1;
  return out;
}

/** Reads "{G}{G}" (mana to add) into a bundle. */
export function bundleOf(mana: string): ManaType[] {
  return [...mana.matchAll(/\{([WUBRGC])\}/g)].map((m) => m[1] as ManaType);
}
