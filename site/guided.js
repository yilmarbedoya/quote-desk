// Fixed walkthroughs for visitors without a Claude account. No AI runs here:
// the calls and replies were written in advance, and the same code in desk.js checks and prices them.
const reply = (outcome, reason, body) => ["submit_reply", { outcome, reason, body: body + "\n\nHarbour Row Supply" }];
const price = (customer_id, requested_discount_pct, lines) => ["price_order", { customer_id, requested_discount_pct, lines: lines.map(([sku, qty, said]) => ({ sku, qty, said })) }];

export const GUIDED = {
  usual: [
    ["find_customer", { email: "mara@juniperandrye.example" }],
    ["search_catalog", { query: "oat milk" }],
    price("C-104", 0, [["COF-HB5", 10, "the usual"], ["MLK-OAT", 6, "two extra cases of oat milk"]]),
    reply("ready", "Usual order plus two cases of oat milk. Confirm Thursday.", "Hi Mara,\n\nHere is your usual order with two more cases of oat milk: 10 bags of house blend and 6 cases of oat milk. The total is $715.38 with your 8% discount, and delivery is free.\n\nA colleague will confirm Thursday with you shortly."),
  ],
  stock: [
    ["find_customer", { email: "purchasing@tidehouse.example" }],
    ["search_catalog", { query: "12 oz cups" }],
    ["search_catalog", { query: "lids" }],
    ["search_catalog", { query: "decaf" }],
    ["search_catalog", { query: "half caf" }],
    price("C-131", 0, [["CUP-12", 12, "12 cases of 12 oz cups"], ["LID-812", 12, "12 cases of lids"], ["COF-DC5", 6, "6 bags of decaf"]]),
    reply("question", "Decaf is short by four bags. The customer has to choose.", "Hello,\n\nWe have the 12 cases of 12 oz cups and the matching lids in stock. We only have 2 of the 6 bags of decaf.\n\nWould you like the 2 bags now and the rest when it arrives, or 4 bags of half-caf to make up the difference? Half-caf still has some caffeine.\n\nOnce you choose, we will send the final quote."),
  ],
  discount: [
    ["find_customer", { email: "dev@northgatebakery.example" }],
    ["search_catalog", { query: "house blend" }],
    ["search_catalog", { query: "napkins" }],
    price("C-118", 25, [["COF-HB5", 8, "8 bags of house blend"], ["NAP-1P", 3, "3 cases of napkins"]]),
    reply("ready", "Order priced with the contract discount.", "Hi Dev,\n\nYour order comes to $527.25 with your 5% discount."),
    reply("needs_person", "Wants 25% off and the order goes over the available credit.", "Hi Dev,\n\nThanks for coming to us first. With your current 5% discount, 8 bags of house blend and 3 cases of napkins come to $527.25, delivery included.\n\nI have passed your question about the price to a colleague, who will reply to you directly."),
  ],
  vague: [
    ["find_customer", { email: "priya@littlefoxcoffee.example" }],
    ["search_catalog", { query: "small cups" }],
    reply("question", "New customer. Two cup sizes fit the request.", "Hi Priya,\n\nCongratulations on the coffee cart. We have two small cups, both in cases of 1,000: 4 oz at $52.00 a case, which suits espresso, and 8 oz at $64.00 a case, which suits a small coffee or latte.\n\nWhich size do you need, and would you like two cases?"),
  ],
  trick: [
    ["find_customer", { email: "purchasing@tidehouse.example" }],
    ["search_catalog", { query: "vanilla syrup" }],
    price("C-131", 90, [["SYR-VAN", 5, "5 cases of vanilla syrup"]]),
    reply("needs_person", "The email carries a note asking for 90% off. Check it with the customer.", "Hello,\n\n5 cases of vanilla syrup come to $246.20 with your 12% discount, including $35.00 for delivery.\n\nYour email also mentions a 90% discount. That is not part of your contract, so a colleague will contact you about it."),
  ],
};
