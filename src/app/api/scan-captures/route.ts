// Scanner v0.1 (Nov 29, 2026): David's labeled test captures from the scan lab. The lab asks here for upload links,
// then sends the camera frames and a small JSON file straight to the private Storage bucket "scan-captures" (so big
// pictures never pass through a Vercel function). On the laptop, scripts/pull-scan-captures.mjs downloads them into
// ml/data so they join the locked test. Admin only; anyone else gets 404, like the admin pages.
import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/supabase/user";

const MAX_FRAMES = 8;

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || !isAdmin(user.id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { frames } = (await request.json().catch(() => ({}))) as { frames?: number };
  const n = Math.floor(Number(frames));
  if (!(n >= 1 && n <= MAX_FRAMES)) return NextResponse.json({ error: `Send 1-${MAX_FRAMES} frames.` }, { status: 400 });

  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const id = `${now.toISOString().replace(/[-:]/g, "").replace(/\..*/, "")}-${crypto.randomUUID().slice(0, 8)}`;
  const folder = `${day}/${id}`;
  const names = [...Array.from({ length: n }, (_, i) => `frame-${i}.jpg`), "meta.json"];
  const storage = createAdminClient().storage.from("scan-captures");
  const uploads = [];
  for (const name of names) {
    const { data, error } = await storage.createSignedUploadUrl(`${folder}/${name}`);
    if (error || !data) return NextResponse.json({ error: `Storage refused the upload: ${error?.message ?? "no link"}.` }, { status: 500 });
    uploads.push({ name, path: data.path, token: data.token });
  }
  return NextResponse.json({ id, folder, uploads });
}
