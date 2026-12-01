// Dungeons (309), venture into the dungeon (701.49) and the initiative (727), engine 0.36.0.
//
// 309.2: dungeon cards begin outside the game; venturing brings one into the command zone, owned by the player who
// ventures, with their venture marker on its topmost room (309.4a). Each room has a room ability, "When you move your
// venture marker into this room, [effect]" (309.4c), controlled by the dungeon's owner. The engine keeps the venture
// marker as `GameObject.ventureRoom` (an index into the dungeon's rooms) and the room abilities as triggered abilities
// on the dungeon's script, triggered by a `roomEntered` event (pattern `entersRoom`, the dungeon itself only).
// 309.6, 704.5t: a dungeon whose marker is on its bottommost room leaves the game once no room ability of it is
// waiting or on the stack; its owner then has completed it (309.7, gameMemory.dungeonsCompleted).
// 727: the initiative is a designation kept like the monarch (monarch.ts): one command-zone object that the player
// with the initiative owns and controls, carrying the three inherent triggered abilities of 727.2.

import { LANGUAGE_VERSION, type Ability, type Json } from "./lang/script-types";
import { pmapDelete, pmapSet } from "./pmap";
import { freshStatus, living, maybeObj, setObj } from "./state";
import type { CardDef, GameEvent, GameObject, GameState, ObjectId, Seat } from "./types";

export const DUNGEON_PREFIX = "dungeon:";
export const INITIATIVE_ID = "designation:The Initiative";

type Room = { name: string; next: number[]; effect: Json[]; targets?: Json[] };
type Dungeon = { name: string; rooms: Room[] };

const creature = [{ id: "t", select: { type: "creature" } }];

/** The four dungeons (AFR, CLB). Rooms in order; `next` names the rooms an arrow leads to. */
export const DUNGEONS: Dungeon[] = [
  {
    name: "Lost Mine of Phandelver",
    rooms: [
      { name: "Cave Entrance", next: [1, 2], effect: [{ scry: 1 }] },
      { name: "Goblin Lair", next: [3, 4], effect: [{ createToken: { token: { id: "goblin", name: "Goblin", types: ["creature"], subtypes: ["Goblin"], colors: ["R"], pt: [1, 1] } } }] },
      { name: "Mine Tunnels", next: [4, 5], effect: [{ createToken: "Treasure" }] },
      { name: "Storeroom", next: [6], targets: creature, effect: [{ addCounters: { kind: "+1/+1", amount: 1, on: "$t" } }] },
      { name: "Dark Pool", next: [6], effect: [{ loseLife: { amount: 1, players: "opponents" } }, { gainLife: 1 }] },
      { name: "Fungi Cavern", next: [6], targets: creature, effect: [{ continuous: { layer: "7c", affects: "$t", do: { modifyPT: [-4, 0] }, duration: "untilYourNextTurn" } }] },
      { name: "Temple of Dumathoin", next: [], effect: [{ draw: 1 }] },
    ],
  },
  {
    name: "Dungeon of the Mad Mage",
    rooms: [
      { name: "Yawning Portal", next: [1], effect: [{ gainLife: 1 }] },
      { name: "Dungeon Level", next: [2, 3], effect: [{ scry: 1 }] },
      { name: "Goblin Bazaar", next: [4], effect: [{ createToken: "Treasure" }] },
      { name: "Twisted Caverns", next: [4], targets: creature, effect: [{ ruleEffect: { cantAttack: "$t", duration: "untilYourNextTurn" } }] },
      { name: "Lost Level", next: [5, 6], effect: [{ scry: 2 }] },
      { name: "Runestone Caverns", next: [7], effect: [{ look: { top: 2, as: "seen" } }, { exile: { objects: "$seen", as: "ex" } }, { grantPermission: { objects: "$ex", duration: "forever" } }] },
      { name: "Muiral's Graveyard", next: [7], effect: [{ createToken: { token: { id: "skeleton", name: "Skeleton", types: ["creature"], subtypes: ["Skeleton"], colors: ["B"], pt: [1, 1] }, count: 2 } }] },
      { name: "Deep Mines", next: [8], effect: [{ scry: 3 }] },
      {
        name: "Mad Wizard's Lair",
        next: [],
        effect: [
          { draw: { amount: 3, as: "drawn" } },
          { reveal: { objects: "$drawn" } },
          { castSpell: { objects: { select: { is: "$drawn", zone: "hand" } }, free: true, optional: true, count: 1 } },
        ],
      },
    ],
  },
  {
    name: "Tomb of Annihilation",
    rooms: [
      { name: "Trapped Entry", next: [1, 2], effect: [{ loseLife: { amount: 1, players: "each" } }] },
      { name: "Veils of Fear", next: [3], effect: [{ forEach: { player: "each", as: "p", do: [{ unless: { player: "$p", pay: [{ discard: { select: { kind: "card" } } }], then: [{ loseLife: { amount: 2, player: "$p" } }] } }] } }] },
      {
        name: "Oubliette",
        next: [4],
        effect: [
          { discard: 1 },
          { sacrifice: { select: { type: "artifact" }, player: "you" } },
          { sacrifice: { select: { type: "creature" }, player: "you" } },
          { sacrifice: { select: { type: "land" }, player: "you" } },
        ],
      },
      {
        name: "Sandfall Cell",
        next: [4],
        effect: [{ forEach: { player: "each", as: "p", do: [{ unless: { player: "$p", payOptions: [[{ sacrifice: { select: { type: "artifact" } } }], [{ sacrifice: { select: { type: "creature" } } }], [{ sacrifice: { select: { type: "land" } } }]], then: [{ loseLife: { amount: 2, player: "$p" } }] } }] } }],
      },
      { name: "Cradle of the Death God", next: [], effect: [{ createToken: { token: { id: "god", name: "The Atropal", types: ["creature"], subtypes: ["God", "Horror"], colors: ["B"], pt: [4, 4], abilities: [{ keyword: "deathtouch" }] } } }] },
    ],
  },
  {
    name: "Undercity",
    rooms: [
      { name: "Secret Entrance", next: [1, 2], effect: [{ search: { select: { type: "land", supertype: "basic" }, max: 1, reveal: true, as: "found" } }, { move: { objects: "$found", to: "hand" } }, { shuffle: "you" }] },
      { name: "Forge", next: [3, 4], targets: creature, effect: [{ addCounters: { kind: "+1/+1", amount: 2, on: "$t" } }] },
      { name: "Lost Well", next: [4, 5], effect: [{ scry: 2 }] },
      { name: "Trap!", next: [6], targets: [{ id: "p", select: { kind: "player" } }], effect: [{ loseLife: { amount: 5, player: "$p" } }] },
      { name: "Arena", next: [6, 7], targets: creature, effect: [{ goad: "$t" }] },
      { name: "Stash", next: [7], effect: [{ createToken: "Treasure" }] },
      { name: "Archives", next: [8], effect: [{ draw: 1 }] },
      { name: "Catacombs", next: [8], effect: [{ createToken: { token: { id: "skeleton", name: "Skeleton", types: ["creature"], subtypes: ["Skeleton"], colors: ["B"], pt: [4, 1], abilities: [{ keyword: "menace" }] } } }] },
      {
        name: "Throne of the Dead Three",
        next: [],
        effect: [
          { look: { top: 10, as: "seen" } },
          { reveal: { objects: "$seen" } },
          { choose: { select: { is: "$seen", type: "creature", zone: "library" }, count: { min: 0, max: 1 }, prompt: "Put a creature card from among them onto the battlefield", as: "pick" } },
          { move: { objects: "$pick", to: "battlefield", counters: { "+1/+1": 3 }, as: "put" } },
          { continuous: { layer: "6", affects: "$put", do: { gainAbility: [{ keyword: "hexproof" }] }, duration: "untilYourNextTurn" } },
          { shuffle: "you" },
        ],
      },
    ],
  },
];

export const UNDERCITY = "Undercity";

function dungeonDef(d: Dungeon): CardDef {
  const id = DUNGEON_PREFIX + d.name;
  const abilities = d.rooms.map((r, i) => ({ kind: "triggered", when: { event: "entersRoom", room: i }, ...(r.targets ? { targets: r.targets } : {}), effect: r.effect })) as unknown as Ability[];
  return {
    oracleId: id,
    layout: "emblem",
    faces: [{ name: d.name, manaCost: null, typeLine: "Dungeon", supertypes: [], types: ["Dungeon"], subtypes: [], oracleText: d.rooms.map((r) => r.name).join(" / "), power: null, toughness: null, loyalty: null, defense: null, colors: [] }],
    script: { schema: LANGUAGE_VERSION, oracleId: id, name: d.name, faces: [{ abilities }] },
  };
}

const DUNGEON_DEFS: Record<string, CardDef> = Object.fromEntries(DUNGEONS.map((d) => [d.name, dungeonDef(d)]));

export const isDungeon = (o: GameObject | undefined): boolean => !!o && o.def.oracleId.startsWith(DUNGEON_PREFIX);

/** 309.3: the dungeon a player owns in the command zone, if any. */
export function dungeonOf(s: GameState, seat: Seat): GameObject | undefined {
  for (const id of s.zones.command) {
    const o = maybeObj(s, id);
    if (isDungeon(o) && o!.owner === seat) return o;
  }
  return undefined;
}

const roomsOf = (o: GameObject): Room[] => DUNGEONS.find((d) => DUNGEON_PREFIX + d.name === o.def.oracleId)?.rooms ?? [];

/** The dungeon names a player may choose from when venturing (701.49a, d): Undercity only when told to, never otherwise. */
export function dungeonChoices(into: string | undefined): string[] {
  return into === UNDERCITY ? [UNDERCITY] : DUNGEONS.map((d) => d.name).filter((n) => n !== UNDERCITY);
}

/** The rooms an arrow leads to from the marker's room (701.49b); empty on the bottommost room. */
export function nextRooms(o: GameObject): number[] {
  return roomsOf(o)[o.ventureRoom ?? 0]?.next ?? [];
}

export function roomName(o: GameObject, room: number): string {
  return roomsOf(o)[room]?.name ?? `room ${room + 1}`;
}

/** 309.2a, 309.4a: a dungeon card comes into the command zone with the venture marker on its topmost room. */
export function enterDungeon(s0: GameState, ev: GameEvent[], seat: Seat, name: string): GameState {
  const def = DUNGEON_DEFS[name];
  if (!def) return s0;
  const id: ObjectId = s0.nextObjectId;
  const o: GameObject = { id, cardId: s0.nextCardId, def, owner: seat, controller: seat, zone: "command", status: freshStatus(), counters: {}, damage: 0, deathtouchHit: false, summoningSick: false, attachedTo: null, timestamp: s0.nextTimestamp, isToken: false, ventureRoom: 0 };
  ev.push({ type: "roomEntered", seat, object: id, room: 0 });
  return { ...s0, nextObjectId: id + 1, nextCardId: s0.nextCardId + 1, nextTimestamp: s0.nextTimestamp + 1, objects: pmapSet(s0.objects, id, o), zones: { ...s0.zones, command: [...s0.zones.command, id] } };
}

/** 701.49b: moves the marker to that room. */
export function moveMarker(s: GameState, ev: GameEvent[], o: GameObject, room: number): GameState {
  ev.push({ type: "roomEntered", seat: o.owner, object: o.id, room });
  return setObj(s, { ...o, ventureRoom: room });
}

/** 309.7: the dungeon leaves the game and its owner has completed it. */
export function completeDungeon(s: GameState, ev: GameEvent[], o: GameObject): GameState {
  const done = s.gameMemory.dungeonsCompleted ?? {};
  ev.push({ type: "dungeonCompleted", seat: o.owner, name: o.def.faces[0].name });
  return {
    ...s,
    objects: pmapDelete(s.objects, o.id),
    zones: { ...s.zones, command: s.zones.command.filter((x) => x !== o.id) },
    gameMemory: { ...s.gameMemory, dungeonsCompleted: { ...done, [o.owner]: [...(done[o.owner] ?? []), o.def.faces[0].name] } },
  };
}

/** 704.5t: dungeons whose marker is on the bottommost room, with no room ability of theirs waiting or on the stack. */
export function finishedDungeons(s: GameState, waiting: (id: ObjectId) => boolean): GameObject[] {
  const out: GameObject[] = [];
  for (const id of s.zones.command) {
    const o = maybeObj(s, id);
    if (isDungeon(o) && nextRooms(o!).length === 0 && !waiting(id)) out.push(o!);
  }
  return out;
}

// ---------------------------------------------------------------- the initiative (727)

const INITIATIVE_ABILITIES: Ability[] = [
  // 727.2: "At the beginning of the upkeep of the player who has the initiative, that player ventures into Undercity."
  { kind: "triggered", when: { event: "beginStep", step: "upkeep", player: "you" }, effect: [{ venture: { into: UNDERCITY } }] },
  // 727.2: "Whenever one or more creatures a player controls deal combat damage to the player who has the initiative,
  // the controller of those creatures takes the initiative."
  {
    kind: "triggered",
    when: { event: "damage", combat: true, source: { type: "creature" }, to: { kind: "player", player: "you" }, as: { source: "hit", count: "n" } },
    effect: [{ takeInitiative: { player: { controllerOf: "$hit" } } }],
  },
  // 727.2: "Whenever a player takes the initiative, that player ventures into Undercity."
  { kind: "triggered", when: { event: "takesInitiative", player: "you" }, effect: [{ venture: { into: UNDERCITY } }] },
] as unknown as Ability[];

const INITIATIVE_DEF: CardDef = {
  oracleId: INITIATIVE_ID,
  layout: "emblem",
  faces: [{ name: "The Initiative", manaCost: null, typeLine: "Designation", supertypes: [], types: [], subtypes: [], oracleText: "", power: null, toughness: null, loyalty: null, defense: null, colors: [] }],
  script: { schema: LANGUAGE_VERSION, oracleId: INITIATIVE_ID, name: "The Initiative", faces: [{ abilities: INITIATIVE_ABILITIES }] },
};

function initiativeObject(s: GameState): GameObject | undefined {
  for (const id of s.zones.command) {
    const o = maybeObj(s, id);
    if (o?.def.oracleId === INITIATIVE_ID) return o;
  }
  return undefined;
}

/** 727.1: the player with the initiative, or null. */
export const initiativeOf = (s: GameState): Seat | null => initiativeObject(s)?.controller ?? null;

/** 727.3, 727.5: `seat` takes the initiative (taking it again still triggers the venture). */
export function takeInitiative(s0: GameState, ev: GameEvent[], seat: Seat): GameState {
  if (s0.seats[seat]?.lost) return s0;
  const cur = initiativeObject(s0);
  ev.push({ type: "tookInitiative", seat });
  if (cur) return cur.controller === seat ? s0 : setObj(s0, { ...cur, owner: seat, controller: seat });
  const id: ObjectId = s0.nextObjectId;
  const o: GameObject = { id, cardId: s0.nextCardId, def: INITIATIVE_DEF, owner: seat, controller: seat, zone: "command", status: freshStatus(), counters: {}, damage: 0, deathtouchHit: false, summoningSick: false, attachedTo: null, timestamp: s0.nextTimestamp, isToken: false };
  return { ...s0, nextObjectId: id + 1, nextCardId: s0.nextCardId + 1, nextTimestamp: s0.nextTimestamp + 1, objects: pmapSet(s0.objects, id, o), zones: { ...s0.zones, command: [...s0.zones.command, id] } };
}

/** 727.4: as the player with the initiative leaves the game, the active player (or the next one) takes it. */
export function passInitiativeFrom(s: GameState, ev: GameEvent[], leaving: Seat): GameState {
  const cur = initiativeObject(s);
  if (!cur || cur.controller !== leaving) return s;
  const order = s.seatOrder;
  const start = order.indexOf(s.turn.activeSeat);
  const next = order.map((_, i) => order[(start + i) % order.length]).find((p) => p !== leaving && !s.seats[p].lost && living(s).includes(p));
  if (next === undefined) return { ...s, zones: { ...s.zones, command: s.zones.command.filter((id) => id !== cur.id) } };
  ev.push({ type: "tookInitiative", seat: next });
  return setObj(s, { ...cur, owner: next, controller: next });
}
