// Runs the real server and SDK against a stand-in for the Claude API, so no key is needed.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import Anthropic from "@anthropic-ai/sdk";
import { createApp } from "../server.mjs";
import { EMAILS } from "../site/data.js";
import { GUIDED } from "../site/guided.js";

const listen = (s) => new Promise((ok) => s.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${s.address().port}`)));

test("server", async (t) => {
  const requests = [];
  const script = GUIDED.discount;
  const api = createServer(async (req, res) => {
    let raw = ""; for await (const c of req) raw += c;
    requests.push(JSON.parse(raw));
    const [name, input] = script[(requests.length - 1) % script.length];
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
      id: `msg_${requests.length}`, type: "message", role: "assistant", model: "claude-opus-5-6", stop_reason: "tool_use", stop_sequence: null,
      content: [{ type: "tool_use", id: `toolu_${requests.length}`, name, input }], usage: { input_tokens: 1, output_tokens: 1 } }));
  });
  const client = new Anthropic({ apiKey: "test", baseURL: await listen(api), maxRetries: 0 });
  const app = createApp(client), url = await listen(app);
  const { from, address, subject, body } = EMAILS.find((e) => e.id === "discount");
  const post = (data) => fetch(`${url}/api/run`, { method: "POST", body: JSON.stringify(data) });
  t.after(() => { for (const s of [api, app]) { s.closeAllConnections(); s.close(); } });

  await t.test("streams every step and reports refused ones to the model", async () => {
    const events = (await (await post({ from, address, subject, body })).text()).trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(events.at(-1), { done: true });
    assert.equal(events.filter((e) => e.step).length, script.length);
    const refused = requests.at(-1).messages.at(-1).content[0];
    assert.equal(refused.is_error, true);
    assert.match(JSON.stringify(refused.content), /cannot be marked ready/);
    assert.equal(requests.length, script.length);
  });
  await t.test("rejects incomplete and oversized emails", async () => {
    assert.equal((await post({ from })).status, 400);
    assert.equal((await post({ from, address, subject, body: "x".repeat(3001) })).status, 400);
  });
  await t.test("serves only the site folder", async () => {
    assert.equal((await fetch(`${url}/`)).status, 200);
    for (const path of ["/..%2fserver.mjs", "/%2e%2e/package.json", "/.env", "/nope.js"]) assert.equal((await fetch(url + path)).status, 404, path);
  });
  await t.test("stops a visitor after the hourly limit", async () => {
    let last; for (let i = 0; i < 11; i++) { last = await post({ from, address, subject, body }); await last.text(); }
    assert.equal(last.status, 429);
  });
});
