// Scanner files to Cloudflare R2 (Nov 30, 2026). R2 has free egress, so the ~50 MB each new phone downloads no longer
// counts toward Supabase's 5 GB a month. Same layout as upload-scanner.mjs: <version>/<file>, plus manifest.json with a
// short hash per file (the page keeps files in its cache under that hash).
// Also sets the bucket's CORS so deckgenome.com, the old vercel.app address and localhost may fetch the files.
//
// Needs in .env.local: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY (an R2 API token with Object Read & Write
// on the bucket), and optionally R2_BUCKET (default deck-genome-scanner). The site reads NEXT_PUBLIC_SCANNER_BASE_URL,
// the bucket's public address (https://pub-....r2.dev).
//
// Run after ml/scripts/export_web.py:  node --env-file=.env.local scripts/upload-scanner-r2.mjs [folder]
import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AwsClient } from "aws4fetch";

const folder = process.argv[2] ?? "ml/runs/web-v0.1.1";
const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
const bucket = process.env.R2_BUCKET ?? "deck-genome-scanner";
if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
  console.error("Missing R2_ACCOUNT_ID, R2_ACCESS_KEY_ID or R2_SECRET_ACCESS_KEY in .env.local.");
  process.exit(1);
}
const r2 = new AwsClient({ accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, service: "s3", region: "auto" });
const endpoint = `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${bucket}`;

const manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
// Only the files the manifest names, plus the license (the folder also holds recon.onnx, which stays on the laptop).
const files = [manifest.recognizer, manifest.recognizerWeights, manifest.corners, manifest.catalog, "LICENSE-DINOv2.txt"].filter(Boolean);
manifest.hashes = {};
for (const name of files) manifest.hashes[name] = createHash("sha256").update(readFileSync(join(folder, name))).digest("hex").slice(0, 12);
writeFileSync(join(folder, "manifest.json"), JSON.stringify(manifest, null, 1));

// CORS: GET from the site. A token scoped to one bucket may not be allowed to change bucket settings; then say how.
const cors = `<?xml version="1.0" encoding="UTF-8"?><CORSConfiguration>
<CORSRule><AllowedOrigin>https://deckgenome.com</AllowedOrigin><AllowedOrigin>https://www.deckgenome.com</AllowedOrigin><AllowedOrigin>https://commandertagsweb.vercel.app</AllowedOrigin><AllowedOrigin>http://localhost:3000</AllowedOrigin><AllowedMethod>GET</AllowedMethod><AllowedMethod>HEAD</AllowedMethod><AllowedHeader>*</AllowedHeader><MaxAgeSeconds>86400</MaxAgeSeconds></CORSRule>
</CORSConfiguration>`;
const body = new TextEncoder().encode(cors);
const md5 = createHash("md5").update(body).digest("base64");
const corsRes = await r2.fetch(`${endpoint}?cors`, { method: "PUT", body, headers: { "content-type": "application/xml", "content-md5": md5 } });
if (corsRes.ok) console.log("CORS set.");
else console.log(`Couldn't set CORS (HTTP ${corsRes.status}). Set it in the Cloudflare dashboard: bucket > Settings > CORS policy, allow GET from https://deckgenome.com.`);

const types = { ".onnx": "application/octet-stream", ".bin": "application/octet-stream", ".q8": "application/octet-stream", ".json": "application/json", ".txt": "text/plain" };
// manifest.json last, so a phone never sees a file list whose files aren't there yet
for (const name of [...files, "manifest.json"]) {
  const ext = name.slice(name.lastIndexOf("."));
  const key = `${manifest.version}/${name}`;
  const size = statSync(join(folder, name)).size;
  const res = await r2.fetch(`${endpoint}/${key}`, {
    method: "PUT",
    body: readFileSync(join(folder, name)),
    headers: { "content-type": types[ext], "cache-control": name === "manifest.json" ? "public, max-age=60" : "public, max-age=31536000, immutable" },
  });
  if (!res.ok) throw new Error(`${key}: HTTP ${res.status} ${await res.text()}`);
  console.log(`${key}  ${(size / 2 ** 20).toFixed(1)} MB`);
}
console.log("Done.");
