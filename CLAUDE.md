# CLAUDE.md — Big Al's Lighting Emporium Quote Builder

## What this is

A single-page quote generator for film lighting kit hire. Used on an iPhone (the iPad is
still supported), installed to the home screen from GitHub Pages. **`index.html` is the
entire application** — React, Tailwind and jsPDF are inlined into it; the only external
request is the Google Fonts stylesheet. There is no build step, no `npm install`, no
bundler, no framework scaffolding.

## Hard rules

- **Never split the app into multiple files, with one sanctioned exception: `sw.js`.**
  Self-containment is a feature, not an oversight. The app itself must keep working as a
  single `index.html` served from GitHub Pages. The lone exception is the service worker
  (`sw.js`) in the repo root — a service worker *must* be a separate same-origin script
  (it can't be inlined into the HTML or loaded from a blob URL), so offline support is
  impossible without it. That's the only file the app uses outside `index.html`; the rule
  holds for everything else.
- **The one other file allowed is `tests/check.mjs`** — a dev-only check script, run with
  Node on your machine. The app never loads it and must never depend on it. It exists so
  totals, merging and backup rules can be checked without a phone.
- **Never add a build step.** No Vite, no Webpack, no JSX transpilation at build time.
  The React inside is already compiled to `React.createElement(...)` calls — match that
  style when adding components. Do not introduce raw JSX.
- **Never use `localStorage` keys outside the `alq:` namespace**, and never change or
  remove an existing key. Doing so wipes saved quotes on the iPad, which are the only
  copy — they don't sync anywhere.
- **Never reorder or renumber `QUOTE_VERSION`** without writing a migration for older
  saved quotes.
- British English and `£` throughout. Money is rendered via the `money()` helper
  (`en-GB`, two decimals) — don't hand-roll currency formatting.

## Catalogue

`CATALOG_DEFAULT` (near the top of the script block) is the source of truth. Shape:

```js
sectionKey: {
  label: "Human readable",
  excludeFromDiscount: true,   // optional — consumables only
  items: [
    { name: "ITEM NAME IN CAPS", price: 24, value: 310, default: 2 }, // `default` = qty pre-filled
    { name: "PINNED ITEM", price: 125, value: 2650, pinned: true }    // optional — listed first
  ]
}
```

Sections in order: `lights`, `modifiers`, `effects`, `power`, `stands`, `booms`, `grip`,
`textiles`, `consumables`.

Conventions:

- Item names are **UPPERCASE**. Textiles are size-prefixed (`8x8 …`, `12x12 …`).
- Items are listed price-descending within a section, except `pinned` items, which go
  first in source order (e.g. the CRLS 100 units at the top of Effects). Whenever
  catalogue edits exist, `applyOverrides()` re-sorts by price at runtime, pinned first —
  so keep the source in the same order.
- `value` is the replacement value of **one unit** in £, inc VAT. Every item has one
  except `consumables` (used up, not hired). The quote's kit value is Σ value × qty —
  never × days — looked up from the live catalogue by section and name, so it isn't
  stored on saved quotes.
- `default` is the quantity pre-filled on a fresh quote. Omit it for items that aren't
  standard on a truck.
- Adding an item to `CATALOG_DEFAULT` is safe with existing saved quotes: user-side
  catalogue edits live separately in `alq:catalogOverrides` and merge on top via
  `applyOverrides()` (`priceEdits` / `valueEdits` / `additions` / `removals`).
- Removing or moving an item is safe too. When a quote opens, `mergeSaved()` carries a
  moved item's line to its new section, and drops a removed item unless it's actually on
  the quote (qty > 0) — every quote stores every catalogue item, so the qty-0 rows are
  just leftovers.

## Quote behaviour

- **Kit value** is shown under the total in the editor, and in a box on the preview and
  the PDF. The box (preview and PDF only) is controlled by `alq:showKitValue` (`"1"` /
  `"0"`, on by default; Settings → "Show kit value on PDF"). It is information for
  insurance, never part of the total.
- **Gaffer is off by default.** A fresh quote has `gafferDays: 0` and `gafferRate: 585`.
  The "Include gaffer" switch is derived, not stored: on means `gafferDays > 0`. Turning it
  on sets the days to the job's days; "Apply N days to all" leaves a 0-day gaffer or van
  at 0. Older saved quotes keep whatever rate and days they were saved with.
- **Consumables are always 1 day.** They're bought, not hired, so the line is
  price × qty whatever `days` says. Use `isOneOff()` / `lineTotal()` rather than
  multiplying by `days` yourself. Totals come from `computeTotals(quote, catalog)`, which
  rounds the discount to pence once.
- **jsPDF is lazy.** The library is inlined in a `<script type="text/plain" id="jspdf-src">`
  tag, so the browser doesn't parse it at launch. `loadJsPDF()` evaluates it once, on first
  need or when the app goes idle after first paint; `buildPDF()` awaits it. Don't turn the
  tag back into a normal script, and don't reference `window.jspdf` without `loadJsPDF()`.
- **Rows are memoised.** `KitSection`, `ItemRow` and `PhoneItemRow` are `React.memo`
  components fed by callbacks that never change identity (`updateItem(id, patch)`,
  `deleteItem(id)`). Passing them a fresh inline function re-renders every row on every
  keystroke. The phone header's auto-hide is a class toggled on the DOM, not React state,
  for the same reason.

## Storage keys added since the first release

All `alq:`, all new keys rather than changes to old ones:

- `alq:showKitValue` — `"1"` / `"0"`, the Settings switch for the kit value on the PDF.
- `alq:lastBackupAt` — ISO time of the last successful backup export. Drives "Last backup:"
  in Settings (amber when never, or more than 30 days ago).
- `alq:lastError` — `{ message, time, version }` of the most recent runtime error or
  unhandled promise rejection. Written by the failsafe script at the top of `<body>` (which
  also still catches startup failures), shown in Settings with Copy and Clear.

## Backup and restore

Settings → Backup exports every `alq:` key as raw strings (never re-serialised):

```json
{ "app": "alq", "backupVersion": 1, "exportedAt": "<ISO>", "quoteVersion": 3,
  "data": { "alq:savedIndex": "<raw string>", "alq:saved:<id>": "<raw string>", … } }
```

File name `Quotes backup YYYY-MM-DD.json`; shared with the share sheet on the phone (built
inside the tap, like the PDF), downloaded elsewhere. `parseBackup()` validates (JSON,
`app`, `backupVersion`, every key `alq:` and a string) and nothing unvalidated is written.
`planRestore(local, backup)` is pure and decides what gets written — **merge, never wipe**:

- Saved quotes: only ids not already in this device's `alq:savedIndex`; index entries
  merged by id, newest first; each quote is written before the index.
- `alq:quoteCounter:<year>`: the higher value per year.
- `alq:catalogOverrides`, `alq:brandName`, `alq:quoteNumberPrefix`, `alq:showKitValue`:
  the backup's only if this device has none (empty overrides count as none). If both
  differ, this device's is kept and the result toast says so.
- `alq:currentDraft`, `alq:recentIds` and any other key are never touched.

If you add a key, decide how a restore should treat it and add it to `planRestore()` and to
the backup checks in `tests/check.mjs`. Bump `backupVersion` only with a reader for the old one.

## Deployment

Push to `main` → GitHub Pages rebuilds in a minute or two. The home-screen app may need
a force-close and reopen to pick up changes. **Verify changes render before pushing** —
a syntax error in `index.html` is a white screen on set, with no console to check.

## When making changes

1. Say what you're changing and where before touching the file.
2. Prefer the smallest possible diff. This file is ~6,000 lines; don't reformat it.
3. After any edit, run **`node tests/check.mjs`**. It parses every script block (including
   the `text/plain` jsPDF one) and checks the pure logic: totals, `mergeSaved`,
   `applyOverrides`, kit value, `pdfSafe()`, file names and the backup merge rules. It
   exits non-zero on any failure. **Run it before every push.** Add a check when you
   change one of those.
4. Check layout changes at **390px** and **375px** (iPhone) and **1024px** (iPad). Phone-only layout lives
   behind `useIsPhone()` and the phone media query in the app's own `<style>` block; the
   iPad layout (≥640px, Tailwind's `sm:`) must not change. The inlined Tailwind build only
   contains classes that were already in use, so write a small named rule in `<style>`
   rather than a Tailwind utility that won't exist.
5. **Bump the version with every push to `main`.** `APP_VERSION` and `APP_UPDATED` sit at
   the top of the app script: `APP_VERSION = "YYYY-MM-DD.N"` (N counts pushes that day,
   from 1) and `APP_UPDATED = "YYYY-MM-DD"`, the same date. Settings shows them at the
   bottom, which is how anyone can tell on the phone whether an update has landed.
   `tests/check.mjs` fails if the two don't match.
6. Commit messages: short, imperative, lowercase. e.g. `add caligri air tube to modifiers`.
