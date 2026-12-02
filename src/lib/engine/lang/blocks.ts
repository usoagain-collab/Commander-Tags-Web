// The card language's building blocks, as data (docs/card-language.md). One table says, for every block:
// the rule it implements, which fields it takes, and when the engine runs it. The schema check reads the
// field lists; the coverage proof reads `core`; the "not yet" events read `runs`.
//
// "now" = this engine version runs it. "PR 3" / "PR 4a" / "PR 4b" / "PR 4c" = the language has it (scripts
// using it pass the schema check today) and that PR makes the engine do it. Until then a step that isn't
// run yet is skipped with a `notYet` event, so a game never crashes on it (the player finishes it by hand
// once manual moves exist, PR 5).

export type Runs = "now" | "PR 3" | "PR 4a" | "PR 4b" | "PR 4c" | "later";

/** What a field holds. The schema check knows each of these. */
export type FieldKind =
  | "objects" // a reference to objects: "$x", "self", a list, { select }, { minus }, { topOf } ...
  | "player" // one player: "you", "$p", { controllerOf }, { ownerOf }, "active"
  | "players" // a set of players: "each", "opponent", "you", "$p"
  | "number" // a number expression
  | "count" // a number, or { min, max }
  | "zone"
  | "steps" // a list of effect steps
  | "condition"
  | "selector"
  | "bind" // a new variable name (without the $)
  | "mana" // "{G}{G}", { anyColor: 1 }, { oneOf: ["G", "U"] }
  | "cost" // a cost: "{3}", "tap", { payLife: 4 }, or a list of those
  | "token" // "Treasure", a token id from the script's `tokens`, or an inline token
  | "bool"
  | "string"
  | "any"; // checked by the block's own rule (layers, events)

export type Field = { kind: FieldKind; required?: boolean; values?: readonly string[] };

export type BlockDef = {
  name: string;
  group: "cards" | "moving" | "making" | "numbers" | "state" | "game" | "choices" | "flow" | "lasting" | "replace" | "delayed" | "structure";
  rule: string; // Comprehensive Rules number(s), June 19, 2026 rules
  runs: Runs;
  /** Part of the PR 2 core set: run now, and the hand-written cards must use every one (PR 2 gate). */
  core: boolean;
  fields: Record<string, Field>;
  /** When the step's value isn't an object, it fills this field: `{ draw: 2 }` = `{ draw: { amount: 2 } }`. */
  shorthand?: string;
  /** At least one of these fields must be given. */
  oneOf?: string[];
};

const ZONES = ["library", "hand", "graveyard", "battlefield", "stack", "exile", "command"] as const;

const f = (kind: FieldKind, required = false, values?: readonly string[]): Field => ({ kind, required, values });
const OBJ = { object: f("objects"), objects: f("objects"), select: f("selector") };
const AS = { as: f("bind") };

function block(
  name: string,
  group: BlockDef["group"],
  rule: string,
  runs: Runs,
  fields: Record<string, Field>,
  extra: Partial<Pick<BlockDef, "shorthand" | "oneOf" | "core">> = {},
): BlockDef {
  return { name, group, rule, runs, core: extra.core ?? runs === "now", fields, shorthand: extra.shorthand, oneOf: extra.oneOf };
}

export const BLOCKS: BlockDef[] = [
  // ---- cards
  block("draw", "cards", "121.1", "now", { amount: f("number", true), player: f("player"), ...AS }, { shorthand: "amount" }),
  block("discard", "cards", "701.9", "now", { amount: f("number"), all: f("bool"), upTo: f("bool"), player: f("player"), random: f("bool"), ...OBJ, ...AS }, { shorthand: "amount" }),
  block("mill", "cards", "701.17", "now", { amount: f("number", true), player: f("player"), ...AS }, { shorthand: "amount" }),
  block("reveal", "cards", "701.20", "now", { ...OBJ, player: f("player"), zone: f("zone"), top: f("number"), ...AS }, { oneOf: ["object", "objects", "top"] }),
  block("look", "cards", "701.20", "now", { ...OBJ, player: f("player"), zone: f("zone"), top: f("number"), ...AS }, { oneOf: ["object", "objects", "top"] }),
  block(
    "search",
    "cards",
    "701.23",
    "now",
    // 701.23: the player whose library (`player`) searches it, unless `searcher` says who else does
    // engine 0.25.0: group: what the found cards must have together ("that share a land type", "with different names")
    // engine 0.32.0 (701.23): alsoGraveyard: "search your library and/or graveyard" (the library is shuffled if searched)
    { player: f("player"), searcher: f("player"), zone: f("zone"), alsoGraveyard: f("bool"), select: f("selector", true), min: f("number"), max: f("number"), count: f("count"), reveal: f("bool"), group: f("any"), ...AS },
  ),
  block("shuffle", "cards", "701.24", "now", { player: f("player") }, { shorthand: "player" }),
  block("scry", "cards", "701.22", "now", { amount: f("number", true), player: f("player") }, { shorthand: "amount" }),
  block("surveil", "cards", "701.25", "now", { amount: f("number", true), player: f("player") }, { shorthand: "amount" }),
  block("putOnTop", "cards", "401.4", "now", { ...OBJ }, { shorthand: "objects", oneOf: ["object", "objects"] }),
  // engine 0.15.0
  block("discover", "cards", "701.57", "now", { amount: f("number", true), player: f("player"), ...AS }, { shorthand: "amount" }),
  // engine 0.17.0, 701.50: "connives (N)": draw N, discard N, a +1/+1 counter on it for each nonland card discarded
  block("connive", "cards", "701.50", "now", { object: f("objects", true), amount: f("number") }, { shorthand: "object", core: false }),
  // engine 0.23.0, 701.54a: "the Ring tempts you": choose your Ring-bearer, and the Ring emblem gains its next ability
  block("ringTempts", "game", "701.54", "now", { player: f("player") }, { core: false }),
  block("becomeMonarch", "game", "726.3", "now", { player: f("player") }, { core: false }),
  // engine 0.37.0 (107.1b, 601.2f): "you may pay any amount of mana" / "you may pay {X}" while resolving: the player
  // picks a number (0 to max), pays that much generic mana, and `as` binds the amount paid
  block("payAny", "choices", "107.1b", "now", { player: f("player"), max: f("number"), ...AS }, { core: false }),
  // engine 0.36.0: "venture into the dungeon" (701.49; into: "Undercity" for 701.49d) and "take the initiative" (727)
  block("venture", "game", "701.49", "now", { player: f("player"), into: f("string", false, ["Undercity"]) }, { core: false }),
  block("takeInitiative", "game", "727.3", "now", { player: f("player") }, { core: false }),
  // engine 0.31.0: "Each player secretly chooses a number 0 or greater, then all players reveal those numbers
  // simultaneously" (Wheel of Misfortune): binds the highest and lowest numbers and who revealed them
  block("secretNumber", "game", "701.22", "now", { players: f("players"), min: f("number"), max: f("number"), highest: f("bind"), lowest: f("bind"), highestPlayers: f("bind"), notLowestPlayers: f("bind"), as: f("bind") }, { core: false }),
  // engine 0.31.0, 723.3a-b: "this creature becomes prepared" / "becomes unprepared" (preparation cards)
  block("prepare", "game", "723.3a", "now", { object: f("objects", true) }, { shorthand: "object", core: false }),
  block("unprepare", "game", "723.3b", "now", { object: f("objects", true) }, { shorthand: "object", core: false }),
  // engine 0.31.0, 724.1: "gain control of target opponent during that player's next turn" (Emrakul, the Promised End);
  // `extraTurnAfter`: "After that turn, that player takes an extra turn"
  block("controlPlayer", "game", "724.1", "now", { player: f("player", true), extraTurnAfter: f("bool") }, { core: false }),
  // engine 0.23.0, 701.40a: "manifest the top card of your library": face down as a 2/2 creature
  // engine 0.36.0: library: whose library the cards come from (Thieving Amalgam manifests an opponent's top card under your control)
  block("manifest", "moving", "701.40", "now", { player: f("player"), amount: f("number"), library: f("player"), ...AS }, { core: false }),
  // engine 0.36.0, 701.42a, 712.4: "exile them, then meld them into <into>": both must be on the battlefield, owned
  // and controlled by you; the melded permanent is the script's token entry named by into (its abilities, P/T, types)
  block("meld", "moving", "701.42", "now", { object: f("objects"), with: f("objects", true), into: f("token", true), ...AS }, { core: false }),
  // engine 0.36.0, 701.62a: "manifest dread": look at the top two, manifest one, the rest into the graveyard
  block("manifestDread", "moving", "701.62", "now", { player: f("player"), ...AS }, { core: false }),
  // engine 0.20.0, 701.47a: "amass Orcs N"
  // engine 0.37.0, 701.39a: "bolster N" (the creature you control with the least toughness gets N +1/+1 counters)
  block("bolster", "numbers", "701.39", "now", { amount: f("number", true), ...AS }, { shorthand: "amount", core: false }),
  block("amass", "making", "701.47", "now", { subtype: f("string", true), amount: f("number", true), ...AS }, { core: false }),
  // engine 0.25.0: "[it] explores" (Map tokens)
  block("explore", "cards", "701.44", "now", { ...OBJ }, { shorthand: "object", oneOf: ["object", "objects"], core: false }),
  block("revealUntil", "cards", "701.20", "now", { select: f("selector", true), count: f("number"), player: f("player"), exile: f("bool"), as: f("bind"), rest: f("bind") }),
  block("putOnBottom", "cards", "401.4", "now", { ...OBJ, random: f("bool"), order: f("bool") }, { shorthand: "objects", oneOf: ["object", "objects"] }),

  // ---- moving
  block(
    "move",
    "moving",
    "400.7",
    "now",
    // counters (engine 0.16.0): { kind: amount } it enters the battlefield with (614.1c)
    // attachTo (engine 0.19.0): an Aura or Equipment put onto the battlefield attached to that permanent (303.4i, 301.5e)
    // position (engine 0.26.0): "top", "bottom", or N: Nth from the top (401.7)
    // link (engine 0.28.0): the moved objects are noted on the source under this name in the same step (607.2a)
    { ...OBJ, to: f("zone", true), tapped: f("bool"), faceDown: f("bool"), underControlOf: f("player"), position: f("any"), counters: f("any"), attachTo: f("objects"), link: f("string"), attacking: f("any"), ...AS },
    { oneOf: ["object", "objects", "select"] },
  ),
  block("destroy", "moving", "701.8, 701.19c", "now", { ...OBJ, noRegenerate: f("bool"), ...AS }, { shorthand: "object", oneOf: ["object", "objects", "select"] }),
  block("exile", "moving", "406.2, 610.3", "now", { ...OBJ, faceDown: f("bool"), untilLeaves: f("bool"), ...AS }, { shorthand: "object", oneOf: ["object", "objects", "select"] }),
  // players: "each player sacrifices ..." (each chooses in APNAP order, then all at once); none: binds who had nothing
  block("sacrifice", "moving", "701.21", "now", { ...OBJ, count: f("count"), player: f("player"), players: f("players"), none: f("bind"), ...AS }, { shorthand: "object", oneOf: ["object", "objects", "select"] }),
  block("bounce", "moving", "400.7", "now", { ...OBJ }, { shorthand: "object", oneOf: ["object", "objects", "select"] }),
  // transformed: 712.11a "return it to the battlefield transformed" (its back face up)
  // becomes: 614.1c, 611.2e a layer 4-7 change it enters with and keeps ("It's an enchantment. (It's not a creature.)")
  // counters (engine 0.16.0): "with a +1/+1 counter on it": { "+1/+1": 1 } (614.1c, 122.6)
  block("returnToBattlefield", "moving", "400.7, 614.1c", "now", { ...OBJ, tapped: f("bool"), underControlOf: f("player"), transformed: f("bool"), becomes: f("any"), counters: f("any"), attachTo: f("objects"), ...AS }, { shorthand: "object", oneOf: ["object", "objects"] }),
  // engine 0.15.0: `to`: where a spell countered this way goes instead of its owner's graveyard (exile, hand, library)
  block("counter", "moving", "701.6", "now", { ...OBJ, to: f("zone") }, { shorthand: "object", oneOf: ["object", "objects"] }),

  // ---- making
  // attacking: 508.4, "tapped and attacking" (true = what this attacks; or a player or an attacker to follow)
  // engine 0.29.0: attachTo: an Aura token created attached to that permanent (303.7; Role tokens)
  block("createToken", "making", "111.2, 701.7", "now", { token: f("token", true), count: f("number"), controller: f("player"), tapped: f("bool"), attacking: f("any"), attachTo: f("objects"), ...AS }, { shorthand: "token" }),
  // controller: who controls the copy (707.10: "that player may copy this spell", Chain of Vapor); default you
  // except: 707.9 ("except it's legendary / a 4/4 black Zombie / it has haste"); tapped: the token copies enter tapped
  block("copy", "making", "707", "now", { ...OBJ, count: f("number"), controller: f("player"), except: f("any"), tapped: f("bool"), attacking: f("any"), ...AS }),
  block("createEmblem", "making", "114", "now", { abilities: f("any", true) }),
  // 115.7, 707.10c: new targets for a copy, or "change the target of target spell or ability"
  block("chooseNewTargets", "making", "115.7, 707.10c", "now", { object: f("objects", true), change: f("bool"), to: f("objects"), single: f("bool"), player: f("player"), prompt: f("string") }, { shorthand: "object", core: false }),

  // ---- numbers
  block("gainLife", "numbers", "119.3", "now", { amount: f("number", true), player: f("player"), players: f("players") }, { shorthand: "amount" }),
  block("loseLife", "numbers", "119.3", "now", { amount: f("number", true), player: f("player"), players: f("players"), ...AS }, { shorthand: "amount" }),
  // engine 0.19.0: excessTo: "excess damage is dealt to that creature's controller instead" (120.4a)
  // excess (engine 0.37.0): binds the damage dealt to permanents beyond lethal (120.10)
  block("dealDamage", "numbers", "120", "now", { amount: f("number"), divided: f("bool"), to: f("objects", true), source: f("objects"), excessTo: f("player"), excess: f("bind"), ...AS }),
  // engine 0.27.0: divided: the amounts chosen for each target while casting (601.2d, "distribute two +1/+1 counters")
  // engine 0.34.0: by: the player who puts them (122.6; "they put two +1/+1 counters on a creature they control"), default you
  block("addCounters", "numbers", "122.1", "now", { kind: f("string", true), amount: f("number"), on: f("objects", true), divided: f("bool"), by: f("player") }),
  block("proliferate", "numbers", "701.34", "now", { ...AS }, { core: false }),
  // engine 0.35.0: "incubate N" (701.53a): an Incubator token with N +1/+1 counters
  block("incubate", "making", "701.53", "now", { amount: f("number", true), player: f("player"), ...AS }, { shorthand: "amount", core: false }),
  // engine 0.19.0: kind "any" with upTo: "remove up to three counters from target permanent" (its controller picks the kinds)
  block("removeCounters", "numbers", "122.1", "now", { kind: f("string", true), amount: f("number"), on: f("objects", true), upTo: f("bool") }),
  // engine 0.19.0 (122.5): move counters from one object to another: one (of a kind chosen), "any number", or "all"
  block("moveCounters", "numbers", "122.5", "now", { from: f("objects", true), to: f("objects", true), kind: f("string"), amount: f("any") }, { core: false }),
  // engine 0.19.0 (122.8): "put those counters on ...": as many of each kind as that object had (last known)
  block("putCountersOf", "numbers", "122.8", "now", { from: f("objects", true), on: f("objects", true) }, { core: false }),
  // engine 0.19.0 (122.1, 701.10f-ish): "double the number of each kind of counter on ..."
  // engine 0.37.0: `kind` doubles only that kind ("double the number of +1/+1 counters on it": Kinetic Ooze, Byrke)
  block("doubleCounters", "numbers", "122.1", "now", { objects: f("objects", true), kind: f("string") }, { shorthand: "objects", core: false }),
  // engine 0.18.0: lasts: the mana isn't lost as steps and phases end, until end of turn or end of combat (106.4)
  block("addMana", "numbers", "106.4", "now", { mana: f("mana", true), player: f("player"), lasts: f("string", false, ["endOfTurn", "endOfCombat"]) }, { shorthand: "mana" }),
  block("payLife", "numbers", "119.4", "now", { amount: f("number", true), player: f("player"), ...AS }, { shorthand: "amount" }),

  // ---- state
  // engine 0.19.0: excess binds the excess damage dealt to `with` (120.10: "is dealt excess damage this way")
  // engine 0.27.0: pairs: the two lists fight one to one ("each of those tokens fights a different one of those creatures")
  block("fight", "state", "701.14", "now", { object: f("objects", true), with: f("objects", true), excess: f("bind"), pairs: f("bool") }),
  block("tap", "state", "701.26", "now", { ...OBJ }, { shorthand: "object", oneOf: ["object", "objects", "select"] }),
  // 701.15a: "goad target creature": until your next turn it attacks each combat if able, and not you if able
  block("goad", "state", "701.15", "now", { ...OBJ }, { shorthand: "object", oneOf: ["object", "objects", "select"] }),
  block("untap", "state", "701.26", "now", { ...OBJ }, { shorthand: "object", oneOf: ["object", "objects", "select"] }),
  block("attach", "state", "701.3", "now", { object: f("objects", true), to: f("objects", true) }),
  block("transform", "state", "701.28", "now", { ...OBJ }, { shorthand: "object", oneOf: ["object", "objects"] }),
  // engine 0.37.0, 702.62: "exile it with N time counters on it. If it doesn't have suspend, it gains suspend" (Delay,
  // Jhoira of the Ghitu, Suspend): the cards end up in exile with the counters, suspended; `as` binds them in exile
  block("suspend", "moving", "702.62", "now", { ...OBJ, counters: f("number", true), ...AS }, { oneOf: ["object", "objects"], core: false }),
  // engine 0.37.0, 708.8: "turn it face up" by an effect (no cost paid; it doesn't enter, so it keeps its id)
  block("turnFaceUp", "state", "708.8", "now", { ...OBJ }, { shorthand: "object", oneOf: ["object", "objects"], core: false }),
  // 702.26b: "phases out" (with whatever is attached to it, 702.26g); it phases in on its controller's next untap step
  block("removeFromCombat", "state", "506.4", "now", { ...OBJ }, { shorthand: "object", oneOf: ["object", "objects", "select"], core: false }),
  block("phaseOut", "state", "702.26", "now", { ...OBJ }, { shorthand: "object", oneOf: ["object", "objects", "select"], core: false }),
  // engine 0.28.0, 701.64a: "harness [this permanent]": it becomes harnessed (a designation, 701.64b)
  block("harness", "state", "701.64", "now", { ...OBJ }, { shorthand: "object", oneOf: ["object", "objects"], core: false }),
  // engine 0.35.0 (701.38): "each player votes for X or Y", starting with you (or `starting`), in turn order
  block("vote", "choices", "701.38", "now", { options: f("any"), select: f("selector"), starting: f("player"), prompt: f("string"), as: f("bind", true) }, { oneOf: ["options", "select"], core: false }),
  // engine 0.35.0 (701.60): "suspect it" (menace and can't block while suspected); off: "it's no longer suspected"
  block("suspect", "state", "701.60", "now", { ...OBJ, off: f("bool") }, { shorthand: "object", oneOf: ["object", "objects", "select"], core: false }),
  // engine 0.28.0, 702.179c: "increase your speed by N" (a player with no speed gets N)
  block("increaseSpeed", "game", "702.179c", "now", { amount: f("number"), player: f("player") }, { core: false }),
  block("exchangeControl", "state", "701.12", "now", { objects: f("objects", true), ...AS }),
  block("gainControl", "state", "613.1b", "now", { ...OBJ, player: f("player"), duration: f("string") }),

  // ---- game
  block("winGame", "game", "104.2a", "now", { player: f("player") }, { shorthand: "player" }),
  block("loseGame", "game", "104.3", "now", { player: f("player") }, { shorthand: "player" }),
  block("extraTurn", "game", "500.7", "now", { player: f("player"), ...AS }, { shorthand: "player" }),
  block("skipStep", "game", "614.10", "now", { step: f("string", true), player: f("player") }),
  // 500.8, 505.1a: "after this phase, there is an additional combat phase [followed by an additional main phase]"
  // 706 (engine 0.14.0): "roll a d20"; the result is bound as `as`
  block("rollDie", "game", "706.1, 706.2", "now", { sides: f("number"), player: f("player"), ...AS }, { shorthand: "sides", core: false }),
  // engine 0.25.0: "choose 1, 2, or 3 at random" (a random number, not a die roll: 706 die-roll triggers don't see it)
  block("randomNumber", "game", "608.2d", "now", { from: f("number", true), to: f("number", true), ...AS }, { core: false }),
  // engine 0.34.0 (705): "flip a coin": `as` binds true when the player wins the flip
  block("flipCoin", "game", "705", "now", { player: f("player"), ...AS }, { core: false }),
  // engine 0.34.0 (608.2d): "choose [N] at random" from objects or a selector, with no decision; `as` binds them
  block("chooseRandom", "game", "608.2d", "now", { objects: f("objects"), select: f("selector"), count: f("number"), ...AS }, { core: false, oneOf: ["objects", "select"] }),
  block("additionalCombat", "game", "500.8, 505.1a", "now", { main: f("bool") }, { core: false }),

  // ---- choices
  // engine 0.16.0: onceEachTurn: "Do this only once each turn" (only a yes uses it up)
  block("may", "choices", "608.2d", "now", { do: f("steps", true), player: f("player"), prompt: f("string"), onceEachTurn: f("bool"), ...AS }),
  // engine 0.16.0: payOptions: "unless that player sacrifices a nonland permanent or discards a card" (118.12): they pick one
  // engine 0.21.0: times: the cost is paid that many times over ("for each age counter on it", 702.24a)
  block("unless", "choices", "118.12", "now", { player: f("player", true), pay: f("cost"), payOptions: f("any"), payGeneric: f("number"), times: f("number"), then: f("steps", true), ...AS }, { oneOf: ["pay", "payOptions", "payGeneric"] }),
  block(
    "choose",
    "choices",
    "608.2d",
    "now",
    {
      from: f("objects"),
      select: f("selector"),
      min: f("number"),
      max: f("number"),
      count: f("count"),
      ordered: f("bool"),
      // engine 0.25.0: what the chosen objects must have together ("with total mana value 4 or less")
      group: f("any"),
      opponent: f("bool"),
      // engine 0.24.0: "choose a player with the most life or tied for most life": one living player fitting this selector
      playerWith: f("selector"),
      number: f("count"),
      // 607.2d: "choose a color"; the source remembers it as "the chosen color". except: colors it can't be.
      color: f("bool"),
      except: f("any"),
      // engine 0.15.0: with color, "colorless or the color of your choice": the answer may be "C"
      orColorless: f("bool"),
      // 205.3m, 607.2d: "choose a creature type"; binds the type, and the source remembers it as "the chosen type"
      creatureType: f("bool"),
      // engine 0.17.0, 607.2d: "choose artifact, creature, ... or sorcery" / "choose Dragons or Jeskai": one of these words,
      // asked like a mode (chooseModes); the source remembers it as its chosen option
      option: f("any"),
      // engine 0.26.0, 201.3: "choose a card name": binds the name (a string) for selector `named`
      cardName: f("bool"),
      player: f("player"),
      prompt: f("string"),
      as: f("bind", true),
    },
    { oneOf: ["from", "select", "opponent", "playerWith", "number", "color", "creatureType", "option", "cardName"] },
  ),
  block("splitPiles", "choices", "700.3", "now", { objects: f("objects", true), player: f("player"), piles: f("number"), as: f("bind", true) }),
  block("choosePile", "choices", "700.3", "now", { from: f("objects", true), player: f("player"), as: f("bind", true), other: f("bind") }),

  // ---- control flow (if is written { if, then, else })
  block("if", "flow", "608.2c", "now", { if: f("condition", true), then: f("steps", true), else: f("steps") }),
  block("forEach", "flow", "608.2c", "now", { over: f("objects"), player: f("players"), select: f("selector"), as: f("bind"), do: f("steps", true), collect: f("any") }, { oneOf: ["over", "player", "select"] }),
  // engine 0.16.0: "repeat this process [X times / any number of times / until ...]" (608.2c): `do` runs once, then
  // again while `while` holds (or until `until` does), or `times` times in all. `collect` gathers a variable each pass.
  block("repeat", "flow", "608.2c", "now", { times: f("number"), do: f("steps", true), while: f("condition"), until: f("condition"), collect: f("any") }, { core: false }),

  // ---- lasting effects (the layer system, replacement effects)
  block("continuous", "lasting", "611, 613", "now", {
    layer: f("string"),
    affects: f("any"),
    player: f("player"),
    do: f("any", true),
    duration: f("string"),
    lockSet: f("bool"),
  }),
  block("ruleEffect", "lasting", "613.10", "now", { any: f("any") }),
  // 601.3, 305.1: "you may play those cards this turn" / "until the end of your next turn"
  // engine 0.18.0: "gains flashback until end of turn; the flashback cost is equal to its mana cost" (702.34a)
  block("grantFlashback", "lasting", "702.34a, 611.2c", "now", {
    objects: f("objects", true),
    duration: f("string", false, ["endOfTurn", "forever"]),
  }, { core: false }),
  // engine 0.22.0: "the next spell you cast this turn can't be countered / has improvise" (Mistrise Village, Archway of
  // Innovation), "when you next cast a creature spell this turn, that creature enters with an additional +1/+1 counter"
  // (Summon: Fenrir): one use, by the first spell this player casts this turn that matches `select`
  block("nextSpell", "lasting", "601.2, 611.2c", "now", {
    select: f("selector"),
    uncounterable: f("bool"),
    keyword: f("string", false, ["improvise", "convoke"]),
    counters: f("any"),
  }, { core: false, oneOf: ["uncounterable", "keyword", "counters"] }),
  block("grantPermission", "lasting", "601.3, 611.2c", "now", {
    objects: f("objects", true),
    what: f("string", false, ["cards", "spells", "lands"]),
    free: f("bool"),
    anyColor: f("bool"), // 609.4b (engine 0.18.0)
    anyType: f("bool"), // 609.4b (engine 0.26.0): "mana of any type can be spent to cast that spell" (colorless too)
    exileAfter: f("bool"), // engine 0.34.0 (614.1a): "if that spell would be put into a graveyard, exile it instead"
    player: f("player"),
    duration: f("string", false, ["endOfTurn", "untilEndOfYourNextTurn", "untilYourNextTurn", "untilYourNextEndStep", "forever"]),
  }, { core: false }),
  // 608.2g: "you may cast [a spell from among them] [without paying its mana cost]", now, while resolving
  // engine 0.29.0 (701.65a): "airbend": exile it; its owner may cast it for {2} while it stays exiled (Avatar's Wrath)
  block("airbend", "cards", "701.65", "now", { objects: f("objects", true), ...AS }, { shorthand: "objects", core: false }),
  // engine 0.29.0 (702.170): "exile target spell. It becomes plotted" (Aven Interrupter)
  // engine 0.33.0 (701.66a): "earthbend N": the land becomes a 0/0 land creature with haste, gets N +1/+1 counters, and
  // returns to the battlefield tapped under your control when it dies or is put into exile
  block("earthbend", "cards", "701.66", "now", { ...OBJ, amount: f("number", true), ...AS }, { oneOf: ["object", "objects"], core: false }),
  block("plot", "cards", "702.170", "now", { objects: f("objects", true), ...AS }, { shorthand: "objects", core: false }),
  block("castSpell", "cards", "608.2g, 118.9", "now", {
    objects: f("objects"),
    from: f("zone"),
    select: f("selector"),
    free: f("bool"),
    optional: f("bool"),
    gainsHaste: f("bool"),
    // engine 0.25.0: cast for a keyword's alternative cost ("miracle")
    via: f("string", false, ["miracle"]),
    lands: f("bool"), // engine 0.23.0 (305.2a): "play" rather than "cast": a land among them is played
    copy: f("bool"), // engine 0.29.0 (707.12): "cast a copy of it": the card stays, a copy made where it is is cast
    transformed: f("bool"), // engine 0.32.0 (712.8a, 310.12b): "cast it transformed": a transforming card's back face is cast
    exileAfter: f("bool"), // engine 0.34.0 (614.1a): "If that spell would be put into a graveyard, exile it instead"
    count: f("any"),
    player: f("player"),
    prompt: f("string"),
    ...AS,
  }, { core: false }),
  block("addReplacement", "lasting", "614.3, 615.3", "now", {
    replaces: f("any", true),
    with: f("any", true),
    uses: f("number"),
    shield: f("number"),
    duration: f("string", false, ["endOfTurn", "untilYourNextTurn", "forever"]),
  }),
  block("regenerate", "state", "701.19, 614.8", "now", { ...OBJ }, { shorthand: "object", oneOf: ["object", "objects", "select"] }),
  // engine 0.18.0: "remove all damage from it" (umbra armor 702.89a; damage marked on a permanent, 120.6)
  block("removeDamage", "state", "120.6", "now", { ...OBJ }, { shorthand: "object", oneOf: ["object", "objects", "select"] }),

  // ---- inside a replacement's `with` (614, 615): what happens to the event instead
  block("enterTapped", "replace", "614.1c", "now", { tapped: f("bool") }, { shorthand: "tapped" }),
  block("enterWithCounters", "replace", "614.1c", "now", { kind: f("string", true), amount: f("number") }),
  block("multiplyCount", "replace", "614.1a", "now", { by: f("number", true) }, { shorthand: "by" }),
  block("addCount", "replace", "614.1a", "now", { amount: f("number", true) }, { shorthand: "amount" }),
  // engine 0.26.0: "half that many ... instead" (the pattern's as: { amount } binds the old number)
  block("setCount", "replace", "614.1a", "now", { amount: f("number", true) }, { shorthand: "amount", core: false }),
  block("prevent", "replace", "615", "now", { amount: f("any") }, { shorthand: "amount" }),
  // engine 0.15.0: `counter` puts a counter of that kind on the card in its new zone ("exile it with a void counter on it", 122.1)
  // engine 0.22.0: `link` notes the card in its new zone on the effect's source, like a linked ability (607.2a: "exiled with Valgavoth")
  block("moveTo", "replace", "614.1a, 607.2a", "now", { to: f("zone", true), position: f("string", false, ["top", "bottom"]), counter: f("string"), link: f("string") }, { shorthand: "to" }),
  // engine 0.16.0: token events: swap the token for another (Divine Visitation), or add tokens to the event (Xorn, Chatterfang)
  block("swapToken", "replace", "614.1a", "now", { token: f("token", true), only: f("any") }, { shorthand: "token", core: false }),
  block("addTokens", "replace", "614.1a", "now", { token: f("token", true), count: f("number") }, { shorthand: "token", core: false }),
  block("instead", "replace", "614.1a, 616.2", "now", { do: f("steps", true) }, { shorthand: "do" }),
  // engine 0.15.0: thisTurn: "whenever [event] this turn": it triggers each time until the turn ends (603.7c)
  // engine 0.33.0: once (with thisTurn): only the first time this turn ("when you next cast a spell this turn")
  block("delayed", "delayed", "603.7", "now", { when: f("any", true), effect: f("steps", true), thisTurn: f("bool"), once: f("bool") }, { core: false }),
  // 603.12: "When you do, ...": `if` is the "if you do" condition, checked now
  block("reflexive", "delayed", "603.12", "now", { if: f("condition"), targets: f("any"), effect: f("steps", true) }, { core: false }),
  block("link", "delayed", "607", "now", { name: f("string", true), objects: f("objects", true), replace: f("bool") }, { core: false }),

  // ---- structure (not effects; never counted in the core set)
  block("let", "structure", "608.2", "now", {}, { core: false }),
  block("targets", "structure", "601.2c", "now", {}, { core: false }),
];

export const BLOCK_BY_NAME: Record<string, BlockDef> = Object.fromEntries(BLOCKS.map((b) => [b.name, b]));
export const CORE_BLOCKS = BLOCKS.filter((b) => b.core).map((b) => b.name);
export const ZONE_NAMES: readonly string[] = ZONES;

/** Blocks that are also cost parts; a script that pays them as a cost counts as using the block. */
export const COST_BLOCKS = ["tap", "untap", "sacrifice", "discard", "payLife", "removeCounters", "exile"] as const;

// ---------------------------------------------------------------- ability kinds

export type AbilityKindDef = { rule: string; runs: Runs; fields: Record<string, Field> };

const TARGETS = { targets: f("any"), resolvesWithoutTargets: f("bool") };

export const ABILITY_KINDS: Record<string, AbilityKindDef> = {
  keyword: { rule: "702", runs: "now", fields: {} }, // fields depend on the keyword (KEYWORDS below)
  // engine 0.24.0 (107.3, 601.2b): maxX: "X can't be greater than ..." (Open the Way)
  // engine 0.33.0 (601.3): castOnlyIf: "Cast this spell only during combat on your turn" (Savage Beating)
  // engine 0.34.0 (107.3): minX: "X can't be 0" (minX 1)
  spell: { rule: "608", runs: "now", fields: { effect: f("steps"), modes: f("any"), maxX: f("number"), minX: f("number"), castOnlyIf: f("condition"), ...TARGETS } },
  activated: {
    rule: "602",
    runs: "now",
    fields: {
      cost: f("cost", true),
      effect: f("steps"),
      modes: f("any"), // 700.2: "Choose one —" (Koma)
      timing: f("string", false, ["sorcery", "instant"]),
      // engine 0.35.0: "exhaust" (702.177a: "Activate each exhaust ability only once", per object)
      limit: f("string", false, ["oncePerTurn", "exhaust"]),
      minX: f("number"), // engine 0.34.0 (107.3): "X can't be 0"
      if: f("condition"), // 602.5b: "Activate only if ..."
      reduce: f("number"), // 601.2f: costs this much generic mana less
      spendOnly: f("string", false, ["W", "U", "B", "R", "G", "chosen"]), // 106.6 (engine 0.28.0): "Spend only mana of the chosen color to activate this ability"
      ...TARGETS,
    },
  },
  // 605.1a: a mana ability may do more than add mana (effect, run as it resolves); 602.5b: "Activate only if" (if).
  // 106.6: "Spend this mana only to cast creature spells [or activate abilities of creatures]" (spend).
  // engine 0.19.0: instant: "Activate only as an instant" (602.5d)
  // engine 0.22.0: rider: "When that mana is spent to cast a creature spell ..., scry 1" / "If you spend this mana to cast your commander, it enters with ..." (106.6)
  mana: { rule: "605", runs: "now", fields: { cost: f("cost", true), add: f("mana", true), effect: f("steps"), if: f("condition"), spend: f("any"), instant: f("bool"), rider: f("any"), limit: f("string", false, ["oncePerTurn"]) } },
  loyalty: { rule: "606", runs: "now", fields: { loyalty: f("number", true), effect: f("steps", true), ...TARGETS } },
  triggered: {
    rule: "603",
    runs: "now",
    // limit "oncePerTurn": "This ability triggers only once each turn" (603.2h)
    fields: { when: f("any", true), if: f("condition"), effect: f("steps"), modes: f("any"), optional: f("bool"), link: f("string"), limit: f("string"), ...TARGETS },
  },
  // 611.3a: "as long as ..." (if): the effects exist only while the condition is true.
  static: { rule: "604, 611.3a", runs: "now", fields: { effects: f("any", true), if: f("condition") } },
  replacement: { rule: "614", runs: "now", fields: { replaces: f("any", true), with: f("any", true), self: f("bool"), if: f("condition"), optional: f("bool") } },
  cda: { rule: "604.3", runs: "now", fields: { do: f("any", true) } },
  cost: {
    rule: "118.9, 601.2f",
    runs: "now",
    // reduce: "This spell costs {N} less to cast" (601.2f), generic mana only; with `if`, only while it holds.
    // choice (engine 0.16.0): "As an additional cost to cast this spell, discard a card or pay 3 life" (601.2b): one is chosen.
    fields: { alternative: f("cost"), additional: f("cost"), choice: f("any"), reduce: f("number"), optional: f("bool"), if: f("condition"), name: f("string") },
  },
};

/** Fields every ability may have. */
// level: N (717.2a) the ability exists only while its Class is level N or more; station: N (722.2a) only while
// the permanent has N or more charge counters.
// engine 0.28.0: infinity: true (702.186b) only while this permanent is harnessed; solved: true (702.169b-d) only while
// this Case is solved.
export const ABILITY_COMMON: Record<string, Field> = { kind: f("string", true), id: f("string"), zone: f("zone"), notes: f("string"), level: f("number"), station: f("number"), infinity: f("bool"), solved: f("bool") };

// ---------------------------------------------------------------- keywords

export type KeywordDef = {
  rule: string;
  runs: Runs;
  /** What "runs" means for this keyword, in plain words (shown in the coverage report). */
  what: string;
  fields: Record<string, Field>;
};

const kw = (rule: string, runs: Runs, what: string, fields: Record<string, Field> = {}): KeywordDef => ({ rule, runs, what, fields });

/** The keywords of dg-card/1: the 30 of v1 (docs/card-language.md, "Keywords"), plus shroud (engine 0.8.0). */
export const KEYWORDS: Record<string, KeywordDef> = {
  flying: kw("702.9", "now", "can be blocked only by creatures with flying or reach (702.9b)"),
  "first strike": kw("702.7", "now", "deals combat damage in a first-strike damage step (510.4)"),
  "double strike": kw("702.4", "now", "deals combat damage in both damage steps (702.4b)"),
  deathtouch: kw("702.2", "now", "any damage it deals to a creature destroys it (704.5h)"),
  lifelink: kw("702.15", "now", "damage it deals also gains its controller that much life"),
  trample: kw("702.19", "now", "damage beyond lethal to its blockers may go to the player or planeswalker (702.19b)"),
  vigilance: kw("702.20", "now", "doesn't tap to attack (702.20b)"),
  haste: kw("702.10", "now", "can attack and use {T} abilities the turn it arrives"),
  reach: kw("702.17", "now", "can block creatures with flying (702.17b)"),
  menace: kw("702.111", "now", "can't be blocked except by two or more creatures (702.111b)"),
  // engine 0.15.0: "hexproof from blue" is { keyword: "hexproof", from: ["blue"] } (702.11e)
  hexproof: kw("702.11", "now", "opponents' spells and abilities can't target it (with `from`: only those of these colors)", { from: f("any") }),
  shroud: kw("702.18", "now", "no spell or ability can target it (702.18a)"),
  // engine 0.14.0: "if this card is in your opening hand, you may begin the game with it on the battlefield" (leylines)
  // engine 0.28.0: notStarting ("and you're not the starting player"), counters ({ luck: 1 }), exileFromHand ("If you do, exile a card from your hand")
  beginOnBattlefield: kw("103.6a", "now", "once mulligans are done, its owner may put it from their opening hand onto the battlefield", { notStarting: f("bool"), counters: f("any"), exileFromHand: f("number") }),
  // engine 0.14.0: ascend on a permanent; the condition { cityBlessing: "you" } reads the designation
  ascend: kw("702.131", "now", "while you control this and ten or more permanents, you get the city's blessing for the rest of the game (702.131b)"),
  // engine 0.14.0: "islandwalk" is { keyword: "landwalk", of: { subtype: "Island" } }, "nonbasic landwalk" of: { not: { supertype: "basic" } }
  landwalk: kw("702.14", "now", "can't be blocked as long as the defending player controls a land matching `of` (702.14c)", { of: f("selector", true) }),
  // engine 0.15.0
  changeling: kw("702.73", "now", "a characteristic-defining ability: this object is every creature type, in every zone (702.73a)"),
  // engine 0.37.0
  renown: kw("702.112", "now", "a triggered ability: combat damage to a player, if it isn't renowned, puts N +1/+1 counters on it and it becomes renowned (702.112a); selector marked: \"renowned\"", { amount: f("number", true) }),
  devoid: kw("702.114", "now", "a characteristic-defining ability: this object is colorless, in every zone (702.114a)"),
  fear: kw("702.36", "now", "can't be blocked except by artifact creatures and/or black creatures (702.36b)"),
  intimidate: kw("702.13", "now", "can't be blocked except by artifact creatures and/or creatures that share a color with it (702.13b)"),
  shadow: kw("702.28", "now", "can be blocked only by creatures with shadow, and can block only creatures with shadow (702.28b)"),
  skulk: kw("702.118", "now", "can't be blocked by creatures with greater power (702.118b)"),
  infect: kw("702.90", "now", "deals damage to players as poison counters and to creatures as -1/-1 counters (702.90b)"),
  wither: kw("702.80", "now", "deals damage to creatures as -1/-1 counters (702.80a)"),
  toxic: kw("702.164", "now", "players dealt combat damage by this creature also get N poison counters (702.164c)", { amount: f("number", true) }),
  evolve: kw("702.100", "now", "an enters trigger: a bigger creature you control entering puts a +1/+1 counter on this one (702.100a)", {}),
  dethrone: kw("702.105", "now", "an attack trigger: attacking the player with the most life puts a +1/+1 counter on it (702.105a)", {}),
  afflict: kw("702.130", "now", "a becomes-blocked trigger: the defending player loses N life (702.130a)", { amount: f("number", true) }),
  annihilator: kw("702.86", "now", "an attack trigger: the defending player sacrifices N permanents (702.86a)", { amount: f("number", true) }),
  // engine 0.18.0
  hideaway: kw("702.75", "now", "an enters trigger: look at the top N cards, exile one face down (linked as \"hideaway\"), put the rest on the bottom in a random order (702.75a)", { amount: f("number", true) }),
  reconfigure: kw("702.151", "now", "two sorcery-speed activated abilities: attach to another target creature you control, or unattach; attached to a creature, it isn't a creature (702.151a-b)", { cost: f("cost", true) }),
  umbraArmor: kw("702.89", "now", "on an Aura: if enchanted creature would be destroyed, instead remove all damage from it and destroy this Aura (702.89a)", {}),
  dredge: kw("702.52", "now", "in the graveyard: if you would draw a card, you may mill N cards instead; if you do, return this card to your hand (needs N cards in the library, 702.52b)", { amount: f("number", true) }),
  firebending: kw("702.189", "now", "an attack trigger: add N {R}, which stays in the pool until end of combat (702.189a)", { amount: f("number", true) }),
  exalted: kw("702.83", "now", "a trigger: whenever a creature you control attacks alone, it gets +1/+1 until end of turn (702.83a)"),
  undying: kw("702.93", "now", "a dies trigger: if it had no +1/+1 counters, return it with a +1/+1 counter (702.93a)"),
  persist: kw("702.79", "now", "a dies trigger: if it had no -1/-1 counters, return it with a -1/-1 counter (702.79a)"),
  // engine 0.30.0: "Splice onto Arcane {1}{R}": revealed from the hand as an Arcane spell is cast, its text added to that spell (702.47)
  bestow: kw("702.103", "now", "alternative cost (cast with via \"bestow\"): the spell is an Aura with enchant creature, not a creature, and so is the permanent while attached; unattached it is a creature again (702.103a-f)", { cost: f("cost", true) }),
  soulbond: kw("702.95", "now", "two enters triggers: as this or another creature you control enters while both are unpaired, you may pair them; selectors `paired` and `pairedWith` read the pair (702.95a)", {}),
  splice: kw("702.47", "now", "as you cast a spell with the `onto` subtype, you may reveal this card from your hand and pay its splice cost; that spell gains this card's rules text (702.47a)", { onto: f("string", true), cost: f("cost", true) }),
  // engine 0.26.0
  // engine 0.29.0: both halves of a split card cast together from your hand, for both costs (702.102)
  fuse: kw("702.102", "now", "you may cast both halves of this split card from your hand (702.102a)", {}),
  // engine 0.29.0: cast from your graveyard for this cost, tapping a creature to reduce it, then exiled (702.180a-c)
  harmonize: kw("702.180", "now", "you may cast this card from your graveyard for its harmonize cost, tapping an untapped creature you control to reduce it by that creature's power; then it is exiled (702.180)", { cost: f("cost", true) }),
  // engine 0.35.0: an alternative cost after your Assassin or commander dealt combat damage to a player this turn (702.173a)
  freerunning: kw("702.173", "now", "you may cast this spell for its freerunning cost if you dealt combat damage to a player this turn with an Assassin or commander (702.173a)", { cost: f("cost", true) }),
  // engine 0.35.0: cast during your declare blockers step for this cost, returning an unblocked attacker; it enters tapped and attacking (702.190)
  sneak: kw("702.190", "now", "during your declare blockers step you may cast this spell for its sneak cost, returning an unblocked creature you control to its owner's hand; it enters tapped and attacking (702.190)", { cost: f("cost", true) }),
  // engine 0.35.0: cast this card transformed from your graveyard for this cost (702.146a)
  disturb: kw("702.146", "now", "you may cast this card transformed from your graveyard for its disturb cost (702.146a)", { cost: f("cost", true) }),
  mayhem: kw("702.187", "now", "as long as you discarded this card this turn, you may cast it from your graveyard for its mayhem cost (702.187b)", { cost: f("cost", true) }),
  boast: kw("702.142", "now", "an activated ability: activate only if this creature attacked this turn and only once each turn (702.142a); rule boastTwice lets it twice", { cost: f("cost", true), effect: f("steps", true), targets: f("any") }),
  encore: kw("702.141", "now", "from your graveyard, pay and exile it: for each opponent a hasty token copy that attacks that opponent this turn if able, sacrificed at the next end step; only as a sorcery (702.141a)", { cost: f("cost", true) }),
  compleated: kw("702.150", "now", "a planeswalker whose caster paid life for Phyrexian symbols enters with two fewer loyalty counters for each (702.150a)"),
  indestructible: kw("702.12", "now", "destroy and lethal damage don't put it in the graveyard"),
  // engine 0.27.0 (601.3b, 601.3d): ifTargets: "as though it had flash if it targets a commander" (Timely Ward)
  // engine 0.30.0: asThough: "You may cast this spell as though it had flash" (it doesn't have flash); cleanupSacrifice:
  // "If you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it
  // at the beginning of the next cleanup step" (Necromancy)
  flash: kw("702.8", "now", "cast any time you could cast an instant (with `ifTargets`: only when its targets match; `asThough`: the card only may be cast that way, it doesn't have flash)", { ifTargets: f("selector"), asThough: f("bool"), cleanupSacrifice: f("bool") }),
  "split second": kw("702.61", "now", "while it is on the stack, players can't cast other spells or activate abilities that aren't mana abilities (702.61a)"),
  defender: kw("702.3", "now", "can't attack (702.3b)"),
  ward: kw("702.21", "now", "a triggered counter-unless-pay", { cost: f("cost", true) }),
  // engine 0.36.0: Auras and Equipment it has protection from fall off (704.5m-n); keepsAttached: "you" keeps its
  // controller's own (Benevolent Blessing: "This effect doesn't remove auras and equipment you control")
  protection: kw("702.16", "now", "can't be targeted by, damage is prevented from, can't be blocked by (702.16f) and can't be enchanted or equipped by what it has protection from (704.5m-n; keepsAttached: \"you\" keeps your own)", {
    from: f("any", true),
    keepsAttached: f("string"),
  }),
  // engine 0.15.0: "escaped" is the cast word { castWith: "escape" } (702.138c: "escapes with", "unless it escaped")
  escape: kw("702.138", "now", "cast it from your graveyard for its escape cost (702.138a)", { cost: f("cost", true) }),
  // engine 0.25.0: on a split card's half (709.3)
  aftermath: kw("702.127", "now", "this half is cast only from a graveyard (for its own cost), then exiled when it leaves the stack (702.127a)"),
  flashback: kw("702.34", "now", "cast from your graveyard for its flashback cost, then exile it", { cost: f("cost", true) }),
  // engine 0.33.0: { keyword: "ninjutsu", cost, commander?: true } (commander ninjutsu also works from the command zone, 702.49d)
  // engine 0.33.0: the plot keyword (702.170a): a special action from hand (116.2k, plot.ts)
  plot: kw("702.170", "now", "pay and exile it from your hand, only as a sorcery: cast it free as a sorcery on a later turn (702.170a)", { cost: f("cost", true) }),
  // engine 0.33.0: buyback (702.27a) and entwine (702.42a), optional additional costs
  buyback: kw("702.27", "now", "an optional additional cost: paid, the spell goes to its owner's hand as it resolves; { castWith: \"buyback\" } reads it", { cost: f("cost", true) }),
  entwine: kw("702.42", "now", "a modal spell may choose all its modes by paying the entwine cost too (702.42a)", { cost: f("cost", true) }),
  exploit: kw("702.110", "now", "an enters trigger: you may sacrifice a creature; { event: \"exploits\" } triggers watch it (702.110)", {}),
  ninjutsu: kw("702.49", "now", "pay and return an unblocked attacker you control to hand: put this from your hand onto the battlefield tapped and attacking what it attacked (702.49a, 702.49c)", { cost: f("cost", true), commander: f("bool") }),
  cycling: kw("702.29", "now", "pay and discard it from hand: draw a card, or search (typecycling)", { cost: f("cost", true), search: f("selector") }),
  kicker: kw("702.33", "now", "optional additional cost the effect can check", { cost: f("cost", true) }),
  suspend: kw("702.62", "now", "a special action from your hand: pay the cost and exile it with N time counters; one comes off each upkeep; with the last, you may cast it free (702.62a)", { count: f("number", true), cost: f("cost", true) }),
  rebound: kw("702.88", "now", "cast from your hand, it's exiled as it resolves and may be cast free at your next upkeep (702.88a)"),
  madness: kw("702.35", "now", "discarded by exiling it instead; then its owner may cast it for its madness cost, or it goes to the graveyard (702.35a)", { cost: f("cost", true) }),
  melee: kw("702.121", "now", "whenever it attacks, it gets +1/+1 until end of turn for each opponent you attacked with a creature this combat (702.121a)"),
  // engine 0.34.0 (702.191a)
  paradigm: kw("702.191", "now", "exiled as it resolves; after the first one of this name resolves, you may cast a copy of it free at the beginning of each of your first main phases (702.191a)"),
  multikicker: kw("702.33c", "now", "an additional cost paid any number of times; { timesKicked: true } counts them (702.33c)", { cost: f("cost", true) }),
  convoke: kw("702.51", "now", "creatures you tap help pay"),
  improvise: kw("702.126", "now", "each artifact you tap while casting it pays for {1} (702.126a)"),
  // engine 0.16.0
  delve: kw("702.66", "now", "each card you exile from your graveyard while casting it pays for {1} (702.66a)"),
  overload: kw("702.96", "now", "alternative cost that changes target to each", { cost: f("cost", true) }),
  evoke: kw("702.74", "now", "cast it for its evoke cost; when it enters, if that cost was paid, its controller sacrifices it (702.74a)", { cost: f("cost", true) }),
  warp: kw("702.185", "now", "cast it from your hand for its warp cost; then it is exiled at the next end step, and its owner may cast it from exile after this turn (702.185a)", { cost: f("cost", true) }),
  cascade: kw("702.85", "now", "a cast trigger"),
  // engine 0.16.0: offspring (an optional additional cost, like kicker, and an enters trigger), gift
  // engine 0.25.0: { castWith: "bargained" } reads it (702.166b)
  bargain: kw("702.166", "now", "as an additional cost you may sacrifice an artifact, enchantment, or token (702.166a)"),
  // engine 0.25.0
  impending: kw("702.176", "now", "alternative cost; cast that way it enters with `amount` time counters, isn't a creature while it has one, and loses one at the beginning of your end step (702.176a)", { amount: f("number", true), cost: f("cost", true) }),
  miracle: kw("702.94", "now", "when it's the first card you draw in a turn, you may cast it for its miracle cost (702.94a)", { cost: f("cost", true) }),
  offspring: kw("702.175", "now", "optional additional cost; when it enters, if that cost was paid, create a 1/1 token copy of it (702.175a)", { cost: f("cost", true) }),
  gift: kw("702.174", "now", "as an additional cost you may choose an opponent; they get the gift before the spell's other effects (or when the permanent enters), 702.174a-j", {
    gift: f("string", true, ["card", "tappedFish", "food", "treasure", "extraTurn", "octopus"]),
  }),
  // engine 0.20.0: select: "Equip legendary creature {1}" (702.6a: only to a creature matching it)
  equip: kw("702.6", "now", "sorcery-speed: attach to a creature you control (with `select`: only one matching it)", { cost: f("cost", true), select: f("selector") }),
  // engine 0.20.0
  eternalize: kw("702.129", "now", "from your graveyard, pay and exile it: a token copy that's a 4/4 black Zombie with no mana cost, only as a sorcery (702.129a)", { cost: f("cost", true) }),
  // engine 0.21.0
  extort: kw("702.101", "now", "a cast trigger: you may pay {W/B}; if you do, each opponent loses 1 life and you gain the total lost (702.101a)"),
  modular: kw("702.43", "now", "enters with N +1/+1 counters; when it dies, you may put its +1/+1 counters on target artifact creature (702.43a)", { amount: f("number", true) }),
  decayed: kw("702.147", "now", "can't block; when it attacks, sacrifice it at end of combat (702.147a)"),
  mobilize: kw("702.181", "now", "an attack trigger: N tapped and attacking 1/1 red Warriors, sacrificed at the beginning of the next end step (702.181a)", { amount: f("number", true) }),
  cumulativeUpkeep: kw("702.24", "now", "an upkeep trigger: an age counter, then sacrifice it unless you pay the cost once for each age counter (702.24a)", { cost: f("cost", true) }),
  echo: kw("702.30", "now", "an upkeep trigger: if it came under your control since your last upkeep began, sacrifice it unless you pay the echo cost (702.30a)", { cost: f("cost", true) }),
  riot: kw("702.136", "now", "as it enters, its controller chooses an additional +1/+1 counter or haste (702.136a)"),
  dash: kw("702.109", "now", "cast it for its dash cost: it has haste and returns to its owner's hand at the beginning of the next end step (702.109a)", { cost: f("cost", true) }),
  blitz: kw("702.152", "now", "cast it for its blitz cost: it has haste and \"when this dies, draw a card\", and is sacrificed at the beginning of the next end step (702.152a)", { cost: f("cost", true) }),
  escalate: kw("702.120", "now", "pay the cost once more for each mode chosen beyond the first (702.120a)", { cost: f("cost", true) }),
  strive: kw("207.2c", "now", "ability word: the spell costs this much more for each target beyond the first (601.2f)", { cost: f("cost", true) }),
  enchant: kw("702.5", "now", "an Aura spell targets what it can enchant; it falls off otherwise (704.5m)", { select: f("selector", true) }),
  landfall: kw("207.2c", "now", "ability word: a trigger when a land enters under your control", { effect: f("steps", true), targets: f("any") }),
  affinity: kw("702.41", "now", "costs {1} less for each matching permanent you control", { for: f("selector") }),
  myriad: kw("702.116", "now", "an attack trigger: a tapped and attacking token copy for each other opponent, exiled at end of combat"),
  storm: kw("702.40", "now", "a cast trigger that copies the spell (the trigger runs now; copying a spell is PR 4c)"),
  crew: kw("702.122", "now", "tap creatures with total power N (the cost runs now; becoming a creature is a layer 4 effect, PR 4c)", {
    amount: f("number", true),
  }),
  partner: kw("702.124", "now", "two commanders (partner, partner with, friends forever, choose a Background, Doctor's companion)", {
    variant: f("string", false, ["partner", "with", "friendsForever", "chooseBackground", "doctorsCompanion", "background"]),
    with: f("string"),
  }),
  classLevel: kw("717.2a", "now", "a Class's level bar: \"[cost]: Level N\" ({ to: N, cost }), only at level N-1, only as a sorcery; the level is a designation (717.2b)", { to: f("number", true), cost: f("cost", true) }),
  station: kw("702.184", "now", "tap another untapped creature you control: put charge counters equal to its power on this, only as a sorcery (702.184a)"),
  // engine 0.23.0: 701.43d "You may exert this creature as it attacks. When you do, [effect]"; `if` limits when it may be exerted
  exert: kw("701.43d", "now", "it may be exerted as it attacks (chosen while declaring attackers); when it is, `effect` triggers (a reflexive trigger, 603.12)", { if: f("condition"), effect: f("steps", true), targets: f("any") }),
  // engine 0.23.0: face-down cards (708)
  disguise: kw("702.168", "now", "cast it face down as a 2/2 creature with ward {2} for {3} (cast with via \"morph\"); turn it face up any time you have priority by paying its disguise cost (116.2b)", { cost: f("cost", true) }),
  morph: kw("702.37", "now", "cast it face down as a 2/2 creature for {3}; turn it face up any time you have priority by paying its morph cost (a special action, 116.2b); `mega: true` for megamorph, which adds a +1/+1 counter as it turns up (702.37a-b)", { cost: f("cost", true), mega: f("bool") }),
  foretell: kw("702.143", "now", "during your turn, pay {2} and exile it from your hand face down (a special action, 116.2h); cast it after this turn for its foretell cost (702.143a)", { cost: f("cost", true) }),
  // engine 0.28.0
  startYourEngines: kw("702.179", "now", "its controller gets speed 1 if they have none (704.5aa); speed rises once on each of their turns when an opponent loses life, to 4 at most (702.179d)"),
  toSolve: kw("720.3a", "now", "a Case: at the beginning of your end step, if `if` holds and it isn't solved, it becomes solved; abilities with solved: true work only then (702.169)", { if: f("condition", true) }),
  // engine 0.35.0
  monstrosity: kw("701.37", "now", "an activated ability: if this isn't monstrous, put N +1/+1 counters on it and it becomes monstrous (701.37a); selector marked: \"monstrous\"", { amount: f("number", true), cost: f("cost", true) }),
  saddle: kw("702.171", "now", "tap other untapped creatures you control with total power N or more: this becomes saddled until end of turn; only as a sorcery (702.171a)", { amount: f("number", true) }),
  levelUp: kw("702.87", "now", "pay the cost: put a level counter on this; only as a sorcery (702.87a)", { cost: f("cost", true) }),
  embalm: kw("702.128", "now", "from your graveyard, pay and exile it: a token copy that's a white Zombie with no mana cost, only as a sorcery (702.128a)", { cost: f("cost", true) }),
  squad: kw("702.157", "now", "an additional cost paid any number of times; when it enters, a token copy for each time ({ timesSquadPaid: true } counts them) (702.157a)", { cost: f("cost", true) }),
  training: kw("702.149", "now", "whenever this attacks with another creature with greater power, put a +1/+1 counter on this (702.149a)"),
  mentor: kw("702.134", "now", "whenever this attacks, put a +1/+1 counter on target attacking creature with lesser power (702.134a)"),
  devour: kw("702.82", "now", "as this enters, you may sacrifice any number of creatures; it enters with N +1/+1 counters for each (702.82a); `select` narrows what can be devoured", { amount: f("number", true), select: f("selector") }),
  // engine 0.35.0: "This creature enters prepared" (723.3a): it becomes prepared as it enters
  entersPrepared: kw("723.3a", "now", "this permanent enters prepared (723.3a)"),
  sunburst: kw("702.44", "now", "enters with a +1/+1 counter (charge counter if not a creature) for each color of mana spent to cast it (702.44a)"),
  companion: kw("702.139", "now", "deck condition and the {3} special action (116.2g); the condition is checked when the deck is built, not by the engine", { condition: f("any", true) }),
};

export const KEYWORD_NAMES = Object.keys(KEYWORDS);

/** Where a continuous effect's `do` belongs (613.1): the schema refuses `setBasePT` in layer 4 and so on. */
export const LAYER_OF_DO: Record<string, string[]> = {
  copyOf: ["1"],
  setController: ["2"],
  changeText: ["3"],
  setName: ["3"], // engine 0.22.0
  addTypes: ["4"],
  removeTypes: ["4"],
  setLandSubtypes: ["4"],
  addSubtypes: ["4"],
  removeSubtypes: ["4"],
  setTypes: ["4"],
  addSupertypes: ["4"],
  removeSupertypes: ["4"],
  allCreatureTypes: ["4"],
  allLandTypes: ["4"],
  setCreatureTypes: ["4"],
  setColors: ["5"],
  addColors: ["5"],
  gainAbility: ["6"],
  removeAbility: ["6"],
  removeAllAbilities: ["6"],
  // engine 0.18.0: "can't have or gain [keywords]": applied after every other layer 6 effect
  cantHave: ["6"],
  gainActivatedOf: ["6"], // engine 0.23.0
  setBasePT: ["7a", "7b"],
  modifyPT: ["7c"],
  switchPT: ["7d"],
};
