// Gate proofs for PR 4c (the layer system, rule 613): the worked examples printed in rule 613, worked out
// with effects made the way resolving spells make them, plus timestamp order, dependency, lock-in (613.6),
// the per-state cache and loop detection (104.4b). The classic puzzles with real cards (Humility and
// Opalescence, Blood Moon and Urborg, Omo's everything counter, Mycosynth Lattice and March of the Machines...)
// live with those cards in engine-cards/ and run in engine-cards.test.ts.

import { describe, expect, it } from "vitest";
import { face } from "./cards";
import { chars, controllerOf, hasKeyword } from "./chars";
import { addEffect, type NewEffect } from "./effects";
import { layerStats } from "./layers";
import { pmapSet } from "./pmap";
import { setObj } from "./state";
import { byId, onField, pass, table } from "./test-helpers";
import { BEARS, creature, HILL_GIANT } from "./test-cards";
import type { CardDef, EffectPart, GameState, ObjectId } from "./types";

/** A card with a printed face and a script. */
function scripted(name: string, typeLine: string, manaCost: string | null, abilities: unknown[], pt?: string): CardDef {
  const [power, toughness] = pt?.split("/") ?? [null, null];
  return {
    oracleId: `test-${name.toLowerCase().replace(/[^a-z]+/g, "-")}`,
    layout: "normal",
    faces: [face({ name, typeLine, manaCost, power, toughness })],
    script: { schema: "dg-card/1", oracleId: `test-${name}`, name, faces: [{ abilities }] } as unknown as CardDef["script"],
  };
}
const staticCard = (name: string, typeLine: string, effects: unknown[]) => scripted(name, typeLine, "{1}", [{ kind: "static", effects }]);

/** An effect as a resolving spell makes it (611.2c: fixed to these objects), with the next timestamp. */
function effect(s: GameState, ids: ObjectId[], parts: EffectPart[], name = "test effect"): GameState {
  const e: NewEffect = { controller: 0, source: ids[0], sourceCard: -1, name, parts, objects: ids, vars: {}, until: "endOfTurn" };
  return addEffect(s, [], e);
}
const pt = (s: GameState, id: ObjectId) => {
  const c = chars(s, id);
  return `${c.power}/${c.toughness}`;
};
const withCounter = (s: GameState, id: ObjectId, kind: string, n: number) => setObj(s, { ...byId(s, id), counters: { ...byId(s, id).counters, [kind]: n } });

const ONE_THREE = creature("One Three", "{1}{U}", "1/3");
const BLACK_BEAR = creature("Black Bear", "{1}{B}", "2/2");
const GRAY_OGRE = creature("Gray Ogre", "{2}{R}", "2/2");

describe("rule 613 worked examples", () => {
  // 613.4d, first example: +0/+1, then a switch (4/1), then +5/+0 (unswitched 6/4, so 4/6).
  it("613.4d: a switch applies after every other change, even a later one", () => {
    let s = table([{ battlefield: [ONE_THREE] }, {}]);
    const id = onField(s, "One Three", 0);
    s = effect(s, [id], [{ layer: "7c", op: "modifyPT", arg: [0, 1] }]);
    s = effect(s, [id], [{ layer: "7d", op: "switchPT", arg: true }]);
    expect(pt(s, id)).toBe("4/1");
    s = effect(s, [id], [{ layer: "7c", op: "modifyPT", arg: [5, 0] }]);
    expect(pt(s, id)).toBe("4/6");
  });

  it("613.4d: if the +0/+1 ends before the switch, it becomes 3/1", () => {
    let s = table([{ battlefield: [ONE_THREE] }, {}]);
    const id = onField(s, "One Three", 0);
    s = effect(s, [id], [{ layer: "7c", op: "modifyPT", arg: [0, 1] }]);
    const plusOne = s.effects[s.effects.length - 1].id;
    s = effect(s, [id], [{ layer: "7d", op: "switchPT", arg: true }]);
    s = { ...s, effects: s.effects.filter((e) => e.id !== plusOne) };
    expect(pt(s, id)).toBe("3/1");
  });

  it("613.4d: two switches cancel out (1/4)", () => {
    let s = table([{ battlefield: [ONE_THREE] }, {}]);
    const id = onField(s, "One Three", 0);
    s = effect(s, [id], [{ layer: "7c", op: "modifyPT", arg: [0, 1] }]);
    s = effect(s, [id], [{ layer: "7d", op: "switchPT", arg: true }]);
    s = effect(s, [id], [{ layer: "7d", op: "switchPT", arg: true }]);
    expect(pt(s, id)).toBe("1/4");
  });

  // 613.4c: Gray Ogre with a +1/+1 counter, +4/+4, an anthem for +0/+2, then "becomes 0/1": 5/8.
  it("613.4c: Gray Ogre ends up 5/8", () => {
    const anthem = staticCard("Toughness Anthem", "Enchantment", [{ continuous: { affects: { select: { type: "creature", controller: "you" } }, do: { modifyPT: [0, 2] } } }]);
    let s = table([{ battlefield: [GRAY_OGRE] }, {}]);
    const id = onField(s, "Gray Ogre", 0);
    s = withCounter(s, id, "+1/+1", 1);
    expect(pt(s, id)).toBe("3/3");
    s = effect(s, [id], [{ layer: "7c", op: "modifyPT", arg: [4, 4] }]);
    expect(pt(s, id)).toBe("7/7");
    s = putOnField(s, anthem, 0);
    expect(pt(s, id)).toBe("7/9");
    s = effect(s, [id], [{ layer: "7b", op: "setBasePT", arg: [0, 1] }]);
    expect(pt(s, id)).toBe("5/8");
  });

  // 613.4c: Honor of the Pure and a 2/2 black creature; turned white it's 3/3, then red it's 2/2 again.
  it("613.4c: a color change (layer 5) decides whether 'white creatures get +1/+1' applies", () => {
    const honor = staticCard("Honor Anthem", "Enchantment", [{ continuous: { affects: { select: { type: "creature", color: "white", controller: "you" } }, do: { modifyPT: [1, 1] } } }]);
    let s = table([{ battlefield: [honor, BLACK_BEAR] }, {}]);
    const id = onField(s, "Black Bear", 0);
    expect(pt(s, id)).toBe("2/2");
    s = effect(s, [id], [{ layer: "5", op: "setColors", arg: ["white"] }]);
    expect(pt(s, id)).toBe("3/3");
    s = effect(s, [id], [{ layer: "5", op: "setColors", arg: ["red"] }]);
    expect(pt(s, id)).toBe("2/2");
  });

  // 613.6, the noncreature artifacts example: the 7b part applies to the same objects as the layer 4 part,
  // even though they aren't noncreature artifacts any more by then.
  it("613.6: an effect that started in layer 4 keeps applying to the same set in 7b", () => {
    const march = staticCard("Animate Artifacts", "Enchantment", [{ continuous: { affects: { select: { type: "artifact", not: { type: "creature" } } }, do: { addTypes: ["creature"], setBasePT: [2, 2] } } }]);
    const trinket = scripted("Trinket", "Artifact", "{1}", []);
    const s = table([{ battlefield: [march, trinket] }, {}]);
    const id = onField(s, "Trinket", 0);
    expect(chars(s, id).types).toEqual(["Artifact", "Creature"]);
    expect(pt(s, id)).toBe("2/2");
  });

  // 613.8 (no dependency): "has flying" and "loses flying" in timestamp order; the later one wins.
  it("613.8: two independent effects apply in timestamp order (flying, then loses flying)", () => {
    let s = table([{ battlefield: [HILL_GIANT] }, {}]);
    const id = onField(s, "Hill Giant", 0);
    s = effect(s, [id], [{ layer: "6", op: "gainAbility", arg: { keyword: "flying" } }]);
    const both = effect(s, [id], [{ layer: "6", op: "removeAbility", arg: "flying" }]);
    expect(hasKeyword(s, id, "flying")).toBe(true);
    expect(hasKeyword(both, id, "flying")).toBe(false);
    // the other order
    let t = table([{ battlefield: [HILL_GIANT] }, {}]);
    const id2 = onField(t, "Hill Giant", 0);
    t = effect(t, [id2], [{ layer: "6", op: "removeAbility", arg: "flying" }]);
    t = effect(t, [id2], [{ layer: "6", op: "gainAbility", arg: { keyword: "flying" } }]);
    expect(hasKeyword(t, id2, "flying")).toBe(true);
  });

  // 613.8: "White creatures get +1/+1" and "Enchanted creature is white": it gets the +1/+1 either way.
  it("613.8: a creature made white gets 'white creatures get +1/+1' whatever the timestamps", () => {
    const honor = staticCard("White Anthem", "Enchantment", [{ continuous: { affects: { select: { type: "creature", color: "white" } }, do: { modifyPT: [1, 1] } } }]);
    let before = table([{ battlefield: [BEARS, honor] }, {}]);
    const id = onField(before, "Grizzly Bears", 0);
    before = effect(before, [id], [{ layer: "5", op: "setColors", arg: ["white"] }]);
    expect(pt(before, id)).toBe("3/3");
    let after = table([{ battlefield: [BEARS] }, {}]);
    const id2 = onField(after, "Grizzly Bears", 0);
    after = effect(after, [id2], [{ layer: "5", op: "setColors", arg: ["white"] }]);
    after = putOnField(after, honor, 0);
    expect(pt(after, id2)).toBe("3/3");
  });

  // 613.1b + 613.1f (the Act of Treason example): gain control in layer 2, haste in layer 6.
  it("613.1: a control change (layer 2) and an ability (layer 6) from one effect", () => {
    let s = table([{}, { battlefield: [HILL_GIANT] }]);
    const id = onField(s, "Hill Giant", 1);
    s = effect(s, [id], [
      { layer: "2", op: "setController", arg: 0 },
      { layer: "6", op: "gainAbility", arg: { keyword: "haste" } },
    ]);
    expect(controllerOf(s, id)).toBe(0);
    expect(hasKeyword(s, id, "haste")).toBe(true);
  });

  // 613.8a: "artifacts are lands" (earlier) depends on "creatures are artifacts" (later), because applying
  // the second changes what the first applies to. So the first waits, and the creature ends up a land too.
  it("613.8b: a dependent effect waits for the one it depends on, against timestamp order", () => {
    const artifactsAreLands = staticCard("Artifacts Are Lands", "Enchantment", [{ continuous: { affects: { select: { type: "artifact" } }, do: { addTypes: ["land"] } } }]);
    const creaturesAreArtifacts = staticCard("Creatures Are Artifacts", "Enchantment", [{ continuous: { affects: { select: { type: "creature" } }, do: { addTypes: ["artifact"] } } }]);
    const s = table([{ battlefield: [artifactsAreLands, creaturesAreArtifacts, BEARS] }, {}]);
    const id = onField(s, "Grizzly Bears", 0);
    expect(chars(s, id).types.sort()).toEqual(["Artifact", "Creature", "Land"]);
  });

  it("613.8b: a dependency loop falls back to timestamp order", () => {
    // "Artifacts are creatures" (earlier) and "creatures are artifacts" (later): each changes what the other
    // applies to, so neither waits and they run in timestamp order.
    const a = staticCard("Artifacts Are Creatures", "Enchantment", [{ continuous: { affects: { select: { type: "artifact" } }, do: { addTypes: ["creature"] } } }]);
    const b = staticCard("Creatures Are Artifacts", "Enchantment", [{ continuous: { affects: { select: { type: "creature" } }, do: { addTypes: ["artifact"] } } }]);
    const trinket = scripted("Trinket", "Artifact", "{1}", []);
    const s = table([{ battlefield: [a, b, trinket, BEARS] }, {}]);
    expect(chars(s, onField(s, "Grizzly Bears", 0)).types.sort()).toEqual(["Artifact", "Creature"]);
    // The Trinket became a creature with no power or toughness: a 0/0 (7a), so it died (704.5f).
    expect(s.zones.graveyard[0].map((id) => byId(s, id).def.faces[0].name)).toContain("Trinket");
  });
});

describe("the layer cache", () => {
  it("runs the layer system once per state, on the first read", () => {
    const anthem = staticCard("Anthem", "Enchantment", [{ continuous: { affects: { select: { type: "creature" } }, do: { modifyPT: [1, 1] } } }]);
    const s = table([{ battlefield: [anthem, ...Array<CardDef>(30).fill(BEARS)] }, {}]);
    const fresh: GameState = { ...s }; // a new state object: a new cache entry
    const before = layerStats.derives;
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) for (const id of fresh.zones.battlefield) chars(fresh, id);
    const ms = performance.now() - t0;
    expect(layerStats.derives - before).toBe(1);
    expect(pt(fresh, fresh.zones.battlefield[1])).toBe("3/3");
    expect(ms).toBeLessThan(200);
  });

  it("a state with no layer effects never runs it", () => {
    const s = table([{ battlefield: Array<CardDef>(10).fill(BEARS) }, {}]);
    const fresh: GameState = { ...s };
    const before = layerStats.derives;
    for (const id of fresh.zones.battlefield) chars(fresh, id);
    expect(layerStats.derives - before).toBe(0);
  });
});

describe("104.4b: loops of mandatory actions", () => {
  it("a creature that returns whenever it dies, under an effect that kills it, draws the game", () => {
    const shrink = staticCard("Wasting Field", "Enchantment", [{ continuous: { affects: { select: { type: "creature" } }, do: { modifyPT: [0, -1] } } }]);
    const phoenix = scripted("Endless Phoenix", "Creature — Phoenix", "{R}", [{ kind: "triggered", when: { event: "dies", object: "self" }, effect: [{ move: { object: { follow: "self", to: "graveyard" }, to: "battlefield" } }] }], "1/1");
    let s = putOnField(table([{}, { battlefield: [phoenix] }]), shrink, 0);
    for (let i = 0; i < 200 && !s.over && s.pendingDecision; i++) s = pass(s);
    expect(s.over).toBe(true);
    expect(s.winner).toBe(null);
  });
});

/** Puts a card onto the battlefield under `seat`'s control (a new object, with the next timestamp). */
function putOnField(s: GameState, def: CardDef, seat: 0 | 1): GameState {
  const id = s.nextObjectId;
  const o = { ...byId(s, s.zones.battlefield[0]), id, cardId: s.nextCardId, def, owner: seat, controller: seat, counters: {}, damage: 0, attachedTo: null, timestamp: s.nextTimestamp };
  return { ...s, nextObjectId: id + 1, nextCardId: s.nextCardId + 1, nextTimestamp: s.nextTimestamp + 1, objects: pmapSet(s.objects, id, o), zones: { ...s.zones, battlefield: [...s.zones.battlefield, id] } };
}
