// Playgroups (V3, migration 0062). No direct grants: every read and write goes through these functions.
import { sqlNull, type Db, type Json } from "./db";

export async function mine(db: Db) {
  return db.rpc("my_playgroups");
}

export async function view(db: Db, id: string) {
  return db.rpc("playgroup_view", { p_id: id });
}

export async function invite(db: Db, code: string) {
  return db.rpc("playgroup_invite", { p_code: code });
}

export async function create(db: Db, name: string) {
  return db.rpc("create_playgroup", { p_name: name });
}

export async function join(db: Db, code: string) {
  return db.rpc("join_playgroup", { p_code: code });
}

export async function leave(db: Db, id: string) {
  return db.rpc("leave_playgroup", { p_id: id });
}

/** Owner only: rename, remove, new_invite, delete. */
export async function manage(db: Db, id: string, action: string, value?: string | null) {
  return db.rpc("manage_playgroup", { p_id: id, p_action: action, p_value: value ?? sqlNull });
}

export async function logGame(db: Db, group: string, playedOn: string, note: string | null, players: Json) {
  return db.rpc("log_playgroup_game", { p_group: group, p_played_on: playedOn, p_note: (note ?? sqlNull) as string, p_players: players });
}

export async function deleteGame(db: Db, id: string) {
  return db.rpc("delete_playgroup_game", { p_id: id });
}
