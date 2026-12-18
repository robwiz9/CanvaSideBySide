# Canva Side by Side

A Chrome and Firefox extension that lays Canva design pages out in editable columns, with an optional seamless carousel mode for building multi-page posts (for example Instagram carousels).

![Modes: 1 (off), 2, Auto, plus Seamless](assets/icons/icon128.png)

## Features

- **Footer control:** `Side by side  [1] [2] [Auto]  [Seamless] [Lock] [Offset N]`, anchored just left of Canva's zoom slider. It is built as flat Canva-style footer items — transparent 32px buttons, 14px semibold Canva Sans, 24px line icons and 10px radius — and active buttons use Canva's own toggled pill background (`rgba(57,70,96,.14)`, matching the active *Stránky* button). Contextual buttons appear only when relevant.
- **Toggled states:** selected column mode, Seamless, locked Auto, and Offset > 0 all share the same subtle rounded highlight used by Canva's toggled footer buttons; disabled Offset is dimmed, and hidden controls leave no gap.
- **1 (off):** the original stacked Canva layout, untouched.
- **2 columns:** always two columns. If the current zoom is too large to show two pages with the current spacing, the extension reduces Canva's own zoom just enough to fit; it never zooms in beyond the zoom you chose.
- **Auto (as many as fit):** packs as many columns as fit using the **current zoom** and the **live canvas width**. Opening or closing Canva's left sidebar immediately changes the column count. Auto never changes zoom. If you zoom in far enough that only one column fits, Auto shows one column while staying selected.
- **Lock (Auto only):** freezes Auto's current column count. After locking, zooming in or opening the sidebar no longer changes the number of columns; pages overflow and scroll horizontally instead, like a fixed grid. Zooming out keeps the same count and centers the grid when it fits. Unlocking immediately recomputes Auto columns for the current zoom and canvas width.
- **Offset N:** enabled in `2` columns mode or when Auto is locked; visible but disabled in unlocked Auto; hidden in single-column mode. Each click moves page 1 one more column to the right by leaving leading empty grid cells before it, cycling `0 → 1 → … → N-1 → 0`. Pages continue row-major after page 1, so with 2 columns and offset `1` page 1 is a lone cover in the first row and every following row holds a left/right spread. Offset is preserved by Seamless, reset to `0` when unlocking or changing column mode.
- **Seamless:** available in both grid modes. Removes the horizontal gap and horizontal page-list padding, hides each page's header (page number/title and page action buttons), and removes Canva's per-page artboard drop shadow. Without that last step, the frame shadow (`rgba(64,87,109,.3) 0 4px 32px -14px`) spills onto the neighbouring page at a zero-gap boundary and creates a visible dark gradient/edge when sampling colours across the seam. Rows keep a 32px vertical gap so separate carousels stay distinct. The bottom **+ Add page** control stays available.
- **Editable:** pages are still Canva's own DOM, so selecting, dragging, resizing, rotating, formatting, text editing, undo/redo and contextual toolbars keep working.
- **Compact page headers:** when a page is narrower than 420px, the title placeholder is hidden, button gaps are tightened and the page label ellipsizes. Below 250px, secondary actions (hide/lock) are hidden; below 160px only duplicate, delete and add remain. Zoom in or switch to Seamless to use all actions.
- **Keeps your place:** switching mode, changing zoom, opening/closing the sidebar, or resizing the window keeps the page you were viewing in view.
- **Persistence:** mode, Seamless, Auto's column lock/count, and Offset are stored in browser sync storage. Switching to `1` or changing column mode resets the lock and offset; unlocking resets the offset.

## Install (development builds)

Requirements: Node.js 20+ and npm.

```shell
npm install
npm run build        # emits dist/chrome and dist/firefox
npm run package      # optional: also emits artifacts/*.zip
```

### Chrome (desktop)

1. Run `npm run build` (or `npm run package` and unzip `artifacts/canva-side-by-side-chrome-0.1.1.zip`).
2. Open `chrome://extensions`, enable **Developer mode**.
3. Click **Load unpacked** and select `dist/chrome`.
4. Open or reload a Canva design editor tab (`https://www.canva.com/design/.../edit`).
5. The control appears in the bottom bar, left of the zoom slider.

### Firefox (desktop 140+)

1. Run `npm run build`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `dist/firefox/manifest.json`.
4. Open or reload a Canva design editor tab.

The Firefox build passes `web-ext lint`. Temporary add-ons are removed when Firefox closes; permanent installation requires signing through addons.mozilla.org. The manifest targets desktop Firefox 140+ (required for the no-data-collection declaration) and Firefox for Android 142+.

## Firefox add-on (AMO) review notes

### Source and build tools

The extension uses **one bundler** and one asset-generation script. Nothing is minified or obfuscated.

| AMO question | Applies? | Details |
| --- | --- | --- |
| Code generator or minifiers | **No** | No code generation or minification. `scripts/build.mjs` calls esbuild with `minify: false`, no source maps, and no legal-comment rewriting. |
| Tools that merge multiple files into one (e.g. webpack) | **Yes** | **esbuild** bundles our own TypeScript modules from `src/content/*.ts` into `dist/firefox/content.js` (IIFE; JS syntax target Firefox 121 / Chrome 120, while the manifest requires Firefox 140+). All bundled code is first-party; there are no runtime dependencies. |
| Web templating engines (HTML or CSS) | **No** | `src/content/content.css`, `src/manifests/firefox.json`, and `src/content/ui.ts` are hand-written. The control's DOM is built with `document.createElement` / `createElementNS`; its Shadow DOM CSS is a hand-written string constant in `ui.ts`. |
| Any other tool that processes code or files and outputs files included in the extension | **Partially — disclose** | `scripts/make-icons.mjs` is our own Node script that draws and PNG-encodes the four static files in `assets/icons/` (`icon16.png`, `icon32.png`, `icon48.png`, `icon128.png`); these are image assets, not executable code. `scripts/package.mjs` (fflate, dev-only) only zips the built folders into `artifacts/*.zip` and contributes nothing to the extension runtime. |

If the form requires checkboxes only, select the **bundler** option and mention `esbuild`; in any free-text field, also disclose the icon generator so the reviewer has the full picture.

### Reproducible build for reviewers

From the repository root with Node.js 20+ and npm:

```shell
npm ci
npm run build
# -> dist/firefox/manifest.json, content.js, content.css, icons/icon*.png

npm run package
# -> artifacts/canva-side-by-side-firefox-0.1.1.zip (ready for AMO upload)
```

- `package-lock.json` pins esbuild and the other dev dependencies.
- `src/content/index.ts` is the content-script entry point; esbuild bundles its imports (`discovery.ts`, `layout.ts`, `controller.ts`, `settings.ts`, `ui.ts`, `uiAnchor.ts`) into `content.js`.
- `content.css` and `manifest.json` are copied verbatim from `src/content/content.css` and `src/manifests/firefox.json`.
- `npm run icons` regenerates `assets/icons/*.png` deterministically using only Node's built-in `zlib`.
- Apart from `npm ci` installing the pinned npm dev dependencies, the build does not download or fetch any code or resources. The extension downloads nothing at runtime.

**Source archive contents for AMO:** include `package.json`, `package-lock.json`, `tsconfig.json`, `README.md`, `src/`, `scripts/`, `assets/`, and `tests/`. Exclude `node_modules/`, `dist/`, and `artifacts/`.

### Permissions and data handling

- Manifest V3, desktop Firefox 140+ (`data_collection_permissions.required = ["none"]`).
- Only the `storage` permission is requested; content scripts match `https://*.canva.com/design/*`.
- No background script, no separately declared `host_permissions` (only the content-script match pattern `https://*.canva.com/design/*`), no remote code, no `eval`, no network requests, and no analytics or data collection.
- Settings live in `browser.storage.sync` (mode, Seamless, Auto lock/count, Offset). No design content is read into extension storage or transmitted anywhere.

## Chrome Web Store review notes

### Permissions and host access

`src/manifests/chrome.json` uses only a content script and the `storage` permission:

```json
"permissions": ["storage"],
"content_scripts": [
  {
    "matches": ["https://*.canva.com/design/*"],
    "js": ["content.js"],
    "css": ["content.css"],
    "run_at": "document_idle"
  }
]
```

- **Host access:** the content script loads only on Canva design URLs matching `/design/*`; it does not run on the Canva home page, templates, account pages, or any other website.
- **No `host_permissions` key:** host access comes solely from the content-script match pattern above.
- **`storage`:** remembers display preferences (column mode, Seamless, Auto lock/count and Offset) in `chrome.storage.sync`.
- **No other permissions:** no background/service worker, no tabs, cookies, webRequest, scripting, downloads or identity permissions.
- **No remote code, `eval`, analytics, tracking, or network requests.**

### Chrome Web Store review

**Single purpose**

> Arrange pages in the open Canva design in editable side-by-side columns with optional seamless layout and page offset.

**Host permission justification**

> Canva Side by Side only operates inside Canva design editor pages (`https://*.canva.com/design/*`). Its single purpose is to lay out the pages of the design the user already has open as editable side-by-side columns, with an optional seamless carousel view. On those pages the content script detects the editor’s page list, footer and zoom slider so it can apply local CSS layout rules and, in fixed 2-column mode only, use Canva’s own zoom control to fit two pages. It does not run on any other website. It does not collect, store, transmit or sell design content, browsing data or personal information, and makes no network requests. The only data persisted are the user’s display preferences (column mode, Seamless, Auto lock/count and Offset) in `chrome.storage.sync`.

**`storage` permission justification**

> Persists the user’s layout preferences (column mode, Seamless, Auto column lock/count and Offset) using `chrome.storage.sync`. No design content is stored or transmitted.

**Remote code**

> No. All executable code is included in the extension package. The extension does not load scripts, stylesheets, or other executable resources from remote servers.

**Data usage / privacy practices**

> The extension does not collect or transmit user data. It does not collect, store, or transmit Canva design content, browsing history, cookies, authentication information, or personal information. It stores only the user’s own layout preferences through `chrome.storage.sync`. No analytics or telemetry are used, and there are no servers or third parties receiving data.

**Least-privilege note:** if the listing does not need non-`www` subdomains, the match pattern can be narrowed to `https://www.canva.com/design/*` (the editor is normally served from `www.canva.com`). If so, update the first sentence of the host justification to `https://www.canva.com/design/*`, rebuild with `npm run build`, and regenerate the zip with `npm run package`. The current shipped manifest keeps `https://*.canva.com/design/*`.

### Chrome submission artifacts

- Upload archive: `artifacts/canva-side-by-side-chrome-0.1.0.zip`
- Unpacked development output: `dist/chrome/` (`manifest.json`, `content.js`, `content.css`, `icons/`)
- Source for review if requested: the same repository archive described in the AMO section above; build instructions are under **Development**.

## Using the control

- Click a column mode to apply it. Click **Seamless** while in `2` or `Auto` to tighten pages into a carousel strip.
- **Lock** appears only in Auto. Click it to freeze the current column count; click again to unlock and resume responsive Auto columns.
- **Offset** shows the current offset number (`0` = no offset). It is clickable in `2` columns or locked Auto, disabled (dimmed) in unlocked Auto, and hidden in single-column mode. Each click cycles through `0..N-1`.
- `ArrowLeft` / `ArrowRight` move between column modes while a mode segment is focused. Keyboard events do not leak into Canva's shortcuts while the control is focused.
- The control adapts to available footer space:
  - **full:** "Side by side" label, mode buttons (Auto shows icon + text), Seamless/Lock/Offset icon + text.
  - **compact:** label hidden; single/two/Auto/Seamless/Lock become 32px icon-only items like Canva's grid/fullscreen/help buttons; Offset keeps its icon + number.
  - If the footer gap cannot fit the compact row, the compact row floats just above the footer's right edge instead of overlapping Canva controls. Anchor measurements are re-taken shortly after sidebar/window resizes so Canva's responsive footer reflow cannot be overlapped.

### Zoom rules in detail

- Entering a grid or changing columns resets fixed 2-column auto-fit and records your current zoom as the desired zoom.
- In `2` mode, auto-fit may lower zoom but never raises it above the desired zoom. Toggling Seamless or switching back from Auto re-evaluates fit against the desired zoom.
- Changing zoom yourself while in grid mode makes that zoom the new desired zoom and suspends auto-fit until the next mode or Seamless change. You can therefore zoom in and get horizontal scrolling in `2` mode.
- Leaving grid mode restores the desired zoom and re-centers the page you were viewing.
- In `Auto`, zoom is never adjusted by the extension. While Auto is locked, manual zoom changes page size only; the column count stays frozen and overflowing rows scroll horizontally.

## How it works

Canva's editor uses obfuscated, build-specific CSS-module class names (`LlCHmw`, `wjS_DQ`, etc.) and no test IDs. The extension therefore never styles Canva classes directly:

1. `src/content/discovery.ts` finds the editor footer/zoom slider, the page-list container, page wrappers (including virtualized placeholders), each page header/toolbar, each page's artboard frame (the page-sized wrapper carrying the drop shadow), the scroll container and the ancestor chain between pages and scroller, using semantic roles and DOM relationships. Frames are cached per page so re-discovery still finds them after Seamless removes their shadow.
2. Discovered elements receive extension-owned `data-canva-sbs*` attributes; `src/content/content.css` only targets those attributes and root state attributes on `<html>`.
3. `src/content/layout.ts` contains pure layout math: Auto column packing, fixed-column fit zoom, density, alignment, and plan signatures.
4. `src/content/controller.ts` coordinates state, settings persistence, Canva zoom control, ResizeObserver/MutationObserver reconciliation, and scroll anchoring.
5. `src/content/ui.ts` mounts the footer control inside a Shadow DOM host outside Canva's React tree, positioned from the measured footer geometry.

The content script is injected through the manifest CSS/JS declarations (not dynamic `<style>` tags). Only the `storage` permission is requested; the extension performs no network requests and collects no data.

## Development

```shell
npm run typecheck    # tsc --noEmit
npm test             # vitest: layout math + settings normalization
npm run build        # esbuild -> dist/chrome, dist/firefox
npm run package      # build + zip artifacts
npm run icons        # regenerate assets/icons/*.png
```

### Extension smoke test (real Chrome extension APIs)

`scripts/extension-smoke.mjs` launches an isolated headless Chrome profile with `dist/chrome` loaded as an extension, serves `tests/fixtures/mock-editor.html` at a matching `https://www.canva.com/design/MOCK/edit` URL through CDP interception, and drives the real UI. It verifies:

- Auto starts unlocked with Lock visible and Offset visible-but-disabled.
- Lock freezes the column count and enables Offset.
- Offset cycles page 1 to the right column and leaves following pages row-major (cover row, then spreads).
- Seamless preserves the locked count and offset while hiding headers and removing the artboard shadow (normal grid mode keeps that shadow).
- Manual zoom-in and opening the mock sidebar keep the locked column count and produce horizontal scrolling.
- Reload restores mode, Seamless, lock, locked column count, and offset from `chrome.storage.sync`.
- Unlocking resets the offset, disables Offset again, and restores responsive Auto columns.

```shell
npm run build
$env:CHROME_PATH = 'C:\path\to\chrome.exe'   # Chrome for Testing or Chromium
npm run smoke
```

Recent branded Chrome builds ignore `--load-extension` unless using Chrome for Testing/Chromium. The script passes `--disable-features=DisableLoadExtensionCommandLineSwitch`, but the reliable option is Chrome for Testing (`npx @puppeteer/browsers install chrome@stable`). If `CHROME_PATH` is omitted, common Chrome paths are tried.

### Firefox lint

```shell
npx web-ext lint --source-dir dist/firefox --output text
```

### Live Canva validation

During development the built `dist/chrome/content.js` and `src/content/content.css` were injected into a live Canva design via CDP (`scripts/cdp-client.mjs` is a small dev helper for port 9222). Verified on the live editor:

- 2 columns at 61% on 1920px with sidebar closed; 3 columns at 61% with sidebar closed and 2 with the 433px sidebar open; 3 columns at 55% on 1024px with sidebar collapsed.
- Seamless in 2 and Auto modes, including 4 adjacent pages at 50%, 5 adjacent pages at 35%, and 3 adjacent pages at 1024px/35%.
- Auto column changes when dragging zoom and when opening/closing the left sidebar.
- Seamless seam fix: a temporary solid-brown overlay across three 61% pages showed the unmodified artboard shadow producing a 25px darkened gradient ending at the page boundary (`rgb(150,106,78)` → `rgb(145,105,80)` then jumping back); with Seamless shadow removal every sampled pixel across the same boundary was exactly `rgb(150,106,78)`, with no edge.
- Text selection and text-edit mode on a middle page in Seamless + Auto, with aligned handles, contextual toolbar and caret.
- ResizeObserver-driven pivot preservation across viewport changes.
- Auto lock at 3 columns (1920px, 61%): zooming to 90% kept 3 columns and produced horizontal scroll; narrowing to 1024px kept 3 columns, start-aligned with horizontal scroll, while the footer control switched to its compact layout without overlapping adjacent footer groups.
- Offset cycling at N=3 (`0 → 1 → 2 → 0`): page 1 moved to grid columns 1/2/3 with later pages staying row-major; Seamless preserved `offset=1` and the locked count; unlocking at 1024px reset the offset to 0 and Auto reflowed to 1 column.
- In 2-column Seamless mode with offset 1, page 1 rendered alone in the first row's right column, with pages 2–3 and 4–5 forming touching spreads below.
- Off state restores original stacked layout and zoom.

## Known limitations / notes

- Canva's editor DOM is not a public API. Discovery uses semantic structure plus resilient re-discovery on DOM mutations, but a future Canva redesign can still require selector updates in `src/content/discovery.ts`.
- The live design used for validation has 5 pages. At 87% zoom Canva had mounted 3 pages and left 2 empty placeholder wrappers; all 5 mounted once grid mode was applied. Placeholder wrappers are included in page counts and tagged like mounted pages, but a 30+ page document should still be part of any release check.
- Canva's own footer page counter can be stale or reflect the middle visible column in grid mode. Direct **Go to page** navigation still scrolls to the right page. The extension does not replace Canva's counter.
- Seamless hides page headers, so page reordering/locking/deleting from headers requires toggling Seamless off. The bottom `+ Add page` tile and global footer/top bars remain usable.
- Auto-fit relies on Canva's zoom range input mapping (`value = ln(zoom)`); if Canva changes the slider bounds, bounds are read from the input and fit clamps to them.
- Firefox was validated with `web-ext lint` and a shared standard-API implementation; interactive Firefox testing was not available in the build environment.

## Project layout

```
src/
  content/
    index.ts        entry/bootstrap + debug API
    controller.ts   state, zoom, observers, scroll anchoring
    discovery.ts    semantic DOM discovery + attribute tagging
    layout.ts       pure layout / fit / density math
    settings.ts     storage wrapper + normalization
    ui.ts           Shadow DOM footer control
    uiAnchor.ts     footer gap measurement / fallback positioning
    content.css     layout rules (attribute-scoped)
  manifests/        chrome.json, firefox.json
assets/icons/       generated PNG icons
scripts/            build, package, icons, dev CDP helper, extension smoke
tests/              vitest specs + mock editor fixture
```
