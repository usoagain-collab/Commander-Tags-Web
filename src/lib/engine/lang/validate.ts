// The schema check for card scripts (docs/card-language.md). Every script goes through here before the
// engine reads it. A bad script is refused with a list of clear errors, each with the path to the problem
// ("faces[0].abilities[1].effect[2].draw.player: ..."). It checks:
//   - the language version, the top-level shape, one entry per printed face;
//   - every ability kind and keyword, and the fields each one takes;
//   - every effect step against the block table (`blocks.ts`): known block, known fields, required fields;
//   - expressions, selectors, conditions, costs and mana;
//   - bound variables: a `$name` must be bound earlier (targets, `as:`, trigger bindings, `let`, forEach);
//   - continuous effects: each `do` is in its own layer (613.1).

import { ABILITY_COMMON, ABILITY_KINDS, BLOCK_BY_NAME, KEYWORDS, LAYER_OF_DO, ZONE_NAMES, type Field } from "./blocks";
import { SUPPORTED_LANGUAGES, type CardScript, type Json, type JsonObject } from "./script-types";
import { BUILT_IN_TOKENS } from "./tokens";
import { expandPieces, hasPieces } from "./pieces";

export type ScriptError = { path: string; message: string };
export type ValidateResult = { ok: true; script: CardScript; errors: [] } | { ok: false; errors: ScriptError[] };

/** What the printed card says, to check the script against (number of faces, name). */
export type PrintedFacts = { name: string; faces: number };

type Scope = Set<string>;

const isObj = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);
const VAR = /^\$[A-Za-z_][A-Za-z0-9_]*$/;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
// 107.4f: Phyrexian {W/P} and hybrid Phyrexian {W/U/P} are mana symbols too
const MANA_STRING = /^(\{([WUBRGCSX]|\d+|[WUBRG]\/[WUBRGP]|[WUBRG]\/[WUBRG]\/P|T|Q)\})+$/;
/** Rule-change fields that name objects (restrictions.ts). */
const RULE_OBJECT_KEYS = ["extraLoyalty", "loyaltyInstant", "cantBeSacrificed", "cantAttack", "cantBlock", "cantAttackOrBlock", "cantBeBlocked", "doesntUntap", "blocking", "mustAttack", "goaded", "cantActivate", "untapDuringOthers", "blockAdditional", "cantBeAttacked", "assignAsUnblocked", "attackDespiteDefender", "damageByToughness"];
const COLORS_WORDS = ["white", "blue", "black", "red", "green", "W", "U", "B", "R", "G", "colorless", "multicolored", "monocolored"];
/** engine 0.35.0: designations a selector's `marked` reads. */
const MARKS = ["monstrous", "suspected", "saddled", "renowned"];
/** engine 0.35.0: step names (500.1); "main" is either main phase, "combat" any step of the combat phase. */
const STEP_WORDS = ["untap", "upkeep", "draw", "main1", "beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat", "main2", "end", "cleanup"];
const KIND_WORDS = ["permanent", "card", "spell", "ability", "token", "player", "nontoken"];
const PLAYER_REL = ["you", "opponent", "notYou", "any"];
/** Bound in every spell, activated and loyalty ability: the objects its costs used (118.3). */
export const PAID_VARS = ["paidTapped", "paidSacrificed", "paidDiscarded", "paidExiled", "paidConvoked", "paidReturned", "paidReturnedTarget"];

const EVENTS = [
  "zoneChange",
  "enters",
  "dies",
  "cast",
  "draw",
  "discard",
  "beginStep",
  "attacks",
  "blocks",
  "attacksOrBlocks",
  "createTokens",
  "putCounters",
  "lifeChange",
  "mill", // engine 0.27.0 (701.17a): replacement effects only ("if an opponent would mill one or more cards")
  "proliferate", // engine 0.30.0 (701.34): replacement effects only ("If you would proliferate, proliferate twice instead")
  "copySpell", // engine 0.29.0 (707.10): replacement effects only ("if you would copy a spell one or more times")
  "transforms", // engine 0.29.0 (614.1c): replacement effects only, on the face it becomes ("As this creature transforms into ...")
  "damage",
  "tapForMana",
  "searched",
  "becomesTarget",
  "destroy",
  "sacrificed",
  "chapter",
  "levelUp",
  "cycled", // 702.29c (engine 0.14.0): "when you cycle this card"
  "exploits", // 702.110b (engine 0.33.0): "when this creature exploits a creature" (object; as: { object } = the sacrificed one)
  "becomesTapped", // 701.26a (engine 0.14.0): "whenever [a permanent] becomes tapped", for any reason
  "becomesUntapped", // 701.26a (engine 0.15.0): "whenever [a permanent] becomes untapped"
  "countersRemoved", // 122.1 (engine 0.18.0): counters removed from an object (kind, last: the last one)
  "playerAttacks", // 508.3d (engine 0.18.0): "whenever [a player] attacks" / "attacks [a player]" (defender)
  "playsLand", // 305.1 (engine 0.17.0): "whenever a player plays a land" (not a land put onto the battlefield)
  "activates", // 602.2 (engine 0.19.0): an activated ability is activated (player, source); never a mana ability
  "exerted", // 701.43 (engine 0.23.0): a permanent is exerted (object, player: who exerted it)
  "ringTempts", // 701.54c (engine 0.23.0): "whenever the Ring tempts you" (player)
  "ringBearerChosen", // 701.54c (engine 0.23.0): "whenever you choose a creature as your Ring-bearer" (player, object)
  "becomesBlocked", // 509.3c (engine 0.24.0): "whenever [it] becomes blocked" (object, player: its controller, defender)
  "countersSpell", // 701.6a (engine 0.24.0): "whenever a spell or ability [you] control counters a spell" (player, object)
  "unblocked", // 509.3g (engine 0.24.0): "whenever [a creature] attacks and isn't blocked" (object, player, defender)
  "commitsCrime", // 700.13 (engine 0.25.0): "whenever [a player] commits a crime" (player)
  "becomesMonarch", // 726 (engine 0.25.0): "whenever [a player] becomes the monarch" (player)
  "takesInitiative", // 727 (engine 0.36.0): "whenever [a player] takes the initiative" (player)
  "completesDungeon", // 309.7 (engine 0.36.0): "whenever [a player] completes a dungeon" (player)
  "entersRoom", // 309.4c (engine 0.36.0): a dungeon's room ability (built-in dungeons only)
  "unlocksDoor", // 709.5h (engine 0.31.0): "When you unlock this door" (object: the Room, door: the half's index; fully: 709.5i)
  "turnedFaceUp", // 708.8 (engine 0.37.0): "when this creature is turned face up" (object, player)
  "transformsInto", // 701.28 (engine 0.37.0): "when this permanent transforms into [face]" (object, face 0 or 1)
  "losesGame", // 104.3 (engine 0.37.0): "whenever [a player] loses the game" (player)
  "state", // 603.8 (engine 0.26.0): a state trigger, { event: "state", if: <condition> } ("when this has no ice counters on it")
  // engine 0.34.0: keyword actions (player; mills: cards = a selector for the milled cards; flipsCoin: won)
  "scries",
  "surveils",
  "mills",
  "manifestsDread", // engine 0.36.0 (701.62)
  "proliferates",
  "flipsCoin",
  "rollsDie", // 706 (engine 0.34.0): "whenever you roll a die" (player; as: { amount } = the result)
  "designated", // engine 0.35.0: a permanent becomes monstrous, suspected or saddled (object, mark, player: who did it)
];

/** engine 0.16.0: a token filter { type, subtype, name }, each a word or a list of words. */
function tokenFilterOk(t: Json): boolean {
  if (!isObj(t) || !Object.keys(t).length) return false;
  return Object.entries(t).every(([k, x]) => ["type", "subtype", "name"].includes(k) && (typeof x === "string" || (Array.isArray(x) && x.length > 0 && x.every((y) => typeof y === "string"))));
}

export function validateScript(input: unknown, printed?: PrintedFacts): ValidateResult {
  // engine 0.33.0: shared pieces (pieces.ts) are expanded first, so the check and the engine see plain abilities
  let script = input as Json;
  if (hasPieces(script)) {
    const pieceErrors: ScriptError[] = [];
    script = expandPieces(script, pieceErrors);
    if (pieceErrors.length) return { ok: false, errors: pieceErrors };
  }
  const v = new Checker();
  v.script(script, printed);
  if (v.errors.length) return { ok: false, errors: v.errors };
  return { ok: true, script: script as unknown as CardScript, errors: [] };
}

/** One readable line per error, for test output and the compiler's retry prompt. */
export function formatErrors(errors: ScriptError[]): string {
  return errors.map((e) => `${e.path}: ${e.message}`).join("\n");
}

class Checker {
  errors: ScriptError[] = [];
  private tokenIds = new Set<string>();

  err(path: string, message: string) {
    this.errors.push({ path, message });
  }

  private fields(path: string, o: JsonObject, allowed: Record<string, Field>, scope: Scope, what: string) {
    for (const k of Object.keys(o)) {
      if (!(k in allowed) && !("any" in allowed)) this.err(`${path}.${k}`, `unknown field "${k}" in ${what} (allowed: ${Object.keys(allowed).join(", ") || "none"})`);
    }
    for (const [k, spec] of Object.entries(allowed)) {
      if (spec.required && !(k in o)) this.err(path, `${what} needs "${k}"`);
    }
    // binds come last so a block can't read the variable it is about to bind
    const order = Object.keys(o).sort((a, b) => Number(allowed[a]?.kind === "bind") - Number(allowed[b]?.kind === "bind"));
    for (const k of order) {
      const spec = allowed[k];
      if (spec) this.value(`${path}.${k}`, o[k], spec, scope);
    }
  }

  private value(path: string, v: Json, spec: Field, scope: Scope) {
    switch (spec.kind) {
      case "objects":
        return this.objects(path, v, scope);
      case "player":
        return this.player(path, v, scope);
      case "players":
        return this.players(path, v, scope);
      case "number":
        return this.number(path, v, scope);
      case "count":
        return this.count(path, v, scope);
      case "zone":
        if (typeof v !== "string" || !ZONE_NAMES.includes(v)) this.err(path, `"${String(v)}" is not a zone (${ZONE_NAMES.join(", ")})`);
        return;
      case "steps":
        return void this.steps(path, v, scope);
      case "condition":
        return this.condition(path, v, scope);
      case "selector":
        return this.selector(path, v, scope);
      case "bind":
        if (typeof v !== "string" || !NAME.test(v)) this.err(path, `"${String(v)}" is not a variable name (letters, digits and _, without the $)`);
        else scope.add(v);
        return;
      case "mana":
        return this.mana(path, v, scope);
      case "cost":
        return this.cost(path, v, scope);
      case "token":
        return this.token(path, v, scope);
      case "bool":
        if (typeof v !== "boolean") this.err(path, "should be true or false");
        return;
      case "string":
        if (typeof v !== "string") this.err(path, "should be text");
        else if (spec.values && !spec.values.includes(v)) this.err(path, `"${v}" isn't one of ${spec.values.join(", ")}`);
        return;
      case "any":
        return;
    }
  }

  // ---------------------------------------------------------------- top level

  script(input: unknown, printed?: PrintedFacts) {
    if (!isObj(input as Json)) return this.err("(script)", "a card script is a JSON object");
    const s = input as JsonObject;
    const allowed = ["schema", "oracleId", "name", "oracleHash", "faces", "tokens", "notes"];
    for (const k of Object.keys(s)) if (!allowed.includes(k)) this.err(k, `unknown top-level field "${k}" (allowed: ${allowed.join(", ")})`);
    if (typeof s.schema !== "string") this.err("schema", 'missing the language version, e.g. "schema": "dg-card/1"');
    else if (!(SUPPORTED_LANGUAGES as readonly string[]).includes(s.schema))
      this.err("schema", `this engine runs ${SUPPORTED_LANGUAGES.join(", ")}, not "${s.schema}" (the card plays by hand until the engine supports it)`);
    if (typeof s.oracleId !== "string" || !/^[0-9a-f-]{8,}$/i.test(s.oracleId)) this.err("oracleId", "needs the card's Scryfall oracle id");
    if (typeof s.name !== "string" || !s.name) this.err("name", "needs the card's name");
    else if (printed && s.name !== printed.name) this.err("name", `says "${s.name}" but the printed card is "${printed.name}"`);
    if ("notes" in s && typeof s.notes !== "string") this.err("notes", "should be text");
    if ("tokens" in s) this.tokens(s.tokens);
    if (!Array.isArray(s.faces) || s.faces.length === 0) return this.err("faces", "needs one entry per face");
    if (printed && s.faces.length !== printed.faces)
      this.err("faces", `has ${s.faces.length} entr${s.faces.length === 1 ? "y" : "ies"} but the printed card has ${printed.faces} face(s)`);
    s.faces.forEach((face, i) => {
      const p = `faces[${i}]`;
      if (!isObj(face)) return this.err(p, "a face is an object with an abilities list");
      for (const k of Object.keys(face)) if (k !== "abilities") this.err(`${p}.${k}`, `unknown field "${k}" in a face (allowed: abilities)`);
      if (!Array.isArray(face.abilities)) return this.err(`${p}.abilities`, "should be a list (empty for a card with no abilities)");
      face.abilities.forEach((a, j) => this.ability(`${p}.abilities[${j}]`, a));
    });
  }

  private tokens(v: Json) {
    if (!Array.isArray(v)) return this.err("tokens", "should be a list of token definitions");
    v.forEach((t, i) => {
      const p = `tokens[${i}]`;
      if (!isObj(t)) return this.err(p, "a token definition is an object");
      if (typeof t.id !== "string" || !NAME.test(t.id)) this.err(`${p}.id`, "needs an id (letters and digits) the script refers to");
      else this.tokenIds.add(t.id);
      this.tokenBody(p, t);
    });
  }

  private tokenBody(p: string, t: JsonObject, scope: Scope = new Set()) {
    const allowed = ["id", "name", "types", "subtypes", "supertypes", "colors", "pt", "abilities"];
    for (const k of Object.keys(t)) if (!allowed.includes(k)) this.err(`${p}.${k}`, `unknown field "${k}" in a token (allowed: ${allowed.join(", ")})`);
    if (typeof t.name !== "string") this.err(`${p}.name`, "a token needs a name");
    if (!Array.isArray(t.types) || t.types.length === 0) this.err(`${p}.types`, "a token needs its card types, e.g. [creature]");
    // engine 0.14.0: an X/X token: either number may be an expression, worked out as the token is created
    if ("pt" in t && !(Array.isArray(t.pt) && t.pt.length === 2)) this.err(`${p}.pt`, "should be [power, toughness]");
    else if (Array.isArray(t.pt)) t.pt.forEach((n, j) => this.number(`${p}.pt[${j}]`, n, scope));
    if ("abilities" in t) {
      if (!Array.isArray(t.abilities)) this.err(`${p}.abilities`, "should be a list");
      else t.abilities.forEach((a, j) => this.ability(`${p}.abilities[${j}]`, isObj(a) && !("kind" in a) && "keyword" in a ? { kind: "keyword", ...a } : a));
    }
  }

  // ---------------------------------------------------------------- abilities

  private ability(path: string, a: Json) {
    if (!isObj(a)) return this.err(path, "an ability is an object with a kind");
    const kind = a.kind;
    if (typeof kind !== "string" || !(kind in ABILITY_KINDS))
      return this.err(`${path}.kind`, `"${String(kind)}" is not an ability kind (${Object.keys(ABILITY_KINDS).join(", ")})`);
    const scope: Scope = new Set();
    if (kind === "keyword") return this.keyword(path, a, scope);
    // 118.3: what the costs used, as the effect resolves (the sacrificed creature's power).
    if (kind === "activated" || kind === "spell" || kind === "loyalty") for (const n of PAID_VARS) scope.add(n);
    const def = ABILITY_KINDS[kind];
    this.gate(path, a);
    const allowed: Record<string, Field> = { ...ABILITY_COMMON, ...def.fields };
    for (const k of Object.keys(a)) if (!(k in allowed)) this.err(`${path}.${k}`, `unknown field "${k}" in a ${kind} ability (allowed: ${Object.keys(allowed).join(", ")})`);
    for (const [k, spec] of Object.entries(allowed)) if (spec.required && !(k in a)) this.err(path, `a ${kind} ability needs "${k}"`);
    if (kind === "triggered" && a.when !== undefined) this.eventPattern(`${path}.when`, a.when, scope);
    if (kind === "triggered" && isObj(a.when) && (a.when.event === "mill" || a.when.event === "copySpell" || a.when.event === "transforms" || a.when.event === "proliferate")) this.err(`${path}.when.event`, `"${a.when.event}" is a replacement event only (no trigger watches it yet)`);
    if (kind === "replacement" && a.replaces !== undefined) this.eventPattern(`${path}.replaces`, a.replaces, scope);
    if (a.targets !== undefined) this.targets(`${path}.targets`, a.targets, scope);
    if (a.cost !== undefined) this.cost(`${path}.cost`, a.cost, scope);
    if (kind === "mana" && a.add !== undefined) this.mana(`${path}.add`, a.add, scope);
    // 106.6 (engine 0.28.0): spendOnly is a color letter or "chosen"
    if (a.spendOnly !== undefined) this.value(`${path}.spendOnly`, a.spendOnly, allowed.spendOnly, scope);
    if (kind === "mana" && a.spend !== undefined) {
      // 106.6: { spells?: selector, abilities?: selector, uncounterable?: true }
      if (!isObj(a.spend) || !Object.keys(a.spend).length) this.err(`${path}.spend`, "spend is { spells?, abilities?, uncounterable? }");
      else
        for (const [k, x] of Object.entries(a.spend)) {
          if (k === "spells" || k === "abilities") this.selector(`${path}.spend.${k}`, x, scope);
          else if (k === "uncounterable") {
            if (x !== true) this.err(`${path}.spend.uncounterable`, "uncounterable is true");
          } else this.err(`${path}.spend.${k}`, `unknown field "${k}" in spend (allowed: spells, abilities, uncounterable)`);
        }
    }
    // 106.6 (engine 0.22.0): rider: { spells, effect?, counters?: { kind, amount } }: the mana pays for anything
    // engine 0.23.0: haste: true ("it gains haste until end of turn", Arena of Glory)
    if (kind === "mana" && a.rider !== undefined) {
      const r = a.rider;
      if (!isObj(r) || r.spells === undefined || (r.effect === undefined && r.counters === undefined && r.haste !== true) || Object.keys(r).some((k) => !["spells", "effect", "counters", "haste"].includes(k)))
        this.err(`${path}.rider`, "rider is { spells, effect?, counters?: { kind, amount }, haste?: true } (at least one of effect, counters and haste)");
      else {
        this.selector(`${path}.rider.spells`, r.spells, scope);
        if (a.spend !== undefined) this.err(`${path}.rider`, "a rider's mana may be spent on anything, so it doesn't go with spend");
        if (r.effect !== undefined) this.steps(`${path}.rider.effect`, r.effect, new Set([...scope, "spell"])); // engine 0.33.0: $spell is the spell the mana paid for
        if (r.counters !== undefined) {
          const c = r.counters;
          if (!isObj(c) || typeof c.kind !== "string" || c.amount === undefined || Object.keys(c).length !== 2) this.err(`${path}.rider.counters`, "counters is { kind, amount }");
          else this.number(`${path}.rider.counters.amount`, c.amount, new Set([...scope, "spell"]));
        }
      }
    }
    if (kind === "loyalty" && a.loyalty !== undefined && typeof a.loyalty !== "number" && a.loyalty !== "-X")
      this.err(`${path}.loyalty`, 'a loyalty cost is a number (+2 is 2, −1 is -1) or "-X"');
    if (kind === "cost") {
      if (!("alternative" in a) && !("additional" in a) && !("reduce" in a) && !("choice" in a)) this.err(path, 'a cost ability needs "alternative", "additional", "choice" or "reduce"');
      // 601.2b (engine 0.16.0): "As an additional cost to cast this spell, X or Y": a list of two or more costs
      if (a.choice !== undefined) {
        if (!Array.isArray(a.choice) || a.choice.length < 2) this.err(`${path}.choice`, "choice is a list of two or more costs, one of which is paid");
        else a.choice.forEach((c, i) => this.cost(`${path}.choice[${i}]`, c, scope));
      }
      if (a.reduce !== undefined) this.number(`${path}.reduce`, a.reduce, scope);
      for (const k of ["alternative", "additional"]) if (a[k] !== undefined) this.cost(`${path}.${k}`, a[k], scope);
      if (a.if !== undefined) this.condition(`${path}.if`, a.if, scope);
    }
    // 605.1a (engine 0.22.0): "Activate only once each turn" on a mana ability
    if (kind === "mana" && a.limit !== undefined && a.limit !== "oncePerTurn") this.err(`${path}.limit`, 'limit is "oncePerTurn" (a mana ability activated only once each turn)');
    if (kind === "triggered" && a.limit !== undefined && a.limit !== "oncePerTurn") this.err(`${path}.limit`, 'limit is "oncePerTurn" (603.2h)');
    if (a.if !== undefined && (kind === "triggered" || kind === "activated" || kind === "mana" || kind === "static")) this.condition(`${path}.if`, a.if, scope);
    if (kind === "activated" && a.reduce !== undefined) this.number(`${path}.reduce`, a.reduce, scope);
    // engine 0.16.0: a triggered ability's modes are checked too; only they may say notThisTurn
    if (kind === "triggered" && a.modes !== undefined) this.modes(`${path}.modes`, a.modes, scope, true);
    if (kind === "spell" || kind === "activated") {
      if (a.modes !== undefined) this.modes(`${path}.modes`, a.modes, scope);
      else if (a.effect === undefined) this.err(path, `${kind === "spell" ? "a spell" : "an activated"} ability needs "effect" (or "modes")`);
    }
    if (a.effect !== undefined) this.steps(`${path}.effect`, a.effect, scope);
    if (kind === "static") this.staticEffects(`${path}.effects`, a.effects, scope);
    if (kind === "replacement" && a.if !== undefined) this.condition(`${path}.if`, a.if, scope);
    if (kind === "replacement" && a.with !== undefined) this.replacementWith(`${path}.with`, a.with, scope);
    // engine 0.18.0: an optional replacement asks its controller (dredge, 702.52a)
    if (kind === "replacement" && a.optional !== undefined && typeof a.optional !== "boolean") this.err(`${path}.optional`, "should be true or false");
    if ("zone" in a) this.value(`${path}.zone`, a.zone, { kind: "zone" }, scope);
  }

  /** 717.2a, 722.2a: `level` and `station` are whole numbers (a level 2 or more, a station threshold 1 or more). */
  private gate(path: string, a: JsonObject) {
    if (a.level !== undefined && (typeof a.level !== "number" || !Number.isInteger(a.level) || a.level < 2)) this.err(`${path}.level`, "level is a Class level, 2 or more (level 1 abilities have no level)");
    if (a.station !== undefined && (typeof a.station !== "number" || !Number.isInteger(a.station) || a.station < 1)) this.err(`${path}.station`, "station is the charge counters needed, 1 or more (\"12+\" is 12)");
  }

  /** A replacement's `with`: a list of steps, or an object of replace steps ({ enterTapped: true }). */
  private withDepth = 0;
  private replacementWith(path: string, v: Json, scope: Scope) {
    this.withDepth++;
    try {
      if (Array.isArray(v)) this.steps(path, v, scope);
      else if (isObj(v)) this.steps(path, Object.entries(v).map(([k, x]) => ({ [k]: x })), scope);
      else this.err(path, "should be a list of steps or a replacement object like { enterTapped: true }");
    } finally {
      this.withDepth--;
    }
  }

  private keyword(path: string, a: JsonObject, scope: Scope) {
    const name = a.keyword;
    if (typeof name !== "string" || !(name in KEYWORDS))
      return this.err(`${path}.keyword`, `"${String(name)}" is not a dg-card/1 keyword (${Object.keys(KEYWORDS).join(", ")})`);
    const def = KEYWORDS[name];
    this.gate(path, a);
    if (name === "classLevel" && (typeof a.to !== "number" || !Number.isInteger(a.to) || a.to < 2)) this.err(`${path}.to`, "to is the level this bar reaches, 2 or more");
    const allowed: Record<string, Field> = { ...ABILITY_COMMON, keyword: { kind: "string", required: true }, ...def.fields };
    for (const k of Object.keys(a)) if (!(k in allowed)) this.err(`${path}.${k}`, `unknown field "${k}" for ${name} (allowed: ${Object.keys(allowed).join(", ")})`);
    for (const [k, spec] of Object.entries(allowed)) if (spec.required && !(k in a)) this.err(path, `${name} needs "${k}"`);
    if (a.targets !== undefined) this.targets(`${path}.targets`, a.targets, scope);
    for (const [k, spec] of Object.entries(def.fields)) if (k in a && k !== "targets") this.value(`${path}.${k}`, a[k], spec, scope);
    if (name === "protection" && a.from !== undefined) {
      const from = a.from;
      const ok =
        from === "everything" ||
        from === "outsideCommanderColors" || // engine 0.27.0 (903.4): "each color that's not in your commander's color identity"
        (Array.isArray(from) && from.every((c) => typeof c === "string" && COLORS_WORDS.includes(c))) ||
        (typeof from === "string" && /^\$[A-Za-z]\w*$/.test(from)) || // a chosen color, fixed as the effect begins (611.2c)
        isObj(from);
      if (!ok) this.err(`${path}.from`, 'protection "from" is a list of colors, "everything", a chosen color ("$color"), "outsideCommanderColors", or a selector');
      if (isObj(from)) this.selector(`${path}.from`, from, scope);
    }
    // engine 0.35.0: hexproof "from" reads colors and color counts only; other words did nothing silently
    if (name === "hexproof" && a.from !== undefined && !(Array.isArray(a.from) && a.from.every((c) => typeof c === "string" && [...COLORS_WORDS, "monocolored", "colorless"].includes(c))))
      this.err(`${path}.from`, 'hexproof "from" is a list of colors, "multicolored", "monocolored" or "colorless"');
    if (name === "companion" && a.condition !== undefined) this.deckCondition(`${path}.condition`, a.condition, scope);
  }

  private deckCondition(path: string, v: Json, scope: Scope) {
    if (!isObj(v) || Object.keys(v).length !== 1 || !("everyCard" in v)) return this.err(path, 'a companion condition is { everyCard: <selector> }');
    this.selector(`${path}.everyCard`, v.everyCard, scope);
  }

  private modes(path: string, v: Json, scope: Scope, triggered = false) {
    if (!isObj(v)) return this.err(path, "modes is { count, options: [ { effect } ... ] }");
    // engine 0.18.0: repeat (700.2d, "you may choose the same mode more than once"); pawprints (700.2i, spells only)
    const allowed = triggered ? ["count", "options", "notThisTurn", "notChosen", "repeat"] : ["count", "options", "repeat", "pawprints"];
    for (const k of Object.keys(v)) if (!allowed.includes(k)) this.err(`${path}.${k}`, `unknown field "${k}" in modes (allowed: ${allowed.join(", ")})`);
    if (v.notThisTurn !== undefined && v.notThisTurn !== true) this.err(`${path}.notThisTurn`, 'notThisTurn is true ("choose one that hasn\'t been chosen this turn")');
    if (v.notChosen !== undefined && v.notChosen !== true) this.err(`${path}.notChosen`, 'notChosen is true ("choose one that hasn\'t been chosen", for as long as the source is the same object)');
    if (v.repeat !== undefined && v.repeat !== true) this.err(`${path}.repeat`, 'repeat is true ("you may choose the same mode more than once")');
    if (v.pawprints !== undefined && (typeof v.pawprints !== "number" || v.pawprints < 1)) this.err(`${path}.pawprints`, "pawprints is the {P} limit, a whole number");
    if (v.count === undefined && v.pawprints === undefined) this.err(path, 'modes needs "count" (how many to choose)');
    else if (v.count !== undefined) this.count(`${path}.count`, v.count, scope);
    if (!Array.isArray(v.options) || v.options.length < 2) return this.err(`${path}.options`, "a modal spell has two or more options");
    v.options.forEach((m, i) => {
      const p = `${path}.options[${i}]`;
      if (!isObj(m)) return this.err(p, "a mode is { targets?, effect }");
      for (const k of Object.keys(m)) if (!["targets", "effect", "text", "cost", "pawprints"].includes(k)) this.err(`${p}.${k}`, `unknown field "${k}" in a mode (allowed: targets, effect, text, cost, pawprints)`);
      if (m.pawprints !== undefined && (v.pawprints === undefined || typeof m.pawprints !== "number" || m.pawprints < 1)) this.err(`${p}.pawprints`, "a mode's pawprints (a whole number) needs pawprints on the modes");
      const inner = new Set(scope);
      // 702.172a: spree: a mode's own additional cost ("+ {1}")
      if (m.cost !== undefined) this.cost(`${p}.cost`, m.cost, inner);
      if (m.targets !== undefined) this.targets(`${p}.targets`, m.targets, inner);
      if (m.effect === undefined) this.err(p, 'a mode needs "effect"');
      else this.steps(`${p}.effect`, m.effect, inner);
    });
  }

  private targets(path: string, v: Json, scope: Scope) {
    if (!Array.isArray(v)) return this.err(path, "targets is a list of { id, select, count? }");
    v.forEach((t, i) => {
      const p = `${path}[${i}]`;
      if (!isObj(t)) return this.err(p, "a target is { id, select, count? }");
      for (const k of Object.keys(t))
        if (!["id", "select", "count", "divide", "prompt", "differentFrom", "share", "group"].includes(k)) this.err(`${p}.${k}`, `unknown field "${k}" in a target (allowed: id, select, count, divide, prompt, differentFrom, share, group)`);
      if (typeof t.id !== "string" || !NAME.test(t.id)) this.err(`${p}.id`, "a target needs an id (it is bound as $id)");
      if (t.select === undefined) this.err(p, 'a target needs "select"');
      else this.selector(`${p}.select`, t.select, scope);
      if (t.count !== undefined) this.count(`${p}.count`, t.count, scope);
      if (t.divide !== undefined) this.number(`${p}.divide`, t.divide, scope);
      if (t.differentFrom !== undefined) this.objects(`${p}.differentFrom`, t.differentFrom, scope);
      // engine 0.17.0: "target creatures that share a creature type"
      if (t.share !== undefined && t.share !== "creatureType") this.err(`${p}.share`, 'share is "creatureType" (the chosen targets all have one creature type)');
      if (t.group !== undefined) this.groupRule(`${p}.group`, t.group, scope); // engine 0.25.0
      if (typeof t.id === "string") scope.add(t.id);
    });
  }

  private staticEffects(path: string, v: Json, scope: Scope) {
    if (!Array.isArray(v)) return this.err(path, "a static ability's effects is a list");
    v.forEach((e, i) => {
      const p = `${path}[${i}]`;
      if (!isObj(e) || Object.keys(e).length !== 1) return this.err(p, "each static effect is { continuous }, { ruleEffect }, { permission } or { costReduction }");
      const [k] = Object.keys(e);
      if (k === "continuous") this.continuous(`${p}.continuous`, e[k], scope);
      else if (k === "costReduction" || k === "costIncrease") this.costReduction(`${p}.${k}`, e[k], scope, k);
      else if (k === "optionalCost") this.optionalCost(`${p}.${k}`, e[k], scope);
      else if (k !== "ruleEffect" && k !== "permission") this.err(p, `"${k}" isn't a static effect (continuous, ruleEffect, permission, costReduction, costIncrease, optionalCost)`);
      else if (!isObj(e[k])) this.err(`${p}.${k}`, "should be an object");
      else if (k === "ruleEffect") this.ruleEffect(`${p}.${k}`, e[k] as JsonObject, scope);
      else this.permission(`${p}.${k}`, e[k] as JsonObject, scope);
    });
  }

  /** 613.11 rule changes: the restriction fields (restrictions.ts) name objects or players; other fields are the engine's. */
  private ruleEffect(path: string, v: JsonObject, scope: Scope) {
    // engine 0.29.0 (601.3): a lasting permission from a resolving ability ("Until end of turn, you may cast instant and
    // sorcery spells from any graveyard", The Great Work)
    if (v.permission !== undefined) {
      if (!isObj(v.permission)) this.err(`${path}.permission`, "should be an object");
      else this.permission(`${path}.permission`, v.permission as JsonObject, scope);
    }
    for (const k of RULE_OBJECT_KEYS) if (v[k] !== undefined) this.objects(`${path}.${k}`, v[k], scope);
    if (v.blocking !== undefined && v.cantBlock === undefined) this.err(`${path}.blocking`, "blocking goes with cantBlock (\"X can't block Y\")");
    // 508.1c (engine 0.24.0): "can't attack you [or planeswalkers you control]", "can't attack its owner", "can't attack a player it has already attacked this turn"
    if (v.defender !== undefined && (v.cantAttack === undefined || !["you", "owner", "attackedThisTurn"].includes(v.defender as string))) this.err(`${path}.defender`, 'defender ("you", "owner" or "attackedThisTurn") goes with cantAttack');
    if (v.planeswalkers !== undefined && (v.defender === undefined || v.planeswalkers !== true)) this.err(`${path}.planeswalkers`, "planeswalkers: true goes with cantAttack and defender (their planeswalkers too)");
    if (v.additionalLands !== undefined && !(Number.isInteger(v.additionalLands) && (v.additionalLands as number) > 0)) this.err(`${path}.additionalLands`, "additionalLands is how many more lands its controller may play each turn (305.2a), like 1");
    if (v.noMaxHandSize !== undefined && !["you", "opponents", "each"].includes(v.noMaxHandSize as string)) this.err(`${path}.noMaxHandSize`, 'noMaxHandSize is "you", "opponents" or "each"');
    // engine 0.15.0: cantCast { players, select } (Void Winnower); sorceryTimingOnly: <players> (Teferi, Time Raveler)
    if (v.cantCast !== undefined) {
      if (!isObj(v.cantCast) || !["you", "opponents", "each"].includes(v.cantCast.players as string) || v.cantCast.select === undefined) this.err(`${path}.cantCast`, 'cantCast is { players: "you" | "opponents" | "each", select }');
      else this.selector(`${path}.cantCast.select`, v.cantCast.select, scope);
    }
    // 702.138a (engine 0.25.0): grantEscape { select?, exile: N }: cards in your graveyard that match have escape for their mana cost plus exiling N other cards
    if (v.grantEscape !== undefined) {
      const g = v.grantEscape;
      if (!isObj(g) || !Number.isInteger(g.exile) || Object.keys(g).some((k) => !["select", "exile"].includes(k))) this.err(`${path}.grantEscape`, "grantEscape is { select?, exile: N }");
      else if (g.select !== undefined) this.selector(`${path}.grantEscape.select`, g.select, scope);
    }
    // 702.81a (engine 0.26.0): grantRetrace { select? }: cards in your graveyard that match have retrace
    if (v.grantRetrace !== undefined) {
      const g = v.grantRetrace;
      if (!isObj(g) || Object.keys(g).some((k) => k !== "select")) this.err(`${path}.grantRetrace`, "grantRetrace is { select? }");
      else if (g.select !== undefined) this.selector(`${path}.grantRetrace.select`, g.select, scope);
    }
    // 508.1d (engine 0.26.0): attackPlayer goes with mustAttack ("attacks that player this turn if able")
    if (v.attackPlayer !== undefined && (v.mustAttack === undefined || typeof v.attackPlayer !== "string" || !this.ref(`${path}.attackPlayer`, v.attackPlayer as string, scope))) this.err(`${path}.attackPlayer`, "attackPlayer is a $player and goes with mustAttack");
    // 702.142a (engine 0.26.0): boastTwice "you": creatures you control can boast twice during each of your turns
    if (v.boastTwice !== undefined && v.boastTwice !== "you") this.err(`${path}.boastTwice`, 'boastTwice is "you"');
    if (v.sorceryTimingOnly !== undefined && !["you", "opponents", "each"].includes(v.sorceryTimingOnly as string)) this.err(`${path}.sorceryTimingOnly`, 'sorceryTimingOnly is "you", "opponents" or "each"');
    if (v.additionalLandsFor !== undefined && (v.additionalLands === undefined || !["you", "opponents", "each"].includes(v.additionalLandsFor as string))) this.err(`${path}.additionalLandsFor`, 'additionalLandsFor ("you", "opponents" or "each") goes with additionalLands');
    for (const k of ["cantLose", "cantWin", "lifeCantChange", "lifeFloor", "skipExtraTurns", "cantGainLife", "cantLoseLife"]) if (v[k] !== undefined && !["you", "opponents", "each"].includes(v[k] as string)) this.err(`${path}.${k}`, `${k} is "you", "opponents" or "each"`);
    // 615.12 (engine 0.33.0): damageCantBePrevented: true, or { sources?: <objects>, combat?: true }
    if (v.damageCantBePrevented !== undefined && v.damageCantBePrevented !== true) {
      const d = v.damageCantBePrevented;
      if (!isObj(d) || Object.keys(d).some((k) => !["sources", "combat"].includes(k)) || (d.combat !== undefined && d.combat !== true)) this.err(`${path}.damageCantBePrevented`, "damageCantBePrevented is true or { sources?, combat?: true }");
      else if (d.sources !== undefined) this.objects(`${path}.damageCantBePrevented.sources`, d.sources, scope);
    }
    // 402.2 (engine 0.15.0): { players, set?, add? }
    if (v.maxHandSize !== undefined) {
      const m = v.maxHandSize;
      if (!isObj(m) || !["you", "opponents", "each"].includes(m.players as string) || (m.set === undefined && m.add === undefined) || Object.keys(m).some((k) => !["players", "set", "add"].includes(k)) || (m.set !== undefined && !Number.isInteger(m.set)) || (m.add !== undefined && !Number.isInteger(m.add)))
        this.err(`${path}.maxHandSize`, 'maxHandSize is { players: "you" | "opponents" | "each", set?: N, add?: N }');
    }
    // 101.2: "[spells] you control can't be countered": true for the spell itself, or a selector for the spells covered
    if (v.cantBeCountered !== undefined && v.cantBeCountered !== true) this.selector(`${path}.cantBeCountered`, v.cantBeCountered, scope);
    // engine 0.18.0: count limits on attackers and blockers (508.1c, 509.1b); mana kept as steps end (106.4)
    if (v.maxAttackers !== undefined && (!isObj(v.maxAttackers) || !Number.isInteger(v.maxAttackers.count) || Object.keys(v.maxAttackers).some((k) => !["count", "you", "self"].includes(k)) || (v.maxAttackers.you !== undefined && v.maxAttackers.you !== true) || (v.maxAttackers.self !== undefined && v.maxAttackers.self !== true)))
      this.err(`${path}.maxAttackers`, "maxAttackers is { count: N, you?: true, self?: true } (with you: only creatures attacking the rule's controller count; with self: only creatures attacking its source)");
    // 614.1a (engine 0.27.0): searchTop { players?, count }: those players search only the top N cards of a library
    if (v.searchTop !== undefined && (!isObj(v.searchTop) || !Number.isInteger(v.searchTop.count) || (v.searchTop.players !== undefined && !["you", "opponents", "each"].includes(v.searchTop.players as string)) || Object.keys(v.searchTop).some((k) => !["players", "count"].includes(k))))
      this.err(`${path}.searchTop`, 'searchTop is { players?: "you" | "opponents" | "each" (default opponents), count: N }');
    // 724.2 (engine 0.31.0): controlSearches "opponents": you control your opponents while they search their libraries
    // (Opposition Agent); exileFound "opponents": they exile each card they find, noted on the source as "found" (607.2a)
    for (const k of ["controlSearches", "exileFound"]) if (v[k] !== undefined && v[k] !== "opponents") this.err(`${path}.${k}`, `${k} is "opponents"`);
    // engine 0.34.0 (702.122): crewBonus: { objects, amount }
    if (v.crewBonus !== undefined) {
      const b = v.crewBonus;
      if (!isObj(b) || b.objects === undefined || !Number.isInteger(b.amount)) this.err(`${path}.crewBonus`, "crewBonus is { objects, amount: N }");
      else this.objects(`${path}.crewBonus.objects`, b.objects, scope);
    }
    // engine 0.34.0 (509.1b): blockLimit: { objects, max?, min? }
    if (v.blockLimit !== undefined) {
      const b = v.blockLimit;
      if (!isObj(b) || b.objects === undefined || (b.max === undefined && b.min === undefined) || Object.keys(b).some((k) => !["objects", "max", "min"].includes(k))) this.err(`${path}.blockLimit`, "blockLimit is { objects, max?: N, min?: N }");
      else this.objects(`${path}.blockLimit.objects`, b.objects, scope);
    }
    if (v.maxBlockers !== undefined && (!isObj(v.maxBlockers) || !Number.isInteger(v.maxBlockers.count) || Object.keys(v.maxBlockers).length !== 1)) this.err(`${path}.maxBlockers`, "maxBlockers is { count: N }");
    if (v.keepMana !== undefined && (!isObj(v.keepMana) || (v.keepMana.players !== undefined && !["you", "opponents", "each"].includes(v.keepMana.players as string)) || (v.keepMana.mana !== undefined && (!Array.isArray(v.keepMana.mana) || v.keepMana.mana.some((m) => !["W", "U", "B", "R", "G", "C"].includes(m as string))))))
      this.err(`${path}.keepMana`, 'keepMana is { players?: "you" | "opponents" | "each", mana?: ["R", ...] } (no mana list: every type)');
    // 609.4b (engine 0.18.0): "you may spend mana as though it were mana of any color [to cast X / to activate abilities of Y]"
    if (v.spendAnyColor !== undefined) {
      const a = v.spendAnyColor;
      if (!isObj(a) || Object.keys(a).some((k) => !["spells", "abilities", "players"].includes(k)) || (a.players !== undefined && !["you", "opponents", "each"].includes(a.players as string)))
        this.err(`${path}.spendAnyColor`, 'spendAnyColor is { players?: "you" | "opponents" | "each", spells?, abilities? }: spells and abilities are true or a selector ({} = everything its controller pays for)');
      else for (const k of ["spells", "abilities"]) if (a[k] !== undefined && a[k] !== true) this.selector(`${path}.spendAnyColor.${k}`, a[k], scope);
    }
    // engine 0.28.0 (602.5d, 118.9): equip abilities at instant speed during your turn; the first equip each of your turns for {0} (Forge Anew)
    if (v.equipInstant !== undefined && v.equipInstant !== true) this.err(`${path}.equipInstant`, "equipInstant is true");
    if (v.freeFirstEquip !== undefined && v.freeFirstEquip !== true) this.err(`${path}.freeFirstEquip`, "freeFirstEquip is true");
    // engine 0.28.0 (118.9, 107.4f): "for each {B} in a cost, you may pay 2 life rather than pay that mana" (K'rrik)
    if (v.lifeForMana !== undefined && !["W", "U", "B", "R", "G"].includes(v.lifeForMana as string)) this.err(`${path}.lifeForMana`, 'lifeForMana is a color letter: "B" lets you pay 2 life for each {B} in your costs');
    // 106.12 (engine 0.20.0): "if you tap a permanent for mana, it produces twice as much of that mana instead"
    if (v.manaMultiplier !== undefined && !(Number.isInteger(v.manaMultiplier) && (v.manaMultiplier as number) >= 2)) this.err(`${path}.manaMultiplier`, "manaMultiplier is 2 (twice as much) or 3 (three times as much)");
    // 509.1b (engine 0.20.0): exceptBy goes with cantBeBlocked: the creatures that can still block it
    if (v.exceptBy !== undefined) {
      if (v.cantBeBlocked === undefined) this.err(`${path}.exceptBy`, "exceptBy goes with cantBeBlocked (\"can't be blocked except by ...\")");
      else this.selector(`${path}.exceptBy`, v.exceptBy, scope);
    }
    // engine 0.20.0: "permanents entering don't cause abilities of permanents [these players] control to trigger"
    if (v.noEnterTriggers !== undefined && !["you", "opponents", "each"].includes(v.noEnterTriggers as string)) this.err(`${path}.noEnterTriggers`, 'noEnterTriggers is "you", "opponents" or "each"');
    // 302.6 (engine 0.20.0): "activate abilities of [these creatures] as though those creatures had haste"
    if (v.hasteForAbilities !== undefined) this.selector(`${path}.hasteForAbilities`, v.hasteForAbilities, scope);
    // engine 0.20.0: live: restrictions that also cover objects arriving later (611.2c); a target player can't cast spells
    if (v.live !== undefined && v.live !== true) this.err(`${path}.live`, "live is true (the restriction also covers objects that arrive later)");
    if (v.cantCastSpells !== undefined && !(["you", "opponent", "opponents", "each"].includes(v.cantCastSpells as string) || (typeof v.cantCastSpells === "string" && v.cantCastSpells.startsWith("$"))))
      this.err(`${path}.cantCastSpells`, 'cantCastSpells is "you", "opponents", "each" or a player reference like "$t"');
    // engine 0.20.0: "each opponent can't draw more than one card each turn"; "each player can't cast more than one noncreature spell each turn"
    if (v.maxDraws !== undefined && (!isObj(v.maxDraws) || !Number.isInteger(v.maxDraws.count) || !["you", "opponents", "each"].includes(v.maxDraws.players as string) || Object.keys(v.maxDraws).some((k) => !["players", "count"].includes(k))))
      this.err(`${path}.maxDraws`, 'maxDraws is { players: "you" | "opponents" | "each", count: N }');
    if (v.maxSpells !== undefined) {
      const m = v.maxSpells;
      const types = (x: unknown) => x === undefined || (Array.isArray(x) && x.every((t) => typeof t === "string"));
      if (!isObj(m) || !Number.isInteger(m.count) || !["you", "opponents", "each"].includes(m.players as string) || !types(m.types) || !types(m.notTypes) || Object.keys(m).some((k) => !["players", "count", "types", "notTypes"].includes(k)))
        this.err(`${path}.maxSpells`, 'maxSpells is { players: "you" | "opponents" | "each", count: N, types?: [...], notTypes?: [...] }');
    }
    // 704.5j (engine 0.17.0): "the legend rule doesn't apply to permanents you control"
    if (v.noLegendRule !== undefined && !["you", "each"].includes(v.noLegendRule as string)) this.err(`${path}.noLegendRule`, 'noLegendRule is "you" (permanents you control) or "each"');
    // 401.5: "you may look at the top card of your library any time"
    if (v.lookAtTop !== undefined && v.lookAtTop !== "you") this.err(`${path}.lookAtTop`, 'lookAtTop is "you" (its controller may look at the top card of their library any time)');
    // 401.5 (engine 0.19.0): "play with the top card of your library revealed"
    if (v.topRevealed !== undefined && v.topRevealed !== "you") this.err(`${path}.topRevealed`, 'topRevealed is "you" (its controller plays with the top card of their library revealed)');
    // 702.8a, 601.3e: "you may cast [spells] as though they had flash": true (every spell) or a selector for the spell
    if (v.flash !== undefined && v.flash !== true) this.selector(`${path}.flash`, v.flash, scope);
    // 603.2d: "that ability triggers an additional time": { when?: event pattern, source?: selector }
    if (v.triggerAgain !== undefined) {
      if (v.triggerAgain !== true && !isObj(v.triggerAgain)) this.err(`${path}.triggerAgain`, "triggerAgain is true or { when, source }");
      else if (isObj(v.triggerAgain)) {
        for (const k of Object.keys(v.triggerAgain)) if (!["when", "source"].includes(k)) this.err(`${path}.triggerAgain.${k}`, `unknown field "${k}" (triggerAgain takes when, source)`);
        if (v.triggerAgain.source !== undefined) this.selector(`${path}.triggerAgain.source`, v.triggerAgain.source, scope);
        if (v.triggerAgain.when !== undefined) this.eventPattern(`${path}.triggerAgain.when`, v.triggerAgain.when, new Set(scope));
      }
    }
  }

  /** 601.3, 305.1: { from, what, select, turn, limit, free }: casting or playing cards from somewhere else. */
  private permission(path: string, v: JsonObject, scope: Scope) {
    for (const k of Object.keys(v)) if (!["from", "castFrom", "what", "select", "turn", "limit", "free", "anyColor", "payLife", "linked", "additional", "anyOwner", "exileAfter"].includes(k)) this.err(`${path}.${k}`, `unknown field "${k}" in a permission (allowed: from, what, select, turn, limit, free, anyColor, payLife, linked, additional, anyOwner, exileAfter)`);
    // engine 0.29.0: anyOwner ("from any graveyard"), exileAfter ("If a spell cast this way would be put into a graveyard, exile it instead")
    for (const b of ["anyOwner", "exileAfter"]) if (v[b] !== undefined && v[b] !== true) this.err(`${path}.${b}`, `${b} is true`);
    // engine 0.29.0 (601.2b, 118.8): "by sacrificing a land in addition to paying its other costs" (Exploration Broodship)
    if (v.additional !== undefined) this.cost(`${path}.additional`, v.additional, scope);
    // 118.9 (engine 0.22.0): "pay life equal to its mana value rather than pay its mana cost"; linked: cards exiled with it (607.2a)
    if (v.payLife !== undefined && v.payLife !== true) this.err(`${path}.payLife`, "payLife is true (118.9: a spell cast this way costs life equal to its mana value instead of its mana cost)");
    if (v.payLife !== undefined && v.free !== undefined) this.err(`${path}.payLife`, "payLife and free don't go together");
    if (v.linked !== undefined && (typeof v.linked !== "string" || !NAME.test(v.linked))) this.err(`${path}.linked`, "linked is the name a linked ability noted the cards under (607.2a)");
    if (v.anyColor !== undefined && v.anyColor !== true) this.err(`${path}.anyColor`, "anyColor is true (609.4b: mana may be spent as though it were any color to cast them)");
    const zones = v.from ?? v.castFrom;
    const list = zones === undefined ? [] : Array.isArray(zones) ? zones : [zones];
    if (!list.length) this.err(path, 'a permission needs "from": a zone or a list (graveyard, exile, library, hand)');
    for (const z of list) if (!["graveyard", "exile", "library", "hand", "command"].includes(z as string)) this.err(`${path}.from`, `"${String(z)}" isn't a zone to cast or play from`);
    if (v.what !== undefined && !["spells", "lands", "cards"].includes(v.what as string)) this.err(`${path}.what`, 'what is "spells", "lands" or "cards"');
    if (v.turn !== undefined && v.turn !== "yours") this.err(`${path}.turn`, 'turn is "yours"');
    if (v.limit !== undefined && !["oncePerTurn", "eachPermanentType"].includes(v.limit as string)) this.err(`${path}.limit`, 'limit is "oncePerTurn" or "eachPermanentType"');
    if (v.free !== undefined && typeof v.free !== "boolean") this.err(`${path}.free`, "free is true or false");
    if (v.select !== undefined) this.selector(`${path}.select`, v.select, scope);
  }

  /**
   * 601.2f: "[Spells] you cast cost {N} less to cast": { select (the spell), amount, player? }. Engine 0.15.0:
   * `abilities` (a selector for the source) makes it reduce activated abilities instead, `minOne` keeps at least
   * one mana in the cost; costIncrease ("cost {N} more") takes the same fields plus `notOnCastersTurn`.
   */
  private costReduction(path: string, v: Json, scope: Scope, key = "costReduction") {
    if (!isObj(v)) return this.err(path, "should be { select, amount }");
    const allowed = key === "costIncrease" ? ["select", "amount", "player", "notOnCastersTurn", "targets", "life"] : ["select", "amount", "player", "abilities", "minOne", "colored", "equip"];
    for (const k of Object.keys(v)) if (!allowed.includes(k)) this.err(`${path}.${k}`, `unknown field "${k}" in ${key} (allowed: ${allowed.join(", ")})`);
    if (v.select !== undefined) this.selector(`${path}.select`, v.select, scope);
    if (v.abilities !== undefined) this.selector(`${path}.abilities`, v.abilities, scope);
    if (v.abilities !== undefined && v.select !== undefined) this.err(path, "select (spells) and abilities (activated abilities' sources) don't go together");
    // engine 0.27.0 (601.2f, 118.9): costIncrease { life, targets?, player? }: "Spells your opponents cast that target this
    // creature cost an additional 3 life to cast" (Terror of the Peaks); targets: a selector one of its targets matches
    if (v.targets !== undefined) this.selector(`${path}.targets`, v.targets, scope);
    if (v.life !== undefined) this.number(`${path}.life`, v.life, scope);
    if (v.life !== undefined && v.amount !== undefined) this.err(path, "costIncrease takes amount (mana) or life, not both");
    // engine 0.28.0 (601.2f): colored: "cost {W}{U}{B}{R}{G} less ... This effect reduces only the amount of colored mana you pay" (Morophon)
    else if (v.colored !== undefined) {
      if (typeof v.colored !== "string" || !/^(\{[WUBRG]\})+$/.test(v.colored)) this.err(`${path}.colored`, 'colored is colored mana symbols, like "{W}{U}{B}{R}{G}"');
      if (v.amount !== undefined || v.abilities !== undefined) this.err(path, "colored goes without amount or abilities");
    } else if (v.amount === undefined && v.life === undefined) this.err(path, `${key} needs "amount"`);
    else if (v.amount !== undefined) this.number(`${path}.amount`, v.amount, scope);
    if (v.player !== undefined && !["you", "opponents", "each"].includes(v.player as string)) this.err(`${path}.player`, 'player is "you" (the default), "opponents" or "each"');
    for (const b of ["minOne", "notOnCastersTurn"]) if (v[b] !== undefined && v[b] !== true) this.err(`${path}.${b}`, `${b} is true`);
  }

  /** 601.2b (engine 0.29.0): "As an additional cost to cast [spells], you may [cost]" offered by a permanent (Defiler of Vigor). */
  private optionalCost(path: string, v: Json, scope: Scope) {
    if (!isObj(v)) return this.err(path, "should be { select, cost, colored?, player?, prompt? }");
    for (const k of Object.keys(v)) if (!["select", "cost", "colored", "player", "prompt"].includes(k)) this.err(`${path}.${k}`, `unknown field "${k}" in optionalCost (allowed: select, cost, colored, player, prompt)`);
    if (v.select !== undefined) this.selector(`${path}.select`, v.select, scope);
    if (v.cost === undefined) this.err(`${path}.cost`, "optionalCost needs cost");
    else this.cost(`${path}.cost`, v.cost, scope);
    if (v.colored !== undefined && (typeof v.colored !== "string" || !/^(\{[WUBRG]\})+$/.test(v.colored))) this.err(`${path}.colored`, 'colored is colored mana symbols, like "{G}"');
    if (v.player !== undefined && !["you", "opponents", "each"].includes(v.player as string)) this.err(`${path}.player`, 'player is "you" (the default), "opponents" or "each"');
    if (v.prompt !== undefined && typeof v.prompt !== "string") this.err(`${path}.prompt`, "prompt is text");
  }

  private continuous(path: string, v: Json, scope: Scope) {
    if (!isObj(v)) return this.err(path, "a continuous effect is an object");
    const allowed = ["layer", "affects", "player", "do", "duration", "lockSet"];
    for (const k of Object.keys(v)) if (!allowed.includes(k)) this.err(`${path}.${k}`, `unknown field "${k}" in a continuous effect (allowed: ${allowed.join(", ")})`);
    if (!isObj(v.do)) return this.err(`${path}.do`, "a continuous effect needs do: { ... }");
    // engine 0.33.0: an unknown duration used to be read as "forever"
    const DURATIONS = ["endOfTurn", "thisTurn", "endOfCombat", "untilYourNextTurn", "yourNextTurn", "untilEndOfYourNextTurn", "endOfYourNextTurn", "nextUntapStep", "untilYourNextEndStep", "yourNextEndStep", "forever", "whileSource", "whileYouControl"];
    if (v.duration !== undefined && !(typeof v.duration === "string" && DURATIONS.includes(v.duration)) && !(isObj(v.duration) && ("untilLeaves" in v.duration || "whileYouControl" in v.duration) && Object.keys(v.duration).length === 1))
      this.err(`${path}.duration`, `duration is one of ${DURATIONS.join(", ")}, { untilLeaves: <object> } or { whileYouControl: <object> }`);
    const layer = v.layer === undefined ? undefined : String(v.layer);
    for (const k of Object.keys(v.do)) {
      const layers = LAYER_OF_DO[k];
      if (!layers) this.err(`${path}.do.${k}`, `"${k}" isn't a continuous-effect action (${Object.keys(LAYER_OF_DO).join(", ")})`);
      else if (layer !== undefined && !layers.includes(layer)) this.err(`${path}.do.${k}`, `${k} belongs in layer ${layers.join(" or ")}, not layer ${layer} (613.1)`);
    }
    if (v.affects !== undefined && typeof v.affects !== "string") this.selectorOrObjects(`${path}.affects`, v.affects, scope);
    // engine 0.17.0: addSubtypes is a list of words, or { chosenType: true } (the source's chosen creature type)
    const st = v.do.addSubtypes;
    if (st !== undefined && !(Array.isArray(st) && st.every((x) => typeof x === "string")) && !(isObj(st) && (st.chosenType === true || st.chosenOption === true) && Object.keys(st).length === 1)) this.err(`${path}.do.addSubtypes`, "addSubtypes is a list of words, { chosenType: true } or { chosenOption: true }");
    // 707.9: copyOf: { of: <objects>, except: { ... } }
    const co = v.do.copyOf;
    if (isObj(co)) {
      for (const k of Object.keys(co)) if (k !== "of" && k !== "except") this.err(`${path}.do.copyOf.${k}`, `unknown field "${k}" in copyOf (allowed: of, except)`);
      if (co.of === undefined) this.err(`${path}.do.copyOf`, 'copyOf with an exception is { of, except }');
      else this.objects(`${path}.do.copyOf.of`, co.of, scope);
      if (co.except !== undefined) this.copyExcept(`${path}.do.copyOf.except`, co.except, scope);
    }
  }

  /** 707.9a-b: the "except ..." of a copy effect. */
  private copyExcept(path: string, v: Json, scope: Scope) {
    const allowed = ["name", "legendary", "addTypes", "addSubtypes", "creatureTypes", "colors", "power", "toughness", "abilities", "noManaCost"];
    if (!isObj(v)) return this.err(path, `except is an object (${allowed.join(", ")})`);
    for (const [k, x] of Object.entries(v)) {
      if (!allowed.includes(k)) this.err(`${path}.${k}`, `unknown field "${k}" in except (allowed: ${allowed.join(", ")})`);
      else if (k === "name" && typeof x !== "string") this.err(`${path}.name`, "name is text");
      else if (k === "noManaCost" && x !== true) this.err(`${path}.noManaCost`, "noManaCost is true (707.9: \"with no mana cost\")");
      else if (k === "legendary" && typeof x !== "boolean") this.err(`${path}.legendary`, "legendary is true (it's legendary) or false (it isn't)");
      else if ((k === "addTypes" || k === "addSubtypes" || k === "creatureTypes") && (!Array.isArray(x) || !x.every((t) => typeof t === "string"))) this.err(`${path}.${k}`, `${k} is a list of words`);
      else if (k === "colors" && (!Array.isArray(x) || !x.every((c) => typeof c === "string" && /^[WUBRG]$/.test(c)))) this.err(`${path}.colors`, 'colors is a list of color letters, like ["B"]');
      else if (k === "power" || k === "toughness") this.number(`${path}.${k}`, x, scope);
      else if (k === "abilities") {
        if (!Array.isArray(x)) this.err(`${path}.abilities`, "abilities is a list of abilities");
        else x.forEach((a, i) => (a === "thisAbility" ? undefined : isObj(a) && !("kind" in a) ? this.ability(`${path}.abilities[${i}]`, { kind: "keyword", ...a }) : this.ability(`${path}.abilities[${i}]`, a)));
      }
    }
  }

  private selectorOrObjects(path: string, v: Json, scope: Scope) {
    if (isObj(v) && Object.keys(v).some((k) => ["minus", "union", "select", "topOf", "follow", "attachedTo", "linked", "sourceOf"].includes(k))) return this.objects(path, v, scope);
    if (isObj(v)) return this.selector(path, v, scope);
    return this.objects(path, v, scope);
  }

  private eventPattern(path: string, v: Json, scope: Scope) {
    if (!isObj(v)) return this.err(path, "an event pattern is { event, ... }");
    // 603.8 (engine 0.26.0): a state trigger needs its condition
    if (v.event === "state") {
      if (v.if === undefined) this.err(`${path}.if`, "a state trigger is { event: \"state\", if: <condition> }");
      else this.condition(`${path}.if`, v.if, scope);
    }
    // engine 0.26.0 (603.2): "whenever A, B, or C": { event: "anyOf", of: [pattern, ...], as? }
    if (v.event === "anyOf") {
      if (!Array.isArray(v.of) || v.of.length < 2) return this.err(`${path}.of`, "anyOf takes of: a list of two or more event patterns");
      v.of.forEach((x, i) => {
        if (isObj(x) && x.event === "anyOf") this.err(`${path}.of[${i}]`, "anyOf patterns don't nest");
        else this.eventPattern(`${path}.of[${i}]`, x, scope);
      });
      for (const k of Object.keys(v)) if (!["event", "of", "as"].includes(k)) this.err(`${path}.${k}`, `unknown field "${k}" on an anyOf pattern (allowed: of, as)`);
      return;
    }
    if (typeof v.event !== "string" || !EVENTS.includes(v.event)) this.err(`${path}.event`, `"${String(v.event)}" is not an event (${EVENTS.join(", ")})`);
    // 106.12a: "whenever you tap a permanent for {C}": the mana type it must have made
    if (v.mana !== undefined && (v.event !== "tapForMana" || typeof v.mana !== "string" || !/^([WUBRGC]|chosen)$/.test(v.mana))) this.err(`${path}.mana`, 'mana is one mana letter, like "C", or "chosen" (the source\'s chosen color), on a tapForMana pattern');
    // engine 0.35.0: a beginStep pattern's step must be a real step name ("combat" passed and never fired)
    if (v.event === "beginStep" && v.step !== undefined && !(typeof v.step === "string" ? STEP_WORDS.includes(v.step) : Array.isArray(v.step) && v.step.every((x) => typeof x === "string" && STEP_WORDS.includes(x))))
      this.err(`${path}.step`, `step is one of ${STEP_WORDS.join(", ")} (or a list of them)`);
    if (v.nth !== undefined && ((v.event !== "draw" && v.event !== "cast" && v.event !== "beginStep") || typeof v.nth !== "number" || !Number.isInteger(v.nth) || v.nth < 1)) this.err(`${path}.nth`, 'nth is a whole number 1 or more, on a draw, cast or beginStep pattern ("their second card each turn" = 2; "your second main phase" = beginStep main2 with nth 2)');
    // engine 0.20.0 (504.1): "except the first one [you] draw in each of [your] draw steps", on a draw pattern
    if (v.exceptFirstInDrawStep !== undefined && (v.event !== "draw" || v.exceptFirstInDrawStep !== true)) this.err(`${path}.exceptFirstInDrawStep`, "exceptFirstInDrawStep is true, on a draw pattern");
    // 702.104a: "whenever you cast or copy ...": orCopy on a cast pattern also matches a spell being copied (707.10)
    // engine 0.17.0: targetedBy on a becomesTarget pattern: the spell or ability that targets
    if (v.targetedBy !== undefined) {
      if (v.event !== "becomesTarget") this.err(`${path}.targetedBy`, "targetedBy goes on a becomesTarget pattern");
      else this.selector(`${path}.targetedBy`, v.targetedBy, scope);
    }
    // engine 0.17.0: nthOf { types?, notTypes? } makes nth count only those spells ("their first noncreature spell each turn")
    if (v.nthOf !== undefined) {
      const n = v.nthOf;
      const list = (x: Json) => x === undefined || (Array.isArray(x) && x.length > 0 && x.every((y) => typeof y === "string"));
      if (v.event !== "cast" || v.nth === undefined || !isObj(n) || (n.types === undefined && n.notTypes === undefined && n.subtypes === undefined) || !list(n.types) || !list(n.notTypes) || !list(n.subtypes) || Object.keys(n).some((k) => !["types", "notTypes", "subtypes"].includes(k)))
        this.err(`${path}.nthOf`, "nthOf is { types?: [...], notTypes?: [...], subtypes?: [...] } on a cast pattern with nth");
    }
    // 601.2a (engine 0.17.0): "whenever you cast a spell from exile" / "from anywhere other than their hand"
    if (v.event === "cast" && v.from !== undefined && !zoneListOk(v.from)) this.err(`${path}.from`, 'from on a cast pattern is a zone, a list of zones, or { not: zone }');
    if (v.orCopy !== undefined && (v.event !== "cast" || v.orCopy !== true)) this.err(`${path}.orCopy`, "orCopy: true goes on a cast pattern (\"whenever you cast or copy\")");
    // 614.1a (engine 0.16.0): token: { type, subtype, name } limits a createTokens pattern to those tokens
    if (v.token !== undefined) {
      const t = v.token;
      if (v.event !== "createTokens" || !tokenFilterOk(t))
        this.err(`${path}.token`, 'token: { type, subtype, name } (each a word or a list) goes on a createTokens pattern');
    }
    // 500.7 (engine 0.25.0): "at the beginning of that turn's end step": extraTurn names the turn an extraTurn's `as` bound
    if (v.extraTurn !== undefined) {
      if (v.event !== "beginStep") this.err(`${path}.extraTurn`, "extraTurn goes on a beginStep pattern");
      else this.number(`${path}.extraTurn`, v.extraTurn, scope);
    }
    // engine 0.36.0 (603.2): "for the first time each turn": the first matching event this turn, counted from the turn's
    // start (true), or the first for that player ("perPlayer") or that object ("perObject")
    if (v.firstTimeEachTurn !== undefined && ![true, "perPlayer", "perObject"].includes(v.firstTimeEachTurn as never)) this.err(`${path}.firstTimeEachTurn`, 'firstTimeEachTurn is true, "perPlayer" or "perObject"');
    // 603.2c (engine 0.17.0): a count-grouped damage trigger once per player dealt damage
    if (v.perPlayer !== undefined && ((v.event !== "damage" && v.event !== "unblocked") || v.perPlayer !== true || !isObj(v.as) || !("count" in v.as))) this.err(`${path}.perPlayer`, "perPlayer: true goes on a damage pattern whose as: binds count (\"one or more ... deal combat damage to a player\", once per player)");
    // engine 0.24.0: a zoneChange pattern's from may be a list of zones; owner is whose card moved
    if (v.event === "zoneChange" && v.from !== undefined && !zoneListOk(v.from)) this.err(`${path}.from`, "from on a zoneChange pattern is a zone, a list of zones, or { not: zone }");
    if (v.event === "zoneChange" && v.owner !== undefined && !PLAYER_REL.includes(v.owner as string)) this.err(`${path}.owner`, `owner on a zoneChange pattern is ${PLAYER_REL.join(", ")}`);
    // 700.4 (engine 0.22.0): "leaves the battlefield without dying": a zoneChange pattern that excludes a destination
    if (v.notTo !== undefined && (v.event !== "zoneChange" || typeof v.notTo !== "string" || !["graveyard", "exile", "hand", "library", "battlefield", "stack", "command"].includes(v.notTo)))
      this.err(`${path}.notTo`, 'notTo is a zone, on a zoneChange pattern ("leaves the battlefield without dying" is from battlefield, notTo graveyard)');
    if (v.reaches !== undefined && (v.event !== "putCounters" || typeof v.kind !== "string" || typeof v.reaches !== "number" || !Number.isInteger(v.reaches) || v.reaches < 1)) this.err(`${path}.reaches`, "reaches is a whole number, on a putCounters pattern with a kind (\"when the twelfth hour counter is put on it\" = 12)");
    // engine 0.26.0: by: who puts the counters, on a putCounters pattern
    if (v.by !== undefined && v.event === "putCounters" && !PLAYER_REL.includes(v.by as string)) this.err(`${path}.by`, `by on a putCounters pattern is ${PLAYER_REL.join(", ")}`);
    if (v.each !== undefined && (v.event !== "putCounters" || v.each !== true)) this.err(`${path}.each`, "each: true goes on a putCounters pattern (\"whenever a counter is put on\": once per counter)");
    if (v.last !== undefined && (v.event !== "countersRemoved" || v.last !== true)) this.err(`${path}.last`, "last: true goes on a countersRemoved pattern (\"when the last ... counter is removed\")");
    if (v.defender !== undefined && !["playerAttacks", "becomesBlocked", "unblocked"].includes(v.event as string)) this.err(`${path}.defender`, "defender goes on a playerAttacks, becomesBlocked or unblocked pattern");
    // engine 0.23.0: "whenever [a creature] becomes blocked by a creature": attacker on a blocks pattern
    if (v.attacker !== undefined) {
      if (v.event !== "blocks") this.err(`${path}.attacker`, "attacker goes on a blocks pattern (the creature it blocks)");
      else this.selector(`${path}.attacker`, v.attacker, scope);
    }
    // 506.5 (engine 0.15.0): "attacks alone"
    if (v.alone !== undefined && (v.event !== "attacks" || v.alone !== true)) this.err(`${path}.alone`, "alone: true goes on an attacks pattern (\"attacks alone\")");
    // 715.2: a chapter ability: { event: "chapter", chapter: 2 } or chapter: [1, 2] ("I, II —")
    if (v.event === "chapter") {
      const list = Array.isArray(v.chapter) ? v.chapter : [v.chapter];
      if (!list.length || list.some((n) => typeof n !== "number" || !Number.isInteger(n) || n < 1)) this.err(`${path}.chapter`, "chapter is a chapter number 1 or more, or a list of them");
    } else if (v.chapter !== undefined) this.err(`${path}.chapter`, "chapter goes on a chapter pattern");
    if (v.event === "levelUp" && (typeof v.level !== "number" || !Number.isInteger(v.level) || v.level < 2)) this.err(`${path}.level`, "level is the level the Class becomes, 2 or more");
    if (v.as !== undefined) {
      if (!isObj(v.as)) this.err(`${path}.as`, "as: binds what the trigger saw, e.g. { player: p, object: o }");
      else
        for (const [k, name] of Object.entries(v.as)) {
          if (typeof name !== "string" || !NAME.test(name)) this.err(`${path}.as.${k}`, "should be a variable name");
          else scope.add(name);
        }
    }
    if (v.cards !== undefined) {
      if (v.event !== "mills") this.err(`${path}.cards`, "cards goes on a mills pattern (the milled cards it counts)");
      else this.selector(`${path}.cards`, v.cards, scope);
    }
    if (v.won !== undefined && (v.event !== "flipsCoin" || typeof v.won !== "boolean")) this.err(`${path}.won`, "won: true or false goes on a flipsCoin pattern");
    if (v.fully !== undefined && (v.event !== "unlocksDoor" || v.fully !== true)) this.err(`${path}.fully`, "fully: true goes on an unlocksDoor pattern (\"whenever you fully unlock a Room\", 709.5i)");
    if (v.face !== undefined && (v.event !== "transformsInto" || (v.face !== 0 && v.face !== 1))) this.err(`${path}.face`, "face is 0 (front) or 1 (back), on a transformsInto pattern");
    // engine 0.26.0 (603.4): onlyIf: a condition of the trigger event itself, checked only as it triggers
    if (v.onlyIf !== undefined) this.condition(`${path}.onlyIf`, v.onlyIf, scope);
  }

  // ---------------------------------------------------------------- steps

  /** Checks a list of steps; returns the scope after them (later steps may read what earlier ones bound). */
  steps(path: string, v: Json, scope0: Scope): Scope {
    const scope = scope0;
    if (!Array.isArray(v)) {
      this.err(path, "should be a list of steps");
      return scope;
    }
    v.forEach((st, i) => this.step(`${path}[${i}]`, st, scope));
    return scope;
  }

  private step(path: string, st: Json, scope: Scope) {
    if (!isObj(st)) return this.err(path, "a step is an object like { draw: 1 }");
    const keys = Object.keys(st);
    if ("if" in st) {
      for (const k of keys) if (!["if", "then", "else"].includes(k)) this.err(`${path}.${k}`, `unknown field "${k}" in an if step (allowed: if, then, else)`);
      this.condition(`${path}.if`, st.if, scope);
      if (st.then === undefined) this.err(path, 'an if step needs "then"');
      else this.steps(`${path}.then`, st.then, new Set(scope));
      if (st.else !== undefined) this.steps(`${path}.else`, st.else, new Set(scope));
      return;
    }
    if (keys.length !== 1) return this.err(path, `a step has exactly one block, found ${keys.length ? keys.join(", ") : "none"}`);
    const name = keys[0];
    const def = BLOCK_BY_NAME[name];
    if (!def) return this.err(`${path}.${name}`, `"${name}" is not a dg-card/1 block`);
    const p = `${path}.${name}`;
    let args = st[name];
    if (name === "let") {
      if (!isObj(args) || Object.keys(args).length === 0) return this.err(p, "let is { name: <number expression> }");
      for (const [k, e] of Object.entries(args)) {
        if (!NAME.test(k)) this.err(`${p}.${k}`, "should be a variable name");
        // engine 0.27.0: { test: <condition> } binds true or false (for forEach collect: "each player who chose fame")
        if (isObj(e) && "test" in e && Object.keys(e).length === 1) this.condition(`${p}.${k}.test`, e.test, scope);
        else this.number(`${p}.${k}`, e, scope);
        scope.add(k);
      }
      return;
    }
    if (name === "targets") return this.targets(p, args, scope);
    if (def.group === "replace" && this.withDepth === 0) this.err(p, `${name} changes the event being replaced, so it only goes in a replacement's "with" (614)`);
    // 615.5: the steps after a prevent step can use the amount it prevented
    if (name === "prevent") scope.add("prevented");
    // 508.4: "tapped and attacking": true, or a $player / $attacker to attack the same way
    if ((name === "createToken" || name === "copy") && isObj(args) && args.attacking !== undefined && args.attacking !== true) {
      if (typeof args.attacking !== "string" || !this.ref(`${p}.attacking`, args.attacking, scope)) this.err(`${p}.attacking`, 'attacking is true (what this attacks) or a "$name" of a player or an attacking creature');
    }
    if (name === "addReplacement" && isObj(args)) {
      const inner = new Set(scope);
      if (args.replaces !== undefined) this.eventPattern(`${p}.replaces`, args.replaces, inner);
      if (args.with !== undefined) this.replacementWith(`${p}.with`, args.with, inner);
      for (const k of ["uses", "shield"]) if (args[k] !== undefined) this.number(`${p}.${k}`, args[k], scope);
      for (const k of Object.keys(args)) if (!(k in def.fields)) this.err(`${p}.${k}`, `unknown field "${k}" in addReplacement (allowed: ${Object.keys(def.fields).join(", ")})`);
      if (args.replaces === undefined || args.with === undefined) this.err(p, 'addReplacement needs "replaces" and "with"');
      return;
    }
    if (name === "repeat" && isObj(args)) {
      // engine 0.16.0: the conditions are checked after each pass, so they see what `do` bound; collect: { var: into }
      const inner = new Set(scope);
      for (const k of Object.keys(args)) if (!(k in def.fields)) this.err(`${p}.${k}`, `unknown field "${k}" in repeat (allowed: ${Object.keys(def.fields).join(", ")})`);
      if (args.times !== undefined) this.number(`${p}.times`, args.times, scope);
      const collect = isObj(args.collect) ? args.collect : null;
      if (args.collect !== undefined && !collect) this.err(`${p}.collect`, 'collect is { "<variable bound in do>": "<new variable>" }');
      for (const into of Object.values(collect ?? {})) {
        if (typeof into !== "string" || !NAME.test(into)) this.err(`${p}.collect`, "collect names a new variable (without the $)");
        else inner.add(into);
      }
      if (args.do === undefined) this.err(p, 'repeat needs "do"');
      else this.steps(`${p}.do`, args.do, inner);
      for (const from of Object.keys(collect ?? {})) if (!inner.has(from)) this.err(`${p}.collect.${from}`, `$${from} isn't bound in do`);
      for (const k of ["while", "until"]) if (args[k] !== undefined) this.condition(`${p}.${k}`, args[k], inner);
      if (args.times === undefined && args.while === undefined && args.until === undefined) this.err(p, 'repeat needs "times", "while" or "until"');
      for (const into of Object.values(collect ?? {})) if (typeof into === "string") scope.add(into);
      return;
    }
    if (name === "swapToken" && isObj(args) && args.only !== undefined && !tokenFilterOk(args.only)) this.err(`${p}.only`, "only: { type, subtype, name } (each a word or a list)");
    if (name === "unless" && isObj(args) && args.payOptions !== undefined) {
      if (!Array.isArray(args.payOptions) || args.payOptions.length < 2) this.err(`${p}.payOptions`, "payOptions is a list of two or more costs");
      else args.payOptions.forEach((c, i) => this.cost(`${p}.payOptions[${i}]`, c, scope));
    }
    if (name === "reflexive" && isObj(args)) {
      // 603.12: its targets are its own, chosen as it goes on the stack, and only its effect sees them
      const inner = new Set(scope);
      for (const k of Object.keys(args)) if (!(k in def.fields)) this.err(`${p}.${k}`, `unknown field "${k}" in reflexive (allowed: ${Object.keys(def.fields).join(", ")})`);
      if (args.if !== undefined) this.condition(`${p}.if`, args.if, scope);
      if (args.targets !== undefined) this.targets(`${p}.targets`, args.targets, inner);
      if (args.effect === undefined) this.err(p, 'reflexive needs "effect"');
      else this.value(`${p}.effect`, args.effect, { kind: "steps" }, inner);
      return;
    }
    if (!isObj(args)) {
      if (!def.shorthand) return this.err(p, `${name} takes an object of fields (${Object.keys(def.fields).join(", ")})`);
      args = { [def.shorthand]: args };
    }
    const inner = def.group === "flow" || def.name === "may" || def.name === "unless" || def.name === "delayed" ? new Set(scope) : scope;
    // engine 0.15.0: a delayed trigger's `when` is an event pattern; its `as:` binds names for its effect
    if (def.name === "delayed" && args.when !== undefined) this.eventPattern(`${p}.when`, args.when, inner);
    if (def.name === "forEach") {
      const as = typeof args.as === "string" ? args.as : "each";
      inner.add(as);
    }
    this.fields(p, args, def.fields, inner, name);
    // engine 0.21.0: forEach collect { "<variable bound in do>": "<new variable>" }, readable after the forEach
    if (def.name === "forEach" && args.collect !== undefined) {
      const collect = isObj(args.collect) ? args.collect : null;
      if (!collect) this.err(`${p}.collect`, 'collect is { "<variable bound in do>": "<new variable>" }');
      for (const [from, into] of Object.entries(collect ?? {})) {
        // engine 0.27.0: bound anywhere in do, also inside an if (a pass that doesn't bind it gathers nothing)
        if (!inner.has(from) && !JSON.stringify(args.do).includes(`"as":"${from}"`)) this.err(`${p}.collect.${from}`, `$${from} isn't bound in do`);
        if (typeof into !== "string" || !NAME.test(into)) this.err(`${p}.collect`, "collect names a new variable (without the $)");
        else scope.add(into);
      }
    }
    if (def.oneOf && !def.oneOf.some((k) => k in (args as JsonObject))) this.err(p, `${name} needs one of: ${def.oneOf.join(", ")}`);
    if (def.name === "continuous") this.continuous(p, args, scope);
    // 401.7 (engine 0.26.0): "top", "bottom", or N (Nth from the top, 1 = the top)
    if (def.name === "move" && args.position !== undefined && args.position !== "top" && args.position !== "bottom" && !(Number.isInteger(args.position) && (args.position as number) >= 1)) this.err(`${p}.position`, 'position is "top", "bottom" or a whole number N (Nth from the top)');
    if ((def.name === "search" || def.name === "choose") && args.group !== undefined) this.groupRule(`${p}.group`, args.group, scope);
    if (def.name === "ruleEffect") this.ruleEffect(p, args, scope);
    if (def.name === "copy" && args.except !== undefined) this.copyExcept(`${p}.except`, args.except, scope);
    // engine 0.19.0 (122.5): a number of counters, "any" (any number of each kind) or "all"
    if (def.name === "moveCounters" && args.amount !== undefined && args.amount !== "all" && args.amount !== "any") this.number(`${p}.amount`, args.amount, scope);
    if (def.name === "removeCounters" && args.upTo !== undefined && args.kind !== "any") this.err(`${p}.upTo`, 'upTo goes with kind "any" ("remove up to N counters")');
    // engine 0.22.0: "that creature enters with an additional +1/+1 counter": { kind, amount? }
    if (def.name === "nextSpell" && args.counters !== undefined) {
      const c = args.counters;
      if (!isObj(c) || typeof c.kind !== "string" || Object.keys(c).some((k) => k !== "kind" && k !== "amount")) this.err(`${p}.counters`, "counters is { kind, amount? }");
      else if (c.amount !== undefined) this.number(`${p}.counters.amount`, c.amount, scope);
    }
    if (def.name === "returnToBattlefield" && args.becomes !== undefined) this.continuous(`${p}.becomes`, { do: args.becomes }, scope);
    if ((def.name === "returnToBattlefield" || def.name === "move") && args.counters !== undefined) {
      if (!isObj(args.counters) || !Object.keys(args.counters).length) this.err(`${p}.counters`, 'counters is { "<kind>": <number> }, like { "+1/+1": 1 }');
      else for (const [k, n] of Object.entries(args.counters)) this.number(`${p}.counters.${k}`, n, scope);
    }
    // a may / unless step's own `as` is visible after it
    if ((def.name === "may" || def.name === "unless") && typeof args.as === "string") scope.add(args.as);
    // engine 0.35.0 (701.38): a vote on words binds "<as>_<word>", the votes each word got
    if (def.name === "vote") {
      if (args.options !== undefined && !(Array.isArray(args.options) && args.options.length >= 2 && args.options.every((w) => typeof w === "string" && NAME.test(w))))
        this.err(`${p}.options`, "options is a list of two or more words (letters, digits and _)");
      else if (Array.isArray(args.options) && typeof args.as === "string") for (const w of args.options) scope.add(`${args.as}_${w}`);
    }
  }

  // ---------------------------------------------------------------- expressions

  private ref(path: string, v: string, scope: Scope): boolean {
    if (!VAR.test(v)) return false;
    if (!scope.has(v.slice(1))) this.err(path, `${v} is used before anything binds it (bind it with a target id, as:, let, or forEach)`);
    return true;
  }

  private objects(path: string, v: Json, scope: Scope): void {
    if (typeof v === "string") {
      if (v === "self" || v === "it") return;
      if (!this.ref(path, v, scope)) this.err(path, `"${v}" is not an object reference ("self", "$name", { select }, { minus }, ...)`);
      return;
    }
    if (Array.isArray(v)) return v.forEach((x, i) => this.objects(`${path}[${i}]`, x, scope));
    if (!isObj(v) || Object.keys(v).length === 0) return this.err(path, "should be an object reference");
    const keys = Object.keys(v);
    const k = keys[0];
    switch (k) {
      case "select":
        if (keys.length > 1) this.err(path, "{ select } takes nothing else");
        return this.selector(`${path}.select`, v.select, scope);
      case "minus":
      case "union":
        if (!Array.isArray(v[k]) || (v[k] as Json[]).length < 2) return this.err(`${path}.${k}`, `${k} takes a list of two or more references`);
        return (v[k] as Json[]).forEach((x, i) => this.objects(`${path}.${k}[${i}]`, x, scope));
      case "topOf": {
        const t = v.topOf;
        if (!isObj(t)) return this.err(`${path}.topOf`, "topOf is { library: <player>, count? }");
        if (t.library !== undefined) this.player(`${path}.topOf.library`, t.library, scope);
        if (t.count !== undefined) this.number(`${path}.topOf.count`, t.count, scope);
        return;
      }
      case "follow":
        // engine 0.19.0: "self" too ("return this card", for an ability whose source has since changed zones)
        if (typeof v.follow !== "string" || (v.follow !== "self" && !this.ref(`${path}.follow`, v.follow, scope))) this.err(`${path}.follow`, "follow takes a $variable or self");
        for (const x of keys) if (!["follow", "to", "in"].includes(x)) this.err(`${path}.${x}`, `unknown field "${x}" in follow (allowed: to, in)`);
        return;
      case "attachedTo":
        return this.objects(`${path}.attachedTo`, v.attachedTo, scope);
      case "linked":
        if (typeof v.linked !== "string") this.err(`${path}.linked`, "linked takes the link's name");
        return;
      case "first":
        return this.objects(`${path}.first`, v.first, scope);
      case "sourceOf": // engine 0.37.0: the source of an ability on the stack
        return this.objects(`${path}.sourceOf`, v.sourceOf, scope);
      default:
        this.err(path, `"${k}" isn't an object reference (select, minus, union, topOf, follow, attachedTo, linked, first)`);
    }
  }

  private player(path: string, v: Json, scope: Scope) {
    if (typeof v === "string") {
      if (["you", "active", "defending", "enchanted"].includes(v)) return;
      if (this.ref(path, v, scope)) return;
      return this.err(path, `"${v}" is not one player (use you, active, $name, { controllerOf }, { ownerOf }; for "each opponent" use forEach)`);
    }
    if (isObj(v) && Object.keys(v).length === 1 && ("controllerOf" in v || "ownerOf" in v)) {
      const k = Object.keys(v)[0];
      return this.objects(`${path}.${k}`, v[k], scope);
    }
    this.err(path, "should be a player");
  }

  private players(path: string, v: Json, scope: Scope) {
    if (typeof v === "string" && ["each", "opponent", "opponents", "you", "others"].includes(v)) return;
    if (Array.isArray(v)) return v.forEach((x, i) => this.player(`${path}[${i}]`, x, scope));
    return this.player(path, v, scope);
  }

  private number(path: string, v: Json, scope: Scope): void {
    if (typeof v === "number") return Number.isInteger(v) ? undefined : this.err(path, "numbers are whole numbers");
    if (typeof v === "string") {
      if (!this.ref(path, v, scope)) this.err(path, `"${v}" is not a number or a $variable`);
      return;
    }
    if (!isObj(v)) return this.err(path, "should be a number expression");
    const keys = Object.keys(v);
    const main = keys.filter((k) => k !== "lki");
    if (main.length !== 1) return this.err(path, `a number expression has one operation, found ${main.join(", ") || "none"}`);
    const k = main[0];
    const arg = v[k];
    switch (k) {
      case "count":
        return this.selectorOrObjects(`${path}.count`, arg, scope);
      case "devotion":
        // 700.5a: one color, or a list for "devotion to red and green"
        if (!(Array.isArray(arg) ? arg : [arg]).length || !(Array.isArray(arg) ? arg : [arg]).every((c: Json) => typeof c === "string" && COLORS_WORDS.includes(c))) this.err(`${path}.devotion`, "devotion takes a color or a list of colors");
        return;
      case "x":
        if (arg !== true) this.err(`${path}.x`, "use { x: true } for the X paid");
        return;
      case "domain": // 207.2c (engine 0.35.0): true (you) or a player
        if (arg !== true) this.player(`${path}.domain`, arg, scope);
        return;
      case "timesKicked": // 702.33c (engine 0.18.0)
      case "timesSquadPaid": // 702.157a (engine 0.35.0)
        if (arg !== true) this.err(`${path}.${k}`, `use { ${k}: true }`);
        return;
      case "totalPower":
      case "totalToughness": // engine 0.34.0
      case "totalManaValue":
      case "greatestPower":
      case "greatestToughness": // engine 0.15.0
      case "cardTypes": // 205.2a: card types among those objects (delirium)
      case "colorsAmong": // engine 0.16.0: colors among those objects
        return this.selectorOrObjects(`${path}.${k}`, arg, scope);
      case "paidCount": {
        // engine 0.27.0 (118.3): how many objects a spell's costs used, read from outside it ("copy this spell for each
        // creature sacrificed this way"): { of: <spell>, kind: "paidSacrificed" | ... }
        if (!isObj(arg) || !PAID_VARS.includes(arg.kind as string) || arg.of === undefined || Object.keys(arg).length !== 2) return this.err(`${path}.paidCount`, `paidCount is { of: <spell>, kind: ${PAID_VARS.join(" | ")} }`);
        return this.objects(`${path}.paidCount.of`, arg.of, scope);
      }
      case "commanderCasts": // 903.8 (engine 0.22.0): times that commander was cast from the command zone this game
        return this.objects(`${path}.${k}`, arg, scope);
      case "power":
      case "toughness":
      case "manaValue":
        if ("lki" in v && typeof v.lki !== "boolean") this.err(`${path}.lki`, "lki is true or false");
        return this.objects(`${path}.${k}`, arg, scope);
      case "add":
      case "times":
      case "minus":
      case "min":
      case "max":
        if (!Array.isArray(arg) || arg.length < 2) return this.err(`${path}.${k}`, `${k} takes a list of two or more numbers`);
        return arg.forEach((x, i) => this.number(`${path}.${k}[${i}]`, x, scope));
      case "manaSpent":
        // 601.2h: the mana spent to cast it ({ manaSpent: self }); with a color, only that color's (adamant)
        if (isObj(arg) && "of" in arg) {
          for (const x of Object.keys(arg)) if (x !== "of" && x !== "color" && x !== "colors") this.err(`${path}.manaSpent.${x}`, `unknown field "${x}" (allowed: of, color, colors)`);
          if (arg.colors !== undefined && arg.colors !== true) this.err(`${path}.manaSpent.colors`, "colors: true counts the colors of mana spent (converge)");
          if (arg.color !== undefined && (typeof arg.color !== "string" || !/^[WUBRGC]$/.test(arg.color))) this.err(`${path}.manaSpent.color`, 'color is one mana letter, like "R"');
          return this.objects(`${path}.manaSpent.of`, arg.of, scope);
        }
        return this.objects(`${path}.manaSpent`, arg, scope);
      case "halfUp":
      case "halfDown":
        // 107.1a: "half X, rounded up / down"
        return this.number(`${path}.${k}`, arg, scope);
      case "distinct": // engine 0.17.0: how many different powers / names / mana values among those objects
        if (!isObj(arg) || arg.of === undefined || !["power", "toughness", "name", "manaValue"].includes(arg.by as string)) return this.err(`${path}.distinct`, 'distinct is { of: <objects or selector>, by: "power" | "toughness" | "name" | "manaValue" }');
        return this.selectorOrObjects(`${path}.distinct.of`, arg.of, scope);
      case "greatest": {
        // engine 0.17.0: "the greatest number of ... among your opponents": the number worked out for each player, highest
        if (!isObj(arg) || typeof arg.as !== "string" || !NAME.test(arg.as) || arg.of === undefined) return this.err(`${path}.greatest`, "greatest is { players, as, of: <number using $as> }");
        if (arg.players !== undefined) this.players(`${path}.greatest.players`, arg.players, scope);
        const inner = new Set(scope);
        inner.add(arg.as);
        return this.number(`${path}.greatest.of`, arg.of, inner);
      }
      case "resolvedThisTurn": // engine 0.17.0: times this ability resolved this turn, this time included
      case "playersInGame": // engine 0.24.0 (102.1): how many players are still in the game
      case "opponentsAttacked": // engine 0.34.0 (702.121a): opponents you attacked with a creature this combat
      case "startingLife": // engine 0.17.0, 103.4: the game's starting life total
      case "chosenNumber": // engine 0.20.0, 607.2d: the number its source chose with choose { number }
        if (arg !== true) this.err(`${path}.${k}`, `${k}: true`);
        return;
      case "castThisGame": // engine 0.26.0: spells with this name you've cast this game
        if (typeof arg !== "string" || !arg) this.err(`${path}.${k}`, "castThisGame is a card name");
        return;
      case "turnsTaken": // engine 0.17.0: turns that player has begun this game, this one included
      case "librarySize":
      case "graveyardSize": // engine 0.25.0
      case "speed": // engine 0.28.0, 702.179f
      case "handSize":
      case "life":
      case "commanderColors": // 903.4: how many colors are in the player's commanders' color identity
        return this.player(`${path}.${k}`, arg, scope);
      case "counters":
        if (!isObj(arg) || typeof arg.kind !== "string" || arg.on === undefined) return this.err(`${path}.counters`, "counters is { on, kind }");
        return this.objects(`${path}.counters.on`, arg.on, scope);
      case "spellsCast":
        return this.player(`${path}.spellsCast`, arg, scope);
      case "cardsDrawn":
        return this.player(`${path}.cardsDrawn`, arg, scope);
      case "castThisTurn": {
        // spells cast this turn: { by?, types?, colors?, before?, sum? }
        if (!isObj(arg)) return this.err(`${path}.castThisTurn`, "castThisTurn is { by?, types?, colors?, before?, sum? }");
        for (const [f, x] of Object.entries(arg)) {
          const q = `${path}.castThisTurn.${f}`;
          if (f === "by") {
            if (x !== "anyone" && x !== "opponents") this.player(q, x, scope);
          } else if (f === "types" || f === "colors") {
            if (!Array.isArray(x) || !x.every((y) => typeof y === "string")) this.err(q, `${f} is a list of words, like ["instant", "sorcery"]`);
            else if (f === "colors" && !x.every((y) => /^[WUBRG]$/.test(y as string))) this.err(q, "colors are letters W U B R G");
          } else if (f === "notTypes" || f === "subtypes") {
            if (!Array.isArray(x) || !x.every((y) => typeof y === "string")) this.err(q, `${f} is a list of words, like ["creature"]`);
          } else if (f === "before") this.objects(q, x, scope);
          else if (f === "sum") {
            if (x !== "manaValue") this.err(q, 'sum is "manaValue" (the total mana value instead of the count)');
          } else this.err(q, `unknown field "${f}" in castThisTurn (allowed: by, types, notTypes, subtypes, colors, before, sum)`);
        }
        return;
      }
      case "stormCount":
        return;
      // engine 0.14.0, this turn (turn-memory.ts): 119.3 life gained / lost, 120.3 damage dealt to the player,
      // 111.1 tokens created, 508.1 creatures attacked with
      case "lifeGained":
      case "lifeLost":
      case "damageTaken":
      case "tokensCreated":
        // engine 0.24.0: "opponents" or "each" adds those players up
        if (arg === "opponents" || arg === "each") return;
        return this.player(`${path}.${k}`, arg, scope);
      case "attackersThisTurn":
        return this.player(`${path}.${k}`, arg, scope);
      case "enteredThisTurn": // engine 0.34.0: permanents that entered this turn and fit this selector, ones that left included
        if (!isObj(arg)) return this.err(`${path}.${k}`, "enteredThisTurn (as a number) is a selector, like { type: \"creature\", controller: \"you\" }");
        return this.selector(`${path}.${k}`, arg, scope);
      case "damageDealtThisTurn": // 120.1 (engine 0.29.0): { by?, color?, combat? }
        if (!isObj(arg)) return this.err(`${path}.${k}`, "damageDealtThisTurn is { by?, color?, combat? }");
        for (const x of Object.keys(arg)) if (!["by", "color", "combat"].includes(x)) this.err(`${path}.${k}.${x}`, `unknown field "${x}" (allowed: by, color, combat)`);
        if (arg.by !== undefined) this.player(`${path}.${k}.by`, arg.by, scope);
        if (arg.color !== undefined && !COLORS_WORDS.includes(arg.color as string)) this.err(`${path}.${k}.color`, "color is a color word");
        if (arg.combat !== undefined && typeof arg.combat !== "boolean") this.err(`${path}.${k}.combat`, "combat is true or false");
        return;
      case "timesAttacked": // 508.1 (engine 0.24.0): times these were declared as attackers this turn
        return this.objects(`${path}.${k}`, arg, scope);
      case "creaturesDied":
        // 700.4: true (anyone's), a player (ones they controlled), or { controller?, tokens? }
        if (arg === true) return;
        if (isObj(arg)) {
          for (const x of Object.keys(arg)) if (x !== "controller" && x !== "tokens") this.err(`${path}.creaturesDied.${x}`, `unknown field "${x}" (allowed: controller, tokens)`);
          if (arg.controller !== undefined && arg.controller !== true) this.player(`${path}.creaturesDied.controller`, arg.controller, scope);
          if (arg.tokens !== undefined && typeof arg.tokens !== "boolean") this.err(`${path}.creaturesDied.tokens`, "tokens is true or false");
          return;
        }
        return this.player(`${path}.creaturesDied`, arg, scope);
      case "greatestManaValue": // 202.3
        return this.selectorOrObjects(`${path}.${k}`, arg, scope);
      case "turnCount": // engine 0.36.0: what happened this turn (or last turn), from turn memory
        return this.turnCountSpec(`${path}.${k}`, arg, scope);
      case "castLastTurn": // engine 0.36.0: spells cast last turn (true = by anyone, or a player)
        if (arg === true || arg === "anyone") return;
        return this.player(`${path}.${k}`, arg, scope);
      default:
        this.err(path, `"${k}" isn't a number operation (lifeGained, lifeLost, damageTaken, tokensCreated, attackersThisTurn, timesAttacked, creaturesDied, greatestManaValue, turnCount, castLastTurn, count, devotion, x, power, toughness, manaValue, add, times, minus, min, max, halfUp, halfDown, manaSpent, cardTypes, librarySize, handSize, life, counters, spellsCast, cardsDrawn, castThisTurn, stormCount, commanderColors, distinct, greatest, startingLife, playersInGame, opponentsAttacked, turnsTaken, resolvedThisTurn, castThisGame, damageDealtThisTurn, domain, timesKicked, timesSquadPaid)`);
    }
  }

  /** engine 0.36.0: a turnCount spec (lang/eval.ts turnCount). */
  private turnCountSpec(path: string, v: Json, scope: Scope) {
    if (!isObj(v)) return this.err(path, 'turnCount is { of: "moves" | "sacrifices" | "discards" | "mills" | "searches" | "counters" | "damage", ... }');
    const OF: Record<string, string[]> = {
      moves: ["from", "to", "player", "owner", "types", "notTypes", "subtypes", "token"],
      sacrifices: ["player", "types", "subtypes", "token"],
      discards: ["player"],
      mills: ["player", "types"],
      searches: ["player", "library"],
      counters: ["player", "kind", "onPlayer"],
      damage: ["player", "to", "combat", "types", "subtypes", "toPlayers", "distinctTargets"],
    };
    const of = v.of as string;
    if (!(of in OF)) return this.err(`${path}.of`, `of is ${Object.keys(OF).join(", ")}`);
    for (const k of Object.keys(v)) if (k !== "of" && k !== "lastTurn" && !OF[of].includes(k)) this.err(`${path}.${k}`, `unknown field "${k}" for ${of} (allowed: ${OF[of].join(", ")}, lastTurn)`);
    for (const k of ["player", "owner", "to", "library"]) {
      const x = v[k];
      if (x === undefined || (k === "to" && of === "moves")) continue;
      if (typeof x === "string" && ["each", "anyone", "opponents", ...PLAYER_REL].includes(x)) continue;
      this.player(`${path}.${k}`, x, scope);
    }
    for (const k of ["from", "to"]) if (of === "moves" && v[k] !== undefined) this.value(`${path}.${k}`, v[k], { kind: "zone" }, scope);
    for (const k of ["token", "combat", "onPlayer", "toPlayers", "distinctTargets", "lastTurn"]) if (v[k] !== undefined && typeof v[k] !== "boolean") this.err(`${path}.${k}`, `${k} is true or false`);
  }

  private count(path: string, v: Json, scope: Scope) {
    if (isObj(v) && ("min" in v || "max" in v) && Object.keys(v).every((k) => k === "min" || k === "max")) {
      if (v.min !== undefined) this.number(`${path}.min`, v.min, scope);
      if (v.max !== undefined) this.number(`${path}.max`, v.max, scope);
      return;
    }
    this.number(path, v, scope);
  }

  private condition(path: string, v: Json, scope: Scope): void {
    if (typeof v === "string") {
      if (!this.ref(path, v, scope)) this.err(path, `"${v}" is not a condition`);
      return;
    }
    if (!isObj(v) || Object.keys(v).length !== 1) return this.err(path, "a condition has one operation (compare, exists, doneThisTurn, zoneOf, castWith, castFrom, chosenOption, isTurnOf, combatPhaseOf, samePlayer, attacked, cityBlessing, monarch, firstCombatPhase, controlSinceUpkeep, and, or, not, anyPlayer, eachPlayer)");
    const [k] = Object.keys(v);
    const arg = v[k];
    switch (k) {
      case "compare": {
        if (!Array.isArray(arg) || arg.length !== 3) return this.err(`${path}.compare`, 'compare is [number, "op", number]');
        const [a, op, b] = arg;
        if (typeof op !== "string" || !["<", "<=", ">", ">=", "==", "!="].includes(op)) this.err(`${path}.compare[1]`, `"${String(op)}" is not a comparison (<, <=, >, >=, ==, !=)`);
        this.number(`${path}.compare[0]`, a, scope);
        this.number(`${path}.compare[2]`, b, scope);
        return;
      }
      case "exists":
        return this.selector(`${path}.exists`, arg, scope);
      case "doneThisTurn": // engine 0.16.0: this source's may with onceEachTurn was done this turn
        if (arg !== true) this.err(`${path}.doneThisTurn`, "doneThisTurn is true (wrap it in not for \"if you haven't\")");
        return;
      case "zoneOf":
        if (!isObj(arg)) return this.err(`${path}.zoneOf`, "zoneOf is { object, is }");
        this.objects(`${path}.zoneOf.object`, arg.object, scope);
        this.value(`${path}.zoneOf.is`, arg.is, { kind: "zone" }, scope);
        return;
      case "castWith":
        if (typeof arg !== "string") this.err(`${path}.castWith`, "castWith names a cast choice (overload, kicker, flashback, or a cost ability's name)");
        return;
      case "equals": // engine 0.27.0: a word a choose bound is this word ({ equals: ["$c", "fame"] })
        if (!Array.isArray(arg) || arg.length !== 2 || !arg.every((x) => typeof x === "string") || !(arg[0] as string).startsWith("$") || !this.ref(`${path}.equals`, arg[0] as string, scope)) this.err(`${path}.equals`, 'equals is ["$word", "word"]');
        return;
      case "chosenOption": // engine 0.17.0, 607.2d: the source chose this word with choose { option }
        if (typeof arg !== "string") this.err(`${path}.chosenOption`, "chosenOption names one of the words of a choose { option }");
        return;
      case "wasCast": // engine 0.20.0, 601.2: "if you cast it" (true), or "if it wasn't cast" (false)
        if (typeof arg !== "boolean") this.err(`${path}.wasCast`, "wasCast is true or false");
        return;
      case "castFrom": // engine 0.17.0, 601.2a: this spell (or this permanent's spell) was cast from that zone
        if (!zoneListOk(arg)) this.err(`${path}.castFrom`, 'castFrom is a zone ("graveyard"), a list of zones, or { not: zone }');
        return;
      case "isTurnOf":
        return this.player(`${path}.isTurnOf`, arg, scope);
      case "mainPhaseOf": // engine 0.24.0, 505.1: "if it's your main phase"
      case "combatPhaseOf": // engine 0.15.0, 506.1: "if it's your combat phase"
        return this.player(`${path}.${k}`, arg, scope);
      case "samePlayer":
        if (!Array.isArray(arg) || arg.length !== 2) return this.err(`${path}.samePlayer`, "samePlayer is [player, player]");
        return arg.forEach((x, i) => this.player(`${path}.samePlayer[${i}]`, x, scope));
      case "initiative": // 727.1 (engine 0.36.0): "if you have the initiative"
        return this.player(`${path}.initiative`, arg, scope);
      case "completedDungeon": // 309.7 (engine 0.36.0): a player, or { player, name } (completed that dungeon)
        if (isObj(arg)) {
          for (const x of Object.keys(arg)) if (x !== "player" && x !== "name") this.err(`${path}.completedDungeon.${x}`, `unknown field "${x}" (allowed: player, name)`);
          if (arg.player !== undefined) this.player(`${path}.completedDungeon.player`, arg.player, scope);
          if (arg.name !== undefined && typeof arg.name !== "string") this.err(`${path}.completedDungeon.name`, "name is a dungeon name");
          return;
        }
        return this.player(`${path}.completedDungeon`, arg, scope);
      case "thisTurn": // engine 0.36.0: { thisTurn: <turnCount spec> }: it happened one or more times this turn
        return this.turnCountSpec(`${path}.thisTurn`, arg, scope);
      case "cityBlessing": // 702.131: "if you have the city's blessing"
      case "monarch": // 726.1 (engine 0.25.0): "if you're the monarch"
      case "attacked": // 508.1: "if you attacked this turn" (raid)
      case "descended": // 700.11 (engine 0.30.0): "if you descended this turn"
        return this.player(`${path}.${Object.keys(v)[0]}`, arg, scope);
      case "controlSinceUpkeep": // 702.30a (engine 0.21.0): echo's "came under your control since your last upkeep"
        return this.objects(`${path}.controlSinceUpkeep`, arg, scope);
      case "exertedThisTurn": // 701.43 (engine 0.23.0): "if this creature has been exerted this turn"
        return this.objects(`${path}.exertedThisTurn`, arg, scope);
      case "harnessed": // 701.64b (engine 0.28.0): "if this permanent is harnessed"
      case "solved": // 720.3b (engine 0.28.0): "if this Case is solved"
        return this.objects(`${path}.${k}`, arg, scope);
      case "duringStep": {
        // engine 0.35.0: "during your end step", "activate only during your upkeep": { step: a step or list, player? }
        const ok = (x: Json) => typeof x === "string" && [...STEP_WORDS, "main", "combat"].includes(x);
        if (!isObj(arg) || !(ok(arg.step as Json) || (Array.isArray(arg.step) && arg.step.length > 0 && arg.step.every(ok))) || Object.keys(arg).some((x) => x !== "step" && x !== "player"))
          return this.err(`${path}.duringStep`, `duringStep is { step, player? }; steps: ${STEP_WORDS.join(", ")}, main, combat`);
        if (arg.player !== undefined) this.player(`${path}.duringStep.player`, arg.player, scope);
        return;
      }
      case "firstCombatPhase": // 505.1, 506.1: "if it's the first combat phase of the turn"
        if (typeof arg !== "boolean") this.err(`${path}.firstCombatPhase`, "firstCombatPhase is true or false");
        return;
      case "and":
      case "or":
        if (!Array.isArray(arg) || arg.length < 2) return this.err(`${path}.${k}`, `${k} takes a list of two or more conditions`);
        return arg.forEach((c, i) => this.condition(`${path}.${k}[${i}]`, c, scope));
      case "not":
        return this.condition(`${path}.not`, arg, scope);
      case "anyPlayer":
      case "eachPlayer": {
        // "if an opponent controls more lands than you": each player checked on their own, bound as `as`
        if (!isObj(arg) || typeof arg.as !== "string" || arg.if === undefined) return this.err(`${path}.${k}`, `${k} is { players, as, if }`);
        for (const x of Object.keys(arg)) if (!["players", "as", "if"].includes(x)) this.err(`${path}.${k}.${x}`, `unknown field "${x}" in ${k} (allowed: players, as, if)`);
        if (arg.players !== undefined) this.players(`${path}.${k}.players`, arg.players, scope);
        const inner = new Set(scope);
        inner.add(arg.as);
        return this.condition(`${path}.${k}.if`, arg.if, inner);
      }
      default:
        this.err(path, `"${k}" isn't a condition (compare, exists, zoneOf, castWith, castFrom, chosenOption, isTurnOf, combatPhaseOf, firstCombatPhase, and, or, not, anyPlayer, eachPlayer)`);
    }
  }

  /** engine 0.25.0: a rule the chosen objects meet together: share (a land / creature / card type), distinct (mana value / name), totalManaValue (at most). */
  private groupRule(path: string, v: Json, scope: Scope) {
    if (!isObj(v) || !Object.keys(v).length) return this.err(path, "group is { share?, distinct?, totalManaValue? }");
    for (const [k, x] of Object.entries(v)) {
      if (k === "share") {
        if (!["landType", "creatureType", "cardType"].includes(x as string)) this.err(`${path}.share`, 'share is "landType", "creatureType" or "cardType"');
      } else if (k === "distinct") {
        if (!["manaValue", "name", "controller"].includes(x as string)) this.err(`${path}.distinct`, 'distinct is "manaValue", "name" or "controller"');
      } else if (k === "totalManaValue") this.number(`${path}.totalManaValue`, x, scope);
      else if (k === "eachOf") {
        // engine 0.34.0: one card for each of these selectors ("a Forest card and a Plains card", one search)
        if (!Array.isArray(x) || x.length < 2) this.err(`${path}.eachOf`, "eachOf is a list of 2 or more selectors");
        else x.forEach((sel, i) => this.selector(`${path}.eachOf[${i}]`, sel as Json, scope));
      } else this.err(`${path}.${k}`, `unknown field "${k}" (allowed: share, distinct, totalManaValue, eachOf)`);
    }
  }

  private selector(path: string, v: Json, scope: Scope) {
    if (!isObj(v)) return this.err(path, "a selector is an object like { type: creature, controller: you }");
    const words = (x: Json) => (Array.isArray(x) ? x : [x]).every((w) => typeof w === "string" && w.length > 0);
    for (const [k, x] of Object.entries(v)) {
      const p = `${path}.${k}`;
      switch (k) {
        case "type":
        case "subtype":
        case "supertype":
        case "name":
          if (!words(x)) this.err(p, `${k} takes a word or a list of words`);
          break;
        case "named":
          // engine 0.26.0 (201.3): a card name, or the $name a choose { cardName } bound
          if (isObj(x) && x.chosen === true && Object.keys(x).length === 1) break; // engine 0.37.0: the source's chosen name
          if (typeof x !== "string" || (x.startsWith("$") && !this.ref(p, x, scope))) this.err(p, "named is a card name, a $name, or { chosen: true }");
          break;
        case "color":
          if (!words(x) || !(Array.isArray(x) ? x : [x]).every((c) => COLORS_WORDS.includes(c as string))) this.err(p, `color takes ${COLORS_WORDS.join(", ")}`);
          break;
        case "owner":
        case "controller":
          if (isObj(x)) {
            this.player(p, x, scope); // engine 0.28.0: a player expression, like { controllerOf: "$a" } (controller too since 0.36.0)
            break;
          }
          // engine 0.36.0: "defending" and "active" (eval.ts relation() reads them since 0.35.0)
          if (typeof x !== "string" || !([...PLAYER_REL, "defending", "active", "enchanted"].includes(x) || this.ref(p, x, scope))) this.err(p, `${k} is you, opponent, notYou, any, defending, active, enchanted, or a $player`);
          break;
        case "player":
          if (typeof x !== "string" || !(["any", "you", "opponent", "each", "active", "defending", "enchanted"].includes(x) || this.ref(p, x, scope))) this.err(p, "player is any, you, opponent, active, defending, enchanted, or a $player");
          break;
        case "castFrom":
        case "wasCastFrom": // engine 0.28.0: a permanent that was cast from that zone
        case "firstCastFrom": // engine 0.27.0: and the first one its controller cast from there this turn
          // engine 0.27.0 (601.2a): a spell cast from that zone ("spells you cast from exile have convoke")
          // engine 0.29.0: or a list of zones ("from graveyards or from exile")
          if (Array.isArray(x)) {
            if (!zoneListOk(x)) this.err(p, `${k} is a zone or a list of zones`);
          } else this.value(p, x, { kind: "zone" }, scope);
          break;
        case "paired": // 702.95 (engine 0.30.0): a soulbond pair member (true) or unpaired (false)
        case "goaded": // 701.15 (engine 0.35.0): goaded (true) or not (false)
          if (typeof x !== "boolean") this.err(p, `${k} is true or false`);
          break;
        case "marked": // engine 0.35.0: has a designation: "monstrous", "suspected", "saddled"; { not: "monstrous" } for one without
          if (!(typeof x === "string" && MARKS.includes(x)) && !(isObj(x) && typeof x.not === "string" && MARKS.includes(x.not))) this.err(p, `marked is one of ${MARKS.join(", ")}, or { not: one of them }`);
          break;
        case "pairedWith": // 702.95 (engine 0.30.0): the creature paired with these
          this.objects(p, x, scope);
          break;
        case "manaFrom":
        case "firstManaFrom": {
          // engine 0.30.0 (106.3, 601.2h): a spell paid with mana from a source of that subtype, or from this object
          // ("if mana from a Treasure was spent to cast it"); firstManaFrom: the first such spell its controller cast this turn
          const m = x as Record<string, Json> | null;
          if (typeof m !== "object" || m === null || Array.isArray(m)) this.err(p, `${k} is { subtype } or { source: "self" }`);
          else {
            for (const y of Object.keys(m)) if (!["subtype", "source"].includes(y)) this.err(`${p}.${y}`, `unknown field "${y}" (allowed: subtype, source)`);
            if (m.subtype !== undefined && typeof m.subtype !== "string") this.err(`${p}.subtype`, "subtype is a string");
            if (m.source !== undefined && m.source !== "self") this.err(`${p}.source`, 'source is "self"');
            if (m.subtype === undefined && m.source === undefined) this.err(p, `${k} needs subtype or source`);
          }
          break;
        }
        case "zone":
          // engine 0.22.0: "anywhere" ("your commander", wherever it is)
          if (x !== "anywhere") this.value(p, x, { kind: "zone" }, scope);
          break;
        case "kind":
          if (typeof x !== "string" || !KIND_WORDS.includes(x)) this.err(p, `kind is ${KIND_WORDS.join(", ")}`);
          break;
        case "manaValue":
        case "power":
        case "toughness":
        case "cardsDrawnThisTurn": // engine 0.21.0, players only (121.2)
        case "landsEnteredThisTurn": // engine 0.21.0, players only
        case "targetCount": // 115.9a: how many targets a spell or ability on the stack has
          if (isObj(x) && ("even" in x || "odd" in x)) {
            // engine 0.15.0: { even: true } or { odd: true }
            if (Object.keys(x).length !== 1 || (x.even ?? x.odd) !== true) this.err(p, "use { even: true } or { odd: true }");
          } else if (isObj(x)) {
            for (const [op, n] of Object.entries(x)) {
              if (!["<", "<=", ">", ">=", "==", "!="].includes(op)) this.err(`${p}.${op}`, `"${op}" is not a comparison`);
              this.number(`${p}.${op}`, n, new Set([...scope, "it"])); // engine 0.25.0: $it is the object looked at
            }
          } else this.number(p, x, new Set([...scope, "it"]));
          break;
        case "tapped":
        case "faceDown": // 708.2 (engine 0.37.0): is face down
        case "other":
        case "self":
        case "chosenType": // 607.2d: has the creature type chosen for this ability's source
        case "chosenColor": // 607.2d: is the color chosen for this ability's source
        case "chosenCardType": // engine 0.17.0: has the card type chosen with choose { option }
        case "attackedThisTurn": // 508.1: was declared as an attacker this turn
        case "enteredThisTurn": // entered the battlefield this turn
        case "drawnThisTurn": // engine 0.26.0: a card in a hand drawn this turn
        case "milledThisTurn": // engine 0.36.0: milled this turn
        case "ringBearer": // 701.54a (engine 0.23.0): is its controller's Ring-bearer
        case "commander": // 903.3: is a commander
        case "blocking": // 509.1g: is blocking
        case "blocked": // 509.1h: is attacking and became blocked
        case "unblocked": // 509.1h: is attacking and no creature blocked it
        case "modified": // 700.9 (engine 0.17.0): has a counter, an Equipment, or an Aura its controller controls
        case "hasManaAbility": // 605.1a (engine 0.22.0): has a mana ability (scripted, or from a basic land type)
        case "powerAboveBase": // 208.4b (engine 0.22.0): its power is greater than its base power
        case "mostLife": // 119.1 (engine 0.24.0), players only: has the most life or is tied for the most
        case "lki": // engine 0.17.0: an object that left its zone still matches by its last known characteristics
          if (typeof x !== "boolean") this.err(p, "should be true or false");
          break;
        case "movedThisTurn": // engine 0.36.0: got where it is by a move this turn: true, or { from?, to? }
          if (typeof x === "boolean") break;
          if (!isObj(x) || Object.keys(x).some((q) => q !== "from" && q !== "to")) this.err(p, "movedThisTurn is true or { from?, to? } (zones)");
          else for (const q of ["from", "to"]) if (x[q] !== undefined) this.value(`${p}.${q}`, x[q], { kind: "zone" }, scope);
          break;
        case "dealtDamageThisTurn": // engine 0.36.0: this object dealt damage this turn: true, or { to?, combat? }
          if (typeof x === "boolean") break;
          if (!isObj(x) || Object.keys(x).some((q) => q !== "to" && q !== "combat")) this.err(p, "dealtDamageThisTurn is true or { to?, combat? }");
          else if (x.to !== undefined && !(typeof x.to === "string" && PLAYER_REL.includes(x.to))) this.player(`${p}.to`, x.to, scope);
          break;
        case "countersPutThisTurn": // engine 0.36.0: a counter (of this kind) was put on it this turn
          if (typeof x !== "boolean" && typeof x !== "string") this.err(p, "countersPutThisTurn is true or a counter kind");
          break;
        case "withCounter": // 122.1 (engine 0.24.0): has at least one counter of this kind ("for as long as it has a vow counter on it")
          if (typeof x !== "string" || !x) this.err(p, 'withCounter is a counter kind, like "vow"');
          break;
        case "source": // engine 0.37.0 (113.7): an ability on the stack whose source matches this selector
          this.selector(p, x, scope);
          break;
        case "abilityKind": // engine 0.19.0 (113.3): an ability on the stack that is triggered or activated
          if (x !== "triggered" && x !== "activated") this.err(p, 'abilityKind is "triggered" or "activated"');
          break;
        case "attacking": { // 508.1k: is attacking (true / false), or is attacking a player directly (you, opponent, $p); engine 0.34.0: { player, orPermanents: true } adds their planeswalkers and battles
          const okRel = (r: unknown) => typeof r === "string" && (PLAYER_REL.includes(r) || this.ref(p, r, scope));
          const obj = x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
          if (!(typeof x === "boolean" || okRel(x) || (obj && okRel(obj.player) && Object.keys(obj).every((k) => k === "player" || k === "orPermanents"))))
            this.err(p, "attacking is true, false, the player attacked directly (you, opponent, $p), or { player, orPermanents: true }");
          break;
        }
        case "sharesCreatureType": // engine 0.15.0: shares a creature type with one of these objects
        case "sameName": // engine 0.15.0: has the same name as one of these objects
        case "sharesCardType": // engine 0.17.0: shares a card type with one of these objects
        case "controllerCombatDamagedBy": // 510.2 (engine 0.24.0): its controller was dealt combat damage by one of these this turn
          this.objects(p, x, scope);
          break;
        case "inCombatWith": // 509.1g-h (engine 0.24.0): blocking, or blocked by, a creature that fits this selector
          this.selector(p, x, scope);
          break;
        case "not":
        case "targets": // engine 0.19.0 (115.1): a spell or ability on the stack with a chosen target that matches
          this.selector(p, x, scope);
          break;
        case "anyOf":
        case "allOf":
          if (!Array.isArray(x) || x.length < 1) this.err(p, `${k} takes a list of selectors`);
          else x.forEach((s, i) => this.selector(`${p}[${i}]`, s, scope));
          break;
        case "with":
          if (!isObj(x) || !(typeof x.keyword === "string" || typeof x.counter === "string")) this.err(p, "with is { keyword, ...its parameters } or { counter }");
          else if (typeof x.keyword === "string" && !(x.keyword in KEYWORDS)) this.err(`${p}.keyword`, `"${x.keyword}" is not a keyword`);
          break;
        case "attachedTo":
        case "is":
          this.objects(p, x, scope);
          break;
        case "linked":
          if (typeof x !== "string") this.err(p, "linked takes a link name");
          break;
        default:
          this.err(
            p,
            `unknown selector field "${k}" (type, subtype, supertype, color, controller, owner, player, zone, kind, name, manaValue, power, toughness, tapped, faceDown, other, self, chosenType, chosenColor, chosenCardType, attackedThisTurn, enteredThisTurn, drawnThisTurn, movedThisTurn, milledThisTurn, dealtDamageThisTurn, countersPutThisTurn, named, ringBearer, commander, attacking, blocking, blocked, unblocked, targetCount, targets, source, abilityKind, sharesCreatureType, sharesCardType, sameName, lki, modified, withCounter, inCombatWith, controllerCombatDamagedBy, mostLife, goaded, marked, not, anyOf, allOf, with, attachedTo, is)`,
          );
      }
    }
  }

  private mana(path: string, v: Json, scope: Scope): void {
    if (typeof v === "string") {
      if (!/^(\{[WUBRGC]\})+$/.test(v)) this.err(path, `"${v}" isn't mana to add (like "{G}" or "{C}{C}")`);
      return;
    }
    if (isObj(v)) {
      // engine 0.28.0: { if, then, else }: "Add {C}. If it has a luck counter on it, instead add one mana of any color."
      if ("if" in v) {
        for (const k of Object.keys(v)) if (!["if", "then", "else"].includes(k)) this.err(`${path}.${k}`, `unknown field "${k}" (a conditional add is { if, then, else })`);
        if (v.then === undefined || v.else === undefined) return this.err(path, "a conditional add needs then and else");
        this.condition(`${path}.if`, v.if, scope);
        this.mana(`${path}.then`, v.then, scope);
        return this.mana(`${path}.else`, v.else, scope);
      }
      if ("anyColor" in v && Object.keys(v).length === 1) return this.number(`${path}.anyColor`, v.anyColor, scope);
      // 700.5 (engine 0.19.0): a color of the player's choice, as much as their devotion to it (Nykthos)
      if ("devotionColor" in v) {
        if (v.devotionColor !== true || Object.keys(v).length !== 1) this.err(`${path}.devotionColor`, "devotionColor is true and takes no other fields");
        return;
      }
      if ("oneOf" in v) {
        if (!Array.isArray(v.oneOf) || !v.oneOf.every((c) => typeof c === "string" && /^([WUBRGC]|chosen)$/.test(c))) this.err(`${path}.oneOf`, 'oneOf is a list of mana letters or "chosen", like ["G", "U"]');
        if (v.amount !== undefined) this.number(`${path}.amount`, v.amount, scope);
        return;
      }
      if ("differentColors" in v) {
        // engine 0.35.0: "Add N mana of different colors" (one of each of N different colors)
        if (Object.keys(v).length !== 1) this.err(path, "differentColors takes no other fields");
        return this.number(`${path}.differentColors`, v.differentColors, scope);
      }
      if ("combination" in v) {
        // 106.1b: mana in any combination of these colors
        if (!(v.combination === "any" || (Array.isArray(v.combination) && v.combination.length > 1 && v.combination.every((c) => typeof c === "string" && /^[WUBRGC]$/.test(c)))))
          this.err(`${path}.combination`, 'combination is "any" (any colors) or a list of two or more mana letters, like ["R", "G"]');
        for (const k of Object.keys(v)) if (k !== "combination" && k !== "amount") this.err(`${path}.${k}`, `unknown field "${k}" (combination takes amount)`);
        if (v.amount !== undefined) this.number(`${path}.amount`, v.amount, scope);
        return;
      }
      // engine 0.16.0: { colorsAmong: selector, amount? } one of their colors; { eachColorAmong: selector } one of each
      if ("colorsAmong" in v || "eachColorAmong" in v) {
        const k = "colorsAmong" in v ? "colorsAmong" : "eachColorAmong";
        this.selectorOrObjects(`${path}.${k}`, v[k], scope);
        for (const x of Object.keys(v)) if (x !== k && !(k === "colorsAmong" && x === "amount")) this.err(`${path}.${x}`, `unknown field "${x}"`);
        if (v.amount !== undefined) this.number(`${path}.amount`, v.amount, scope);
        return;
      }
      // engine 0.20.0: { produced: true, amount? }: "one mana of any type that land produced", in a tapForMana ability
      if ("produced" in v) {
        if (v.produced !== true) this.err(`${path}.produced`, "produced is true (a type of mana the tapped permanent made)");
        for (const k of Object.keys(v)) if (k !== "produced" && k !== "amount") this.err(`${path}.${k}`, `unknown field "${k}" (produced takes amount)`);
        if (v.amount !== undefined) this.number(`${path}.amount`, v.amount, scope);
        return;
      }
      // 106.7 (engine 0.16.0): { landsCouldMake: "you" | "opponents", colorsOnly?, amount? }
      if ("landsCouldMake" in v) {
        if (v.landsCouldMake !== "you" && v.landsCouldMake !== "opponents") this.err(`${path}.landsCouldMake`, 'landsCouldMake is "you" or "opponents"');
        if (v.colorsOnly !== undefined && v.colorsOnly !== true) this.err(`${path}.colorsOnly`, "colorsOnly is true (\"any color\", not colorless)");
        for (const k of Object.keys(v)) if (!["landsCouldMake", "colorsOnly", "amount"].includes(k)) this.err(`${path}.${k}`, `unknown field "${k}" (landsCouldMake takes colorsOnly and amount)`);
        if (v.amount !== undefined) this.number(`${path}.amount`, v.amount, scope);
        return;
      }
      if (v.commanderColors === true && Object.keys(v).every((k) => k === "commanderColors" || k === "amount")) {
        if (v.amount !== undefined) this.number(`${path}.amount`, v.amount, scope);
        return;
      }
    }
    this.err(path, 'mana is "{G}{G}", { anyColor: 1 }, { oneOf: [...] }, { combination: [...], amount }, { commanderColors: true } or { landsCouldMake: "you" }');
  }

  private cost(path: string, v: Json, scope: Scope) {
    if (Array.isArray(v)) return v.forEach((x, i) => this.cost(`${path}[${i}]`, x, scope));
    if (typeof v === "string") {
      if (v === "tap" || v === "untap" || v === "") return;
      if (!MANA_STRING.test(v)) this.err(path, `"${v}" isn't a cost (a mana cost like "{2}{U}", or tap)`);
      return;
    }
    if (!isObj(v) || Object.keys(v).length !== 1) return this.err(path, "a cost part is a mana string, tap, or one of { payLife }, { sacrifice }, { discard }, { removeCounters }, { exile }, { tapCreatures }, { tapUntapped }, { untapTapped }, { returnToHand }, { mill }, { putCounters }, { exert }, { energy }, { waterbend }");
    const [k] = Object.keys(v);
    const arg = v[k];
    switch (k) {
      case "waterbend":
        // 701.67a (engine 0.35.0): { waterbend: N }
        if (!Number.isInteger(arg) || (arg as number) < 1) this.err(`${path}.waterbend`, "waterbend is a whole number, 1 or more");
        return;
      case "payLife":
      case "life":
        return this.number(`${path}.${k}`, arg, scope);
      case "mill":
        // engine 0.19.0 (701.17b): "Mill a card" as a cost
        return this.number(`${path}.mill`, arg, scope);
      case "putCounters":
        // engine 0.19.0 (122.1): "Put a -1/-1 counter on this creature" as a cost (always on the source)
        if (!isObj(arg) || typeof arg.kind !== "string") return this.err(`${path}.putCounters`, "putCounters is { kind, amount? }");
        for (const x of Object.keys(arg)) if (!["kind", "amount"].includes(x)) this.err(`${path}.putCounters.${x}`, `unknown field "${x}" (allowed: kind, amount)`);
        if (arg.amount !== undefined) this.number(`${path}.putCounters.amount`, arg.amount, scope);
        return;
      case "returnToHand":
      case "sacrifice":
      case "discard":
      case "exile":
        if (!isObj(arg)) return this.err(`${path}.${k}`, `${k} is { object: self } or { select, count }`);
        // engine 0.19.0: { all: true } on discard: "Discard your hand"
        if (k === "discard" && arg.all !== undefined) {
          if (arg.all !== true || Object.keys(arg).length !== 1) this.err(`${path}.discard.all`, "discard { all: true } (discard your hand) takes no other fields");
          return;
        }
        for (const x of Object.keys(arg)) if (!["object", "select", "count", "reduceEach"].includes(x)) this.err(`${path}.${k}.${x}`, `unknown field "${x}" (allowed: object, select, count, reduceEach)`);
        // engine 0.29.0 (601.2f): reduceEach: "costs {2} less for each card exiled this way"
        if (arg.reduceEach !== undefined && (!Number.isInteger(arg.reduceEach) || (arg.reduceEach as number) < 1 || arg.select === undefined)) this.err(`${path}.${k}.reduceEach`, "reduceEach is a whole number, 1 or more, on a part with select");
        if (arg.object !== undefined) this.objects(`${path}.${k}.object`, arg.object, scope);
        if (arg.select !== undefined) this.selector(`${path}.${k}.select`, arg.select, scope);
        // engine 0.27.0: count "any": "you may sacrifice one or more creatures" (Plumb the Forbidden), chosen as it is paid;
        // engine 0.29.0: also exile ("exile any number of blue cards from your hand", March of Swirling Mist)
        if (arg.count !== undefined && !(arg.count === "any" && (k === "sacrifice" || k === "exile"))) this.number(`${path}.${k}.count`, arg.count, scope);
        if (arg.object === undefined && arg.select === undefined) this.err(`${path}.${k}`, `${k} needs object or select`);
        return;
      case "removeCounters":
        if (!isObj(arg) || typeof arg.kind !== "string") return this.err(`${path}.removeCounters`, "removeCounters is { kind, amount }");
        if (arg.amount !== undefined) this.number(`${path}.removeCounters.amount`, arg.amount, scope);
        // engine 0.30.0 (118.3, 122.8): from: "Remove three counters from among other artifacts ... you control" (kind any or one kind)
        if (arg.from !== undefined) this.selector(`${path}.removeCounters.from`, arg.from, scope);
        for (const x of Object.keys(arg)) if (!["kind", "amount", "from"].includes(x)) this.err(`${path}.removeCounters.${x}`, `unknown field "${x}" (allowed: kind, amount, from)`);
        return;
      case "tapUntapped":
        // 701.26a: "Tap an untapped creature you control"
        if (!isObj(arg) || arg.select === undefined) return this.err(`${path}.tapUntapped`, "tapUntapped is { select, count? }");
        // engine 0.29.0: upTo (you may tap up to count of them), reducePower (the cost is that much less, 702.180b)
        for (const x of Object.keys(arg)) if (!["select", "count", "upTo", "reducePower", "reduceEach"].includes(x)) this.err(`${path}.tapUntapped.${x}`, `unknown field "${x}" (allowed: select, count, upTo, reducePower, reduceEach)`);
        if (arg.reduceEach !== undefined && !(Number.isInteger(arg.reduceEach) && (arg.reduceEach as number) > 0)) this.err(`${path}.tapUntapped.reduceEach`, "reduceEach is a whole number, 1 or more");
        for (const x of ["upTo", "reducePower"]) if (arg[x] !== undefined && arg[x] !== true) this.err(`${path}.tapUntapped.${x}`, `${x} is true`);
        this.selector(`${path}.tapUntapped.select`, arg.select, scope);
        if (arg.count !== undefined && !(Number.isInteger(arg.count) && (arg.count as number) > 0)) this.err(`${path}.tapUntapped.count`, "count is a whole number, 1 or more");
        return;
      case "untapTapped":
        // 602.2 (engine 0.22.0): "Untap a tapped creature you control" (Halo Fountain)
        if (!isObj(arg) || arg.select === undefined) return this.err(`${path}.untapTapped`, "untapTapped is { select, count? }");
        for (const x of Object.keys(arg)) if (!["select", "count"].includes(x)) this.err(`${path}.untapTapped.${x}`, `unknown field "${x}" (allowed: select, count)`);
        this.selector(`${path}.untapTapped.select`, arg.select, scope);
        if (arg.count !== undefined && !(Number.isInteger(arg.count) && (arg.count as number) > 0)) this.err(`${path}.untapTapped.count`, "count is a whole number, 1 or more");
        return;
      case "energy":
        // 107.14 (engine 0.25.0): "{E}" costs: pay N energy
        if (!(Number.isInteger(arg) && (arg as number) > 0)) this.err(`${path}.energy`, "energy is a whole number, 1 or more ({E}{E} = { energy: 2 })");
        return;
      case "exert":
        // 701.43a (engine 0.23.0): "Exert this permanent" as a cost (always the source)
        if (arg !== true) this.err(`${path}.exert`, "exert is { exert: true }");
        return;
      case "tapCreatures":
        if (!isObj(arg) || arg.power === undefined) return this.err(`${path}.tapCreatures`, "tapCreatures is { power } (crew)");
        return this.number(`${path}.tapCreatures.power`, arg.power, scope);
      default:
        this.err(path, `"${k}" isn't a cost part (payLife, sacrifice, discard, exile, removeCounters, tapCreatures, tapUntapped, untapTapped, returnToHand, mill, putCounters, exert, energy)`);
    }
  }

  private token(path: string, v: Json, scope: Scope = new Set()) {
    if (typeof v === "string") {
      if (!(v in BUILT_IN_TOKENS) && !this.tokenIds.has(v)) this.err(path, `"${v}" isn't a built-in token (${Object.keys(BUILT_IN_TOKENS).join(", ")}) or a token id in this script's tokens`);
      return;
    }
    if (isObj(v)) return this.tokenBody(path, v, scope);
    this.err(path, 'token is "Treasure", a token id, or a token definition');
  }
}

/** engine 0.17.0: a zone, a list of zones, or { not: zone } (cast patterns' `from`, the castFrom condition). */
function zoneListOk(v: Json): boolean {
  if (typeof v === "string") return ZONE_NAMES.includes(v);
  if (Array.isArray(v)) return v.length > 0 && v.every((z) => typeof z === "string" && ZONE_NAMES.includes(z));
  return isObj(v) && Object.keys(v).length === 1 && typeof v.not === "string" && ZONE_NAMES.includes(v.not);
}
