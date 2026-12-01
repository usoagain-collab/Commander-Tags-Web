"use client";

// The header's picture, from the dg-look cookie (src/lib/look/look.ts) rather than a database read, so the page
// around it can be cached for everyone. The cached HTML has a plain circle; the picture fills in on load.
import { useSyncExternalStore } from "react";
import { readLook, subscribeLook } from "@/lib/look/look-client";
import { Avatar } from "./avatar";

export function HeaderAvatar({ size = 34 }: { size?: number }) {
  const look = useSyncExternalStore(subscribeLook, readLook, () => null);
  if (!look) return <span aria-hidden style={{ width: size, height: size }} className="block shrink-0 rounded-full bg-panel-raised" />;
  return <Avatar url={look.avatarUrl} name={look.name} size={size} />;
}
