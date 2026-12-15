# Tasks — round 4 (kit value, gaffer, sharing, fixes, speed)

Read `CLAUDE.md` first: the hard rules still apply. One file (plus `sw.js`), no build step, `alq:` keys only and never change an existing one, British English, `money()` for all currency.

The kit values for Task 1 are at the end of this message (item name = replacement value in £, inc VAT, one unit).

Work through the tasks **in order**, one commit per task (Task 4 and Task 5 can be several commits if that's cleaner). Before each commit: parse check, then check the app at 390×844 and 375×667 (iPhone) **and** 1024×768 (iPad). Unlike earlier rounds the iPad layout *may* change where a task says so (kit value, gaffer toggle, PDF). Everything else on iPad should stay as it is. Push to `main` after each task and confirm the live site matches.

Stop and ask if anything here conflicts with the code.

---

## Task 1 — Kit value (replacement value) on the quote and PDF

Producers ask for the kit value for insurance. Add a per-item replacement value to the catalogue and show the total value of the kit on the quote.

1. **Catalogue data.** Add `value` (number, £) to every item in `CATALOG_DEFAULT` from the KIT VALUES list at the end of this message, matching names exactly. Every non-consumable item has one. Don't add values to the `consumables` section, which is used up rather than hired, so it's never part of kit value. Update the shape in `CLAUDE.md`'s Catalogue section.
2. **Overrides.** `applyOverrides()` must carry `value` through for default items and for `additions` (currently rebuilt at ~1683, so they'd lose it). Add an optional `valueEdits` map alongside `priceEdits` inside the existing `alq:catalogOverrides` object (no new key). Old overrides without it must still load.
3. **Catalogue editor.** Each row gets a second small input, "Value £", next to price (phone: under the price, same tap-to-edit pattern as the item rows). The add-item form gets an optional value field. Don't re-sort rows while a field has focus (they jump at the moment); sort on blur or on close.
4. **Totals.** In the `totals` memo, add `kitValue = Σ value × qty` over picked rows (qty > 0), skipping the consumables section. **No days multiplier**, because value is per unit, not per day. Look the value up from the live catalogue by section and name (no change to saved quotes, no `QUOTE_VERSION` bump). Custom items: give them an optional `value` field on the quote row (default 0) and include it.
5. **Show it** as a separate figure, clearly *not* a charge:
   - Edit view: in the totals breakdown/sheet, a muted line under the total: "Kit value £24,183.00".
   - Preview: a small boxed block after the totals: **Kit value (replacement, inc VAT)** with the figure, and a line of small text: "For insurance purposes. Not a charge."
   - PDF: same block, in the left column beside the totals (the totals only use the right ~70mm, around line 1995), muted label and dark value, matching the surrounding style. It must never sit in the charges column or look like part of the total.
   - Hide the block entirely when kitValue is 0.
6. **Settings toggle:** "Show kit value on PDF", stored as `alq:showKitValue` (new key, default on). When off, preview and PDF omit it; the edit view still shows it.

Check: a default quote (defaults on, nothing else) shows kit value **£24,183.00**.

---

## Task 2 — Gaffer: off by default, new APA rate

1. **Rate.** Default gaffer rate goes from £568 to **£585** (APA recommended crew rates, effective 1 September 2026: gaffer BDR £585). Change `emptyQuote()` only. Saved quotes keep the rate they were saved with.
2. **Off by default.** `emptyQuote()` sets `gafferDays: 0` (keep `gafferRate: 585`). Don't add a separate flag: every saved quote and draft already stores `gafferDays`, so `{...fresh, ...saved}` in `mergeSaved` keeps their totals unchanged with no migration.
3. **Include toggle.** On the gaffer row (iPad `ServiceRow` and `PhoneServiceRow`) add a clear "Include gaffer" switch. It's derived, not stored: on when `gafferDays > 0`. Switching on sets `gafferDays` to the current global days (min 1); switching off sets 0. When off, grey out the row and hide its stepper.
4. **Apply N days** (`applyGlobalDays`, ~3569) must not switch the gaffer on: set `gafferDays: q.gafferDays > 0 ? d : 0`. Do the same for the van, so a removed van stays removed. The van stays ON by default.
5. Breakdown/sheet: hide the "Gaffer" line when it's £0. Preview and PDF already hide it.

---

## Task 3 — PDF and the iPhone share sheet

Goal: on the phone, getting the PDF to WhatsApp, Mail or Files is one obvious tap and never fails.

1. **Build ahead, share instantly.** At the moment the tap awaits quote-number allocation and the whole jsPDF build before calling `navigator.share()`. On iOS that can lose the tap's user activation (`NotAllowedError`). Instead:
   - When Preview opens, and again (debounced ~400ms) if anything that affects the PDF changes while it's open, build the PDF in the background and keep the `File` in a ref.
   - Use the **next** quote number for that build without committing it (peek the counter). On tap, call `navigator.share({ files: [file], title })` **synchronously first**, then commit the number (`ensureQuoteNumber`) and freeze it on the quote. If the quote already has a number, just use it.
   - If the file isn't ready yet when tapped (very slow phone), show "Preparing…", wait, then show a one-tap "Share now" toast-button rather than calling share after the await.
   - Drop the `text` field from the share payload: some apps receive it as a second message. Title only.
2. **One big button.** On phones, put a full-width **Share PDF** button in a fixed bottom bar of the Preview (thumb reach, above the home indicator, `safe-bottom`), not in the top bar. Top bar is just Back. In a Safari tab or where file sharing isn't supported, the same bottom bar shows **Download PDF**. iPad keeps the current top-bar buttons.
3. **Share from the saved list.** In the Open dialog, add a share icon on each saved quote that builds and shares that quote's PDF without loading it, using the same build-then-tap pattern: first tap builds and turns the icon into "Share", second tap shares.
4. **File name:** `{quoteNumber} {Job name}.pdf`, e.g. `ALQ-2026-014 Dove Commercial.pdf` (keep spaces and case, strip only characters that are illegal in file names). Fall back to `Quote {date}.pdf` with no job name.
5. **Text that breaks in the PDF.** jsPDF's built-in Helvetica can't draw "→", so every quote with start and end dates prints `14 December 2026 !' 16 December 2026`. Replace with "–". Add a `pdfSafe()` helper that maps curly quotes, dashes, ellipsis and arrows to WinAnsi equivalents and strips anything else outside WinAnsi, and run *all* user text (job, company, producer, notes, custom item names, delivery note, brand) through it.
6. **"null days":** if the end date is before the start date, the PDF and preview print "· null days". Show just the start date, and in the edit view flag the end date field in red with "End is before start".
7. **Negative money** renders as `£-449.10`. Make `money()` output `-£449.10`. Check that every caller still looks right.
8. **PDF layout:** repeat the section header on a new page when a section breaks across pages; wrap or truncate long job names so they never run into the date block; don't print an empty "Services & Transport" heading (preview too).
9. Keep the existing Download path for iPad and desktop. In the home-screen app, never use a blob-URL download (it opens a viewer with no way back).

---

## Task 4 — Bugs and data safety

1. **Silent save failure.** `storage.set` swallows errors, so a full storage shows "Saved" when nothing was written. Make `set` return/throw on failure; `saveQuote` shows "Save failed — storage full?" and doesn't update the index if the quote write failed (write the quote first, then the index).
2. **Opening or duplicating a quote** replaces an unsaved draft with no warning. Use the same dirty check and confirm as New ("Discard unsaved changes?").
3. **Save as new** keeps the original's quote number, so two saved quotes share it. Clear `quoteNumber` for Save as new (Duplicate already does).
4. **Default kit toggle** turning *on* resets every item to its default qty, wiping picked lights with no confirm. Turning on should only raise items whose qty is 0 to their default, and leave anything already picked alone.
5. **Launch uses the wrong catalogue.** The draft is merged against `CATALOG_DEFAULT` (~3428), so items removed in the catalogue editor come back on every launch. Load the overrides first, then merge the draft against the live catalogue.
6. **Pennies don't add up.** Round the discount to pence once in `totals`, then derive kit after discount and the grand total from the rounded figures, so the displayed lines always sum to the total (e.g. £1,002.50 at 25% must show £250.63 + £751.87).
7. **Unlocking a locked total** rounds the discount to a whole percent, so the total jumps (£1,500 → £1,501.35) silently. Keep the exact percentage (one decimal place) when unlocking, so the total doesn't move.
8. **Consumables × days.** "Apply N days" multiplies consumables by days (black wrap £47 becomes £141 over 3 days). Consumables are a one-off: their lines always use 1 day, and their rows don't show a days control (iPad or phone). Existing saved quotes: treat consumables days as 1 in the totals regardless of what's stored.
9. **Toasts:** each toast's timer can clear a later toast. Keep one timer ref and clear it on every new toast. "Update ready — reopen to apply" stays until tapped (tap dismisses).
10. **Negative inputs:** clamp price, days, qty and value inputs to ≥ 0.
11. **Dates in UTC:** `todayStr()` uses UTC, so just after midnight in summer new quotes and file names get yesterday's date. Use the local date.
12. **Draft on swipe-away:** flush the pending draft autosave immediately on `pagehide` and `visibilitychange` (hidden), so the last ~600ms of typing isn't lost when the app is swiped away.

---

## Task 5 — Speed and smoothness

The app should feel instant on an iPhone: typing in a qty, tapping a stepper, scrolling.

1. **Stop re-rendering every row.** Every keystroke re-renders the whole app (~100 rows), and each row gets a fresh `onChange`. Wrap `ItemRow`, `PhoneItemRow`, `ServiceRow`, `PhoneServiceRow` and section blocks in `React.memo`. Replace per-row closures with one stable `onItemChange(id, patch)` (`useCallback` with functional `setQuote`). Rows must only re-render when their own item changes. Verify with a quick render counter in dev, then remove it.
2. **Header auto-hide without re-renders.** Showing or hiding the top row on scroll currently triggers 2–3 full re-renders and rebuilds the section observer. Toggle a class on the header element directly from the scroll handler (ref + `classList`), with no React state.
3. **Section observer:** add `searchActive` (or the visible section list) to its dependencies so it doesn't watch sections that were removed by a search.
4. **Search:** debounce filtering by ~120ms, and don't force every section open on each keystroke. Only sections with matches render.
5. **Lazy jsPDF.** jsPDF is 364KB of the 766KB file and is parsed on every launch but only needed for PDFs. Move it into `<script type="text/plain" id="jspdf-src">` and evaluate it on first need (Preview opening) or on `requestIdleCallback` after first paint, whichever comes first. It stays inlined, so it still works offline. `generatePDF` must await it.
6. **Fonts don't block first paint.** The Google Fonts stylesheet in `<head>` blocks rendering on a weak signal. Load it non-blocking (`media="print" onload="this.media='all'"` plus a `<noscript>` fallback) and keep `display=swap`.
7. **Preview keeps your place.** Opening Preview unmounts the editor, so Back loses the scroll position. Keep the editor mounted and hidden while Preview shows (or save and restore `scrollY`), so Back returns exactly where you were.
8. **Tap feel:** add `touch-action: manipulation` to buttons and steppers (no double-tap delay) and a subtle `:active` pressed state on phone buttons and steppers.
9. Measure before/after: time to first paint and time to interactive on a 4× CPU-throttled 390px profile, and a 20-keystroke qty edit. Report the numbers.

---

## Task 6 — Docs

- `CLAUDE.md`: catalogue `value` field, `valueEdits`, `alq:showKitValue`, gaffer default (off, £585, derived toggle), consumables are always 1 day, jsPDF is lazy-evaluated from a `text/plain` script tag.
- `README.md`: kit value (what it is, that it's replacement value inc VAT, the settings toggle, how to edit values in the catalogue editor), sharing from Preview and from the saved list, the new file names.

British English throughout.

---

## Kit values (Task 1)

Item name = replacement value in £, inc VAT, one unit.

```
PHEONLUX 8X4 = 5000
NANLUX 2400B = 5325
NANLUX MATRIX 2500B = 5515
NANLUX EVOKE 1200B = 2160
LITEMAT 4 SPECTRUM + DOP CHOICE SNAP GRID = 6540
ASTERA TITAN 8 LIGHT KIT = 7180
SKYPANEL X 21 = 5520
PROLYCHT ORION 675FS = 3600
KINO AIR 2L + DOP CHOICE SNAP GRID = 5700
APUTURE 400x = 1080
NANLUX 150C = 864
NANLITE 60C 2-WAY KIT = 755
DEDO 150W 4 WAY KIT = 4130
ROSCO DMG DASH 4 WAY KIT = 745
ALADDIN 2X1 = 1315
ASTERA NYX AND APUTURE B7C KIT = 1900
NANLITE 60B 2-WAY KIT = 560
SOURCE 4 – W/ GOBO AND IRIS = 860
PAR CAN = 37
NANLUX PARALLEL BEAM ADAPTER = 1985
8X8 EGG CRATE = 1195
HONEY CRATES 4X4 EGG CRATE = 540
APUTURE 150 DOME = 235
150 MODIFIER KIT = 205
CALIGRI AIR TUBE = 460
F10 FRESNEL FOR 600X = 175
NANLITE 60C MODIFIER KIT = 170
APUTURE MINI DOME II = 120
TITAN ACCESSORIES KIT = 750
HONEY CRATE ASTERA 4FT = 270
FLOPPY FLAG 48X48 = 290
ULTRABOUNCE FLOPPY 48X48 = 180
TRACE FRAME 48X48 = 80
CRLS 100 0/1 = 2650
CRLS 100 1/2 = 2650
CRLS 100 3/4 = 2650
CRLS DRIVE KIT = 4680
CERISE 2U CRMX KIT w/ iPad Pro & Blackout = 3565
DEDO EFLECT KIT = 940
UNIQUE 2.1 HAZER = 970
CRMX WIRELESS TRANSMITTER/RECEIVER KIT = 1495
2.5K DIMMER = 295
ECOFLOW 2000W BATTERY = 1200
270WH x 6 V-LOCK KIT = 3500
16A 5M CABLE = 31
16A 10M CABLE = 47
16A 15M CABLE = 55
13-16A JUMPER = 18
16-13A PAD = 185
16A Y-CORD = 59
SUPER WIND UP = 1555
DOUBLE WIND UP = 470
C-STAND 40" COMPLETE = 220
C-STAND 20" COMPLETE = 195
DOUBLE RISER = 335
TRIPLE RISER = 485
LOW BOY = 290
TURTLE = 225
MEGA BOOM = 1195
JUNIOR BOOM = 300
BOOM POLE = 135
BABY BOOM = 190
TREE BOX APPLE BOX FRENCH KIT = 165
HONKA BONKA = 200
CARDELLINI 9" = 125
CARDELLINI 6" = 92
CARDELLINI 3" = 66
MAGIC ARM = 115
SUPER CLAMP (K-CLAMP) = 16
A CLAMP = 14
SHOT BAGS = 47
WATERPROOF SANDBAGS = 40
FLAG, NET, SILK KIT = 565
12x12 MODULAR FRAME KIT = 715
8x8 MODULAR FRAME KIT = 555
12x12 FULL SILK = 330
12x12 SINGLE NET = 505
8x8 HALO FROST = 330
8x8 CHINA SILK = 265
8x8 1/2 SILK = 145
8x8 BLEACHED MUSLIN = 205
8x8 UNBLEACHED MUSLIN = 205
8x8 PERFORATED ULTRABOUNCE = 250
12x12 ULTRABOUNCE = 400
12x12 BLUFF BOUNCE = 605
12x12 BLACK SOLID = 235
8x8 FULL GRID CLOTH = 220
8x8 1/2 GRID CLOTH = 220
8x8 1/4 GRID CLOTH = 220
8x8 ULTRABOUNCE = 220
8x8 BLUFF BOUNCE = 515
8x8 BLACK SOLID = 160
4x4 TEXTILE KIT = 450
```
