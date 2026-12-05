// The engine's data shapes (engine-design.md sections 1-4). Everything here is plain data: no classes,
// no functions, nothing that can't go into JSON (the persistent map is plain nested arrays).
// States are never changed in place; every step returns a new state that shares unchanged parts.

import type { PMap } from "./pmap";
import type { RngState } from "./rng";
import type { CardScript, Json, JsonObject, Ref, Step as ScriptStep, Val } from "./lang/script-types";

export type { Ref, Val } from "./lang/script-types";

export type Seat = number;
export type ObjectId = number;
export type CardInstanceId = number;
export type DecisionId = number;

// ---------- printed cards ----------

export type Layout =
  | "normal"
  | "split"
  | "flip"
  | "transform"
  | "modal_dfc"
  | "adventure"
  | "room"
  | "meld"
  | "prototype"
  | "saga"
  | "class"
  | "case"
  | "leveler"
  | "omen"
  | "token"
  | "emblem"
  | "prepare"; // 723 (engine 0.31.0): preparation cards

export type Color = "W" | "U" | "B" | "R" | "G";

/** One face's printed facts (from `card_faces` once that table exists). */
export type FaceDef = {
  name: string;
  manaCost: string | null; // "{2}{W}{W}"; null when the face has no mana cost (lands, many back faces)
  typeLine: string;
  supertypes: string[]; // Legendary, Basic, Snow...
  types: string[]; // Creature, Land, Instant...
  subtypes: string[]; // Elf, Forest, Aura...
  oracleText: string;
  power: string | null; // text, because "*" and "1+*" exist
  toughness: string | null;
  loyalty: string | null;
  defense: string | null;
  colors: Color[];
};

/** Printed facts about a card, never changed by the game. */
export type CardDef = {
  oracleId: string;
  layout: Layout;
  faces: FaceDef[];
  script: CardScript | null; // null = manual card (plays by hand, PR 5)
};

// ---------- game objects ----------

export type ZoneName = "library" | "hand" | "graveyard" | "battlefield" | "stack" | "exile" | "command";

export type FaceDownKind = "morph" | "manifest" | "cloak" | "disguise" | "foretell" | "other";

export type ObjectStatus = {
  tapped: boolean;
  flipped: boolean;
  faceDown: FaceDownKind | null;
  phasedOut: boolean;
  upFace: number; // which face is up (transform, modal DFC)
  transformed: boolean;
};

/** How a spell was cast; stays on the permanent it becomes. */
export type CastInfo = {
  face: number; // face cast (MDFC back, adventure, split half)
  /** 702.103e (engine 0.30.0): a bestowed spell whose target was illegal as it resolved: it resolves as a creature. */
  bestowFailed?: boolean;
  /** 307.5 (engine 0.30.0): cast at a time a sorcery could have been cast (its controller's main phase, empty stack). */
  sorceryTime?: boolean;
  fromZone: ZoneName;
  turn: number;
  /** 505.1 (engine 0.17.0): cast during its caster's own main phase (addendum, "if you cast this spell during your main phase"). */
  mainPhase?: boolean;
  /** How it was cast: "flashback", "overload", or a cost ability's name (an alternative cost, 118.9). */
  via?: string;
  kicked?: boolean;
  /** 107.4f (engine 0.26.0): how many of its Phyrexian symbols were paid with life (compleated, 702.150a). */
  phyrexianPaid?: number;
  /** engine 0.29.0 (614.1a): cast by a permission saying "if a spell cast this way would be put into a graveyard, exile it instead". */
  exileAfter?: boolean;
  /** 702.33c (engine 0.18.0): multikicker: the number of times it was kicked. */
  kicks?: number;
  /** 702.157a (engine 0.35.0): squad: the number of times its squad cost was paid. */
  squads?: number;
  /** 702.62a (engine 0.18.0): cast as the last time counter came off (suspend): the permanent gains haste. */
  gainsHaste?: boolean;
  /** 702.175a (engine 0.16.0): its offspring cost was paid. */
  offspring?: boolean;
  /** 702.166b (engine 0.25.0): it was bargained. */
  bargained?: boolean;
  /** 702.27a (engine 0.33.0): its buyback cost was paid (it goes to its owner's hand as it resolves). */
  boughtBack?: boolean;
  /** 702.174a (engine 0.16.0): the opponent chosen for its gift (the gift was promised, 702.174k). */
  gift?: Seat;
  /** 601.2b, 601.2f (engine 0.16.0): which of a cost ability's `choice` costs was chosen ("discard a card or pay 3 life"). */
  costChoice?: number;
  x?: number;
  modes?: number[];
  /** 601.2h: the mana spent to cast it, by type (adamant, "if {R} was spent", converge). */
  spent?: Partial<ManaPool>;
  /** Mana with "that spell can't be countered" was spent on it (106.6). */
  uncounterable?: boolean;
  /** 106.6 (engine 0.22.0): counters its permanent enters with, from rider mana spent on it. */
  riderCounters?: RiderCounters[];
  /** 106.6 (engine 0.23.0): rider mana that gives the spell haste until end of turn was spent on it (Arena of Glory). */
  riderHaste?: true;
  /** 702.47a-c (engine 0.30.0): the cards spliced onto it (their rules text, in the chosen order); lost as it leaves the stack (702.47e). */
  spliced?: CardDef[];
  /** engine 0.30.0 (106.4, 601.2h): the sources of the mana spent to cast it, as they were when the mana was made (Rain of Riches, Tecutlan). */
  manaFrom?: ManaOrigin[];
};

/** engine 0.30.0: where one mana spent on a spell came from: the source object and its subtypes as the mana was made. */
export type ManaOrigin = { source: ObjectId; subtypes: string[] };

/** An activated or loyalty ability on the stack (602.2a). It isn't a card; it ceases to exist when it leaves. */
export type StackAbility = {
  source: ObjectId; // the permanent (or card) it came from, as it was when activated
  sourceCard: CardInstanceId;
  face: number;
  index: number; // index into that face's script abilities
  /** engine 0.18.0: which of a keyword's activated abilities it is, when the keyword has two (reconfigure, 702.151a). */
  part?: number;
  /** A triggered ability (603.3): what it saw when it triggered. Absent for activated abilities. */
  trigger?: StackTrigger;
  /** An ability of a manual card, put on the stack by hand (PR 5): its controller resolves it with the manual tools. */
  manual?: string;
  /** 107.3, 601.2b: the value chosen for X as it was activated (X in its mana cost, "Sacrifice X ...", "−X"). */
  x?: number;
  /** 700.2, 602.2b: the modes chosen for a modal activated ability (Koma). */
  modes?: number[];
};

/** What a triggered ability on the stack carries from the moment it triggered (603.2, 603.3). */
export type StackTrigger = {
  /** Bindings from the trigger event (`as:`) and, for a delayed trigger, the variables it captured (603.7c). */
  vars: Record<string, Val>;
  /** Objects that moved, old id -> new id, so the effect can find them (400.7e, `follow`). */
  moved: Record<number, number>;
  /** A delayed or reflexive trigger's own effect (603.7, 603.12); printed triggers read theirs from the card script. */
  effect?: ScriptStep[];
  /** A reflexive trigger's targets, chosen as it is put on the stack (603.12, 603.3d). */
  targets?: Json;
  /** Modes chosen as it was put on the stack (603.3c). */
  modes?: number[];
  /** A trigger whose source is a spell on the stack: how that spell was cast (its X, kicker), kept as it is put on the stack. */
  sourceCast?: GameObject["castInfo"];
};

export type GameObject = {
  id: ObjectId;
  cardId: CardInstanceId; // the physical card; stays the same across zone changes (400.7 gives a new id)
  def: CardDef;
  owner: Seat;
  controller: Seat; // base controller, before layer 2
  /** The controller after layer 2 the last time the engine looked; a change makes it new to its controller (302.6). */
  seenController?: Seat;
  /** 702.30a (engine 0.21.0): the timestamp when it last came under a new controller's control (echo); else `timestamp`. */
  controlSince?: number;
  zone: ZoneName;
  status: ObjectStatus;
  counters: Record<string, number>;
  damage: number;
  deathtouchHit: boolean;
  summoningSick: boolean; // true until its controller's next turn starts (302.6)
  attachedTo: ObjectId | Seat | null;
  /** 303.4 (engine 0.30.0): an Aura with "enchant player" attached to this player (Curses); attachedTo stays null. */
  attachedPlayer?: Seat;
  /** 702.95 (engine 0.30.0): soulbond: the creature this one is paired with (both point at each other). */
  pairedWith?: ObjectId;
  /** 310.9 (engine 0.32.0): a battle's protector, chosen as it enters (310.9a, 310.12a). */
  protector?: Seat;
  timestamp: number;
  /** 309.4 (engine 0.36.0): a dungeon's venture marker: the index of the room it is on (dungeons.ts). */
  ventureRoom?: number;
  /** 712.4, 701.42 (engine 0.36.0): a melded permanent: the two cards it is made of (each goes to the zone it leaves to). */
  meldedFrom?: { cardId: CardInstanceId; def: CardDef; owner: Seat }[];
  /** 701.28f (engine 0.36.0): the timestamp it last transformed at, so an ability put on the stack before that doesn't transform it back. */
  transformedAt?: number;
  castInfo?: CastInfo;
  isCommander?: boolean;
  isToken?: boolean;
  /** A copy of a spell (707.10). It is also a token-like object: it ceases to exist off the stack (704.5e). */
  isCopy?: boolean;
  ability?: StackAbility;
  /** Chosen targets of a spell or ability on the stack, by target id (601.2c). */
  targets?: Record<string, Ref[]>;
  /** Divided amounts (601.2d), by target id, in the same order as `targets`. */
  divide?: Record<string, number[]>;
  /** 118.3: what its costs tapped, sacrificed, discarded or exiled (paidTapped, paidSacrificed, ...), read by its effect. */
  paid?: Record<string, Ref[]>;
  /** A card exiled by its own Adventure (715.4): its owner may cast the creature half from exile. */
  onAdventure?: boolean;
  /** 702.170a (engine 0.29.0): a plotted card in exile (its owner may cast it free as a sorcery on a later turn). */
  plotted?: boolean;
  /** Linked abilities (607): objects one ability of this object noted for another, by link name. */
  linked?: Record<string, ObjectId[]>;
  /**
   * Seats that have seen this hidden card (a revealed hand card, a looked-at library card) and still know it
   * (views.ts). Only kept while it stays in a hidden zone; a zone change makes a new object (400.7), and a
   * shuffle forgets it for that library.
   */
  knownTo?: Seat[];
  /** 607.2d: choices made for this object as it entered or resolved ("choose a creature type"), for "the chosen ...". */
  chosen?: ChosenValues;
  /** 702.26d: a phased-out permanent remembers the player it phased out under (it phases in on their untap step). */
  phasedController?: Seat;
  /** 702.26g: it phased out because the permanent it is attached to did; it phases in only with that one. */
  phasedIndirect?: boolean;
  /** 702.143a (engine 0.23.0): the turn number it was foretold (it may be cast for its foretell cost after that turn). */
  foretoldTurn?: number;
  /** 717.2b: a Class's level (a designation, not a counter, not copiable). Missing means level 1 (717.2d). */
  classLevel?: number;
  /** 701.64b (engine 0.28.0): harnessed, a designation kept until it leaves the battlefield (not copiable). */
  harnessed?: boolean;
  /** 720.3b (engine 0.28.0): a solved Case, a designation kept until it leaves the battlefield (not copiable). */
  solved?: boolean;
  /** 709.5 (engine 0.31.0): a Room permanent's unlocked doors (half indexes), a designation kept until it leaves the battlefield. */
  unlocked?: number[];
  /** 723.3a, 723.3c (engine 0.31.0): prepared; the id of the prepare spell's copy waiting in exile. */
  prepared?: ObjectId;
  /** 723.3c (engine 0.31.0): this is the copy of a prepared permanent's prepare spell (that permanent's id). */
  preparedFrom?: ObjectId;
  /**
   * engine 0.35.0: designations a permanent keeps until it leaves the battlefield (not copiable): "monstrous"
   * (701.37b), "suspected" (701.60b), "saddled" (702.171b, until end of turn), "exhausted:<face>:<index>"
   * (702.177b, an exhaust ability was activated).
   */
  marks?: string[];
};

/** Values chosen for an object ("As this enters, choose a creature type"), kept until it changes zones (400.7). */
export type ChosenValues = { creatureType?: string; color?: Color; option?: string; number?: number; cardName?: string };

// ---------- derived characteristics ----------

/** What the game sees after the layer system (613): the printed face, then every continuous effect. */
export type Characteristics = {
  name: string;
  manaCost: string | null;
  manaValue: number;
  colors: Color[];
  supertypes: string[];
  types: string[];
  subtypes: string[];
  power: number | null;
  toughness: number | null;
  loyalty: number | null;
  controller: Seat;
  /** Keyword abilities (702), as script keyword entries ({ keyword, cost?, from? ... }). Always the keywords among `abilities`. */
  keywords: KeywordAbility[];
  /** Every ability it has after layer 6: printed, copied (layer 1) and granted. */
  abilities: AbilityInstance[];
  /** 205.3m: it has every creature type (changeling, Omo's everything counter). */
  allCreatureTypes?: boolean;
  /** 208.4b (engine 0.22.0): base power and toughness: after layers 7a and 7b, before counters and other changes. */
  basePower?: number | null;
  baseToughness?: number | null;
};

/**
 * One ability an object has. `def`, `face` and `index` say where its text lives: the object's own card for
 * printed abilities, the original for copied ones (707.2), and a small made-up card for granted ones, so a
 * triggered or activated ability on the stack can always find its text the same way.
 */
export type AbilityInstance = {
  ability: CardScript["faces"][number]["abilities"][number];
  def: CardDef;
  face: number;
  index: number;
  /** Stable within the object: "p:face:index" printed, "c:..." copied, "g<effect>:i" granted. */
  key: string;
  /** From the object's rules text (printed or copied), which 305.7 removes; granted abilities aren't. */
  printed: boolean;
};

export type KeywordAbility = { keyword: string; [field: string]: unknown };

// ---------- players and turns ----------

export type ManaType = Color | "C";
export type ManaPool = Record<ManaType, number>;

export type PlayerState = {
  seat: Seat;
  /** 701.54 (engine 0.23.0): the Ring: times it has tempted this player, their Ring-bearer, and their "The Ring" emblem. */
  ring?: { level: number; bearer: ObjectId | null; emblem: ObjectId };
  life: number;
  poison: number;
  /** 122.1 (engine 0.18.0): other counters a player has (experience, energy, rad), by kind. Poison is `poison`. */
  counters?: Record<string, number>;
  /** 702.30a (engine 0.21.0): timestamps of the beginnings of this player's previous and latest upkeeps (echo). */
  upkeepMarks?: [number, number];
  pool: ManaPool;
  commanderDamage: Record<CardInstanceId, number>;
  drewFromEmpty: boolean; // 704.5b, checked at the next state check
  lost: boolean;
  lossReason: string | null;
  maxHandSize: number;
  /** "Always send my commander to the command zone": 903.9a and 903.9b stop asking this player (default off). */
  commanderAlways: boolean;
  /** 106.6: mana with a spending restriction ("Spend this mana only to cast creature spells"), one entry per mana. Empties with the pool (106.4). */
  restrictedMana?: RestrictedMana[];
  /**
   * 106.4 (engine 0.18.0): mana that isn't lost as steps and phases end, until the turn (`turn`) or the combat phase
   * (`combat`) ends. Amounts only: as the pool empties, each type keeps up to its lasting amount (spending used the
   * other mana first, the player's best choice), and the lasting amounts shrink to what was kept.
   */
  lastingMana?: { mana: ManaType; amount: number; until: "turn" | "combat" }[];
  /** 702.131: the city's blessing (ascend), kept for the rest of the game (engine 0.14.0). */
  cityBlessing?: boolean;
  /** 702.179b (engine 0.28.0): a player's speed, 1 to 4; missing means the player has no speed (0 for effects, 702.179f). */
  speed?: number;
  /** engine 0.30.0: where the mana in the pool came from, one entry per mana made by a mana ability, oldest first (Rain of Riches, Tecutlan). */
  manaOrigins?: (ManaOrigin & { mana: ManaType })[];
};

/**
 * 106.6: one mana that can be spent only as its source said. `spend` is frozen as the mana is made
 * ("the chosen type" is written in): `spells` and `abilities` select what it can pay for (a spell, or an
 * activated ability's source); `uncounterable`: a spell it was spent on can't be countered (Cavern of Souls).
 */
export type RestrictedMana = {
  mana: ManaType;
  source: ObjectId;
  controller: Seat;
  spend: { spells?: JsonObject; abilities?: JsonObject; uncounterable?: boolean; any?: boolean; rider?: JsonObject };
  /** 106.6 (engine 0.22.0): the source's card, for a rider's trigger after the source is gone (603.7d). */
  sourceCard?: CardInstanceId;
  sourceDef?: CardDef;
};

/** 106.6, 614.1c (engine 0.22.0): counters a spell's permanent enters with because rider mana was spent on it (Opal Palace). */
export type RiderCounters = { kind: string; amount: Json; controller: Seat; source: ObjectId };

export type Step =
  | "untap"
  | "upkeep"
  | "draw"
  | "main1"
  | "beginCombat"
  | "declareAttackers"
  | "declareBlockers"
  | "combatDamage"
  | "endCombat"
  | "main2"
  | "end"
  | "cleanup";

export type Phase = "beginning" | "precombatMain" | "combat" | "postcombatMain" | "ending";

export type TurnState = {
  number: number; // 1-based, counts every player's turns
  activeSeat: Seat;
  step: Step;
  attackersDeclared: boolean; // while false, blockers and damage are skipped (508.8)
  /** 514.3a: something happened during cleanup, so players got priority and another cleanup step follows. */
  cleanupAgain?: boolean;
  /** 500.8: additional phases waiting to begin once the step named in `after` ends (newest first). */
  addedPhases?: { after: Step; steps: Step[] }[];
  /** Steps of added phases still to come this turn, and the step the turn goes back to after them. */
  queue?: Step[];
  resume?: Step;
  /** 505.1, 506.1: how many combat phases have begun this turn (for "the first combat phase of the turn"). */
  combats?: number;
  /** 505.1 (engine 0.34.0): how many main phases have begun this turn ("your second main phase" is the second one). */
  mains?: number;
  /** 500.7 (engine 0.25.0): this is an extra turn made by an effect that bound it as this number ("that turn's end step"). */
  extraTag?: number;
};

/** The combat phase in progress (506-511). Ids are battlefield objects; one that leaves is out of combat (506.4). */
export type Combat = {
  /** 508.1k: each attacking creature and the player or planeswalker it attacks. */
  attackers: { id: ObjectId; target: Ref }[];
  /** 509.1g: each blocking creature and the attacker it blocks (one each in Phase 1). */
  blockers: { id: ObjectId; attacker: ObjectId }[];
  /** 509.1h: attackers that became blocked. They stay blocked even if their blockers leave. */
  blocked: ObjectId[];
  /** Defending players still to declare blockers, in APNAP order (802.4). Null until the step begins. */
  toBlock: Seat[] | null;
  /** 510.4: creatures with first strike or double strike as the first damage step began; null = one step. */
  firstStrikers: ObjectId[] | null;
  /** Which combat damage step this is: 0 not yet, 1 the first-strike step, 2 the regular one. */
  damageStep: 0 | 1 | 2;
  /** 510.1: damage assigned so far in this step, by the creature assigning it. */
  assigned: { source: ObjectId; to: Ref; amount: number }[];
  /** Attackers whose controller still has to divide their damage (several blockers, or trample). */
  toAssign: ObjectId[] | null;
};

/** London mulligan in progress (103.5). */
export type MulliganState = {
  /** Mulligans taken so far, by seat. */
  taken: Record<Seat, number>;
  /** Seats that kept: their hand is their opening hand (no more mulligans). */
  kept: Seat[];
  /** Seats still to declare this round, in turn order from the starting player. */
  toDeclare: Seat[];
  /** Seats that declared a mulligan this round. */
  going: Seat[];
  /** Seats that took a mulligan and still have to put cards on the bottom, in turn order. */
  toBottom: Seat[];
  /** 103.6: once every hand is kept, the seats still to take opening-hand actions, in turn order (set when mulligans end). */
  openingHand?: Seat[];
  /** 103.6a (engine 0.28.0): players who began the game with a card that says "if you do, exile a card from your hand" (Gemstone Caverns), one entry per card. */
  openingExile?: Seat[];
  /** 103.5c: the first mulligan is free (multiplayer and Brawl). */
  freeFirst: boolean;
};

/** A spell cast this turn: who cast it, its stack object, and its types, colors and mana value on the stack. */
export type CastRecord = { seat: Seat; object: ObjectId; types: string[]; colors: Color[]; manaValue: number; subtypes?: string[]; name?: string; from?: ZoneName; manaFrom?: ManaOrigin[] }; // from: engine 0.27.0; manaFrom: engine 0.30.0

export type TurnMemory = {
  landsPlayed: Record<Seat, number>;
  spellsCast: Record<Seat, number>;
  /** 121.2: cards each player has drawn this turn ("whenever you draw your second card each turn"). */
  cardsDrawn?: Record<Seat, number>;
  /** engine 0.20.0 (504.1): cards the active player has drawn during their draw step this turn ("except the first one
   * you draw in each of your draw steps"). */
  drawStepDraws?: number;
  /** Every spell cast this turn, in order, with what it was as it became cast (Thousand-Year Storm, Veil of Summer). */
  casts?: CastRecord[];
  /** Planeswalkers that used a loyalty ability this turn (606.3). */
  loyaltyUsed: ObjectId[];
  /** "Activate only once each turn" uses, as "objectId:ability". */
  activated: string[];
  /** engine 0.16.0 (700.2): modes chosen this turn by abilities that can't repeat one, as "source:face:index". */
  modesChosen?: Record<string, number[]>;
  /** engine 0.17.0: times each ability resolved this turn, as "source:face:index" ("the second time this ability has resolved this turn"). */
  resolved?: Record<string, number>;
  /** Engine 0.14.0 (turn-memory.ts): what happened this turn, noted as triggers read the events. */
  /** 508.1: the creatures each player declared as attackers this turn ("if you attacked this turn", raid). */
  attackers?: Record<Seat, ObjectId[]>;
  /** 119.3: life each player gained and lost this turn. */
  lifeGained?: Record<Seat, number>;
  lifeLost?: Record<Seat, number>;
  /** 120.3: damage dealt to each player this turn. */
  damageTaken?: Record<Seat, number>;
  /** 120.1 (engine 0.29.0): damage dealt this turn by its source's controller, colors and kind, as dealt (Temple of Power). */
  damageDealt?: { controller: Seat; colors: string[]; combat: boolean; amount: number }[];
  /** 700.4: creatures that died this turn, with who controlled and owned them as they died. */
  died?: { controller: Seat; owner: Seat; token: boolean }[];
  /** 700.11 (engine 0.30.0): players who descended this turn (a permanent card was put into their graveyard from anywhere). */
  descended?: Seat[];
  /** 111.1: tokens each player created this turn (the token's controller as it entered). */
  tokensCreated?: Record<Seat, number>;
  /** Permanents that entered the battlefield this turn (they keep their id while they stay). */
  entered?: ObjectId[];
  /** engine 0.22.0: "the next spell you cast this turn ...": waiting until a matching spell of that player's is cast. */
  nextSpell?: NextSpell[];
  /** engine 0.21.0: lands that entered the battlefield under each player's control this turn (305.1, 110.2). */
  landsEntered?: Record<Seat, number>;
  /** engine 0.23.0 (701.43): permanents exerted this turn ("if this creature hasn't been exerted this turn"). */
  exerted?: ObjectId[];
  /** engine 0.26.0 (121.1, 701.9): the cards drawn this turn (their ids in the hand) and discarded this turn (their ids in the graveyard). */
  drawn?: ObjectId[];
  discarded?: ObjectId[];
  /** engine 0.24.0 (508.1): every attack declared this turn: the creature and what it attacked (Moraug, Port Razer, Scourge of the Throne). */
  attackLog?: { o: ObjectId; target: Ref }[];
  /** engine 0.24.0 (510.2): the players each creature dealt combat damage to this turn (Steel Hellkite). */
  combatDamaged?: Record<ObjectId, Seat[]>;
  /** engine 0.36.0: every zone change this turn, with what the object was (as it left the battlefield, or as it arrived). */
  moves?: MoveRecord[];
  /** engine 0.36.0 (701.17): the cards milled this turn (their ids where they landed). */
  milled?: ObjectId[];
  /** engine 0.36.0 (701.21): permanents sacrificed this turn, by who sacrificed them. */
  sacrificed?: { seat: Seat; types: string[]; subtypes: string[]; token: boolean }[];
  /** engine 0.36.0 (701.23): library searches this turn. */
  searched?: { seat: Seat; library: Seat }[];
  /** engine 0.36.0 (122.6): counters put this turn (object null: on a player, `player`). */
  countersPut?: { o: ObjectId | null; player?: Seat; kind: string; amount: number; by?: Seat }[];
  /** engine 0.36.0 (701.9): cards each player discarded this turn. */
  discards?: Record<Seat, number>;
  /** engine 0.36.0: damage dealt this turn, by source object and to whom (Spear of Heliod, Tymna, Witch-king). */
  damageLog?: { source: ObjectId; controller: Seat; to: Ref; amount: number; combat: boolean; types: string[]; subtypes: string[] }[];
  /** engine 0.36.0: the events of this turn read so far, for "for the first time each turn" triggers (603.2). */
  events?: GameEvent[];
  /** engine 0.36.0: last turn's memory ("if no spells were cast last turn", Ephara). */
  lastTurn?: TurnMemory;
};

/** engine 0.36.0: one zone change this turn. `controller` is the controller as it left the battlefield, else the owner. */
export type MoveRecord = { o: ObjectId; old: ObjectId; from: ZoneName; to: ZoneName; owner: Seat; controller: Seat; types: string[]; subtypes: string[]; token: boolean };

/** engine 0.22.0: one "next spell you cast this turn" effect (select read from the source's point of view). */
export type NextSpell = { seat: Seat; source: ObjectId; select?: Json; uncounterable?: true; keyword?: "improvise" | "convoke"; counters?: { kind: string; amount: number } };

export type GameMemory = {
  /** 309.7 (engine 0.36.0): the dungeons each player has completed, by name. */
  dungeonsCompleted?: Record<Seat, string[]>;
  /** 903.8: times each commander card has been cast from the command zone (the tax is {2} for each). */
  commanderCasts: Record<CardInstanceId, number>;
  /** 903.9a: commander objects in a graveyard or exile that were already offered the command zone. */
  commanderOffered: ObjectId[];
  /** 702.139a: each seat's companion, outside the game until the {3} special action (116.2g). */
  companions: Record<Seat, CardDef>;
  firstSeat: Seat;
  turnsTaken: Record<Seat, number>;
  /** Extra turns to take, next first (500.7: the most recently created is taken first). */
  extraTurns: Seat[];
  /** engine 0.25.0: the tag of each waiting extra turn, in the same order as extraTurns (null: untagged). */
  extraTurnTags?: (number | null)[];
  /** While extra turns run: whose regular turn came before them, so play resumes after that seat. */
  resumeAfter?: Seat;
  /** engine 0.26.0 (601.2i): the names of the spells each player has cast this game, in order. */
  castNames?: Record<Seat, string[]>;
  /** 700.2 (engine 0.25.0): "choose one that hasn't been chosen": modes each object's ability has chosen (source:face:index). */
  modesChosen?: Record<string, number[]>;
};

export type TableRules = {
  mode: "solo" | "private" | "strict" | "loose";
  startingLife: number;
  startingHand: number;
  /** 103.5c: is the first mulligan free? Left out, it is in multiplayer games and not in two-player ones. */
  freeMulligan?: boolean;
};

/** The layers and sublayers (613.1, 613.2, 613.4), plus "rule" for effects on the game's rules (613.11). */
export type LayerName = "1" | "2" | "3" | "4" | "5" | "6" | "7a" | "7b" | "7c" | "7d" | "rule";

/** One part of a continuous effect: what it does, in one layer (613.6: an effect can have parts in several). */
export type EffectPart = { layer: LayerName; op: string; arg: Json };

/**
 * A continuous effect from a resolving spell or ability (611.2), a control change, a copy effect, or a
 * rule change. Static abilities' effects aren't stored: they're read from the objects that have them.
 */
export type ContinuousEffect = {
  id: number;
  timestamp: number; // 613.7b
  controller: Seat;
  source: ObjectId;
  sourceCard: CardInstanceId;
  name: string;
  parts: EffectPart[];
  /** 611.2c: the objects it affects, fixed when it began. Absent: it reads `affects` each time (a rule change). */
  objects?: ObjectId[];
  /** What it affects when `objects` isn't fixed. */
  affects?: Json;
  /** 613.10: effects on players. */
  players?: Seat[];
  vars: Record<string, Val>;
  /** When it ends (514.2 for end of turn; as its controller's next turn begins; at the end of that turn; never). */
  until: "endOfTurn" | "endOfCombat" | "yourNextTurn" | "endOfYourNextTurn" | "nextUntapStep" | "yourNextEndStep" | "never";
  /** For rule effects that are used up ("skip your next draw step"). */
  uses?: number;
  /** 611.2b: "for as long as": the effect ends once this object is gone (left its zone, 400.7). */
  whileExists?: ObjectId;
  /** 611.2b (engine 0.34.0): "for as long as you control [it]": also ends once the effect's controller stops controlling whileExists. */
  whileControl?: true;
};

/**
 * A replacement or prevention effect made by a resolving spell or ability (614.3, 615.3): a shield such as
 * "the next time ... would" (regeneration, 614.8), "prevent the next 3 damage" (615.7), or "this turn".
 * Printed replacement abilities aren't stored here; they're read from the objects that have them.
 */
export type ReplacementInstance = {
  id: number;
  controller: Seat;
  source: ObjectId;
  sourceCard: CardInstanceId;
  name: string; // the source's name, for prompts
  replaces: JsonObject; // event pattern
  with: Json; // a replacement object or a list of steps
  vars: Record<string, Val>; // captured from the resolution that made it
  moved: Record<number, number>;
  /** "The next time": uses left; the shield goes at 0 (614.8, 615.8). Absent: no limit. */
  uses?: number;
  /** "Prevent the next N damage": damage left to prevent (615.7). */
  shield?: number;
  /** When it ends: in the cleanup step (514.2), as its controller's next turn begins, or never. */
  until: "endOfTurn" | "yourNextTurn" | "never";
};

/** Options for moving an object to another zone. */
export type MoveOptions = {
  controller?: Seat;
  /** 614.1c, 122.6 (engine 0.16.0): counters it enters with ("return it to the battlefield with a +1/+1 counter on it"). */
  counters?: Record<string, number>;
  bottom?: boolean; // library bottom instead of top
  /** engine 0.26.0 (401.7): "put it into its owner's library Nth from the top" (the bottom if the library is too short) */
  fromTop?: number;
  upFace?: number;
  castInfo?: GameObject["castInfo"];
  tapped?: boolean; // enters the battlefield tapped
  /** 708.3, 701.40a (engine 0.23.0): enters face down; a kind says what made it so (morph, manifest, foretell). */
  faceDown?: boolean | FaceDownKind;
  onAdventure?: boolean; // 715.4: exiled by its own Adventure
  /** Keep these fields from the old object (a spell's targets travel with it onto the stack and off it). */
  keep?: Partial<Pick<GameObject, "targets" | "divide">>;
  /** Don't give a planeswalker its loyalty counters here (the caller puts them on as an event, 306.5b). */
  noLoyalty?: boolean;
  /** 614.1c, 611.2e: continuous effects made while replacing this move ("enter as a copy of"), applied as it enters. */
  effects?: Omit<ContinuousEffect, "id" | "timestamp" | "objects">[];
  /** 614.12, 607.2d: what was chosen as it enters ("choose a creature type"); the new object keeps it. */
  chosen?: ChosenValues;
  /** 607.2a (engine 0.22.0): a replacement's moveTo with `link` notes the new object on this source under this name. */
  linkTo?: { source: ObjectId; name: string };
};

/**
 * An event about to happen, as replacement and prevention effects see it (614.1). Effects change it, or
 * replace it with nothing (614.6); what's left then happens.
 */
export type ProposedEvent =
  | { kind: "move"; object: ObjectId; to: ZoneName; opts: MoveOptions; counters: Record<string, number>; created?: boolean }
  | { kind: "destroy"; object: ObjectId; noRegenerate?: boolean } // 701.19c: "can't be regenerated"
  | { kind: "draw"; seat: Seat }
  | { kind: "damage"; source: ObjectId; to: Ref; amount: number; combat: boolean }
  | { kind: "gainLife"; seat: Seat; amount: number }
  // engine 0.22.0 (119.3, 120.3a): a player losing life from an effect or from damage (paying life is a cost, 119.4, not this)
  | { kind: "loseLife"; seat: Seat; amount: number }
  // engine 0.27.0 (701.17a, 614.1a): a player milling cards ("they mill that many cards plus four instead")
  | { kind: "mill"; seat: Seat; amount: number }
  | { kind: "counters"; on: Ref; counter: string; amount: number; by: Seat } // by: who puts them (engine 0.26.0)
  // engine 0.16.0: `def` is the token being made; `extra` holds other tokens a replacement adds to the same event
  // ("those tokens plus that many 1/1 Squirrels", 614.1a), each group with its own count
  // engine 0.29.0 (707.10, 614.1a): a player copying a spell `count` times ("copy it that many times plus an additional time")
  | { kind: "copySpell"; controller: Seat; object: ObjectId; count: number }
  // engine 0.30.0 (701.34, 614.1a): a player proliferating `count` times ("If you would proliferate, proliferate twice instead")
  | { kind: "proliferate"; seat: Seat; count: number }
  | { kind: "tokens"; controller: Seat; count: number; tapped: boolean; name: string; def: CardDef; extra?: { def: CardDef; count: number }[] };

/**
 * A replacement effect's question in the middle of an action (616.1: which effect applies first; "you may").
 * The action is replayed from `base` with every answer so far, so the engine never has to stop halfway.
 */
export type ReplacementChoice = { base: GameState; seat: Seat; action: Action; answers: Choice[] };

/** A delayed triggered ability (603.7), made while a spell or ability resolved. It triggers once (603.7b). */
export type DelayedTrigger = {
  id: number;
  controller: Seat; // 603.7d-e: whoever controlled the spell or ability that made it
  source: ObjectId; // 603.7d-e: that spell, or that ability's source
  sourceCard: CardInstanceId;
  def: CardDef;
  when: JsonObject;
  effect: ScriptStep[];
  vars: Record<string, Val>; // captured from the resolution that made it (603.7c)
  moved: Record<number, number>;
  /** engine 0.15.0: "whenever ... this turn": triggers each time during this turn number, then ends (603.7c) */
  thisTurn?: number;
  /** engine 0.33.0: with thisTurn, triggers only the first time this turn ("when you next ... this turn"). */
  once?: boolean;
  /** engine 0.34.0 (702.191a, paradigm): triggers every time, for as long as its source stays in exile. */
  forever?: true;
};

/** A triggered ability waiting to be put on the stack the next time a player would receive priority (603.3). */
export type PendingTrigger = {
  id: number; // in the order things triggered
  controller: Seat; // 603.3a
  source: ObjectId; // what "self" means for it (400.7e: the new object, for its own zone change to a public zone)
  sourceCard: CardInstanceId;
  def: CardDef; // the source's card: the ability's text (603.3)
  face: number;
  index: number; // the ability on that face; -1 for a delayed trigger
  part?: number; // engine 0.18.0: which of a keyword's triggered abilities (suspend has two, 702.62a)
  name: string; // the source's name, for prompts
  trigger: StackTrigger;
  /** Its controller has put their triggers in order (603.3b). */
  ordered?: boolean;
};

/**
 * A spell being cast (601.2) or an ability being activated (602.2). Choices are made one decision at a
 * time; if it can't finish, the game goes back to `checkpoint` exactly (734).
 */
export type CastInProgress = {
  /** "trigger": a triggered ability being put on the stack (603.3c-d): modes and targets, no costs, no rollback. */
  kind: "spell" | "ability" | "trigger";
  object: ObjectId; // the spell or ability, already on the stack (601.2a, 602.2a)
  /** 601.3b (engine 0.27.0): begun at instant timing through "as though it had flash if it targets ...": its targets must match. */
  flashIf?: Json;
  seat: Seat;
  cost: string; // the total mana cost, worked out once every choice is made (601.2f)
  checkpoint: GameState;
  face: number;
  via?: string;
  modes?: number[];
  kicked?: boolean;
  kicks?: number; // 702.33c (engine 0.18.0): multikicker
  squads?: number; // 702.157a (engine 0.35.0): squad
  offspring?: boolean; // 702.175a (engine 0.16.0)
  bargained?: boolean; // 702.166b (engine 0.25.0)
  boughtBack?: boolean; // 702.27a (engine 0.33.0)
  gift?: Seat | null; // 702.174a (engine 0.16.0): null = asked and not promised
  gainsHaste?: boolean; // 702.62a (engine 0.18.0): cast by suspend; the creature it becomes has haste
  /** engine 0.34.0 (614.1a): cast by an effect saying "if that spell would be put into a graveyard, exile it instead". */
  exileAfter?: boolean;
  anyColor?: boolean; // 609.4b (engine 0.18.0): cast by a permission that lets mana be spent as any color
  anyType?: boolean; // 609.4b (engine 0.26.0): cast by a permission that lets mana of any type be spent
  costChoice?: number; // 601.2b (engine 0.16.0): the chosen one of a cost ability's `choice` costs
  /** 118.8 (engine 0.29.0): an additional cost the permission used for this cast adds (Exploration Broodship). */
  permissionCost?: Json;
  /** 118.9 (engine 0.29.0): the alternative cost a permission named (airbend's {2}), paid instead of the mana cost. */
  altCost?: string;
  /** 601.2b (engine 0.29.0): answers to optional additional costs other permanents offer (Defiler of Vigor), in order. */
  optionalCosts?: boolean[];
  /** engine 0.30.0 (118.3): counters chosen to remove for a "remove N counters from among ..." cost. */
  counterPicks?: { object: ObjectId; kind: string; n: number }[];
  /** 702.47a-b (engine 0.30.0): the cards in hand chosen to splice onto it (asked once, [] = none). */
  spliced?: ObjectId[];
  x?: number;
  targets: Record<string, Ref[]>;
  divide: Record<string, number[]>;
  /** Objects chosen to pay non-mana costs: sacrifice, discard, crew. */
  costObjects?: ObjectId[];
  /** engine 0.26.0 (601.2h): the objects chosen for each cost part that needs a choice, in order ("Sacrifice a Swamp and a Forest"). */
  costPicks?: ObjectId[][];
  /** Life and other non-mana costs, paid when the cast completes (601.2h). */
  lifeCost?: number;
  /** 107.4f: life paid instead of mana for Phyrexian symbols (2 each), chosen at payment. */
  phyrexianLife?: number;
  ready?: boolean; // every choice made; only payment is left
};

/** A spell or ability resolving (608.2), paused while someone answers a choice. */
export type Resolution = {
  object: ObjectId; // the stack object resolving
  controller: Seat;
  self: ObjectId; // what "self" means: the spell, or the ability's source
  todo: Task[];
  vars: Record<string, Val>;
  castWith: string[];
  x: number;
  divide: Record<string, number[]>;
  /** Objects that moved during this resolution: old id -> new id (for `follow`). */
  moved: Record<number, number>;
  waiting: { step: ScriptStep; data: Val | null } | null;
  /** While a replacement effect's steps run (614): the event it is changing, and a prevention shield's damage left. */
  replacing?: { event: ProposedEvent | null; shield?: number; prevented?: number };
};

export type Task = { step: ScriptStep } | { bind: string; value: Val };

export type GameState = {
  engineVersion: string;
  scriptsManifest: string;
  rng: RngState;
  nextObjectId: number;
  nextCardId: number;
  nextTimestamp: number;
  nextDecisionId: number;
  seatOrder: Seat[]; // turn order
  turn: TurnState;
  priority: { seat: Seat | null; passedInRow: Seat[] };
  seats: Record<Seat, PlayerState>;
  objects: PMap<GameObject>;
  zones: {
    library: Record<Seat, ObjectId[]>; // top = last
    hand: Record<Seat, ObjectId[]>;
    graveyard: Record<Seat, ObjectId[]>; // top = last
    battlefield: ObjectId[];
    stack: ObjectId[]; // top = last
    exile: ObjectId[];
    command: ObjectId[];
    /** 702.26: phased-out permanents. Their zone is still the battlefield, but they're kept out of that list (702.26b). */
    phased?: ObjectId[];
  };
  lki: PMap<Characteristics>; // last known characteristics of objects that left the battlefield or stack
  /** 603.10a: permanents as they last existed on the battlefield, for abilities that look back in time. Kept for the turn. */
  lastKnown: PMap<GameObject>;
  /** engine 0.29.0 (608.2h, 707.10): spells as they last existed on the stack, for "copy that spell" after it left. Kept for the turn. */
  lastKnownSpells?: PMap<GameObject>;
  effects: ContinuousEffect[];
  replacements: ReplacementInstance[];
  delayedTriggers: DelayedTrigger[];
  /** 610.3 (engine 0.18.0): cards exiled "until [source] leaves the battlefield"; they return once it has left. */
  exiledUntil?: { source: ObjectId; objects: ObjectId[] }[];
  pendingTriggers: PendingTrigger[];
  turnMemory: TurnMemory;
  gameMemory: GameMemory;
  casting: CastInProgress | null;
  resolving: Resolution | null;
  pendingDecision: Decision | null;
  /** A manual card's spell or ability resolving by hand (PR 5, manual.ts): its controller makes the changes, then says done. */
  manualResolving?: { object: ObjectId; controller: Seat } | null;
  /** A replacement effect is asking something mid-action; answering replays the action (see ReplacementChoice). */
  replacementChoice?: ReplacementChoice | null;
  /** 605.3a: a mana ability waiting for the permanents its cost sacrifices; `resume` is the question it interrupted. */
  manaPaying?: { seat: Seat; object: ObjectId; ability: number; color?: ManaType; mana?: ManaType[]; resume: Decision | null; sacrifice?: ObjectId[]; triggerColor?: true } | null;
  combat: Combat | null;
  mulligan: MulliganState | null;
  loopGuard: { seen: string[] };
  table: TableRules;
  winner: Seat | null;
  over: boolean;
  /** 724 (engine 0.31.0): effects that give one player control of another during that player's next turn. */
  playerControl?: PlayerControl[];
};

/**
 * 724.1 (engine 0.31.0): "gain control of target opponent during that player's next turn". Waiting until that
 * player's next turn begins (`turn` unset), then in force for that whole turn (`turn` = its number); it ends as the
 * next turn begins. `extraTurnAfter`: "After that turn, that player takes an extra turn" (Emrakul, the Promised End).
 */
export type PlayerControl = { controller: Seat; player: Seat; timestamp: number; source: ObjectId; turn?: number; extraTurnAfter?: boolean };

// ---------- actions ----------

/** 116.2b-m. Only playLand (116.2a) works in PR 1; it has its own action kind. */
export type SpecialKind =
  | "turnFaceUp" // 116.2b
  | "endEffect" // 116.2c
  | "ignoreStatic" // 116.2d
  | "circlingVultures" // 116.2e
  | "suspend" // 116.2f
  | "companion" // 116.2g
  | "foretell" // 116.2h
  | "planarDie" // 116.2i
  | "conspiracy" // 116.2j
  | "plot" // 116.2k
  | "unlockRoom"; // 116.2m

export type Choice =
  // 107.4f, 601.2b: `life` = how many Phyrexian symbols are paid with 2 life each; without it, as few as possible
  | { pay: "auto"; life?: number } // auto-pay: tap what's needed, then pay from the pool
  | { pay: "pool"; life?: number } // pay from the pool only
  | { pay: "decline" } // "unless that player pays": don't pay
  | { cancel: true }
  | { objects: ObjectId[] } // in order, when the order matters
  | { targets: Ref[] }
  | { modes: number[] }
  | { number: number }
  | { yes: boolean; always?: boolean } // commanderToCommandZone: always = stop asking (yes only)
  | { amounts: number[] }
  | { piles: ObjectId[][] }
  | { pile: number }
  | { top: ObjectId[]; bottom: ObjectId[] } // scry, surveil: top first
  | { color: ManaType }
  | { creatureType: string } // chooseCreatureType (205.3m)
  | { cardName: string } // chooseCardName (201.3, engine 0.26.0)
  | { player: Seat }
  | { attacks: { attacker: ObjectId; target: Ref; exert?: boolean }[] } // 508.1; exert: 701.43d (engine 0.23.0)
  | { blocks: { blocker: ObjectId; attacker: ObjectId }[] } // 509.1
  | { replacement: number } // orderReplacements: the index of the effect to apply first (616.1)
  | { done: true } // manualResolve: the card's changes have been made by hand
  | { order: number[] }; // orderTriggers: pending trigger ids, the first goes on the stack first (603.3b)

export type Action =
  | { kind: "pass" }
  | { kind: "playLand"; object: ObjectId; face?: number }
  | { kind: "cast"; object: ObjectId; face?: number; via?: string }
  | { kind: "activate"; object: ObjectId; ability: number }
  | { kind: "activateMana"; object: ObjectId; ability: number; color?: ManaType; mana?: ManaType[]; sacrifice?: ObjectId[] }
  // engine 0.23.0: `via` picks how a face-down permanent is turned face up ("morph" cost, or "manifest": its mana cost)
  | { kind: "special"; special: SpecialKind; object?: ObjectId; via?: string; door?: number }
  | { kind: "answer"; decision: DecisionId; choice: Choice }
  | { kind: "concede" }
  | { kind: "setPreference"; commanderAlways: boolean } // any time, any seat; doesn't use priority
  /**
   * A change made by hand (manual.ts), at solo, private and Loose tables. `suppressTriggers` is the
   * "Don't apply card effects" box: no triggers and no replacement effects; state-based actions still run.
   */
  | { kind: "manual"; edit: ManualEdit; suppressTriggers?: boolean }
  /** Back to the game as it was after `toAction` actions (session.ts keeps the history; step() refuses it). */
  | { kind: "rewind"; toAction: number; agreed?: boolean };

/** The free-form tools for manual cards (engine-design.md section 8). Object ids must be ones the seat can see. */
export type ManualEdit =
  | { op: "move"; object: ObjectId; to: Exclude<ZoneName, "stack">; bottom?: boolean; tapped?: boolean; faceDown?: boolean; controller?: Seat }
  | { op: "draw"; count?: number }
  | { op: "mill"; count?: number; seat?: Seat }
  | { op: "shuffle"; seat?: Seat }
  | { op: "search"; seat?: Seat } // look through a library (then move what you find, then shuffle)
  | { op: "reveal"; object: ObjectId } // show a card in your hand (or one you know in your library) to everyone
  | { op: "tap"; object: ObjectId; tapped: boolean }
  | { op: "counters"; on: Ref; counter: string; amount: number } // amount < 0 removes
  | { op: "life"; seat: Seat; amount: number } // amount < 0 is life lost
  | { op: "mana"; mana: ManaType; amount: number } // to (or from) your own mana pool
  | { op: "token"; name: string; typeLine: string; power?: string; toughness?: string; colors?: Color[]; count?: number; tapped?: boolean }
  | { op: "attach"; object: ObjectId; to: ObjectId | null }
  | { op: "control"; object: ObjectId; to: Seat }
  | { op: "pt"; object: ObjectId; power: number; toughness: number; mode: "set" | "add"; endOfTurn?: boolean }
  | { op: "faceUp"; object: ObjectId }
  | { op: "transform"; object: ObjectId }
  | { op: "ability"; object: ObjectId; text?: string } // put an ability of a manual card on the stack
  | { op: "remove"; object: ObjectId }; // an ability or a token, gone from the game (countering an ability by hand)

// ---------- decisions ----------

export type DecisionKind =
  | "priority"
  | "mulligan"
  | "bottomCards"
  | "chooseFace"
  | "chooseModes"
  | "chooseX"
  | "chooseTargets"
  | "divide"
  | "payCost"
  | "orderTriggers"
  | "orderReplacements"
  | "chooseObjects"
  | "chooseOpponent"
  | "yesNo"
  | "payOrNot"
  | "splitPiles"
  | "choosePile"
  | "declareAttackers"
  | "declareBlockers"
  | "orderBlockers"
  | "assignCombatDamage"
  | "commanderToCommandZone"
  | "legendRule"
  | "arrange"
  | "chooseColor"
  | "chooseCreatureType"
  | "chooseCardName"
  | "chooseNumber"
  | "manualResolve";

export type Decision = {
  id: DecisionId;
  seat: Seat;
  kind: DecisionKind;
  prompt: string;
  source?: ObjectId;
  /** For priority: every legal starting action. For others: the choices that can be sent as an answer. */
  options: Action[];
  min?: number;
  max?: number;
  default?: Choice;
  hiddenFromOthers: boolean;
  /** chooseObjects / arrange / yesNo: what the choice is for. */
  purpose?: "openingHand" | "openingHandExile" | "discard" | "sacrifice" | "search" | "choose" | "scry" | "surveil" | "kicker" | "multikicker" | "offspring" | "bargain" | "buyback" | "optionalCost" | "gift" | "may" | "crew" | "cost" | "unless" | "cast" | "option" | "splice" | "counters" | "secret" | "protector" | "vote" | "squad";
  candidates?: ObjectId[];
  /** chooseTargets: every legal target (objects and players). */
  refs?: Ref[];
  /** chooseObjects: the order of the answer matters (first = top of library). */
  ordered?: boolean;
  /** chooseTargets with division (601.2d): the total to divide. */
  total?: number;
  /** crew: total power needed. */
  power?: number;
  /** declareBlockers: which attackers each creature may block (flying, protection checked). */
  blockOptions?: { blocker: ObjectId; attackers: ObjectId[] }[];
  /** declareBlockers: attackers that can only be blocked by two or more creatures (menace). */
  needsTwo?: ObjectId[];
  /** assignCombatDamage: the least each recipient must get before the next may get any (trample, 702.19b). */
  lethal?: number[];
  /** assignCombatDamage: the attacker has trample (excess may go to the last recipient, the player or planeswalker). */
  trample?: boolean;
  /**
   * assignCombatDamage (engine 0.32.0): the attacker may assign its combat damage as though it weren't blocked
   * (Zilortha): all of it to the last recipient, the player, planeswalker or battle it attacks, is also legal.
   */
  asThoughUnblocked?: true;
  /** orderTriggers: the triggered abilities to put in order (603.3b). */
  triggers?: { id: number; source: ObjectId; name: string }[];
  /** chooseModes with purpose "counters" (engine 0.30.0): each mode is one kind of counter on one permanent; a mode may be chosen up to `max` times. */
  counterChoices?: { object: ObjectId; kind: string; max: number }[];
  /** orderReplacements: the effects that could apply; answer with the index of the one to apply (616.1). */
  replacements?: { name: string; source: ObjectId | null }[];
  /**
   * 724.5 (engine 0.31.0): the player who makes this decision for `seat`, who is controlled by them (a player's
   * controlled turn, Opposition Agent during a search). `seat` is still the player the decision is for.
   */
  by?: Seat;
  /** engine 0.31.0: a search (purpose "search"): whose library is being searched. */
  library?: Seat;
  /** engine 0.31.0: a secret choice (purpose "secret"): earlier answers stay hidden until everyone has chosen. */
  secret?: true;
};

// ---------- events ----------

export type GameEvent =
  | { type: "gameStart"; seats: Seat[] }
  | { type: "shuffle"; seat: Seat }
  | { type: "turnBegin"; turn: number; seat: Seat }
  | { type: "stepBegin"; step: Step }
  | { type: "zoneChange"; card: CardInstanceId; oldId: ObjectId; newId: ObjectId; from: ZoneName; to: ZoneName; owner: Seat }
  | { type: "draw"; seat: Seat; card: CardInstanceId; object: ObjectId; nth?: number; firstInDrawStep?: true }
  | { type: "sacrificed"; seat: Seat; oldId: ObjectId; newId: ObjectId } // 701.21a, after its zoneChange
  | { type: "tap"; object: ObjectId }
  | { type: "untap"; object: ObjectId }
  | { type: "manaAdded"; seat: Seat; mana: ManaType; amount: number }
  | { type: "tappedForMana"; seat: Seat; object: ObjectId; mana: ManaType[] } // 106.12a (engine 0.20.0), after its manaAdded
  | { type: "manaSpent"; seat: Seat; mana: Partial<ManaPool> }
  | { type: "manaEmptied"; seat: Seat }
  | { type: "landPlayed"; seat: Seat; object: ObjectId }
  | { type: "cast"; seat: Seat; object: ObjectId; face: number; nth?: number; from?: ZoneName }
  | { type: "castRolledBack"; seat: Seat; reason: string }
  | { type: "resolve"; object: ObjectId }
  | { type: "priority"; seat: Seat }
  | { type: "discard"; seat: Seat; object: ObjectId }
  | { type: "damageRemoved" }
  | { type: "lose"; seat: Seat; reason: string }
  | { type: "gameOver"; winner: Seat | null }
  | { type: "gameDrawn"; reason: string } // 104.4b: a loop of mandatory actions
  | { type: "stepSkipped"; step: Step; seat: Seat } // 614.10
  | { type: "effectCreated"; effect: number; source: ObjectId } // 611.2: a continuous effect began
  | { type: "effectEnded"; effect: number } // its duration ran out, or its controller left (800.4a)
  | { type: "controlChanged"; object: ObjectId; from: Seat; to: Seat }
  | { type: "activate"; seat: Seat; object: ObjectId; source: ObjectId }
  | { type: "fizzle"; object: ObjectId } // 608.2b: every target illegal
  | { type: "countered"; object: ObjectId; by?: Seat } // engine 0.24.0: by = the controller of the spell or ability that countered it
  | { type: "cantBeCountered"; object: ObjectId }
  | { type: "reveal"; seat: Seat; objects: ObjectId[] }
  | { type: "look"; seat: Seat; objects: ObjectId[] } // seen only by `seat` (views, PR 5)
  | { type: "searched"; seat: Seat; library: Seat; found: number }
  | { type: "damage"; source: ObjectId; to: Ref; amount: number; combat?: boolean }
  | { type: "attack"; object: ObjectId; target: Ref }
  /** 702.62a (engine 0.18.0): a card was exiled with suspend (the special action, 116.2f). */
  | { type: "suspended"; seat: Seat; object: ObjectId; name: string }
  /** 702.143a (engine 0.23.0): a card was foretold (exiled face down by the special action, 116.2h). */
  | { type: "foretold"; seat: Seat; object: ObjectId }
  /** 708.8, 116.2b (engine 0.23.0): a face-down permanent was turned face up. */
  | { type: "turnedFaceUp"; seat: Seat; object: ObjectId }
  /** 701.43a (engine 0.23.0): a permanent was exerted (it won't untap during its controller's next untap step). */
  | { type: "exerted"; seat: Seat; object: ObjectId }
  /** 701.54a (engine 0.23.0): the Ring tempted a player; `bearer` is the creature they chose (null: they control none). */
  | { type: "ringTempts"; seat: Seat; bearer: ObjectId | null }
  /** 700.13 (engine 0.25.0): a player committed a crime by casting, activating or putting `object` on the stack. */
  | { type: "crime"; seat: Seat; object: ObjectId }
  /** 726.3 (engine 0.25.0): a player became the monarch. */
  | { type: "becameMonarch"; seat: Seat }
  /** 727.3 (engine 0.36.0): a player took the initiative. */
  | { type: "tookInitiative"; seat: Seat }
  /** 309.4c, 701.49 (engine 0.36.0): a player moved their venture marker into a room of a dungeon. */
  | { type: "roomEntered"; seat: Seat; object: ObjectId; room: number }
  /** 309.7 (engine 0.36.0): a player completed a dungeon. */
  | { type: "dungeonCompleted"; seat: Seat; name: string }
  | { type: "exploited"; seat: Seat; source: ObjectId; object: ObjectId } // 702.110b (engine 0.33.0)
  /** 508.3d (engine 0.18.0): a player attacked: once with defender null for the whole declaration, then once per player attacked directly. */
  | { type: "attacksDeclared"; seat: Seat; defender: Seat | null; objects: ObjectId[] }
  | { type: "block"; object: ObjectId; attacker: ObjectId }
  | { type: "blockStatus"; object: ObjectId; blocked: boolean; defender: Seat | null } // 509.1h (engine 0.24.0): each attacker once blockers are declared
  | { type: "commanderDamage"; seat: Seat; card: CardInstanceId; total: number }
  | { type: "mulligan"; seat: Seat; count: number }
  | { type: "keep"; seat: Seat; cards: number }
  | { type: "companion"; seat: Seat; object: ObjectId }
  | { type: "lifeGain"; seat: Seat; amount: number }
  | { type: "lifeLoss"; seat: Seat; amount: number }
  | { type: "counters"; object: ObjectId | null; seat?: Seat; kind: string; amount: number; total?: number; by?: Seat } // amount < 0: removed; total = how many now (715.2b)
  | { type: "tokenCreated"; object: ObjectId; name: string }
  | { type: "copied"; original: ObjectId; object: ObjectId; controller: Seat } // 707.10
  | { type: "emblemCreated"; object: ObjectId; seat: Seat } // 114
  | { type: "attached"; object: ObjectId; to: ObjectId | null }
  | { type: "protector"; object: ObjectId; seat: Seat } // 310.9a (engine 0.32.0): a battle's protector chosen
  | { type: "paired"; objects: ObjectId[] } // 702.95 (engine 0.30.0): soulbond
  | { type: "transformed"; object: ObjectId; face: number }
  | { type: "phasedOut"; objects: ObjectId[] } // 702.26b (directly and indirectly)
  | { type: "phasedIn"; objects: ObjectId[] } // 702.26c
  | { type: "levelUp"; object: ObjectId; level: number } // 717.2a
  | { type: "harnessed"; object: ObjectId } // 701.64a (engine 0.28.0)
  | { type: "designated"; object: ObjectId; mark: string; seat: Seat }
  | { type: "voted"; seat: Seat; votes: number[] } // 701.38 (engine 0.35.0) // engine 0.35.0: becomes monstrous, suspected, saddled
  | { type: "solved"; object: ObjectId } // 720.3a (engine 0.28.0)
  | { type: "speed"; seat: Seat; speed: number } // 702.179 (engine 0.28.0): a player's speed became this
  | { type: "extraTurn"; seat: Seat }
  | { type: "cityBlessing"; seat: Seat } // 702.131b
  | { type: "cycled"; seat: Seat; object: ObjectId; x: number } // 702.29c: the card as it is after being discarded to a cycling cost
  | { type: "dieRolled"; seat: Seat; sides: number; result: number } // 706.2
  // engine 0.34.0: a keyword action done by a player (scry 701.22, surveil 701.25, mill 701.17, proliferate 701.34,
  // flipping a coin 705), for "whenever you scry", "whenever one or more cards are milled" and their like
  | { type: "keywordAction"; action: "scry" | "surveil" | "mill" | "proliferate" | "flipCoin" | "manifestDread"; seat: Seat; amount: number; objects?: ObjectId[]; won?: boolean }
  | { type: "phaseAdded"; after: Step; steps: Step[] } // 500.8
  | { type: "ceased"; object: ObjectId } // a token off the battlefield (704.5d) or an ability leaving the stack
  | { type: "trigger"; object: ObjectId; source: ObjectId; seat: Seat } // a triggered ability put on the stack (603.3)
  | { type: "triggerRemoved"; source: ObjectId; reason: string } // 603.3c-d, 603.4: removed without resolving
  | { type: "targeted"; object: ObjectId; target: ObjectId; seat: Seat } // a spell or ability chose a target (for ward, 702.21a)
  | { type: "targetedPlayer"; object: ObjectId; player: Seat; seat: Seat } // engine 0.34.0: a spell or ability chose a player as a target
  | { type: "delayedCreated"; seat: Seat; source: ObjectId } // 603.7
  | { type: "plotted"; seat: Seat; object: ObjectId } // 702.170 (engine 0.29.0)
  | { type: "preferenceSet"; seat: Seat; commanderAlways: boolean }
  | { type: "replaced"; event: ProposedEvent["kind"]; by: string; source: ObjectId | null } // 614: a replacement effect applied
  | { type: "prevented"; source: ObjectId; to: Ref; amount: number } // 615: damage prevented (615.13 triggers)
  | { type: "regenerated"; object: ObjectId } // 701.19
  | { type: "replacementCreated"; seat: Seat; source: ObjectId } // 614.3: a shield from a resolving spell or ability
  | { type: "notYet"; block: string; runs: string; object: ObjectId } // a step this engine version doesn't run yet
  | { type: "manual"; seat: Seat; op: ManualEdit["op"]; object?: ObjectId; effects: boolean } // a change made by hand (logged for everyone)
  | { type: "manualResolve"; object: ObjectId; seat: Seat } // a manual card resolving by hand
  | { type: "playerControlled"; seat: Seat; by: Seat } // 724.1 (engine 0.31.0): a player's controlled turn began
  | { type: "playerControlEnded"; seat: Seat; by: Seat } // 724.1: it ended as the next turn began
  | { type: "numbersRevealed"; numbers: { seat: Seat; number: number }[] } // engine 0.31.0: secret choices revealed at once
  | { type: "unlocked"; object: ObjectId; door: number; seat: Seat } // 709.5c-h (engine 0.31.0): a Room door unlocked
  | { type: "prepared"; object: ObjectId; copy: ObjectId | null; prepared: boolean } // 723.3 (engine 0.31.0): became prepared or unprepared
  | { type: "turnSkipped"; seat: Seat }; // 614.10 (engine 0.26.0): an extra turn that player would have begun is skipped

export type StepResult = {
  state: GameState;
  events: GameEvent[];
  decision: Decision | null;
  /** Set when the action was refused; `state` is then the same object that came in. */
  error?: string;
};
