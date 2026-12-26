# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Chrome extension (Manifest V3, vanilla JS, no dependencies) that augments the third-party **SIMGOS RS / SIMpel** hospital app (ExtJS 6.2). It labels rows in the *Kunjungan Pasien* grid by lab-result completeness, adds a "Hasil Lab Lengkap" filter, auto-fills the `CATATAN` and `DOKTER` fields, and automates the lab sign-off workflow. We don't control the SIMGOS code or its API.

UI text, code comments, console messages and the README are in Indonesian; commit messages are in English.

## Commands

There is no build step, package manager, linter or test suite; files ship as they are.

- **Run:** `chrome://extensions` → Developer mode → Load unpacked → repo root. After a change, click Reload on the extension card **and** refresh the SIMRS tab.
- **Syntax check:** `node --check src/content.js`
- **Debug:** filter the SIMRS tab's console by `[SIMGOS Lab Label]`. Real testing needs a logged-in SIMRS session on the hospital network.
- **Release:** `git tag vX.Y.Z && git push origin vX.Y.Z` triggers `.github/workflows/release.yml`, which zips an explicit list (`manifest.json dashboard.html icons rules src`) and creates a GitHub Release. New top-level runtime files must be added to that list.

A version bump touches `manifest.json`, `window.__SIMGOS_LAB_LABEL__` in `src/content.js`, and the version mentions in `README.md`. Commit subjects end with `(vX.Y.Z)`.

## Architecture

Code runs in four contexts, which determines what each file can access:

| File | Context | Access |
|---|---|---|
| `src/content.js` | MAIN world of the SIMRS page | `window.Ext` and same-origin `fetch` with the session cookie; **no `chrome.*` APIs** |
| `src/rules-loader.js` | ISOLATED world, same page | `chrome.storage` / `chrome.runtime`; no `Ext` |
| `src/dashboard.js` | Options page (`dashboard.html`) | `chrome.*`; edits doctors and rules |
| `src/background.js` | Service worker | Only opens or focuses the Dashboard |

**Configuration flow:** the Dashboard writes to `chrome.storage.local` → `rules-loader.js` picks it up via `storage.onChanged` → `window.postMessage` → `content.js`. Changes apply without reloading the page.
- Loader → page (`source: 'simgos-lab-label-rules'`): `RULES_CSV`, `RULES_ERROR`, `DOCTORS_CONFIG`
- Page → loader (`source: 'simgos-lab-label-page'`): `RULES_REQUEST`, `OPEN_DASHBOARD`, `SET_ACTIVE_DOCTOR`
- Dashboard → loader (`chrome.tabs.sendMessage`): `SIMGOS_FETCH_DOCTORS`. The Dashboard has no host permissions, so it messages every tab and only a SIMRS tab answers; one must be open and logged in

Storage keys are prefixed `simgosLabLabel.` (`labNotesCsv`, `doctors`, `selectedDoctor`, `doctorsCsv`).

### `content.js`

Everything is driven by `tick()`, polled every `CONFIG.pollMs`. ExtJS re-renders and destroys DOM at will, so each `ensure*`/`decorate*`/`hook*` function must be idempotent and re-check whether its work is still in place; patched Ext objects are marked with `__simgosLab*` flags. Tunables live in `CONFIG` at the top.

- **Visit status:** `checkVisit()` branches on `FINAL_HASIL`, then lab visits (`JENIS_KUNJUNGAN = 4`: result count vs. expected master parameter count) and non-lab visits (statuses of their lab orders). Results go through a concurrency-limited queue and a 30 s cache that is cleared on each grid store load.
- **Filter:** a fake option (ID `999991`) is added to the status combo, and `controller.doFilterStatus` is patched to send `STATUS = 1` with an enlarged `pageSize` instead. Non-green rows are then hidden client-side with CSS. The original page size must be restored for other statuses.
- **Auto-fill:** a capture-phase click listener on **Lihat** records the visit (green rows only) in `autoFill`; later ticks fetch results, evaluate the rules, and fill the form once its record matches that visit number. It never saves by itself. Values must be set on both the Ext field and the view-model `record`.
- **SUBMIT:** `runSubmitAutomation()` is a promise chain that clicks through SIMGOS's own UI: save → refresh → preview Format II → sign → finalize lab results → finalize visit. It finds elements by visible Indonesian text, tooltip (`qtip`) or window title, so upstream wording changes break it. It **digitally signs and finalizes real patient records**: never trigger it as a casual test, and keep the server-side check for a new signed report before the preview is closed, since closing early loses the signature.

### Rules CSV

`rules/lab-notes.csv` is the pipe-delimited default (`pemeriksaan|parameter|notasi|nilai normal|catatan`), used only when no rules are saved in storage. So edits to it don't reach users who have saved their own rules. Rows with an empty `catatan` are inactive templates; `nilai normal` of `0` means "use the reference range returned with the result". The README documents the full syntax.

## Duplicated code to keep in sync

With no shared modules between contexts, these exist more than once:
- Rules CSV parsing: `parseRulesCsv` in `content.js` (evaluation) and `dashboard.js` (editing), including the notation aliases
- `parseDoctorsCsv` / `buildDoctorsCsv`: `dashboard.js` and `rules-loader.js`

## Privacy

The repo is public. Never commit doctor names or patient data; doctors are fetched at runtime and stored only in the browser. Never commit the SIMRS server address either: the manifest matches `http://*/apps/SIMpel/*`, `content.js` uses relative URLs, and the README writes `<IP-SIMRS>`.
