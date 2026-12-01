// Realtime broadcast channels (multiplayer playtest rooms, live co-building).
import type { Db, RealtimeChannel } from "./db";

type ChannelOptions = Parameters<Db["channel"]>[1];

export function channel(db: Db, name: string, options?: ChannelOptions): RealtimeChannel {
  return db.channel(name, options);
}

export async function remove(db: Db, ch: RealtimeChannel) {
  return db.removeChannel(ch);
}
