# ML9I Pack & Reroll Advisor

Unofficial fan site for MLB 9 Innings players, not affiliated with MLB, MLBPA or Com2uS.
Static site: Vite + vanilla TypeScript, no backend, hosted on GitHub Pages.

## Run

```sh
npm install
npm run dev        # dev server
npm run build      # typecheck + build to dist/
npm run preview    # serve dist/
npm test           # unit tests (Node 23.6+ built-in runner, tests/*.test.ts)
```

`BASE_PATH=/<repo>/ npm run build` builds for a project-page URL. The deploy workflow sets this itself.

## Layout

| Path | What |
|---|---|
| `index.html` | Page shell: notice strip, header + tool tabs, view, ad slot, footer |
| `src/main.ts` | Builds the shell and hash router (`#/odds`, `#/reroll`, `#/arsenal`, `#/about`) |
| `src/config.ts` | Site name, Ko-fi URL, ad settings, unofficial notice text |
| `src/tools/types.ts` | `Tool` interface: `{ id, label, title, intro, mount(root) }` |
| `src/tools/{odds,reroll,arsenal}/index.ts` | One module per tool (placeholders to fill) |
| `src/components/` | `adSlot.ts`, `kofi.ts`, `notice.ts` |
| `src/pages/about.ts` | About & credits page (links only, never copies) |
| `src/data/` | Dataset JSON, imported by the tools |
| `.github/workflows/deploy.yml` | Builds and deploys `dist/` to GitHub Pages on push to `main` |

## Data

`src/data/*.json` (pack odds, tiers, arsenals, provenance) is generated from the local research folder by
`npm run data` (`python3 -I scripts/build-data.py`). Schemas, validation and the refresh flow after a
Com2uS Chance update: [`src/data/README.md`](src/data/README.md).

## Adding a tool's UI

Put everything for a tool in `src/tools/<id>/`. `mount(root)` gets an empty element and may return a
cleanup function. Import data with `import x from '../../data/<file>.json'`.

## Hosting

- Repo: https://github.com/sidework228-rgb/ml9i-advisor (branch `main`)
- Live site: https://sidework228-rgb.github.io/ml9i-advisor/
- Ko-fi: https://ko-fi.com/starberrypi (`KOFI_URL` in `src/config.ts`)
- GitHub repo → Settings → Pages → Source must be **GitHub Actions**.
- The deploy workflow passes `BASE_PATH=/ml9i-advisor/` to the build (from `actions/configure-pages`), so asset
  URLs work under the project path. A local `npm run build` uses `/`.

## Refresh data and redeploy

1. Update the research files (e.g. a new Com2uS Chance document) in the local research folder.
2. `npm run data` to regenerate `src/data/*.json`. It validates the data and stops on errors (see
   [`src/data/README.md`](src/data/README.md)).
3. `npm test` and `npm run build`, then `npm run preview` and check the three tools.
4. Commit and push to `main`. The **Deploy to GitHub Pages** workflow builds and publishes it in a minute or
   two. Watch it under the repo's Actions tab, or rerun it there (`workflow_dispatch`).

## Ads

AdSense publisher `ca-pub-9731248979992415`, ad unit `3043590874` (responsive display unit), set in
`AD` in `src/config.ts`. `index.html` carries the verification meta tag and loads `adsbygoogle.js`.
The slot is a fixed 320×100 (phones) / 728×90 (≥768px) box, and the `<ins>` is pinned to the same
size in `styles.css` (no `data-ad-format`), so the unit can't grow past it and causes no layout shift.
The AdSense site is the domain root `sidework228-rgb.github.io`; its `ads.txt` lives in the separate
user-site repo (files in `root-site/`). Set `AD.enabled` to false to go back to the placeholder.

## Rules

No MLB/MLBPA/team logos or card art. Don't use 9inningscompanion.com data.
Odds come from Com2uS's published in-game Chance document.
