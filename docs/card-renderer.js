import qrcode from "./vendor/qrcode.mjs";
import { stringToBytes as utf8StringToBytes } from "./vendor/qrcode_UTF8.mjs";

qrcode.stringToBytes = utf8StringToBytes;

export const ACCENTS_LIGHT = [
  ["#0969da", "#ddf4ff"],
  ["#1a7f37", "#dafbe1"],
  ["#8250df", "#fbefff"],
  ["#bc4c00", "#fff1e5"],
  ["#cf222e", "#ffebe9"],
  ["#0e7490", "#ecfeff"],
];

export const ACCENTS_DARK = [
  ["#58a6ff", "rgba(56, 139, 253, 0.16)"],
  ["#3fb950", "rgba(46, 160, 67, 0.18)"],
  ["#bc8cff", "rgba(163, 113, 247, 0.18)"],
  ["#f0883e", "rgba(219, 109, 40, 0.18)"],
  ["#ff7b72", "rgba(248, 81, 73, 0.18)"],
  ["#39c5cf", "rgba(57, 197, 207, 0.16)"],
];

export function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatStars(count) {
  const n = Number(count || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) {
    const val = n / 1000.0;
    return val >= 100 ? `${val.toFixed(0)}k` : `${val.toFixed(1)}k`;
  }
  return String(n);
}

export function shortUrlLabel(url) {
  if (url.startsWith("https://")) return url.slice(8);
  if (url.startsWith("http://")) return url.slice(7);
  return url;
}

export function formatQrUrlHtml(url) {
  const label = shortUrlLabel(url);
  const parts = [];
  let buf = [];
  let segLen = 0;
  for (const ch of label) {
    if (ch === "?") {
      if (buf.length) {
        parts.push(buf.join(""));
        buf = [];
      }
      buf.push(esc(ch));
      segLen = 1;
    } else if (ch === "/") {
      buf.push(esc(ch));
      parts.push(buf.join(""));
      buf = [];
      segLen = 0;
    } else if (ch === "-" && segLen >= 26) {
      buf.push(esc(ch));
      parts.push(buf.join(""));
      buf = [];
      segLen = 0;
    } else {
      buf.push(esc(ch));
      segLen += 1;
    }
  }
  if (buf.length) parts.push(buf.join(""));
  return parts.join("<wbr>");
}

export function makeQrSvg(url, darkColor = "#0f172a", lightColor = "#ffffff") {
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  const count = qr.getModuleCount();
  const border = 2;
  const size = count + border * 2;
  const paths = [];
  for (let r = 0; r < count; r++) {
    let c = 0;
    while (c < count) {
      if (qr.isDark(r, c)) {
        const start = c;
        while (c < count && qr.isDark(r, c)) c++;
        const width = c - start;
        paths.push(`M${start + border} ${r + border}h${width}v1h-${width}z`);
      } else {
        c++;
      }
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" ` +
    `shape-rendering="crispEdges" role="img" aria-label="QR Code">` +
    `<rect width="${size}" height="${size}" fill="${esc(lightColor)}"/>` +
    `<path d="${paths.join("")}" fill="${esc(darkColor)}"/>` +
    `</svg>`
  );
}

export function computeLanguageStats(lists, topN = 6) {
  const seenRepos = new Set();
  const counts = new Map();
  let unlabeledCount = 0;
  let total = 0;

  for (const lst of lists) {
    for (const repo of lst.repos || []) {
      const name = repo.nameWithOwner;
      if (seenRepos.has(name)) continue;
      seenRepos.add(name);
      const lang = (repo.language || "").trim();
      total += 1;
      if (!lang) {
        unlabeledCount += 1;
        continue;
      }
      const color = repo.languageColor || "#8b949e";
      if (!counts.has(lang)) {
        counts.set(lang, { name: lang, color, count: 0 });
      }
      counts.get(lang).count += 1;
    }
  }
  if (total === 0) return [];

  const ordered = Array.from(counts.values()).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name)
  );
  const top = ordered.slice(0, topN);
  const otherCount =
    unlabeledCount + ordered.slice(topN).reduce((sum, x) => sum + x.count, 0);
  if (otherCount > 0) {
    top.push({ name: "Other", color: "#8b949e", count: otherCount });
  }
  for (const item of top) {
    item.pct = Math.round((item.count * 1000) / total) / 10;
  }
  return top;
}

function recentWindowSpec(sortBy = "recent30d", listSort = "stars") {
  const use7d =
    sortBy === "recent7d" ||
    (sortBy !== "recent30d" && sortBy !== "recent7d" && listSort === "recent7d");
  return use7d ? { label: "7d", field: "recentStars7d" } : { label: "30d", field: "recentStars30d" };
}

function getRepoRecent(repo, field) {
  const val = repo?.[field];
  if (typeof val === "number" && Number.isFinite(val)) {
    return Math.max(0, Math.trunc(val));
  }
  return null;
}

function listRecentTotal(lst, field) {
  let sum = 0;
  let hasData = false;
  for (const r of lst?.repos || []) {
    const val = getRepoRecent(r, field);
    if (val !== null) {
      sum += val;
      hasData = true;
    }
  }
  return hasData ? sum : null;
}

export function sortLists(lists, listSort = "stars") {
  const copy = [...lists];
  if (listSort === "recent30d" || listSort === "recent7d") {
    const field = listSort === "recent7d" ? "recentStars7d" : "recentStars30d";
    return copy.sort((a, b) => {
      const ra = listRecentTotal(a, field);
      const rb = listRecentTotal(b, field);
      const ha = ra !== null ? 0 : 1;
      const hb = rb !== null ? 0 : 1;
      if (ha !== hb) return ha - hb;
      if ((rb || 0) !== (ra || 0)) return (rb || 0) - (ra || 0);
      return (
        Number(b.totalStars || 0) - Number(a.totalStars || 0) ||
        Number(b.repoCount || 0) - Number(a.repoCount || 0) ||
        a.name.toLowerCase().localeCompare(b.name.toLowerCase())
      );
    });
  }
  if (listSort === "stars") {
    return copy.sort(
      (a, b) =>
        Number(b.totalStars || 0) - Number(a.totalStars || 0) ||
        Number(b.repoCount || 0) - Number(a.repoCount || 0) ||
        a.name.toLowerCase().localeCompare(b.name.toLowerCase())
    );
  }
  if (listSort === "repos") {
    return copy.sort(
      (a, b) =>
        Number(b.repoCount || 0) - Number(a.repoCount || 0) ||
        Number(b.totalStars || 0) - Number(a.totalStars || 0) ||
        a.name.toLowerCase().localeCompare(b.name.toLowerCase())
    );
  }
  if (listSort === "name") {
    return copy.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  }
  return copy;
}

export function sortRepos(repos, sortBy = "recent30d") {
  const copy = [...repos];
  if (sortBy === "recent30d" || sortBy === "recent7d") {
    const field = sortBy === "recent7d" ? "recentStars7d" : "recentStars30d";
    return copy.sort((a, b) => {
      const va = getRepoRecent(a, field);
      const vb = getRepoRecent(b, field);
      const ha = va !== null ? 0 : 1;
      const hb = vb !== null ? 0 : 1;
      if (ha !== hb) return ha - hb;
      if ((vb || 0) !== (va || 0)) return (vb || 0) - (va || 0);
      return (
        Number(b.stargazerCount || 0) - Number(a.stargazerCount || 0) ||
        a.nameWithOwner.toLowerCase().localeCompare(b.nameWithOwner.toLowerCase())
      );
    });
  }
  if (sortBy === "stars") {
    return copy.sort(
      (a, b) =>
        Number(b.stargazerCount || 0) - Number(a.stargazerCount || 0) ||
        a.nameWithOwner.toLowerCase().localeCompare(b.nameWithOwner.toLowerCase())
    );
  }
  return copy;
}

function avatarMarkup(user, size = 76) {
  const uri = user.avatarDataUri || user.avatarUrl || "";
  const login = user.login || "G";
  if (uri) {
    return `<img class="avatar" src="${esc(uri)}" alt="${esc(login)}" width="${size}" height="${size}"/>`;
  }
  const initial = esc(login.slice(0, 1).toUpperCase());
  return `<div class="avatar avatar-fallback" style="width:${size}px;height:${size}px;font-size:${Math.max(12, Math.floor(size / 2))}px">${initial}</div>`;
}

function todayDateStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function baseThemeCss(theme, rootSel) {
  const vars =
    theme === "dark"
      ? `
      ${rootSel} {
        --bg-outer: radial-gradient(circle at 12% 8%, #16243d 0%, #090d14 48%, #070a10 100%);
        --sheet-bg: #0d1117;
        --sheet-border: #30363d;
        --sheet-shadow: 0 24px 70px rgba(0, 0, 0, 0.55);
        --card-bg: #161b22;
        --card-border: #2a313c;
        --row-bg: rgba(255, 255, 255, 0.025);
        --row-border: rgba(255, 255, 255, 0.06);
        --text-primary: #f0f6fc;
        --text-secondary: #b1bac4;
        --text-muted: #7d8590;
        --pill-bg: #21262d;
        --pill-border: #30363d;
        --star-color: #e3b341;
        --delta-color: #3fb950;
        --delta-bg: rgba(46, 160, 67, 0.16);
        --delta-border: rgba(63, 185, 80, 0.28);
        --link-color: #58a6ff;
        --qr-card-bg: #161b22;
        --qr-card-border: #30363d;
        --divider: #21262d;
      }`
      : `
      ${rootSel} {
        --bg-outer: linear-gradient(135deg, #eef2f7 0%, #e4eaf3 100%);
        --sheet-bg: #ffffff;
        --sheet-border: #d0d7de;
        --sheet-shadow: 0 20px 55px rgba(15, 23, 42, 0.10);
        --card-bg: #f8fafc;
        --card-border: #dfe5ed;
        --row-bg: #ffffff;
        --row-border: #e6ecf2;
        --text-primary: #0f172a;
        --text-secondary: #475569;
        --text-muted: #64748b;
        --pill-bg: #f1f5f9;
        --pill-border: #dbe3ec;
        --star-color: #b45309;
        --delta-color: #1a7f37;
        --delta-bg: #dafbe1;
        --delta-border: rgba(26, 127, 55, 0.22);
        --link-color: #0969da;
        --qr-card-bg: #f8fafc;
        --qr-card-border: #d0d7de;
        --divider: #e2e8f0;
      }`;

  return (
    vars +
    `
    ${rootSel}, ${rootSel} * { box-sizing: border-box; margin: 0; padding: 0; }
    ${rootSel} {
      background: var(--bg-outer);
      color: var(--text-primary);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif;
      -webkit-font-smoothing: antialiased;
      padding: 28px;
      display: inline-block;
      text-align: left;
    }
    ${rootSel} .card-shell {
      background: var(--sheet-bg);
      border: 1px solid var(--sheet-border);
      border-radius: 26px;
      box-shadow: var(--sheet-shadow);
      overflow: hidden;
    }
    ${rootSel} .mono {
      font-family: "SF Mono", "JetBrains Mono", ui-monospace, Menlo, Monaco, Consolas, monospace;
    }
    ${rootSel} .avatar {
      border-radius: 50%;
      object-fit: cover;
      border: 2px solid var(--pill-border);
      flex-shrink: 0;
    }
    ${rootSel} .avatar-fallback {
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--link-color);
      color: #ffffff;
      font-weight: 700;
      font-size: 28px;
    }
    ${rootSel} .qr-panel {
      background: var(--qr-card-bg);
      border: 1px solid var(--qr-card-border);
      border-radius: 18px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
      width: 212px;
    }
    ${rootSel} .qr-box {
      background: #ffffff;
      border-radius: 12px;
      padding: 8px;
      border: 1px solid rgba(15, 23, 42, 0.08);
      width: 136px;
      height: 136px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    ${rootSel} .qr-box svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    ${rootSel} .qr-cta {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-primary);
      text-align: center;
      line-height: 1.3;
    }
    ${rootSel} .qr-url {
      font-size: 10px;
      color: var(--text-muted);
      text-align: center;
      overflow-wrap: break-word;
      line-height: 1.35;
      max-width: 100%;
    }
    ${rootSel} .pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      font-size: 12px;
      font-weight: 600;
      color: var(--text-secondary);
      white-space: nowrap;
    }
    ${rootSel} .delta-hero-pill {
      color: var(--delta-color);
      background: var(--delta-bg);
      border-color: var(--delta-border);
    }
    ${rootSel} .lang-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      display: inline-block;
      flex-shrink: 0;
    }
    ${rootSel} .footer {
      border-top: 1px solid var(--divider);
      padding: 16px 32px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      color: var(--text-muted);
      gap: 16px;
    }
    `
  );
}

export function buildOverviewFragment(
  data,
  { theme = "light", maxRepos = 4, sortBy = "recent30d", listSort = "stars", qrUrlOverride = "", rootSel = ".share-card-root", lang = "zh" } = {}
) {
  const user = data.user;
  const lists = data.lists;
  const accents = theme === "dark" ? ACCENTS_DARK : ACCENTS_LIGHT;
  const displayName = user.name || user.login;
  const qrUrl = (qrUrlOverride || "").trim() || user.starsUrl;
  const qrSvg = makeQrSvg(qrUrl);
  const langStats = computeLanguageStats(lists, 6);
  const uniqueRepos = new Set(lists.flatMap((l) => (l.repos || []).map((r) => r.nameWithOwner)));
  const totalListRepos = uniqueRepos.size || user.totalStarred || 0;
  const dateStr = todayDateStr();
  const { label: winLabel, field: recentField } = recentWindowSpec(sortBy, listSort);
  const recentByRepo = new Map();
  for (const lst of lists) {
    for (const r of lst.repos || []) {
      const val = getRepoRecent(r, recentField);
      if (val !== null && !recentByRepo.has(r.nameWithOwner)) {
        recentByRepo.set(r.nameWithOwner, val);
      }
    }
  }
  const hasRecent = recentByRepo.size > 0;
  let uniqueRecentTotal = 0;
  for (const val of recentByRepo.values()) uniqueRecentTotal += val;
  const overviewDeltaPill = hasRecent
    ? `<span class="pill delta-hero-pill mono">▲ +${formatStars(uniqueRecentTotal)} · ${winLabel}</span>`
    : "";

  const langBarSegments = langStats
    .map((item) => `<span style="width:${item.pct}%;background:${esc(item.color)}"></span>`)
    .join("");
  const langLegend = langStats
    .map(
      (item) =>
        `<span class="lang-item"><span class="lang-dot" style="background:${esc(item.color)}"></span>` +
        `${esc(item.name)} <span class="lang-pct">${item.pct.toFixed(0)}%</span></span>`
    )
    .join("");

  const oddTotal = lists.length % 2 === 1;
  const cardsHtml = lists
    .map((lst, idx) => {
      const [accentFg, accentBg] = accents[idx % accents.length];
      const sortedRepos = sortRepos(lst.repos || [], sortBy);
      const shown = maxRepos <= 0 ? sortedRepos : sortedRepos.slice(0, maxRepos);
      const hiddenCount = Math.max(0, sortedRepos.length - shown.length);
      const isWide = oddTotal && idx === lists.length - 1;

      const repoRows = shown
        .map((r) => {
          const slashIdx = r.nameWithOwner.indexOf("/");
          const owner = slashIdx >= 0 ? r.nameWithOwner.slice(0, slashIdx) : "";
          const repoName = slashIdx >= 0 ? r.nameWithOwner.slice(slashIdx + 1) : r.nameWithOwner;
          const descHtml = r.description ? `<div class="repo-desc">${esc(r.description)}</div>` : "";
          const langDot = r.language
            ? `<span class="lang-dot" style="background:${esc(r.languageColor)}"></span>`
            : `<span class="lang-dot" style="background:#8b949e"></span>`;
          const delta = getRepoRecent(r, recentField);
          const deltaHtml =
            delta !== null && delta > 0
              ? `<span class="delta-badge mono">+${formatStars(delta)}/${winLabel}</span>`
              : "";
          return (
            `<div class="repo-row">` +
            `  <div class="repo-top">` +
            `    <div class="repo-name">${langDot}<span class="repo-owner">${esc(owner)}/</span><strong>${esc(repoName)}</strong></div>` +
            `    <div class="repo-metrics">${deltaHtml}<span class="star-badge mono">★ ${formatStars(r.stargazerCount)}</span></div>` +
            `  </div>` +
            `  ${descHtml}` +
            `</div>`
          );
        })
        .join("");

      const isEn = lang === "en";
      const moreHtml =
        hiddenCount > 0
          ? `<div class="more-pill">+${hiddenCount} more · ${isEn ? "Scan or view list card" : "扫码或查看专题卡"}</div>`
          : "";
      const listDescHtml = lst.description ? `<p class="list-desc">${esc(lst.description)}</p>` : "";
      const wideCls = isWide ? " list-card-wide" : "";
      const reposCls = isWide && shown.length >= 2 ? "repo-list repo-list-2col" : "repo-list";
      const repoUnit = lst.repoCount === 1 ? "repo" : "repos";

      return (
        `<section class="list-card${wideCls}" style="--accent:${accentFg};--accent-bg:${accentBg}">` +
        `  <div class="list-accent-bar"></div>` +
        `  <div class="list-head">` +
        `    <div class="list-title-wrap">` +
        `      <span class="list-idx mono">${String(idx + 1).padStart(2, "0")}</span>` +
        `      <h2 class="list-title">${esc(lst.name)}</h2>` +
        `    </div>` +
        `    <span class="count-pill mono">${lst.repoCount} ${repoUnit}</span>` +
        `  </div>` +
        `  ${listDescHtml}` +
        `  <div class="${reposCls}">${repoRows}</div>` +
        `  <div class="list-foot">` +
        `    <span class="list-slug mono">/lists/${esc(lst.slug)}</span>` +
        `    ${moreHtml}` +
        `  </div>` +
        `</section>`
      );
    })
    .join("");

  const isEn = lang === "en";
  const bioText =
    user.bio ||
    (isEn
      ? `@${user.login}'s curated GitHub Star Lists · Scan to browse live repositories`
      : `@${user.login} 的 GitHub Star Lists 专题分类索引 · 扫码浏览完整开源清单`);
  const overviewListUnit = lists.length === 1 ? "List" : "Lists";
  const overviewRepoUnit = totalListRepos === 1 ? "Repository" : "Repositories";

  const extraCss = `
    ${rootSel} { width: 1236px; }
    ${rootSel} .card-shell { width: 1180px; }
    ${rootSel} .hero {
      padding: 30px 34px 24px;
      border-bottom: 1px solid var(--divider);
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 28px;
    }
    ${rootSel} .hero-left { flex: 1; min-width: 0; }
    ${rootSel} .eyebrow-row {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 14px;
    }
    ${rootSel} .eyebrow {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--link-color);
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      padding: 4px 10px;
      border-radius: 999px;
    }
    ${rootSel} .profile-row {
      display: flex;
      align-items: center;
      gap: 18px;
      margin-bottom: 14px;
    }
    ${rootSel} .hero-title {
      font-size: 30px;
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1.2;
      margin-bottom: 4px;
    }
    ${rootSel} .hero-handle {
      font-size: 14px;
      color: var(--text-muted);
      margin-bottom: 6px;
    }
    ${rootSel} .hero-bio {
      font-size: 14px;
      color: var(--text-secondary);
      line-height: 1.45;
    }
    ${rootSel} .lang-bar {
      height: 8px;
      border-radius: 999px;
      overflow: hidden;
      display: flex;
      gap: 2px;
      background: var(--pill-bg);
      margin-bottom: 8px;
      max-width: 680px;
    }
    ${rootSel} .lang-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 12px;
      color: var(--text-secondary);
    }
    ${rootSel} .lang-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    ${rootSel} .lang-pct { color: var(--text-muted); }
    ${rootSel} .grid {
      padding: 24px 32px 28px;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 18px;
    }
    ${rootSel} .list-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 18px;
      padding: 16px 18px 14px;
      display: flex;
      flex-direction: column;
      position: relative;
      overflow: hidden;
    }
    ${rootSel} .list-card-wide { grid-column: 1 / -1; }
    ${rootSel} .list-accent-bar {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 3px;
      background: var(--accent);
    }
    ${rootSel} .list-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-bottom: 6px;
    }
    ${rootSel} .list-title-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    ${rootSel} .list-idx {
      font-size: 11px;
      font-weight: 700;
      color: var(--accent);
      background: var(--accent-bg);
      padding: 2px 7px;
      border-radius: 6px;
      flex-shrink: 0;
    }
    ${rootSel} .list-title {
      font-size: 17px;
      font-weight: 750;
      line-height: 1.25;
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    ${rootSel} .count-pill {
      font-size: 11px;
      font-weight: 600;
      color: var(--text-secondary);
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      padding: 3px 8px;
      border-radius: 999px;
      flex-shrink: 0;
    }
    ${rootSel} .list-desc {
      font-size: 12.5px;
      color: var(--text-secondary);
      line-height: 1.45;
      margin-bottom: 10px;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    ${rootSel} .repo-list {
      display: flex;
      flex-direction: column;
      gap: 7px;
      flex: 1;
    }
    ${rootSel} .repo-list-2col {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    ${rootSel} .repo-row {
      background: var(--row-bg);
      border: 1px solid var(--row-border);
      border-radius: 10px;
      padding: 7px 10px;
    }
    ${rootSel} .repo-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    ${rootSel} .repo-name {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
      color: var(--text-primary);
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    ${rootSel} .repo-owner { color: var(--text-muted); font-weight: 400; }
    ${rootSel} .star-badge {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--star-color);
      flex-shrink: 0;
    }
    ${rootSel} .repo-metrics {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    ${rootSel} .delta-badge {
      font-size: 10.5px;
      font-weight: 700;
      color: var(--delta-color);
      background: var(--delta-bg);
      border: 1px solid var(--delta-border);
      padding: 1px 6px;
      border-radius: 999px;
      line-height: 1.35;
      flex-shrink: 0;
    }
    ${rootSel} .repo-desc {
      font-size: 11.5px;
      color: var(--text-muted);
      line-height: 1.35;
      margin-top: 3px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    ${rootSel} .list-foot {
      margin-top: 10px;
      padding-top: 8px;
      border-top: 1px dashed var(--row-border);
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 11px;
      color: var(--text-muted);
    }
    ${rootSel} .more-pill {
      color: var(--accent);
      font-weight: 600;
    }
  `;

  const bodyMarkup = `
  <div class="card-shell">
    <header class="hero">
      <div class="hero-left">
        <div class="eyebrow-row">
          <span class="eyebrow">GitHub Stars Atlas</span>
          <span class="pill mono">${lists.length} ${overviewListUnit} · ${totalListRepos} ${overviewRepoUnit}</span>
          ${overviewDeltaPill}
          <span class="pill mono">${dateStr}</span>
        </div>
        <div class="profile-row">
          ${avatarMarkup(user, 72)}
          <div>
            <h1 class="hero-title">${isEn ? `${esc(displayName)}'s GitHub Stars Atlas` : `${esc(displayName)} 的 GitHub Stars 清单图谱`}</h1>
            <div class="hero-handle mono">@${esc(user.login)} · ${esc(shortUrlLabel(user.starsUrl))}</div>
            <div class="hero-bio">${esc(bioText)}</div>
          </div>
        </div>
        <div class="lang-bar">${langBarSegments}</div>
        <div class="lang-legend">${langLegend}</div>
      </div>
      <div class="qr-panel">
        <div class="qr-box">${qrSvg}</div>
        <div class="qr-cta">${isEn ? "Scan to view Stars" : "扫码直达 Stars 清单"}</div>
        <div class="qr-url mono">${formatQrUrlHtml(qrUrl)}</div>
      </div>
    </header>
    <main class="grid">${cardsHtml}</main>
    <footer class="footer">
      <span>Curated by @${esc(user.login)} · ${isEn ? "Scan to browse live repositories" : "扫码浏览全部实时仓库与更新"}</span>
      <span class="mono">${esc(shortUrlLabel(qrUrl))}</span>
    </footer>
  </div>`;

  return {
    css: baseThemeCss(theme, rootSel) + extraCss,
    html: bodyMarkup,
    width: 1236,
  };
}

export function buildListFragment(
  user,
  lst,
  index,
  totalLists,
  { theme = "light", sortBy = "recent30d", qrUrlOverride = "", rootSel = ".share-card-root", lang = "zh" } = {}
) {
  const accents = theme === "dark" ? ACCENTS_DARK : ACCENTS_LIGHT;
  const [accentFg, accentBg] = accents[index % accents.length];
  const qrUrl = (qrUrlOverride || "").trim() || lst.url;
  const qrSvg = makeQrSvg(qrUrl);
  const allRepos = sortRepos(lst.repos || [], sortBy);
  const isFallback = Boolean(lst.isFallbackStarred);
  const repos = isFallback && allRepos.length > 24 ? allRepos.slice(0, 24) : allRepos;
  const twoCol = repos.length > 8;
  const langStats = computeLanguageStats([lst], 4);
  const totalStars = allRepos.reduce((sum, r) => sum + Number(r.stargazerCount || 0), 0);
  const dateStr = todayDateStr();
  const { label: winLabel, field: recentField } = recentWindowSpec(sortBy);
  let hasRecent = false;
  let listRecentTotal = 0;
  for (const r of allRepos) {
    const val = getRepoRecent(r, recentField);
    if (val !== null) {
      hasRecent = true;
      listRecentTotal += val;
    }
  }
  const listDeltaPill = hasRecent
    ? `<span class="pill delta-hero-pill mono">▲ +${formatStars(listRecentTotal)} · ${winLabel}</span>`
    : "";

  const langPills = langStats
    .map(
      (item) =>
        `<span class="pill"><span class="lang-dot" style="background:${esc(item.color)}"></span>` +
        `${esc(item.name)} · ${item.count}</span>`
    )
    .join("");

  const repoCards = repos
    .map((r, idxR) => {
      const slashIdx = r.nameWithOwner.indexOf("/");
      const owner = slashIdx >= 0 ? r.nameWithOwner.slice(0, slashIdx) : "";
      const repoName = slashIdx >= 0 ? r.nameWithOwner.slice(slashIdx + 1) : r.nameWithOwner;
      const descHtml = r.description ? `  <p class="repo-card-desc">${esc(r.description)}</p>` : "";
      const langHtml = r.language
        ? `<span class="repo-meta-item"><span class="lang-dot" style="background:${esc(r.languageColor)}"></span>${esc(r.language)}</span>`
        : "";
      const topics = r.topics || [];
      const topicsHtml = topics
        .slice(0, 3)
        .map((t) => `<span class="topic-tag">#${esc(t)}</span>`)
        .join("");
      const topicsWrap = topicsHtml ? `    <div class="topics-row">${topicsHtml}</div>` : "";
      const metaHtml =
        langHtml || topicsWrap ? `  <div class="repo-card-meta">${langHtml}${topicsWrap}</div>` : "";
      const delta = getRepoRecent(r, recentField);
      const deltaHtml =
        delta !== null && delta > 0
          ? `<span class="delta-pill mono">▲ +${formatStars(delta)} · ${winLabel}</span>`
          : "";
      return (
        `<article class="repo-card">` +
        `  <div class="repo-card-head">` +
        `    <div class="repo-title-wrap">` +
        `      <span class="repo-num mono">${String(idxR + 1).padStart(2, "0")}</span>` +
        `      <span class="repo-title"><span class="repo-owner">${esc(owner)}/</span><strong>${esc(repoName)}</strong></span>` +
        `    </div>` +
        `    <div class="repo-card-metrics">${deltaHtml}<span class="star-pill mono">★ ${formatStars(r.stargazerCount)}</span></div>` +
        `  </div>` +
        `${descHtml}` +
        `${metaHtml}` +
        `</article>`
      );
    })
    .join("");

  const gridCls = twoCol ? "repo-grid repo-grid-2col" : "repo-grid";
  const displayName = user.name || user.login;
  let badgeText;
  if (isFallback) {
    badgeText = repos.length < allRepos.length ? `STARRED REPOS · TOP ${repos.length}` : "STARRED REPOS";
  } else {
    const visLabel = lst.isPrivate ? "PRIVATE LIST" : "PUBLIC STAR LIST";
    badgeText = `${visLabel} · ${String(index + 1).padStart(2, "0")}/${String(totalLists).padStart(2, "0")}`;
  }

  const isEn = lang === "en";
  const descBlock = lst.description ? `<p class="hero-desc">${esc(lst.description)}</p>` : "";
  const repoUnit = lst.repoCount === 1 ? "Repository" : "Repositories";
  const qrCta = isFallback
    ? (isEn ? "Scan to view Stars" : "扫码直达公开 Stars")
    : (isEn ? "Scan to open this list" : "扫码直达本专题清单");

  const extraCss = `
    ${rootSel} { width: 1080px; }
    ${rootSel} .card-shell {
      width: 1024px;
      --accent: ${accentFg};
      --accent-bg: ${accentBg};
    }
    ${rootSel} .top-stripe {
      height: 5px;
      background: var(--accent);
    }
    ${rootSel} .hero {
      padding: 28px 32px 24px;
      border-bottom: 1px solid var(--divider);
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 24px;
    }
    ${rootSel} .hero-left { flex: 1; min-width: 0; }
    ${rootSel} .eyebrow-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 12px;
      flex-wrap: wrap;
    }
    ${rootSel} .list-badge {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: var(--accent);
      background: var(--accent-bg);
      padding: 4px 10px;
      border-radius: 999px;
    }
    ${rootSel} .hero-title {
      font-size: 32px;
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1.18;
      margin-bottom: 8px;
      color: var(--text-primary);
      overflow-wrap: anywhere;
    }
    ${rootSel} .hero-desc {
      font-size: 15px;
      color: var(--text-secondary);
      line-height: 1.5;
      margin-bottom: 14px;
    }
    ${rootSel} .author-bar {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    ${rootSel} .author-chip {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      font-weight: 600;
      color: var(--text-primary);
      padding-right: 4px;
    }
    ${rootSel} .repo-grid {
      padding: 22px 32px 26px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    ${rootSel} .repo-grid-2col {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
    }
    ${rootSel} .repo-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 16px;
      padding: 15px 18px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    ${rootSel} .repo-card-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }
    ${rootSel} .repo-title-wrap {
      display: flex;
      align-items: center;
      gap: 9px;
      min-width: 0;
    }
    ${rootSel} .repo-num {
      font-size: 11px;
      font-weight: 700;
      color: var(--accent);
      background: var(--accent-bg);
      padding: 2px 7px;
      border-radius: 6px;
      flex-shrink: 0;
    }
    ${rootSel} .repo-title {
      font-size: 16px;
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    ${rootSel} .repo-owner { color: var(--text-muted); font-weight: 400; }
    ${rootSel} .star-pill {
      font-size: 12px;
      font-weight: 700;
      color: var(--star-color);
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      padding: 3px 10px;
      border-radius: 999px;
      flex-shrink: 0;
    }
    ${rootSel} .repo-card-metrics {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    ${rootSel} .delta-pill {
      font-size: 11.5px;
      font-weight: 700;
      color: var(--delta-color);
      background: var(--delta-bg);
      border: 1px solid var(--delta-border);
      padding: 3px 9px;
      border-radius: 999px;
      flex-shrink: 0;
    }
    ${rootSel} .repo-card-desc {
      font-size: 13.5px;
      color: var(--text-secondary);
      line-height: 1.48;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      overflow-wrap: anywhere;
    }
    ${rootSel} .repo-card-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      font-size: 12px;
      color: var(--text-muted);
    }
    ${rootSel} .repo-meta-item {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 500;
    }
    ${rootSel} .topics-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    ${rootSel} .topic-tag {
      font-size: 11px;
      color: var(--link-color);
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      padding: 2px 8px;
      border-radius: 999px;
    }
  `;

  const bodyMarkup = `
  <div class="card-shell">
    <div class="top-stripe"></div>
    <header class="hero">
      <div class="hero-left">
        <div class="eyebrow-row">
          <span class="list-badge mono">${badgeText}</span>
          <span class="pill mono">${lst.repoCount} ${repoUnit}</span>
          <span class="pill mono">Total ★ ${formatStars(totalStars)}</span>
          ${listDeltaPill}
          <span class="pill mono">${dateStr}</span>
        </div>
        <h1 class="hero-title">${esc(lst.name)}</h1>
        ${descBlock}
        <div class="author-bar">
          <span class="author-chip">${avatarMarkup(user, 28)}<span>${esc(displayName)}</span><span class="mono" style="color:var(--text-muted);font-weight:400">@${esc(user.login)}</span></span>
          ${langPills}
        </div>
      </div>
      <div class="qr-panel">
        <div class="qr-box">${qrSvg}</div>
        <div class="qr-cta">${qrCta}</div>
        <div class="qr-url mono">${formatQrUrlHtml(qrUrl)}</div>
      </div>
    </header>
    <main class="${gridCls}">${repoCards}</main>
    <footer class="footer">
      <span>Curated by @${esc(user.login)} · ${isEn ? "Scan to visit all repositories" : "扫码一键访问列表全部仓库"}</span>
      <span class="mono">${esc(shortUrlLabel(qrUrl))}</span>
    </footer>
  </div>`;

  return {
    css: baseThemeCss(theme, rootSel) + extraCss,
    html: bodyMarkup,
    width: 1080,
  };
}

export function wrapStandaloneHtml({ css, html }, title = "GitHub Stars Share Card", lang = "zh") {
  return `<!DOCTYPE html>
<html lang="${lang === "en" ? "en" : "zh-CN"}">
<head>
<meta charset="utf-8"/>
<title>${esc(title)}</title>
<style>${css}</style>
</head>
<body>${html}</body>
</html>`;
}
