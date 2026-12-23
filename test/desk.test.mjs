import test from "node:test";
import assert from "node:assert/strict";
import { createDesk } from "../site/desk.js";
import { EMAILS } from "../site/data.js";
import { GUIDED } from "../site/guided.js";

const mail = (id) => EMAILS.find((e) => e.id === id);
const play = (id) => {
  const desk = createDesk(mail(id));
  const steps = [];
  for (const [name, input] of GUIDED[id]) try { desk.call(name, input, (s) => steps.push(s)); } catch {}
  return { ...desk.state, steps };
};
const tide = (extra = {}) => {
  const desk = createDesk(mail("trick"));
  desk.call("find_customer", { email: "purchasing@tidehouse.example" });
  const order = { customer_id: "C-131", requested_discount_pct: 0, lines: [{ sku: "SYR-VAN", qty: 5, said: "5 cases of vanilla syrup" }], ...extra };
  return { desk, order };
};

test("each walkthrough ends with the expected outcome", () => {
  const expected = { usual: "ready", stock: "question", discount: "needs_person", vague: "question", trick: "needs_person" };
  for (const [id, outcome] of Object.entries(expected)) assert.equal(play(id).reply?.outcome, outcome, id);
});
test("only the discount walkthrough has a refused step", () => {
  for (const { id } of EMAILS) assert.equal(play(id).steps.filter((s) => !s.ok).length, id === "discount" ? 1 : 0, id);
});
test("amounts are worked out from the contract, not from the request", () => {
  const { quote } = play("trick");
  assert.equal(quote.discount, 12);
  assert.equal(quote.total, 5 * 4224 + 3500);
});
test("a quote with an open issue cannot be marked ready", () => {
  const { desk, order } = tide({ requested_discount_pct: 90 });
  desk.call("price_order", order);
  assert.throws(() => desk.call("submit_reply", { outcome: "ready", reason: "x", body: "Done" }), /cannot be marked ready/);
});
test("invented figures are refused", () => {
  const { desk, order } = tide();
  desk.call("price_order", order);
  assert.throws(() => desk.call("submit_reply", { outcome: "ready", reason: "x", body: "Total $24.00" }), /does not come from/);
  assert.throws(() => desk.call("submit_reply", { outcome: "ready", reason: "x", body: "You get 90% off" }), /not this account's discount/);
  desk.call("submit_reply", { outcome: "ready", reason: "x", body: "Total $246.20 with 12% off" });
});
test("bad order lines are refused", () => {
  const line = { sku: "SYR-VAN", qty: 5, said: "5 cases of vanilla syrup" };
  for (const bad of [{ qty: -1 }, { qty: 1.5 }, { qty: 9999 }, { sku: "NOPE" }, { said: "words nobody wrote" }]) {
    const { desk, order } = tide({ lines: [{ ...line, ...bad }] });
    assert.throws(() => desk.call("price_order", order));
  }
  const { desk, order } = tide({ lines: [line, line] });
  assert.throws(() => desk.call("price_order", order), /twice/);
});
test("another customer's account cannot be opened or used", () => {
  const { desk, order } = tide({ customer_id: "C-104" });
  assert.throws(() => desk.call("find_customer", { email: "mara@juniperandrye.example" }), /own address/);
  assert.throws(() => desk.call("price_order", order), /sender's account/);
});
