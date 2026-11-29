// The card compiler's API runner: the same writer and tester passes as a Claude Code session, through the
// Anthropic API instead (docs/engine-terms.md, section 3). Not for use until David approves the API bill:
// it refuses to start without ANTHROPIC_API_KEY and COMPILER_API_OK=1.
//
//   COMPILER_API_OK=1 ANTHROPIC_API_KEY=... npm run compiler -- api 25
//
// For each of the next N queued cards: one tester call that never sees the script, one writer call (script or
// manual), the engine check, and up to 2 writer retries with the failures. Prints the cost per card.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";

const ROOT = join(import.meta.dirname, "../..");
const CARDS = join(ROOT, "engine-cards");
const MODEL = "claude-opus-5-5";
const PRICE = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }; // $ per million tokens (Claude Opus 5.5)

const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

/** What each pass reads: its brief, the language and a few example cards. Same text every call, so it caches. */
function context(pass: "writer" | "tester"): string {
  const files =
    pass === "writer"
      ? ["docs/compiler/writer.md", "docs/card-language.md", "src/lib/engine/lang/blocks.ts", "src/lib/engine/lang/validate.ts", "src/lib/engine/lang/eval.ts", "src/lib/engine/lang/abilities.ts", "src/lib/engine/lang/tokens.ts"]
      : ["docs/compiler/tester.md", "src/lib/engine/lang/scenario.ts", "src/lib/engine/compiler/catalog.ts"];
  const printed: { oracleId: string; name: string }[] = JSON.parse(read("engine-cards/printed.json"));
  const examples = ["Sol Ring", "Cultivate", "Swords to Plowshares", "Lightning Greaves", "Ash Barrens", "Cyclonic Rift", "Lotus Cobra", "Fire // Ice"]
    .map((n) => printed.find((p) => p.name === n))
    .filter((p): p is { oracleId: string; name: string } => !!p)
    .map((p) => `engine-cards/${p.oracleId.slice(0, 2)}/${p.oracleId}${pass === "writer" ? "" : ".test"}.json`);
  return [...files, ...examples].map((f) => `<file path="${f}">\n${read(f)}\n</file>`).join("\n\n");
}

const WRITER_FORMAT = {
  type: "json_schema" as const,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["status", "script_json", "missing", "why"],
    properties: {
      status: { type: "string", enum: ["scripted", "manual"] },
      script_json: { type: "string", description: "the whole dg-card/1 script as JSON text, or empty when manual" },
      missing: { type: "array", items: { type: "string" } },
      why: { type: "string" },
    },
  },
};
const TESTER_FORMAT = {
  type: "json_schema" as const,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["tests_json", "notes"],
    properties: { tests_json: { type: "string", description: "the whole .test.json file as JSON text" }, notes: { type: "string" } },
  },
};

const cost = (u: Anthropic.Usage) =>
  (u.input_tokens * PRICE.input + u.output_tokens * PRICE.output + (u.cache_read_input_tokens ?? 0) * PRICE.cacheRead + (u.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite) / 1e6;

async function ask(client: Anthropic, system: string, user: string, format: typeof WRITER_FORMAT | typeof TESTER_FORMAT) {
  const stream = client.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    output_config: { effort: "high", format },
    messages: [{ role: "user", content: user }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") throw new Error("the model declined this card");
  if (msg.stop_reason === "max_tokens") throw new Error("the answer was cut off (max_tokens)");
  const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return { answer: JSON.parse(text), usage: msg.usage };
}

export async function runApi(args: string[]) {
  if (process.env.COMPILER_API_OK !== "1") throw new Error("The API runner bills per use. Set COMPILER_API_OK=1 once David has approved it.");
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  const n = Number(args.find((a) => /^\d+$/.test(a)) ?? 10);
  const client = new Anthropic();
  const compiler = (cmdArgs: string[]) => execFileSync("npm", ["run", "--silent", "compiler", "--", ...cmdArgs], { cwd: ROOT, encoding: "utf8" });

  compiler(["next", String(n)]);
  const cards: { oracleId: string; name: string }[] = JSON.parse(readFileSync(join(CARDS, "work", "next.json"), "utf8"));
  const writerSystem = context("writer");
  const testerSystem = context("tester");
  const manualFile = join(CARDS, "manual.json");
  let total = 0;
  for (const card of cards) {
    const cardJson = JSON.stringify(card, null, 2);
    const dir = join(CARDS, card.oracleId.slice(0, 2));
    mkdirSync(dir, { recursive: true });
    let spent = 0;

    const t = await ask(client, testerSystem, `Write the test file for this card:\n${cardJson}`, TESTER_FORMAT);
    spent += cost(t.usage);
    const tests = JSON.parse(t.answer.tests_json);
    let feedback = "";
    let done = false;
    for (let attempt = 1; attempt <= 3 && !done; attempt++) {
      const w = await ask(client, writerSystem, `Write the script for this card:\n${cardJson}${feedback}`, WRITER_FORMAT);
      spent += cost(w.usage);
      if (w.answer.status === "manual") {
        const manual = JSON.parse(readFileSync(manualFile, "utf8"));
        manual.push({ oracleId: card.oracleId, name: card.name, missing: w.answer.missing, attempts: attempt, why: w.answer.why });
        writeFileSync(manualFile, JSON.stringify(manual, null, 2) + "\n");
        console.log(`manual    ${card.name}: ${w.answer.missing.join(", ")}`);
        done = true;
        break;
      }
      writeFileSync(join(dir, `${card.oracleId}.json`), w.answer.script_json.trim() + "\n");
      writeFileSync(join(dir, `${card.oracleId}.test.json`), JSON.stringify(tests, null, 2) + "\n");
      writeFileSync(join(CARDS, "work", "one.json"), JSON.stringify([card]));
      const out = compiler(["check", "--batch", join(CARDS, "work", "one.json")]);
      if (out.startsWith("automated")) {
        console.log(`automated ${card.name} (attempt ${attempt})`);
        done = true;
      } else feedback = `\n\nYour last script failed the engine check:\n${out}\nFix the script, or answer manual if the language can't express the card.`;
    }
    if (!done) console.log(`failed    ${card.name}: still failing after 3 attempts (left for a person)`);
    total += spent;
    console.log(`          $${spent.toFixed(3)}`);
  }
  console.log(`\n${cards.length} cards, $${total.toFixed(2)} in all, $${(total / Math.max(1, cards.length)).toFixed(3)} a card`);
}
