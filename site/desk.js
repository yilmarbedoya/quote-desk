// The tools the agent can use, and the rules it cannot break.
// The model decides what to call. Prices, discounts, stock and credit are decided here.
import { CATALOG, CUSTOMERS, RULES } from "./data.js";

export const money = (cents) => "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const flat = (text) => String(text).toLowerCase().replace(/\s+/g, " ").trim();
const words = (text) => flat(text).replace(/[^a-z0-9 ]/g, " ").split(" ").filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));

export const TOOL_SPECS = [
  { name: "find_customer", description: "Look up the sender's account by email address. Returns their contract discount, credit and usual order.",
    schema: { type: "object", properties: { email: { type: "string" } }, required: ["email"], additionalProperties: false } },
  { name: "search_catalog", description: "Search products by plain words, such as 'decaf' or 'small cups'. Returns SKU, pack, list price and stock.",
    schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"], additionalProperties: false } },
  { name: "price_order", description: "Build the quote. The system calculates every amount and lists any issue a person must look at. Call it again to replace the quote.",
    schema: { type: "object", properties: {
      customer_id: { type: "string", description: "Account id, or an empty string for a new customer" },
      lines: { type: "array", items: { type: "object", properties: {
        sku: { type: "string" }, qty: { type: "integer" },
        said: { type: "string", description: "The exact words in the email that ask for this product" } }, required: ["sku", "qty", "said"], additionalProperties: false } },
      requested_discount_pct: { type: "number", description: "Discount the email asks for, or 0" } },
      required: ["customer_id", "lines", "requested_discount_pct"], additionalProperties: false } },
  { name: "submit_reply", description: "Finish by handing the reply to the sales team. 'ready': quote with no issues. 'question': the customer must answer something first. 'needs_person': a colleague must decide.",
    schema: { type: "object", properties: {
      outcome: { type: "string", enum: ["ready", "question", "needs_person"] },
      reason: { type: "string", description: "One short sentence for the sales team" },
      body: { type: "string", description: "The reply to the customer" } }, required: ["outcome", "reason", "body"], additionalProperties: false } },
];

export function createDesk(email) {
  const state = { customer: null, quote: null, reply: null, seenPrices: new Set() };
  const source = flat(`${email.subject}\n${email.body}`);

  const run = {
    find_customer({ email: address }) {
      if (flat(address) !== flat(email.address)) throw new Error("Look up the sender's own address only.");
      const c = CUSTOMERS.find((x) => x.email === flat(address));
      if (!c) return { found: false, note: "New customer. List prices, payment before dispatch." };
      state.customer = c;
      return { found: true, id: c.id, name: c.name, contract_discount_pct: c.contractDiscount, credit_available: money(c.creditLimit - c.balance), usual_order: c.usualOrder };
    },

    search_catalog({ query }) {
      const wanted = words(query);
      if (!wanted.length) throw new Error("Give at least one word to search for.");
      const scored = CATALOG.map((p) => {
        const have = words(`${p.name} ${p.pack} ${p.tags} ${p.sku}`);
        return { p, score: wanted.filter((w) => have.includes(w)).length };
      }).filter((x) => x.score > 0);
      const best = Math.max(0, ...scored.map((x) => x.score));
      const hits = scored.filter((x) => x.score === best).map((x) => x.p);
      hits.forEach((p) => state.seenPrices.add(p.price));
      return { results: hits.map((p) => ({ sku: p.sku, name: p.name, pack: p.pack, list_price: money(p.price), in_stock: p.stock })) };
    },

    price_order({ customer_id, lines, requested_discount_pct }) {
      if ((customer_id || "") !== (state.customer?.id ?? "")) throw new Error("customer_id must be the sender's account from find_customer, or empty for a new customer.");
      if (!Array.isArray(lines) || !lines.length) throw new Error("The quote needs at least one line.");
      const discount = state.customer?.contractDiscount ?? 0;
      const issues = [];
      const seen = new Set();
      const priced = lines.map(({ sku, qty, said }) => {
        const p = CATALOG.find((x) => x.sku === sku);
        if (!p) throw new Error(`Unknown SKU ${sku}. Use search_catalog.`);
        if (seen.has(sku)) throw new Error(`${sku} appears twice. Add the quantities together.`);
        seen.add(sku);
        if (!Number.isInteger(qty) || qty < 1 || qty > RULES.maxQty) throw new Error(`Quantity for ${sku} must be a whole number from 1 to ${RULES.maxQty}.`);
        if (!said || !source.includes(flat(said))) throw new Error(`"${said}" is not in the email. Copy the customer's exact words.`);
        if (qty > p.stock) issues.push({ kind: "stock", text: `Only ${p.stock} of ${qty} in stock: ${p.name}` });
        const unit = Math.round((p.price * (100 - discount)) / 100);
        return { sku, name: p.name, pack: p.pack, qty, said, list: p.price, unit, total: unit * qty };
      });
      const subtotal = priced.reduce((sum, l) => sum + l.total, 0);
      const delivery = subtotal >= RULES.freeDeliveryFrom ? 0 : RULES.deliveryFee;
      const total = subtotal + delivery;
      const asked = Number(requested_discount_pct) || 0;
      if (asked > discount) issues.push({ kind: "discount", text: `Asks for ${asked}% off. The account has ${discount}%` });
      if (state.customer && total > state.customer.creditLimit - state.customer.balance)
        issues.push({ kind: "credit", text: `Goes over the credit available, ${money(state.customer.creditLimit - state.customer.balance)}` });
      state.quote = { lines: priced, discount, subtotal, delivery, total, issues, isNew: !state.customer };
      return {
        lines: priced.map((l) => ({ sku: l.sku, qty: l.qty, unit_price: money(l.unit), line_total: money(l.total) })),
        contract_discount_pct: discount, subtotal: money(subtotal), delivery: money(delivery), total: money(total),
        issues: issues.map((i) => i.text),
      };
    },

    submit_reply({ outcome, reason, body }) {
      if (state.reply) throw new Error("The reply was already submitted.");
      if (!["ready", "question", "needs_person"].includes(outcome)) throw new Error("Unknown outcome.");
      if (!body?.trim() || !reason?.trim()) throw new Error("Both body and reason are required.");
      const q = state.quote;
      if (outcome === "ready" && !q) throw new Error("There is no quote yet. Call price_order first.");
      if (outcome === "ready" && q.issues.length) throw new Error(`This quote cannot be marked ready: ${q.issues.map((i) => i.text).join("; ")}.`);
      if (outcome === "question" && !body.includes("?")) throw new Error("A question outcome must ask the customer something.");
      const allowed = new Set([...state.seenPrices, RULES.freeDeliveryFrom, RULES.deliveryFee]);
      if (q) [q.subtotal, q.delivery, q.total, ...q.lines.flatMap((l) => [l.list, l.unit, l.total])].forEach((n) => allowed.add(n));
      for (const [figure, digits] of body.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)/g))
        if (!allowed.has(Math.round(Number(digits.replace(/,/g, "")) * 100))) throw new Error(`${figure} does not come from the catalog or the quote.`);
      if (outcome === "ready")
        for (const [figure, n] of body.matchAll(/(\d+(?:\.\d+)?)\s?%/g))
          if (Number(n) !== q.discount) throw new Error(`${figure} is not this account's discount.`);
      state.reply = { outcome, reason: reason.trim(), body: body.trim() };
      return { accepted: true };
    },
  };

  // Every call goes through here, so the screen can show exactly what happened.
  const call = (name, input, onStep = () => {}) => {
    try {
      if (!Object.hasOwn(run, name)) throw new Error(`Unknown tool ${name}.`);
      const output = run[name](input ?? {});
      onStep({ name, input, output, ok: true });
      return output;
    } catch (error) {
      onStep({ name, input, output: error.message, ok: false });
      throw error;
    }
  };
  return { state, call };
}
