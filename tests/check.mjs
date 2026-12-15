// Dev-only checks for index.html. The app never loads this file.
//
//   node tests/check.mjs
//
// 1. Every <script> in index.html parses (including the inert text/plain jsPDF one).
// 2. The app script runs in a Node sandbox with React and the browser stubbed out,
//    and its pure functions are checked: totals, mergeSaved, applyOverrides, kit
//    value, pdfSafe, file names and the backup merge rules.
//
// Exits non-zero on any failure. Run it before every push (see CLAUDE.md).

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, "..", "index.html"), "utf8");

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    const r = fn();
    if (r === false) throw new Error("returned false");
    passed++;
  } catch (e) {
    failures.push(`${name}: ${e.message}`);
  }
}
function eq(actual, expected, what = "") {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${what ? what + ": " : ""}expected ${b}, got ${a}`);
}

// ── 1. Parse every script ────────────────────────────────────────────────
const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)].map((m, i) => ({ i, attrs: m[1], body: m[2] }));
check("index.html has scripts", () => scripts.length >= 4);
for (const s of scripts) {
  check(`script ${s.i}${/text\/plain/.test(s.attrs) ? " (text/plain)" : ""} parses`, () => {
    new vm.Script(s.body, { filename: `index.html#script${s.i}` });
  });
}
const app = scripts.find(s => !/type=/.test(s.attrs) && s.body.includes("function QuoteGenerator"));
check("found the app script", () => !!app);
if (!app) finish();

// ── 2. Run the app script with the browser stubbed out ────────────────────
const store = new Map();
const localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: k => void store.delete(k),
  clear: () => store.clear(),
  key: i => [...store.keys()][i] ?? null,
  get length() { return store.size; }
};
const noop = () => {};
const React = {
  createElement: () => null, memo: f => f, Fragment: "Fragment", cloneElement: x => x,
  useState: noop, useEffect: noop, useMemo: noop, useRef: noop, useCallback: noop, useLayoutEffect: noop
};
const sandbox = {
  React,
  ReactDOM: { createRoot: () => ({ render: noop }) },
  localStorage,
  navigator: {},
  document: { addEventListener: noop, removeEventListener: noop, getElementById: () => ({}), documentElement: { style: { setProperty: noop } } },
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  addEventListener: noop, removeEventListener: noop,
  setTimeout, clearTimeout, console, URL, Blob: globalThis.Blob, File: globalThis.File
};
sandbox.window = sandbox;
vm.createContext(sandbox);
const EXPORTS = ["APP_VERSION", "APP_UPDATED", "QUOTE_VERSION", "CATALOG_DEFAULT", "emptyQuote", "computeTotals", "mergeSaved", "applyOverrides",
  "pdfSafe", "pdfFileName", "money", "todayStr", "buildBackup", "parseBackup", "planRestore", "readAllAlq"];
let A = null;
check("app script runs in Node", () => {
  vm.runInContext(`${app.body}\n;globalThis.__app = { ${EXPORTS.join(", ")} };`, sandbox, { filename: "index.html#app" });
  A = sandbox.__app;
});
if (!A) finish();

const C = A.CATALOG_DEFAULT;
const fresh = () => A.emptyQuote(C, true);
const round = n => Math.round(n * 100) / 100;
const pence = n => Math.abs(Math.round(n * 100) - n * 100) < 1e-6;

// Version stamp
check("APP_VERSION is YYYY-MM-DD.N and APP_UPDATED is its date", () => {
  if (!/^\d{4}-\d{2}-\d{2}\.\d+$/.test(A.APP_VERSION)) throw new Error(`APP_VERSION "${A.APP_VERSION}"`);
  eq(A.APP_UPDATED, A.APP_VERSION.split(".")[0], "APP_UPDATED");
});

// Totals
check("fresh quote: gaffer off by default at £585", () => {
  const q = fresh();
  eq([q.gafferDays, q.gafferRate], [0, 585]);
  eq(A.computeTotals(q, C).gaffer, 0, "gaffer total");
});
check("fresh quote total is £779.90", () => eq(A.computeTotals(fresh(), C).grandTotal, 779.9));
check("kit value of a default quote is £24,183.00", () => eq(A.money(A.computeTotals(fresh(), C).kitValue), "£24,183.00"));
check("discount rounds to whole pence and adds up", () => {
  for (const pct of [12.5, 33, 37.3, 41.7]) {
    const q = fresh();
    q.discountPct = pct;
    q.items["lights-custom-x"] = { section: "lights", name: "ODD", price: 10.05, days: 3, qty: 7, custom: true };
    const t = A.computeTotals(q, C);
    if (!pence(t.discountAmount) || !pence(t.kitAfterDiscount) || !pence(t.grandTotal)) throw new Error(`${pct}%: not whole pence`);
    eq(round(t.kitAfterDiscount + t.discountAmount), round(t.discountable), `${pct}%: kit after + discount`);
    eq(t.grandTotal, round(t.kitAfterDiscount + t.nonDiscountable), `${pct}%: grand total`);
  }
});
check("locked total: grand total is the locked figure", () => {
  const q = fresh();
  q.targetTotalOverride = 700;
  const t = A.computeTotals(q, C);
  eq(t.grandTotal, 700);
  eq(round(t.kitAfterDiscount + t.nonDiscountable), 700, "kit after + services");
  if (!pence(t.discountAmount)) throw new Error("discount not whole pence");
});
check("consumables are always 1 day", () => {
  const q = fresh();
  const id = Object.keys(q.items).find(k => q.items[k].section === "consumables" && q.items[k].name === "BLACK WRAP");
  q.items[id] = { ...q.items[id], qty: 3, days: 5 };
  const t = A.computeTotals(q, C);
  eq(t.consumablesPicked, q.items[id].price * 3);
});

// mergeSaved with an old saved quote
check("mergeSaved: old saved quote keeps its lines, gaffer and gains new catalogue items", () => {
  const old = { version: 1, jobName: "Old Job", discountPct: 25, gafferDays: 2, gafferRate: 568, vanDays: 1, vanRate: 110,
    items: { "x": { section: "stands", name: "C-STAND 40\" COMPLETE", price: 4, days: 2, qty: 5 },
      "y": { section: "lights", name: "A LAMP WE NO LONGER STOCK", price: 30, days: 1, qty: 0 },
      "z": { section: "lights", name: "HIRED IN", price: 50, days: 1, qty: 2, custom: true } } };
  const m = A.mergeSaved(C, old);
  const items = Object.values(m.items);
  const cstand = items.find(i => i.name === "C-STAND 40\" COMPLETE");
  eq([cstand.qty, cstand.days], [5, 2], "c-stand line");
  eq([m.gafferDays, m.gafferRate], [2, 568], "gaffer");
  eq(m.jobName, "Old Job");
  if (items.some(i => i.name === "A LAMP WE NO LONGER STOCK")) throw new Error("removed qty-0 item came back");
  if (!items.some(i => i.custom && i.name === "HIRED IN")) throw new Error("custom item lost");
  const catalogueCount = Object.values(C).reduce((n, s) => n + s.items.length, 0);
  eq(items.filter(i => !i.custom).length, catalogueCount, "every catalogue item present");
});

// applyOverrides with old-shape overrides (no valueEdits)
check("applyOverrides: old overrides without valueEdits", () => {
  const cat = A.applyOverrides(C, { priceEdits: { "lights:PAR CAN": 13 }, additions: [{ section: "lights", name: "OLD ADD", price: 5 }], removals: [] });
  eq(cat.lights.items.find(i => i.name === "PAR CAN").price, 13, "price edit");
  if (!cat.lights.items.some(i => i.name === "OLD ADD")) throw new Error("addition missing");
  eq(A.money(A.computeTotals(A.emptyQuote(cat, true), cat).kitValue), "£24,183.00", "kit value unchanged");
});

// pdfSafe
const ch = n => String.fromCharCode(n);
check("pdfSafe maps typographic characters and drops the rest", () => {
  eq(A.pdfSafe("A " + ch(0x2192) + " B"), "A -> B");
  eq(A.pdfSafe(ch(0x201C) + "quoted" + ch(0x201D) + " it" + ch(0x2019) + "s" + ch(0x2026)), "\"quoted\" it's...");
  eq(A.pdfSafe("caf" + ch(0xE9) + " " + ch(0x2013) + " " + ch(0x2014) + " " + ch(0x20AC) + "5"), "caf" + ch(0xE9) + " " + ch(0x2013) + " " + ch(0x2014) + " " + ch(0x20AC) + "5");
  eq(A.pdfSafe("a" + ch(0xA0) + "b"), "a b", "no-break space");
  eq(A.pdfSafe("ok " + String.fromCodePoint(0x1F600)), "ok ", "emoji dropped");
  eq(A.pdfSafe(null), "");
});

// File names
check("file names", () => {
  eq(A.pdfFileName({ jobName: "Dove Commercial", quoteNumber: "ALQ-2026-014" }), "ALQ-2026-014 Dove Commercial.pdf");
  eq(A.pdfFileName({ jobName: "Dove Commercial", quoteNumber: "ALQ-2026-014" }, true), "ALQ-2026-014 Dove Commercial kit list.pdf");
  eq(A.pdfFileName({ jobName: "A/B: Test?", quoteNumber: null }), "A B Test.pdf");
  eq(A.pdfFileName({ jobName: "", quoteNumber: "ALQ-2026-001" }), `Quote ${A.todayStr()}.pdf`);
  eq(A.pdfFileName({ jobName: "  " }, true), `Kit list ${A.todayStr()}.pdf`);
});

// Backup format and merge rules
const savedQuote = (name, number) => JSON.stringify({ ...fresh(), jobName: name, quoteNumber: number });
function deviceA() {
  return {
    "alq:saved:a1": savedQuote("Job A1", "ALQ-2026-004"),
    "alq:saved:a2": savedQuote("Job A2", "ALQ-2026-005"),
    "alq:savedIndex": JSON.stringify([{ id: "a2", name: "Job A2", date: "2026-12-10T10:00:00.000Z", total: 1 }, { id: "a1", name: "Job A1", date: "2026-12-01T10:00:00.000Z", total: 1 }]),
    "alq:quoteCounter:2026": "5", "alq:quoteCounter:2025": "31",
    "alq:brandName": "Brand A", "alq:quoteNumberPrefix": "AAA", "alq:showKitValue": "0",
    "alq:catalogOverrides": JSON.stringify({ priceEdits: { "lights:PAR CAN": 13 }, additions: [], removals: [] }),
    "alq:currentDraft": savedQuote("Draft A", null), "alq:recentIds": JSON.stringify(["a1"])
  };
}
const asBackup = data => A.buildBackup(data, new Date("2026-10-03T09:00:00Z"));
const apply = (local, plan) => { const next = { ...local }; plan.writes.forEach(([k, v]) => (next[k] = v)); return next; };
check("backup: format, raw strings", () => {
  const data = deviceA();
  const b = asBackup(data);
  eq([b.app, b.backupVersion, b.exportedAt, b.quoteVersion], ["alq", 1, "2026-10-03T09:00:00.000Z", A.QUOTE_VERSION]);
  eq(b.data, data, "data is the raw strings");
});
check("backup: readAllAlq collects only alq: keys", () => {
  store.clear();
  store.set("alq:brandName", "X"); store.set("other", "Y");
  eq(A.readAllAlq(), { "alq:brandName": "X" });
  store.clear();
});
check("restore: parseBackup rejects bad files", () => {
  const bad = ["nope", JSON.stringify({ app: "x", backupVersion: 1, data: {} }), JSON.stringify({ app: "alq", backupVersion: 2, data: {} }),
    JSON.stringify({ app: "alq", backupVersion: 1, data: { "evil": "1" } }), JSON.stringify({ app: "alq", backupVersion: 1, data: { "alq:brandName": 5 } }),
    JSON.stringify({ app: "alq", backupVersion: 1, data: [] })];
  bad.forEach((t, i) => { if (!A.parseBackup(t).error) throw new Error(`bad file ${i} accepted`); });
  if (A.parseBackup(JSON.stringify(asBackup(deviceA()))).error) throw new Error("good file rejected");
});
check("restore onto an empty device brings everything back except draft and recents", () => {
  const plan = A.planRestore({}, asBackup(deviceA()));
  const after = apply({}, plan);
  eq(plan.added, 2, "added");
  eq(JSON.parse(after["alq:savedIndex"]).map(e => e.id), ["a2", "a1"], "index");
  eq([after["alq:quoteCounter:2026"], after["alq:quoteCounter:2025"], after["alq:brandName"], after["alq:quoteNumberPrefix"], after["alq:showKitValue"]], ["5", "31", "Brand A", "AAA", "0"]);
  if ("alq:currentDraft" in after || "alq:recentIds" in after) throw new Error("draft or recents written");
});
check("restore twice: nothing new the second time", () => {
  const once = apply({}, A.planRestore({}, asBackup(deviceA())));
  const plan = A.planRestore(once, asBackup(deviceA()));
  eq([plan.writes.length, plan.added, plan.kept], [0, 0, []]);
});
check("restore onto a device with its own quotes: both sets, counters at the max, its settings kept", () => {
  const local = {
    "alq:saved:b1": savedQuote("Job B1", null), "alq:saved:a1": savedQuote("B's own a1", null),
    "alq:savedIndex": JSON.stringify([{ id: "b1", name: "Job B1", date: "2026-12-05T10:00:00.000Z", total: 1 }, { id: "a1", name: "B's own a1", date: "2026-11-01T10:00:00.000Z", total: 1 }]),
    "alq:quoteCounter:2026": "9", "alq:brandName": "Brand B", "alq:currentDraft": "draft B", "alq:recentIds": "[\"b1\"]",
    "alq:catalogOverrides": JSON.stringify({ priceEdits: {}, additions: [], removals: [] })
  };
  const plan = A.planRestore(local, asBackup(deviceA()));
  const after = apply(local, plan);
  eq(plan.added, 1, "added");
  eq(JSON.parse(after["alq:savedIndex"]).map(e => e.id), ["a2", "b1", "a1"], "index newest first");
  eq(JSON.parse(after["alq:saved:a1"]).jobName, "B's own a1", "existing id not overwritten");
  eq([after["alq:quoteCounter:2026"], after["alq:quoteCounter:2025"]], ["9", "31"], "counters");
  eq(after["alq:brandName"], "Brand B", "brand kept");
  eq(after["alq:quoteNumberPrefix"], "AAA", "prefix filled in");
  eq(JSON.parse(after["alq:catalogOverrides"]).priceEdits, { "lights:PAR CAN": 13 }, "empty overrides filled in");
  eq(plan.kept, ["brand name"], "kept list");
  eq([after["alq:currentDraft"], after["alq:recentIds"]], ["draft B", "[\"b1\"]"], "draft and recents untouched");
  const order = plan.writes.map(w => w[0]);
  if (order.indexOf("alq:savedIndex") < order.indexOf("alq:saved:a2")) throw new Error("index written before the quote");
});

finish();

function finish() {
  if (failures.length) {
    console.error(`\n${failures.length} check(s) FAILED:\n`);
    failures.forEach(f => console.error("  ✗ " + f));
    console.error(`\n${passed} passed.`);
    process.exit(1);
  }
  console.log(`All ${passed} checks passed.`);
  process.exit(0);
}
