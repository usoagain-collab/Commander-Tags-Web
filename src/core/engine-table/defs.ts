// Playtester alpha: printed card rows (card_faces) plus a compiler script become the engine's CardDef.

import { face } from "@/lib/engine/cards";
import { validateScript } from "@/lib/engine/lang/validate";
import type { CardDef, Color, Layout } from "@/lib/engine/types";

/** One card as the server sends it to the table: printed faces, the raw script (null = manual card), its picture. */
export type GameCard = {
  oracleId: string;
  name: string;
  layout: string;
  faces: FaceRow[];
  script: unknown | null;
  image: string | null;
};
export type FaceRow = {
  name: string;
  mana_cost: string | null;
  type_line: string | null;
  oracle_text: string | null;
  power: string | null;
  toughness: string | null;
  loyalty: string | null;
  defense: string | null;
  colors: string[] | null;
};
export type GameDeck = { id: string; name: string; commanders: { card: GameCard; quantity: number }[]; cards: { card: GameCard; quantity: number }[] };

const LAYOUTS = new Set(["normal", "split", "flip", "transform", "modal_dfc", "adventure", "room", "meld", "prototype", "saga", "class", "case", "leveler", "omen", "token", "emblem", "prepare"]);
const COLORS = new Set(["W", "U", "B", "R", "G"]);

/** The engine's card, and why its script was set aside (it then plays as a manual card). */
export function cardDef(c: GameCard): { def: CardDef; error?: string } {
  const rows = c.faces.length ? c.faces : [{ name: c.name, mana_cost: null, type_line: "", oracle_text: "", power: null, toughness: null, loyalty: null, defense: null, colors: null }];
  const faces = rows.map((f) =>
    face({
      name: f.name,
      typeLine: f.type_line ?? "",
      manaCost: f.mana_cost || null,
      oracleText: f.oracle_text ?? "",
      power: f.power,
      toughness: f.toughness,
      loyalty: f.loyalty,
      defense: f.defense,
      ...(f.colors ? { colors: f.colors.filter((x) => COLORS.has(x)) as Color[] } : {}),
    }),
  );
  const layout = (LAYOUTS.has(c.layout) ? c.layout : "normal") as Layout;
  if (c.script == null) return { def: { oracleId: c.oracleId, layout, faces, script: null } };
  const v = validateScript(c.script, { name: c.name, faces: faces.length });
  if (!v.ok) return { def: { oracleId: c.oracleId, layout, faces, script: null }, error: `${c.name}: script failed its check, playing it by hand` };
  return { def: { oracleId: c.oracleId, layout, faces, script: v.script } };
}

export function deckDefs(d: GameDeck): { commanders: CardDef[]; deck: CardDef[]; errors: string[] } {
  const errors: string[] = [];
  const one = (c: GameCard) => {
    const r = cardDef(c);
    if (r.error) errors.push(r.error);
    return r.def;
  };
  const commanders = d.commanders.map((x) => one(x.card));
  const deck = d.cards.flatMap((x) => {
    const def = one(x.card);
    return Array<CardDef>(x.quantity).fill(def);
  });
  return { commanders, deck, errors };
}
