import { describe, expect, it } from "vitest";
import { keepPrintings, keepSplits, toSavePayload, type CardSummary, type Change, type Plan } from "./model";
import type { ChosenPrinting } from "./printing";
import { splitParts } from "./splits";
import { applyToNow, planScanAdd, planScanUndo, type DeckNow } from "./scan-adds";

const card = (name: string): CardSummary => ({
  oracle_id: name.toLowerCase(),
  name,
  mana_cost: null,
  mana_value: 0,
  type_line: "Basic Land — " + name,
  color_identity: [],
  image_normal: null,
  image_art_crop: null,
  price_usd: null,
  edhrec_rank: null,
  commander_legal: true,
  game_changer: false,
  max_copies: 99,
  can_be_commander: false,
  layout: "normal",
  counts_as_land: true,
});
const print = (number: string, foil = false): ChosenPrinting => ({
  id: `msh-${number}`,
  set: "msh",
  set_name: "Marvel Super Heroes",
  number,
  illustration_id: `art-${number}`,
  finishes: ["nonfoil", "foil"],
  usd: 0.1,
  usd_foil: 0.5,
  usd_etched: null,
  foil,
});
const PLAINS = card("Plains");
const MOUNTAIN = card("Mountain");
const KEY = (c: CardSummary) => `main|${c.oracle_id}`;

/** A stand-in for the editor's store: `now` changes at once with every edit (the store's nowRef), and the
 *  history keeps each Change for Ctrl+Z. */
function deck() {
  const d = { now: { entries: {}, categories: {}, printings: {}, splits: {} } as DeckNow, past: [] as Change[], saved: [] as ReturnType<typeof toSavePayload>[] };
  const run = (plan: Plan) => {
    if (!plan.ok) return false;
    const change = keepSplits(keepPrintings(plan.change, d.now.printings), d.now.splits);
    d.now = applyToNow(d.now, change);
    d.past.push(change);
    d.saved.push(toSavePayload(change));
    return true;
  };
  /** One scanned copy in, with its takeback (as the deck page's addScanned does). */
  const scan = (c: CardSummary, p: ChosenPrinting) => {
    run(planScanAdd(d.now, c, "main", p));
    return async () => {
      run(planScanUndo(d.now, c, "main", p));
    };
  };
  const undo = () => {
    const change = d.past.pop()!;
    d.now = applyToNow(d.now, change, "back");
  };
  /** The copies of a row, printing number by printing number. */
  const copies = (c: CardSummary) =>
    Object.fromEntries(
      splitParts(d.now.entries[KEY(c)] ?? 0, d.now.printings[KEY(c)], d.now.splits[KEY(c)]).map((p) => [p.printing?.number ?? "default", p.quantity]),
    );
  return { d, run, scan, undo, copies };
}

describe("scanned copies keep their printing (bug 1, Dec 12, 2026)", () => {
  it("puts later copies in another printing in the row's mixed copies", () => {
    const t = deck();
    for (const n of ["287", "288", "287", "288", "287", "288"]) t.scan(PLAINS, print(n));
    expect(t.d.now.entries[KEY(PLAINS)]).toBe(6);
    expect(t.d.now.printings[KEY(PLAINS)].number).toBe("287");
    expect(t.copies(PLAINS)).toEqual({ "287": 3, "288": 3 });
    // each scan is one Change: the split rides along with the count, and is saved with it
    expect(t.d.past).toHaveLength(6);
    expect(t.d.saved[1].splits).toEqual([{ oracle_id: "plains", board: "main", split: [{ printing: print("288"), quantity: 1 }] }]);
  });

  it("treats foil as another printing", () => {
    const t = deck();
    t.scan(PLAINS, print("287"));
    t.scan(PLAINS, print("287", true));
    expect(t.d.now.splits[KEY(PLAINS)]).toEqual([{ printing: print("287", true), quantity: 1 }]);
  });

  it("Ctrl+Z undoes one scan, split and all", () => {
    const t = deck();
    t.scan(PLAINS, print("287"));
    t.scan(PLAINS, print("288"));
    t.undo();
    expect(t.d.now.entries[KEY(PLAINS)]).toBe(1);
    expect(t.d.now.splits[KEY(PLAINS)]).toBeUndefined();
    t.undo();
    expect(t.d.now.entries[KEY(PLAINS)]).toBeUndefined();
    expect(t.d.now.printings[KEY(PLAINS)]).toBeUndefined();
  });

  it("a takeback removes that copy, in its own printing", async () => {
    const t = deck();
    t.scan(PLAINS, print("287"));
    const second = t.scan(PLAINS, print("288"));
    t.scan(PLAINS, print("287"));
    await second();
    expect(t.copies(PLAINS)).toEqual({ "287": 2 });
    expect(t.d.saved.at(-1)?.splits).toEqual([{ oracle_id: "plains", board: "main", split: null }]);
  });

  it("taking back the row's first copy leaves the other printing's copies right", async () => {
    const t = deck();
    const first = t.scan(PLAINS, print("287"));
    t.scan(PLAINS, print("288"));
    await first();
    expect(t.copies(PLAINS)).toEqual({ "288": 1 });
  });

  it("taking out the last copy takes the split with it, and Ctrl+Z brings both back", async () => {
    const t = deck();
    t.scan(PLAINS, print("287"));
    t.scan(PLAINS, print("288"));
    t.run(planScanUndo(t.d.now, PLAINS, "main", print("287")));
    t.run(planScanUndo(t.d.now, PLAINS, "main", print("288")));
    expect(t.d.now.entries[KEY(PLAINS)]).toBeUndefined();
    expect(t.d.now.splits[KEY(PLAINS)]).toBeUndefined();
    t.undo();
    expect(t.copies(PLAINS)).toEqual({ "288": 1 });
  });

  it("a background swap moves its copy to the checked printing when the row has other copies", async () => {
    const t = deck();
    t.scan(MOUNTAIN, print("291"));
    t.scan(MOUNTAIN, print("291"));
    const guess = t.scan(MOUNTAIN, print("291"));
    // the printing check says the third copy is 292: its own takeback, then the new printing in
    await guess();
    t.scan(MOUNTAIN, print("292"));
    expect(t.copies(MOUNTAIN)).toEqual({ "291": 2, "292": 1 });
  });
});

describe("a swap's takeback can't act on a stale count (bug 2, Dec 12, 2026)", () => {
  it("an add arriving between a swap's undo and its re-add doesn't lose a copy", async () => {
    const t = deck();
    // Mountains 1 to 3, the third one's printing still being checked
    t.scan(MOUNTAIN, print("291"));
    t.scan(MOUNTAIN, print("291"));
    const third = t.scan(MOUNTAIN, print("291"));
    // the swap starts, then the 4th Mountain lands (no redraw in between), then the swap's undo and re-add run
    const swap = (async () => {
      await Promise.resolve();
      await third();
      await Promise.resolve();
      t.scan(MOUNTAIN, print("292"));
    })();
    t.scan(MOUNTAIN, print("291"));
    await swap;
    t.scan(MOUNTAIN, print("291"));
    expect(t.d.now.entries[KEY(MOUNTAIN)]).toBe(5);
    expect(t.copies(MOUNTAIN)).toEqual({ "291": 4, "292": 1 });
    // what was saved ends at 5 too (each save sends the row's count)
    const counts = t.d.saved.flatMap((s) => s.rows.map((r) => r.quantity));
    expect(counts.at(-1)).toBe(5);
  });

  it("the takeback is one less than the deck has when it runs, not when the copy came in", async () => {
    const t = deck();
    const first = t.scan(MOUNTAIN, print("291"));
    t.scan(MOUNTAIN, print("291"));
    t.scan(MOUNTAIN, print("291"));
    await first();
    expect(t.d.saved.at(-1)?.rows).toEqual([{ oracle_id: "mountain", board: "main", quantity: 2 }]);
  });
});
