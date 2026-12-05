// 709.5 (engine 0.31.0): Rooms. A Room is a split card whose halves are doors. Casting a half puts the Room onto the
// battlefield with that door unlocked (709.5d, state.ts); a Room put onto the battlefield any other way has every door
// locked. A Room permanent has only its unlocked halves' characteristics (cards.ts). Unlocking a locked door is a
// special action (116.2m): in a main phase of its controller's turn, with priority and an empty stack, they pay
// that half's mana cost (709.5e).
// Unlocking, either way, is the `unlocked` event that "When you unlock this door" abilities trigger on (709.5h).

import { isRoom } from "./cards";
import { chars } from "./chars";
import { canPay, payMana } from "./face-down";
import { maybeObj, setObj } from "./state";
import type { GameEvent, GameState, ObjectId, Seat } from "./types";

const sorceryTime = (s: GameState, seat: Seat) => s.turn.activeSeat === seat && (s.turn.step === "main1" || s.turn.step === "main2") && s.zones.stack.length === 0;

/** Why `seat` can't unlock this door now, or null when it can. */
export function unlockRefusal(s: GameState, seat: Seat, id: ObjectId | undefined, door: number | undefined): string | null {
  if (id === undefined) return "name the Room to unlock";
  const o = maybeObj(s, id);
  if (!o || o.zone !== "battlefield" || !isRoom(o.def) || o.status.faceDown) return "only a Room permanent has doors to unlock (709.5)";
  if (chars(s, id).controller !== seat) return "only a Room's controller unlocks its doors (709.5e)";
  if (door === undefined || !Number.isInteger(door) || !o.def.faces[door]) return "name the door to unlock (door: 0 or 1)";
  if (o.unlocked?.includes(door)) return "that door is already unlocked";
  if (!sorceryTime(s, seat)) return "a door is unlocked only in your main phase with an empty stack (709.5e)";
  const cost = o.def.faces[door].manaCost ?? "";
  if (!canPay(s, seat, cost)) return `you can't pay ${cost}`;
  return null;
}

/** Pays the door's mana cost and unlocks it. */
export function unlockDoor(s0: GameState, ev: GameEvent[], seat: Seat, id: ObjectId, door: number): GameState {
  const o = maybeObj(s0, id)!;
  const paid = payMana(s0, ev, seat, o.def.faces[door].manaCost ?? "");
  if (!paid) return s0;
  const now = maybeObj(paid, id)!;
  ev.push({ type: "unlocked", object: id, door, seat });
  return setObj(paid, { ...now, unlocked: [...(now.unlocked ?? []), door].sort((a, b) => a - b) });
}

/** The unlock special actions `seat` could take now. */
export function unlockActions(s: GameState, seat: Seat): { object: ObjectId; door: number }[] {
  if (!sorceryTime(s, seat)) return [];
  const out: { object: ObjectId; door: number }[] = [];
  for (const id of s.zones.battlefield) {
    const o = maybeObj(s, id);
    if (!o || !isRoom(o.def) || chars(s, id).controller !== seat) continue;
    for (let door = 0; door < o.def.faces.length; door++) if (!unlockRefusal(s, seat, id, door)) out.push({ object: id, door });
  }
  return out;
}
