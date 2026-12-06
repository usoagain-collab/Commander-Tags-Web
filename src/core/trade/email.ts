// The email someone gets when a trade needs them (migration 0073). Plain words, one link, a way to stop them.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

const SUBJECTS: Record<string, (who: string) => string> = {
  offer: (who) => `${who} offered you a trade`,
  counter: (who) => `${who} sent a counter offer`,
  accept: (who) => `${who} accepted your trade`,
  decline: (who) => `${who} declined your trade`,
  cancel: (who) => `${who} cancelled a trade`,
  completed: () => "Trade done: your collection is updated",
};

export function buildTradeEmail(p: { kind: string; from: string; toName: string | null; tradeUrl: string; settingsUrl: string }) {
  const subject = (SUBJECTS[p.kind] ?? SUBJECTS.offer)(p.from);
  const hi = p.toName ? `Hi ${p.toName},` : "Hi,";
  const text = `${hi}\n\n${subject}.\n\nOpen the trade: ${p.tradeUrl}\n\nDeck Genome never handles money or shipping. Only trade with people you trust.\nStop these emails: ${p.settingsUrl}\n`;
  const html =
    `<p>${esc(hi)}</p><p>${esc(subject)}.</p>` +
    `<p><a href="${esc(p.tradeUrl)}">Open the trade</a></p>` +
    `<p style="color:#666;font-size:13px">Deck Genome never handles money or shipping. Only trade with people you trust.<br>` +
    `<a href="${esc(p.settingsUrl)}">Stop these emails</a></p>`;
  return { subject: `${subject} · Deck Genome`, text, html };
}
