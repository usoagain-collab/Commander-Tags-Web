"use client";

// Card search: autocomplete after otag:, art:, t:, kw: and s: (split from card-search.tsx, refactor M5a).
import { useEffect, useRef, useState, type RefObject } from "react";
import { browserApi } from "@/api/browser";
import { quote } from "@/core/search/filters";
import { insertTag, rankTags, tagTokenAt, type TagToken } from "@/core/search/query";
import { loadCatalog, matchCatalog } from "@/core/scryfall/catalog";
import type { Tag } from "./card-search-parts";

export function useTagAutocomplete({
  inputRef,
  text,
  setText,
  onEnter,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  text: string;
  setText: (t: string) => void;
  /** Enter with no suggestion open. */
  onEnter: () => void;
}) {
  const api = browserApi();
  // Tag autocomplete state
  const [token, setToken] = useState<TagToken | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [activeTag, setActiveTag] = useState(0);
  const tagRequest = useRef(0);

  function updateToken() {
    const el = inputRef.current;
    if (!el) return;
    setToken(tagTokenAt(el.value, el.selectionStart ?? el.value.length));
  }

  useEffect(() => {
    if (!token) {
      setTags([]);
      return;
    }
    const id = ++tagRequest.current;
    const timer = setTimeout(async () => {
      if (token.kind === "type" || token.kind === "keyword" || token.kind === "set") {
        const items = await loadCatalog(token.kind).catch(() => []);
        if (id !== tagRequest.current) return;
        setTags(matchCatalog(items, token.partial).map((it) => ({ slug: it.value, label: it.value, size: 0, description: it.hint ?? null })));
        setActiveTag(0);
        return;
      }
      const { data } = await api.tags.search(token.kind, token.partial || null);
      if (id !== tagRequest.current) return;
      setTags(rankTags((data ?? []) as Tag[], token.partial).slice(0, 8));
      setActiveTag(0);
    }, 100);
    return () => clearTimeout(timer);
  }, [token, api]);

  function pickTag(tag: Tag) {
    if (!token) return;
    // Types and keywords with spaces need quotes (t:"time lord"); set codes and tag slugs go in as they are.
    const value = token.kind === "type" || token.kind === "keyword" ? quote(tag.slug) : tag.slug;
    const { text: next, caret } = insertTag(text, token, value);
    setText(next);
    setToken(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(caret, caret);
    });
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const open = token && tags.length > 0;
    if (open && e.key === "ArrowDown") {
      e.preventDefault();
      setActiveTag((i) => Math.min(i + 1, tags.length - 1));
    } else if (open && e.key === "ArrowUp") {
      e.preventDefault();
      setActiveTag((i) => Math.max(i - 1, 0));
    } else if (open && (e.key === "Enter" || e.key === "Tab")) {
      e.preventDefault();
      pickTag(tags[activeTag]);
    } else if (e.key === "Escape") {
      setToken(null);
    } else if (e.key === "Enter") {
      e.preventDefault();
      onEnter();
    }
  }

  return { token, setToken, tags, activeTag, setActiveTag, updateToken, pickTag, onKeyDown };
}
