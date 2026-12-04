// Public deck cache (Dec 4, 2026): the editor saves cards and settings straight from the browser, so after each save
// it calls this to drop the deck's edge-cached public copy (src/api/browser.ts sends it). Signed-in callers only;
// the worst a caller can do is make the next visitor's load a fresh one.
import { getCurrentUser } from "@/api/server";
import { refreshPublicDeck } from "@/lib/deck/public-cache";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return new Response(null, { status: 404 });
  if (!(await getCurrentUser())) return new Response(null, { status: 401 });
  refreshPublicDeck(id);
  return new Response(null, { status: 204 });
}
