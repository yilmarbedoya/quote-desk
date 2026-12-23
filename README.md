# Quote desk

An AI agent that reads an order email, prepares the quote and drafts the reply. A person approves every message.

![An email tries to trick the agent into a 90% discount; the rules stop it](docs/preview.gif)

[Open the walkthrough](https://yilmarbedoya.github.io/quote-desk/)

Harbour Row Supply, its customers and its prices are invented. Nothing is sent.

## What it shows

- The model reads the email and decides which steps to take.
- Code decides everything that must not go wrong: prices, discounts, stock, credit and access to accounts (`site/desk.js`).
- The model cannot mark a quote as ready while it has an open issue, or write an amount that is not in the catalog or the quote.
- Each quote line keeps the customer's exact words, so a person can check where it came from.
- The five sample emails include missing stock, a discount request, an unclear order and an attempt to trick the agent.

## Run it

Needs Node 22.9 or later.

```
npm install
npm start
```

Without a key, the page plays fixed walkthroughs: the replies were written in advance, and the rules and prices are calculated live. To run the agent, copy `.env.example` to `.env` and add an Anthropic API key. The key stays on the server.

Each live run is billed to that key. `RUNS_PER_DAY` and `RUNS_PER_HOUR_PER_VISITOR` cap the use, and set a spending limit in the Claude Console too. The counters live in memory. Behind a proxy, all visitors share one address, so adjust the visitor limit to the proxy you use.

## Test it

```
npm test
```

The tests use a stand-in for the Claude API. They check the rules and the server, not the quality of the model's answers. The agent has not been evaluated with live Claude runs yet.

## Files

| File | What it does |
| --- | --- |
| `site/desk.js` | Tools and rules |
| `site/prompt.js` | Instructions for the model |
| `site/data.js` | Invented catalog, customers and emails |
| `site/guided.js` | Fixed walkthroughs |
| `site/app.js` | The page |
| `server.mjs` | Web server and agent loop |

## License

MIT
