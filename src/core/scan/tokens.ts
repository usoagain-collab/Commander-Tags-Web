// Token printings the deck scanner won't add on its own (Dec 12, 2026: a "Punchcard // Punchcard" token from TECL
// was added with no card under the camera). Scryfall marks them three ways: the set's type, the card's layout, and
// a type line of "Card" (helper cards such as Punchcard). The catalog on R2 has none of these, so the check runs on
// the Scryfall card the deck scanner fetches anyway.
const TOKEN_SET_TYPES = new Set(["token", "memorabilia"]);
const TOKEN_LAYOUTS = new Set(["token", "double_faced_token"]);

export type TokenFacts = { set_type?: string | null; layout?: string | null; type_line?: string | null };

export function isTokenPrint(c: TokenFacts): boolean {
  if (c.set_type && TOKEN_SET_TYPES.has(c.set_type)) return true;
  if (c.layout && TOKEN_LAYOUTS.has(c.layout)) return true;
  // "Card", "Card // Card": a type word real cards never have
  return !!c.type_line && c.type_line.split("//").some((face) => /(^|\s)Card(\s|$)/.test(face.split("—")[0].trim()));
}
