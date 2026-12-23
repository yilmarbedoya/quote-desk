// Serves the page and runs the agent. The API key stays here and never reaches the browser.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { betaTool } from "@anthropic-ai/sdk/helpers/beta/json-schema";
import { createDesk, TOOL_SPECS } from "./site/desk.js";
import { INSTRUCTIONS, emailAsPrompt } from "./site/prompt.js";

const SITE = fileURLToPath(new URL("./site/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
const LIMITS = { day: Number(process.env.RUNS_PER_DAY) || 200, visitorHour: Number(process.env.RUNS_PER_HOUR_PER_VISITOR) || 10 };
const FIELDS = { from: 80, address: 120, subject: 160, body: 3000 };

const usage = { day: "", total: 0, visitors: new Map() };
function overLimit(visitor) {
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  if (usage.day !== day) Object.assign(usage, { day, total: 0, visitors: new Map() });
  const recent = (usage.visitors.get(visitor) ?? []).filter((t) => now - t < 3600_000);
  if (usage.total >= LIMITS.day || recent.length >= LIMITS.visitorHour) return true;
  usage.total += 1;
  usage.visitors.set(visitor, [...recent, now]);
  return false;
}

async function readEmail(req) {
  let raw = "";
  for await (const chunk of req) if ((raw += chunk).length > 16_000) throw new Error("Email too long.");
  const data = JSON.parse(raw);
  return Object.fromEntries(Object.entries(FIELDS).map(([key, max]) => {
    if (typeof data?.[key] !== "string" || !data[key].trim() || data[key].length > max) throw new Error(`Check the field "${key}".`);
    return [key, data[key]];
  }));
}

export async function runAgent(client, email, onStep, signal) {
  const desk = createDesk(email);
  const runner = client.beta.messages.toolRunner({
    model: "claude-opus-5-6",
    max_tokens: 16000,
    max_iterations: 14,
    output_config: { effort: "low" },
    // If a safety check declines the request, the API retries it on another Claude model.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: INSTRUCTIONS,
    messages: [{ role: "user", content: emailAsPrompt(email) }],
    tools: TOOL_SPECS.map(({ name, description, schema }) =>
      betaTool({ name, description, inputSchema: schema, run: (input) => JSON.stringify(desk.call(name, input, onStep)) })),
  }, { signal });
  for await (const _message of runner) {
    await runner.generateToolResponse(); // run this turn's tools now, so no extra request follows the final reply
    if (desk.state.reply) break;
  }
  return desk.state;
}

export function createApp(client) {
  return createServer(async (req, res) => {
    const { pathname } = new URL(req.url, "http://localhost");
    try {
      if (pathname === "/api/health") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ live: Boolean(client) }));
      if (pathname === "/api/run" && req.method === "POST") {
        if (!client) return res.writeHead(503).end("No API key configured.");
        let email;
        try { email = await readEmail(req); } catch (error) { return res.writeHead(400).end(error.message); }
        if (overLimit(req.socket.remoteAddress)) return res.writeHead(429).end("This demo has reached its limit. Try again later.");
        res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
        const stop = new AbortController();
        res.on("close", () => stop.abort());
        const send = (event) => res.write(JSON.stringify(event) + "\n");
        try {
          const state = await runAgent(client, email, (step) => send({ step }), stop.signal);
          send({ done: Boolean(state.reply) });
        } catch (error) {
          console.error(error.status ?? "", error.message);
          send({ error: error instanceof Anthropic.RateLimitError ? "Claude is busy. Try again in a minute." : "The agent could not finish." });
        }
        return res.end();
      }
      const file = normalize(join(SITE, pathname === "/" ? "index.html" : pathname));
      if (!file.startsWith(SITE) || !TYPES[extname(file)]) return res.writeHead(404).end("Not found");
      const content = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[extname(file)] }).end(content);
    } catch (error) {
      if (!res.headersSent) res.writeHead(error.code === "ENOENT" ? 404 : 500);
      res.end();
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const client = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;
  const port = Number(process.env.PORT) || 3000;
  createApp(client).listen(port, () => console.log(`http://localhost:${port} ${client ? "(live)" : "(walkthroughs only, no API key)"}`));
}
