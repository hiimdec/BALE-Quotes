# Tasks — round 5 (backup, small fixes, polish)

Hard rules in CLAUDE.md still apply: one file plus sw.js, no build step, `alq:` keys only and never change an existing one, British English, `money()` for currency.

---

## Task 1 — Backup and restore (do this first)

Saved quotes, catalogue edits and settings live only in the phone's local storage. If the phone is lost or the app is removed, they're gone. Add a backup.

1. **Settings → Backup** section with **Export backup** and **Restore from backup** buttons and a "Last backup: …" line.
2. **Export:** collect every `localStorage` key starting with `alq:` into
   `{ "app": "alq", "backupVersion": 1, "exportedAt": "<ISO>", "quoteVersion": <QUOTE_VERSION>, "data": { "<key>": "<raw string>", … } }`.
   Store raw strings, don't re-serialise. File name `Quotes backup YYYY-MM-DD.json`. On the phone, share it with the share sheet (Save to Files, AirDrop, Mail) using the same build-first-then-share-on-tap pattern as the PDF; download elsewhere. On success write `alq:lastBackupAt`.
3. **Restore:** hidden `<input type="file" accept="application/json,.json">`. Validate: valid JSON, `app === "alq"`, `backupVersion === 1`, every key starts with `alq:`. Reject anything else with a toast; never write unvalidated keys. Confirm first: "Add 23 quotes from a backup made 3 Oct 2026? Quotes on this phone are kept."
4. **Merge, never wipe:**
   - Saved quotes: add each `alq:saved:<id>` not already in this device's `alq:savedIndex`; merge index entries by id, newest first.
   - `alq:quoteCounter:<year>`: keep the higher value per year.
   - `alq:catalogOverrides`, `alq:brandName`, `alq:quoteNumberPrefix`, `alq:showKitValue`: take the backup's value only if this device has none. If both differ, keep this device's and say so in the result toast.
   - Never touch `alq:currentDraft` or `alq:recentIds`.
   - Reload the relevant React state afterwards (saved list, catalogue, brand, prefix, kit-value setting) without a relaunch. Toast: "Restored 23 quotes".
5. "Last backup: never" or older than 30 days shows in a muted warning colour. No pop-ups or nagging.
6. Call `navigator.storage?.persist?.()` once at startup (guarded, ignore the result).

Test: export, clear site data, restore → everything back. Restore twice → no duplicates. Restore onto a device with its own quotes → both sets, counters at the max.

---

## Task 2 — Small fixes

1. **Kit values:** `CERISE 2U CRMX KIT w/ iPad Pro & Blackout` value → **3865** (Cerise 2U ~£1,565 + iPad Pro 13" M5 256GB £1,499 + Blackout £800). `8x8 HALO FROST` value → **220** (Hi-Lite-style diffusion). Change `CATALOG_DEFAULT` only.
2. **Spelling:** every user-facing "Catalog" becomes "Catalogue" ("Catalogue editor", "Catalogue edits apply to…", etc.). Leave code identifiers alone.
3. **PDF item column:** the ITEM column is cramped and long names (e.g. "CERISE 2U CRMX KIT w/ iPad Pro & Blackout") crowd the numbers. Give ITEM more width (narrow the price/days/qty columns to fit their content) and wrap long names onto a second line inside the row rather than truncating or overlapping. Check with the longest catalogue names and a long custom item.

---

## Task 3 — Kit list PDF (no prices)

Gaffers, prep and insurers often want the kit list without the money.

1. In Preview, add a secondary action **Kit list** (phone: a smaller button beside Share PDF in the bottom bar; iPad: in the top bar).
2. It builds a second PDF: same header (brand, job, dates, quote number), then every picked item grouped by section with **qty** only, plus the custom items. No prices, discount or totals. At the end, the kit value block if the setting is on.
3. File name: `{quoteNumber} {Job name} kit list.pdf`. Same build-first-then-share-on-tap pattern as the quote PDF.

---

## Task 4 — Editing comfort

1. **Picked only.** A toggle next to the search box: "Picked only". When on, every section shows only rows with qty > 0 (plus custom items), and empty sections are hidden. Remember it in memory only (no new key). Search still works within it.
2. **Undo delete.** Deleting a saved quote shows a toast "Deleted "<name>" · Undo" for ~6 seconds; Undo restores the quote and its index entry exactly. Only actually remove the stored data when the toast expires (or on the next delete).
3. **Saved list.** In the Open dialog, show each quote's number, job date and total on its row, and add a search box at the top that filters by name, job, production company or quote number. Newest first, as now.

---

## Task 5 — Behind the scenes

1. **Version stamp.** At the bottom of Settings, small muted text: "Version <short commit or YYYY-MM-DD.N> · updated <date>". Keep it as a constant near the top of the app script, and add a rule to CLAUDE.md to bump it with every push, so it's obvious on the phone whether an update has landed.
2. **Last error.** The failsafe already catches startup errors. Also catch runtime errors and unhandled promise rejections, and keep the most recent one (message, time, version) in memory and in `alq:lastError`. Show it in Settings under the version as "Last error: …" with a Copy button. Nothing shown if there's none.
3. **Checks script.** Add `tests/check.mjs` (dev only; the app still never loads it, and CLAUDE.md should say it's the one other file allowed and why). It extracts the app script from `index.html`, checks it parses, and runs pure-logic checks in Node: totals (discount rounding, locked total, consumables at 1 day, gaffer off by default), `mergeSaved` with an old saved quote, `applyOverrides` with old overrides, kit value of a default quote = £24,183.00, `pdfSafe()`, file names, and backup merge rules. `node tests/check.mjs` exits non-zero on any failure. Add to CLAUDE.md: run it before every push.

---

## Task 6 — Docs

README: backup and restore (and that restoring merges), the kit list PDF, Picked only, undo delete, version stamp. CLAUDE.md: `alq:lastBackupAt`, `alq:lastError`, backup format, version constant rule, `tests/check.mjs`. Update "Changing the icon" and "Resetting the app" in the README to say: export a backup first, restore afterwards.

British English throughout.
