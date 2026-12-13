<div align="center">

# GitHub Stars Share Card Studio

**Turn any GitHub Stars or Star List URL into Retina overview atlases and topic share cards with QR codes.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![GitHub Pages](https://img.shields.io/badge/Demo-GitHub%20Pages-0969da)](https://spellingdragon.github.io/github-stars-share/)
[![Zero Build](https://img.shields.io/badge/Frontend-Zero%20Build%20ESM-1a7f37)](./docs)

English | [简体中文](./README.zh-CN.md)

<p>
  <a href="https://spellingdragon.github.io/github-stars-share/"><strong>Live Web Studio (GitHub Pages) &rarr;</strong></a>
</p>

![GitHub Stars Share Card Studio Showcase](./docs/assets/showcase-hero.png)

</div>

---

## Why This Tool

GitHub Star Lists are a great way to organize open-source collections, yet sharing them on social platforms, blog posts, or presentations usually means plain links or fragmented screenshots.

**github-stars-share** works in two ways:
1. **Zero-Build Static Web Studio (`docs/`)** — Deployed directly on GitHub Pages. Paste any GitHub Stars or Star List URL, switch Light/Dark themes, reorder repos or lists, customize QR links, and export **2x Retina PNGs, batch ZIPs, standalone HTML, or JSON** right in the browser.
2. **Automated Local CLI (`stars_share.py`)** — Fetches full Star Lists via GitHub GraphQL (or `gh` CLI) and drives headless Chromium to batch-render all Light & Dark overview and topic cards at scale.

---

## Features

- **Flexible Input Parsing**: Accepts full URLs (`https://github.com/<user>?tab=stars`, `https://github.com/stars/<user>/lists/<slug>`), `@handle`, or plain usernames.
- **Automatic Fallback for Users Without Star Lists**: If the target account has not created public Star Lists yet, both the Web Studio and CLI automatically aggregate their recently starred repositories into a curated `Starred Repositories` share card.
- **Dual-Engine Browser Fetching**:
  - **Public / Tokenless Mode**: Works out of the box via public CORS proxies (with automatic fallback to GitHub REST API) or your own 1-file Cloudflare Worker (`worker/cors-proxy.js`).
  - **GitHub Token Mode (Full Fields)**: Paste a zero-scope / read-only GitHub Token locally in the browser to call `api.github.com/graphql` directly for 100% complete `#topics` tags, full pagination, and optional private lists.
- **Two Card Layouts & Dual Themes**:
  - **Overview Atlas (`1236px` -> `2472px` @2x)**: User profile, overall language distribution bar, QR code, and indexed cards for every list.
  - **Topic List Card (`1080px` -> `2160px` @2x)**: Accent top stripe, repo numbering, star counts, descriptions, language dots, `#topics` pills, and QR code (automatically switches between 1-column and 2-column grids).
- **Offline Bundled Exports**: Browser PNG rendering (`modern-screenshot`), QR generation (`qrcode-generator`), and batch ZIP packaging (`JSZip`) are vendored locally under `docs/vendor/` with zero runtime CDN dependencies.
- **Bilingual Web UI (`中文 / EN`)**: Toggles both the studio controls and rendered card copy between Chinese and English.

---

## Visual Examples

<details open>
<summary><strong>Overview Atlas &amp; Topic List Cards (Light &amp; Dark)</strong></summary>

| Overview Atlas (Light) | Overview Atlas (Dark) |
| :---: | :---: |
| ![Overview Light](./docs/assets/overview-light.png) | ![Overview Dark](./docs/assets/overview-dark.png) |

| Topic List Card (Light) | Topic List Card (Dark) |
| :---: | :---: |
| ![List Light](./docs/assets/list-light.png) | ![List Dark](./docs/assets/list-dark.png) |

</details>

---

## Web Studio Usage (GitHub Pages)

Open the live studio: **[https://spellingdragon.github.io/github-stars-share/](https://spellingdragon.github.io/github-stars-share/)**

You can also pre-fill any target directly via query string:
```text
https://spellingdragon.github.io/github-stars-share/?url=https://github.com/stars/SpellingDragon/lists/go-chinese-nlp
```

### Data Source Modes in the Browser

| Mode | Auth Required | Fields &amp; Coverage | Notes |
| :--- | :---: | :--- | :--- |
| **GitHub GraphQL API** | Optional Read-only Token | Full Star Lists, full pagination, `#topics`, optional private lists | Token stays in your browser (`localStorage` only if checked) |
| **Custom Cloudflare Worker** | None | Public Star Lists &amp; starred fallback (no `#topics`) | Deploy `worker/cors-proxy.js` in ~1 minute; restricts upstream to `github.com` Stars paths only |
| **Default Public Proxy + REST** | None | Public Star Lists when public proxy is reachable; REST fallback (`Starred Repositories`) | Subject to public proxy availability and GitHub REST 60 req/hr unauthenticated limit |
| **Import `stars-data.json`** | None | Identical to exported CLI JSON | Works completely offline |

---

## Optional: Deploy Your Own CORS Proxy (Cloudflare Worker)

GitHub HTML pages (`github.com/<user>?tab=stars`) do not send CORS headers for browser `fetch()`. For fast, reliable tokenless HTML fetching in the static Web Studio, deploy [`worker/cors-proxy.js`](./worker/cors-proxy.js) to Cloudflare Workers:

1. Create a new Cloudflare Worker and paste the contents of [`worker/cors-proxy.js`](./worker/cors-proxy.js).
2. The worker enforces an allowlist so it only proxies `GET` requests to `https://github.com/<user>?tab=stars` and `https://github.com/stars/<user>/lists/<slug>`.
3. Copy your Worker URL into **Connection & Data Source Settings -> Custom CORS Proxy** in the Web Studio, e.g.:
   ```text
   https://your-worker.workers.dev/?url={url}
   ```

---

## Local CLI Usage

### Prerequisites

- Python `3.10+` with `qrcode>=7.4`
- Node.js `18+` with `playwright` (for headless Chromium PNG rendering)
- [GitHub CLI (`gh`)](https://cli.github.com/) authenticated via `gh auth login`, or `GITHUB_TOKEN` / `GH_TOKEN` environment variable

```bash
pip install -r requirements.txt
npm install -g playwright
```

### Quick Start

```bash
# Render all public Star Lists & overview atlas for your authenticated gh account
python3 stars_share.py

# Target any GitHub Stars URL, Star List URL, or @username
python3 stars_share.py https://github.com/stars/SpellingDragon/lists/go-chinese-nlp
python3 stars_share.py https://github.com/torvalds?tab=stars
python3 stars_share.py -u octocat

# Filter lists, choose theme/mode, or render from cached JSON
python3 stars_share.py -l ai-coding-agents -t dark -m lists
python3 stars_share.py --save-json output/stars-data.json
python3 stars_share.py --from-json docs/demo-data.json -t both
```

### CLI Options

| Flag | Description | Default |
| :--- | :--- | :--- |
| `target` / `-u, --user` | GitHub username, `@handle`, Stars URL, or Star List URL | Authenticated `gh` user |
| `-l, --list` | Filter specific list slug or name (repeatable or comma-separated) | All non-empty lists |
| `-m, --mode` | `all`, `overview`, or `lists` | `lists` for single-list URL / fallback; `all` otherwise |
| `-t, --theme` | `both`, `light`, or `dark` | `both` |
| `-o, --out` | Output directory | `./output` |
| `--max-repos` | Max repos shown per list on the Overview Atlas (`0` = all) | `4` |
| `--sort` | Repo ordering inside cards: `stars` or `added` | `stars` |
| `--list-sort` | List ordering on Overview Atlas: `stars`, `repos`, `name`, `github` | `stars` |
| `--include-private` | Include private Star Lists when querying your own account | `false` |
| `--qr-url` | Override QR destination URL for Overview Atlas | User's `?tab=stars` URL |
| `--save-json` | Save extracted JSON data to a file | — |
| `--from-json` | Render directly from a saved JSON file without calling GitHub API | — |
| `--keep-html` | Retain intermediate HTML files under `<out>/html` | `false` |

---

## Project Structure

```text
github-stars-share/
├── docs/                     # Zero-build static Web Studio (GitHub Pages root)
│   ├── index.html            # Main Studio page
│   ├── app.js                # UI state, bilingual i18n, PNG/ZIP/HTML/JSON export
│   ├── github-client.js      # URL parser, GraphQL, CORS proxy HTML parser & REST fallback
│   ├── card-renderer.js      # Overview & List card HTML/CSS builders + offline QR SVG
│   ├── styles.css            # Studio Light/Dark UI theme
│   ├── demo-data.json        # Lightweight public demo dataset
│   ├── assets/               # Showcase & preview images
│   └── vendor/               # Bundled modern-screenshot, qrcode-generator & JSZip
├── worker/
│   └── cors-proxy.js         # Scoped Cloudflare Worker proxy for public GitHub Stars URLs
├── stars_share.py            # Python CLI entry point
├── fetcher.py                # GitHub URL parser & GraphQL fetcher (with fallback starred repos)
├── templates.py              # CLI HTML/CSS/QR card templates
├── renderer.mjs              # Playwright headless Chromium 2x PNG renderer
├── requirements.txt
├── package.json
└── LICENSE                   # MIT License
```

---

## License

[MIT](./LICENSE)
