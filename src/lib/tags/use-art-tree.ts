"use client";

// The art-tag tree for just the deck's art tags and their ancestors (SQL: art_tag_ancestry). Only fetched once
// the top-tags panel is in Flavor mode, since Gameplay never shows art tags.
import { useEffect, useState } from "react";
import { browserApi } from "@/api/browser";
import { artTreeFrom } from "@/core/tags/themes";
import type { TagTree } from "@/core/tags/tree";

export function useArtTree(artSlugs: string[], artN: number | undefined, enabled: boolean): TagTree | null {
  const api = browserApi();
  const [tree, setTree] = useState<TagTree | null>(null);
  const key = [...new Set(artSlugs)].sort().join(",");

  useEffect(() => {
    if (!enabled || artN === undefined || !key) return;
    let live = true;
    void (async () => {
      const { data } = await api.tags.artAncestry(key.split(","));
      if (live && data) setTree(artTreeFrom(data as [string, string, number, string[]][], artN));
    })();
    return () => {
      live = false;
    };
  }, [key, artN, enabled, api]);

  return enabled ? tree : null;
}
