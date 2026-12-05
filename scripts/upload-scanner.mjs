// Scanner v0.1 (Nov 29, 2026): upload the browser scanner's files from the laptop to Supabase Storage.
// Makes the public bucket "scanner" (model files, read by anyone; about 70 MB) and the private bucket "scan-captures"
// (David's labeled test captures from the scan lab, written through /api/scan-captures) if they're missing.
// Files go under <version>/. manifest.json lists each file's hash; the page keeps files in its own cache under that hash,
// so a phone downloads a file once and again only after it changes.
// Run after ml/scripts/export_web.py:  node --env-file=.env.local scripts/upload-scanner.mjs [folder]
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const folder = process.argv[2] ?? "ml/runs/web-v0.1";
const manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
// A short hash per file: the page asks for <file>?h=<hash>, so phones fetch a file again only when it changed.
manifest.hashes = {};
for (const name of readdirSync(folder)) {
  if (/\.(onnx|bin|txt)$/.test(name)) manifest.hashes[name] = createHash("sha256").update(readFileSync(join(folder, name))).digest("hex").slice(0, 12);
}
writeFileSync(join(folder, "manifest.json"), JSON.stringify(manifest, null, 1));
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

async function bucket(name, isPublic) {
  const { data } = await admin.storage.getBucket(name);
  if (data) return;
  const { error } = await admin.storage.createBucket(name, { public: isPublic });
  if (error) throw error;
  console.log(`Made bucket ${name} (${isPublic ? "public" : "private"}).`);
}

await bucket("scanner", true);
await bucket("scan-captures", false);

const types = { ".onnx": "application/octet-stream", ".bin": "application/octet-stream", ".json": "application/json", ".txt": "text/plain" };
for (const name of readdirSync(folder)) {
  const ext = name.slice(name.lastIndexOf("."));
  if (!types[ext]) continue;
  const path = `${manifest.version}/${name}`;
  const size = statSync(join(folder, name)).size;
  const { error } = await admin.storage.from("scanner").upload(path, readFileSync(join(folder, name)), {
    contentType: types[ext],
    cacheControl: name === "manifest.json" ? "60" : "31536000",
    upsert: true,
  });
  if (error) throw new Error(`${path}: ${error.message}`);
  console.log(`${path}  ${(size / 2 ** 20).toFixed(1)} MB`);
}
console.log("Done.");
