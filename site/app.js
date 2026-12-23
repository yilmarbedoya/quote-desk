import { EMAILS } from "./data.js";
import { createDesk, money, TOOL_SPECS } from "./desk.js";
import { INSTRUCTIONS, emailAsPrompt } from "./prompt.js";
import { GUIDED } from "./guided.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms) => new Promise((done) => setTimeout(done, calm ? 0 : ms));
const WRITE = "write";
let selected = EMAILS[0].id, runner = "guided", ask = null, current = null;

// Three ways to run: Claude through the visitor's own account, Claude through server.mjs, or a fixed walkthrough.
const RUNNERS = {
  async guided(email, step) {
    const desk = createDesk(email);
    for (const [name, input] of GUIDED[email.id]) { await wait(850); try { desk.call(name, input, step); } catch { /* shown as a refused step */ } }
  },
  async claude(email, step, signal) {
    const desk = createDesk(email);
    await ask(`${INSTRUCTIONS}\n\nThe customer email:\n\n${emailAsPrompt(email)}`, {
      signal, modelTier: "default",
      tools: TOOL_SPECS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.schema, execute: (input) => desk.call(t.name, input, step) })),
    });
  },
  async server(email, step, signal) {
    const { from, address, subject, body } = email;
    const res = await fetch("api/run", { method: "POST", signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ from, address, subject, body }) });
    if (!res.ok) throw new Error(await res.text());
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    for (let rest = ""; ;) {
      const { value, done } = await reader.read();
      const rows = (rest += value ?? "").split("\n");
      rest = rows.pop();
      for (const row of rows) { const event = JSON.parse(row); if (event.error) throw new Error(event.error); if (event.step) step(event.step); }
      if (done) return;
    }
  },
};

const STEPS = {
  find_customer: ["Looked up the customer", (o) => (o.found ? `${o.name}, ${o.contract_discount_pct}% contract discount` : "No account yet, so list prices apply")],
  search_catalog: ["Searched the catalog", (o, i) => `“${i.query}”: ${o.results.length ? o.results.map((r) => r.name).join("; ") : "nothing found"}`],
  price_order: ["Priced the order", (o) => `${o.total}${o.issues.length ? `, ${o.issues.length} ${o.issues.length > 1 ? "issues" : "issue"} to review` : ", no issues"}`],
  submit_reply: ["Drafted the reply", (o, i) => i.reason],
};
const OUTCOMES = { ready: ["Ready to send", "--ready", "Approve and send"], question: ["Needs an answer from the customer", "--ask", "Approve the question"], needs_person: ["Needs a person", "--person", "Take over"] };

function drawInbox() {
  const items = [...EMAILS.map((e) => [e.id, e.from, e.label]), [WRITE, "Write your own", "Test it with any order"]];
  $("inbox").replaceChildren(...items.map(([id, name, label]) => {
    const b = el("button", { type: "button", onclick: () => select(id) }, el("b", { textContent: innerWidth <= 760 ? label === "Test it with any order" ? name : label : name }), el("span", { textContent: label }));
    b.setAttribute("aria-current", String(id === selected));
    return el("li", {}, b);
  }));
}

function drawMail(email, quote) {
  const body = el("div", { className: "body" });
  const spans = [];
  for (const [i, line] of (quote?.lines ?? []).entries()) {
    const words = line.said.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
    const hit = new RegExp(words, "i").exec(email.body);
    if (hit && !spans.some((s) => hit.index < s.end && hit.index + hit[0].length > s.start)) spans.push({ start: hit.index, end: hit.index + hit[0].length, i });
  }
  let at = 0;
  for (const s of spans.sort((a, b) => a.start - b.start)) {
    const mark = el("mark", { textContent: email.body.slice(s.start, s.end) });
    mark.dataset.line = s.i; mark.style.setProperty("--i", s.i);
    body.append(email.body.slice(at, s.start), mark); at = s.end;
  }
  body.append(email.body.slice(at));
  $("mail").replaceChildren(el("h2", { textContent: email.subject }), el("p", { className: "who", textContent: `${email.from}, ${email.address}` }), body);
}

function drawQuote(q) {
  const rows = q.lines.map((l, i) => {
    const tr = el("tr", {}, el("td", {}, l.name, el("small", { textContent: l.pack })), el("td", { textContent: l.qty }), el("td", { className: "unit", textContent: money(l.unit) }), el("td", { textContent: money(l.total) }));
    tr.style.setProperty("--i", i);
    const light = (on) => document.querySelector(`mark[data-line="${i}"]`)?.classList.toggle("on", on);
    tr.onmouseenter = () => light(true); tr.onmouseleave = () => light(false);
    return tr;
  });
  const head = el("tr", {}, ...["Product", "Qty", "Unit", "Total"].map((t) => el("th", { textContent: t, scope: "col", className: t === "Unit" ? "unit" : "" })));
  const sum = el("dl", { className: "sum" });
  const add = (k, v, c = "") => sum.append(el("dt", { textContent: k, className: c }), el("dd", { textContent: v, className: c }));
  add(q.discount ? `Subtotal, with ${q.discount}% discount` : "Subtotal at list price", money(q.subtotal));
  add("Delivery", q.delivery ? money(q.delivery) : "Free");
  add("Total", money(q.total), "t");
  const card = el("section", { className: "quote" }, el("h3", { textContent: "Quote" }), el("table", {}, el("thead", {}, head), el("tbody", {}, ...rows)), sum);
  if (q.issues.length) card.append(el("ul", { className: "issues" }, ...q.issues.map((i) => el("li", { textContent: i.text }))));
  $("result").querySelector(".quote")?.remove();
  $("result").prepend(card);
}

function drawReply(r) {
  const [title, colour, action] = OUTCOMES[r.outcome];
  const button = el("button", { type: "button", textContent: action });
  const note = el("span", { className: "hint" });
  note.setAttribute("role", "status");
  button.onclick = () => { button.disabled = true; note.textContent = "Done. In this demo nothing is sent."; };
  const card = el("section", { className: "reply" }, el("p", { className: "out", textContent: title }), el("p", { className: "why", textContent: r.reason }), el("div", { className: "text", textContent: r.body }), el("div", { className: "act" }, button, note));
  card.style.setProperty("--c", `var(${colour})`);
  $("result").append(card);
}

function drawStep({ name, input, output, ok }) {
  const [title, describe] = STEPS[name] ?? [name, () => ""];
  $("log-empty").hidden = true;
  $("log").append(el("li", { className: ok ? "" : "no" },
    el("p", { className: "n", textContent: ok ? title : "Stopped by a rule" }),
    el("p", { className: "d", textContent: ok ? describe(output, input) : output }),
    el("details", {}, el("summary", { textContent: "See the data" }), el("pre", { textContent: JSON.stringify({ tool: name, sent: input, returned: output }, null, 2) }))));
}

function select(id) {
  current?.abort(); current = null;
  selected = id;
  drawInbox();
  $("log").replaceChildren(); $("log-empty").hidden = false; $("result").replaceChildren();
  $("write").hidden = id !== WRITE; $("mail").hidden = id === WRITE;
  if (id !== WRITE) drawMail(EMAILS.find((e) => e.id === id));
  const blocked = id === WRITE && runner === "guided";
  $("run").disabled = blocked; $("run").textContent = "Prepare the quote";
  $("status").textContent = blocked ? "Your own emails need the live agent, which is not connected here." : "";
}

async function start() {
  if (selected === WRITE && !$("write").reportValidity()) return;
  const email = selected === WRITE
    ? { id: WRITE, from: "Test customer", address: "you@example.com", subject: $("w-subject").value, body: $("w-body").value }
    : EMAILS.find((e) => e.id === selected);
  select(selected);
  const job = (current = new AbortController());
  const alive = () => current === job;
  if (selected === WRITE) { $("write").hidden = true; $("mail").hidden = false; drawMail(email); }
  $("run").disabled = true; $("status").textContent = runner === "guided" ? "Playing the walkthrough" : "Claude is working";
  // Rebuilds quote and reply from the steps, so the three ways to run share one screen.
  const mirror = createDesk(email);
  let finished = false;
  const step = (s) => {
    if (!alive()) return;
    drawStep(s);
    if (!s.ok) return;
    mirror.call(s.name, s.input);
    if (s.name === "price_order") { drawMail(email, mirror.state.quote); drawQuote(mirror.state.quote); }
    if (s.name === "submit_reply") { finished = true; drawReply(mirror.state.reply); }
  };
  let problem = "";
  try { await RUNNERS[runner](email, step, job.signal); } catch (error) {
    problem = error?.code === "rate_limited" ? "Claude is busy. Try again in a minute." : error?.code === "not_granted" ? "Permission to use Claude was not given." : "The agent could not finish. Try again.";
  }
  if (!alive()) return;
  $("run").disabled = false; $("run").textContent = "Run it again";
  $("status").textContent = finished ? "" : problem || "The agent stopped before drafting a reply. Try again.";
}

function setRunner(name) {
  runner = name;
  $("mode").textContent = name === "guided" ? "Walkthrough: replies written in advance, prices and rules calculated live." : "Live: Claude reads each email and decides the steps.";
  if (selected === WRITE) select(WRITE);
}

$("run").onclick = start;
$("write").onsubmit = (e) => { e.preventDefault(); start(); };
matchMedia("(max-width: 760px)").onchange = drawInbox;
setRunner("guided");
select(selected);

(async () => {
  if (window.claude?.use) {
    ask = await window.claude.use("sample");
    if (ask) return setRunner("claude");
  }
  try { const r = await fetch("api/health"); if (r.ok && (await r.json()).live) setRunner("server"); } catch { /* static hosting: keep the walkthrough */ }
})();
