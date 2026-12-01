// Deck descriptions, comments and likes (V3, migration 0059). Everything reads through deck_social() and writes
// through its sibling functions, because other people's link-shared decks are hidden from a plain select. Until the
// migration runs, the owner can still write a description (decks.description already exists); comments and likes
// stay hidden.

export const DESCRIPTION_MAX = 1000;
export const COMMENT_MAX = 1000;
export const HELP_NOTE_MAX = 200;

export type DeckComment = {
  id: string;
  body: string;
  created_at: string;
  author: string | null;
  avatar_url: string | null;
  is_owner: boolean;
  mine: boolean;
  can_delete: boolean;
};

export type DeckSocialData = {
  description: string | null;
  comments_open: boolean;
  likes: number;
  liked: boolean;
  comments: DeckComment[];
  /** Needs help flag (migration 0060). null when the server doesn't send it yet. */
  help: { on: boolean; note: string | null } | null;
};

/** A description ready to save: line ends kept, runs of blank lines folded to one, trimmed, capped. Empty is none. */
export function cleanDescription(raw: string | null | undefined): string | null {
  const t = String(raw ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, DESCRIPTION_MAX)
    .trim();
  return t || null;
}

/** A comment ready to send, or null when there is nothing to send. Same folding as descriptions. */
export function cleanComment(raw: string | null | undefined): string | null {
  const t = cleanDescription(raw);
  return t ? t.slice(0, COMMENT_MAX).trim() : null;
}

/** Reads the server's answer defensively; anything malformed comes back empty rather than throwing. */
export function readSocial(raw: unknown): DeckSocialData | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const comments = Array.isArray(r.comments)
    ? r.comments.flatMap((c): DeckComment[] => {
        if (!c || typeof c !== "object") return [];
        const x = c as Record<string, unknown>;
        if (typeof x.id !== "string" || typeof x.body !== "string") return [];
        return [
          {
            id: x.id,
            body: x.body,
            created_at: typeof x.created_at === "string" ? x.created_at : new Date(0).toISOString(),
            author: typeof x.author === "string" && x.author.trim() ? x.author : null,
            avatar_url: typeof x.avatar_url === "string" ? x.avatar_url : null,
            is_owner: x.is_owner === true,
            mine: x.mine === true,
            can_delete: x.can_delete === true,
          },
        ];
      })
    : [];
  return {
    description: typeof r.description === "string" && r.description.trim() ? r.description : null,
    comments_open: r.comments_open !== false,
    likes: Math.max(0, Number(r.likes) || 0),
    liked: r.liked === true,
    comments,
    help:
      typeof r.needs_help === "boolean"
        ? { on: r.needs_help, note: r.needs_help ? cleanHelpNote(typeof r.help_note === "string" ? r.help_note : null) : null }
        : null,
  };
}

/** The ask beside a feedback request: one line, trimmed, capped. Empty is none. */
export function cleanHelpNote(raw: string | null | undefined): string | null {
  const t = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, HELP_NOTE_MAX).trim();
  return t || null;
}

/** "1 like", "12 likes". */
export function likeLabel(n: number) {
  return `${n} ${n === 1 ? "like" : "likes"}`;
}

/** Postgres raises our own plain sentences; show those, and a general line for anything technical. */
export function friendlyError(message: string | undefined, fallback: string) {
  if (!message) return fallback;
  const ours = /^(Sign in|Write something|Comments (are|can)|That deck|That is a lot|You can not)/.test(message);
  return ours ? message : fallback;
}
