// Scanner v0.1 (Nov 29, 2026): bring David's labeled test captures from the scan lab down to the laptop.
// Each capture (private bucket "scan-captures", <day>/<capture id>/frame-N.jpg + meta.json) becomes frames in
// ml/data/frames/cards (named site_<capture id>_<N>.jpg) and entries in ml/data/labels/labels.json with the printing
// David tapped and the phone's corners, marked corners_guess (a guess must never train the corner finder).
// Split (ml/data/labels/split.json): a card already in the dev set goes to dev, every other card to the locked test.
// Safe to re-run: captures already pulled are skipped.
// Run:  node --env-file=.env.local scripts/pull-scan-captures.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const ML = process.env.ML_DATA ?? "ml/data"; // ML_DATA: try it on a copy first
const FRAMES = join(ML, "frames", "cards");
const LABELS = join(ML, "labels", "labels.json");
const SPLIT = join(ML, "labels", "split.json");
const INDEX = join(ML, "cache", "recog_312.csv");

const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }).storage.from("scan-captures");
const labels = JSON.parse(readFileSync(LABELS, "utf8"));
const split = JSON.parse(readFileSync(SPLIT, "utf8"));
mkdirSync(FRAMES, { recursive: true });

// printing id -> oracle id, to know which cards the dev set holds
const oracleOf = new Map();
const lines = readFileSync(INDEX, "utf8").split(/\r?\n/);
const head = lines[0].split(",");
const iId = head.indexOf("id");
const iOracle = head.indexOf("oracle_id");
for (const line of lines.slice(1)) {
  const f = line.split(",");
  if (f.length > iOracle) oracleOf.set(f[iId], f[iOracle]);
}
const devCards = new Set(split.dev.map((n) => oracleOf.get(labels[n]?.printing?.id)).filter(Boolean));

async function list(prefix) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await storage.list(prefix, { limit: 1000, offset });
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

let added = 0;
let skipped = 0;
for (const day of await list("")) {
  for (const cap of await list(day.name)) {
    const folder = `${day.name}/${cap.name}`;
    const first = `site_${cap.name}_0.jpg`;
    if (labels[first]) {
      skipped++;
      continue;
    }
    const { data: metaBlob, error } = await storage.download(`${folder}/meta.json`);
    if (error) {
      console.log(`${folder}: no meta.json yet (${error.message}), skipped`);
      continue;
    }
    const meta = JSON.parse(await metaBlob.text());
    const part = devCards.has(meta.printing.oracle_id) ? "dev" : "test";
    for (const [i, fr] of meta.frames.entries()) {
      const name = `site_${cap.name}_${i}.jpg`;
      const { data: jpg, error: e2 } = await storage.download(`${folder}/${fr.file}`);
      if (e2) throw new Error(`${folder}/${fr.file}: ${e2.message}`);
      writeFileSync(join(FRAMES, name), Buffer.from(await jpg.arrayBuffer()));
      labels[name] = {
        ...(fr.corners ? { corners: fr.corners } : {}),
        corners_guess: true,
        foil: !!meta.foil,
        hidden: [false, false, false, false],
        note: meta.note ?? "",
        printing: { collector_number: meta.printing.collector_number, face: meta.printing.face, id: meta.printing.id, name: meta.printing.name, set: meta.printing.set },
        saved_at: meta.captured_at,
        sleeved: !!meta.sleeved,
        source: "site",
        scanner_guess: meta.guess,
      };
      if (!split[part].includes(name)) split[part].push(name);
    }
    added++;
    console.log(`${folder}: ${meta.printing.name} (${meta.printing.set} ${meta.printing.collector_number}), ${meta.frames.length} frames -> ${part}`);
  }
}
if (added) {
  if (!existsSync(`${LABELS}.bak`)) writeFileSync(`${LABELS}.bak`, readFileSync(LABELS));
  writeFileSync(LABELS, JSON.stringify(labels, null, 1));
  writeFileSync(SPLIT, JSON.stringify(split, null, 1));
}
console.log(`Pulled ${added} captures (${skipped} already here).`);
