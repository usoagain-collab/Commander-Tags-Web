// Card notes (V3): one private line of text per card in your deck. Saved in deck_card_notes (migration 0055),
// which only the owner can read. Until that migration runs, loading fails quietly and the editor shows no note box.

export const NOTE_MAX = 280;

/** Trimmed, line breaks and runs of spaces made single spaces, at most NOTE_MAX characters. "" means no note. */
export function cleanNote(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX).trim();
}

/** The note shortened for a tooltip or a badge. */
export function shortNote(note: string, max = 60): string {
  return note.length <= max ? note : `${note.slice(0, max - 1).trimEnd()}…`;
}
