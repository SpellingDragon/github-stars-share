import html
from datetime import datetime
from typing import Any, Dict, List, Optional

import qrcode


ACCENTS_LIGHT = [
    ("#0969da", "#ddf4ff"),
    ("#1a7f37", "#dafbe1"),
    ("#8250df", "#fbefff"),
    ("#bc4c00", "#fff1e5"),
    ("#cf222e", "#ffebe9"),
    ("#0e7490", "#ecfeff"),
]

ACCENTS_DARK = [
    ("#58a6ff", "rgba(56, 139, 253, 0.16)"),
    ("#3fb950", "rgba(46, 160, 67, 0.18)"),
    ("#bc8cff", "rgba(163, 113, 247, 0.18)"),
    ("#f0883e", "rgba(219, 109, 40, 0.18)"),
    ("#ff7b72", "rgba(248, 81, 73, 0.18)"),
    ("#39c5cf", "rgba(57, 197, 207, 0.16)"),
]


def esc(val: Any) -> str:
    return html.escape("" if val is None else str(val), quote=True)


def format_stars(count: int) -> str:
    if count >= 1_000_000:
        return f"{count / 1_000_000:.1f}M"
    if count >= 1000:
        val = count / 1000.0
        return f"{val:.0f}k" if val >= 100 else f"{val:.1f}k"
    return str(count)


def short_url_label(url: str) -> str:
    for prefix in ("https://", "http://"):
        if url.startswith(prefix):
            return url[len(prefix) :]
    return url


def format_qr_url_html(url: str) -> str:
    label = short_url_label(url)
    parts: List[str] = []
    buf: List[str] = []
    seg_len = 0
    for ch in label:
        if ch == "?":
            if buf:
                parts.append("".join(buf))
                buf = []
            buf.append(esc(ch))
            seg_len = 1
        elif ch == "/":
            buf.append(esc(ch))
            parts.append("".join(buf))
            buf = []
            seg_len = 0
        elif ch == "-" and seg_len >= 26:
            buf.append(esc(ch))
            parts.append("".join(buf))
            buf = []
            seg_len = 0
        else:
            buf.append(esc(ch))
            seg_len += 1
    if buf:
        parts.append("".join(buf))
    return "<wbr>".join(parts)


def make_qr_svg(url: str, dark_color: str = "#0f172a", light_color: str = "#ffffff") -> str:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=1,
        border=2,
    )
    qr.add_data(url)
    qr.make(fit=True)
    matrix = qr.get_matrix()
    size = len(matrix)
    paths: List[str] = []
    for r, row in enumerate(matrix):
        c = 0
        while c < size:
            if row[c]:
                start = c
                while c < size and row[c]:
                    c += 1
                width = c - start
                paths.append(f"M{start} {r}h{width}v1h-{width}z")
            else:
                c += 1
    d = "".join(paths)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" '
        f'shape-rendering="crispEdges" role="img" aria-label="QR Code">'
        f'<rect width="{size}" height="{size}" fill="{esc(light_color)}"/>'
        f'<path d="{d}" fill="{esc(dark_color)}"/>'
        f"</svg>"
    )


def compute_language_stats(lists: List[Dict[str, Any]], top_n: int = 6) -> List[Dict[str, Any]]:
    seen_repos = set()
    counts: Dict[str, Dict[str, Any]] = {}
    unlabeled_count = 0
    total = 0
    for lst in lists:
        for repo in lst.get("repos", []):
            name = repo["nameWithOwner"]
            if name in seen_repos:
                continue
            seen_repos.add(name)
            lang = (repo.get("language") or "").strip()
            total += 1
            if not lang:
                unlabeled_count += 1
                continue
            color = repo.get("languageColor") or "#8b949e"
            if lang not in counts:
                counts[lang] = {"name": lang, "color": color, "count": 0}
            counts[lang]["count"] += 1
    if total == 0:
        return []
    ordered = sorted(counts.values(), key=lambda x: (-x["count"], x["name"]))
    top = ordered[:top_n]
    other_count = unlabeled_count + sum(x["count"] for x in ordered[top_n:])
    if other_count > 0:
        top.append({"name": "Other", "color": "#8b949e", "count": other_count})
    for item in top:
        item["pct"] = round(item["count"] * 100.0 / total, 1)
    return top


def recent_window_spec(sort_by: str, list_sort: str = "stars") -> tuple:
    use_7d = sort_by == "recent7d" or (
        sort_by not in ("recent30d", "recent7d") and list_sort == "recent7d"
    )
    return ("7d", "recentStars7d") if use_7d else ("30d", "recentStars30d")


def get_repo_recent(repo: Dict[str, Any], field: str) -> Optional[int]:
    val = repo.get(field)
    if isinstance(val, (int, float)) and not isinstance(val, bool):
        return max(0, int(val))
    return None


def sort_repos(repos: List[Dict[str, Any]], sort_by: str) -> List[Dict[str, Any]]:
    if sort_by in ("recent30d", "recent7d"):
        field = "recentStars7d" if sort_by == "recent7d" else "recentStars30d"

        def key_fn(r: Dict[str, Any]) -> Any:
            val = get_repo_recent(r, field)
            return (
                0 if val is not None else 1,
                -(val or 0),
                -int(r.get("stargazerCount") or 0),
                r["nameWithOwner"].lower(),
            )

        return sorted(repos, key=key_fn)
    if sort_by == "stars":
        return sorted(repos, key=lambda r: (-int(r.get("stargazerCount") or 0), r["nameWithOwner"].lower()))
    return list(repos)


def avatar_markup(user: Dict[str, Any], size: int = 76) -> str:
    uri = user.get("avatarDataUri") or user.get("avatarUrl") or ""
    login = user.get("login") or "G"
    if uri:
        return f'<img class="avatar" src="{esc(uri)}" alt="{esc(login)}" width="{size}" height="{size}"/>'
    initial = esc(login[:1].upper())
    return f'<div class="avatar avatar-fallback" style="width:{size}px;height:{size}px;font-size:{max(12, size // 2)}px">{initial}</div>'


def theme_css(theme: str) -> str:
    if theme == "dark":
        vars_block = """
        :root {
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
        }
        """
    else:
        vars_block = """
        :root {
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
        }
        """

    return vars_block + """
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg-outer);
      color: var(--text-primary);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif;
      -webkit-font-smoothing: antialiased;
      padding: 28px;
      display: inline-block;
    }
    .card-shell {
      background: var(--sheet-bg);
      border: 1px solid var(--sheet-border);
      border-radius: 26px;
      box-shadow: var(--sheet-shadow);
      overflow: hidden;
    }
    .mono {
      font-family: "SF Mono", "JetBrains Mono", ui-monospace, Menlo, Monaco, Consolas, monospace;
    }
    .avatar {
      border-radius: 50%;
      object-fit: cover;
      border: 2px solid var(--pill-border);
      flex-shrink: 0;
    }
    .avatar-fallback {
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--link-color);
      color: #ffffff;
      font-weight: 700;
      font-size: 28px;
    }
    .qr-panel {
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
    .qr-box {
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
    .qr-box svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    .qr-cta {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-primary);
      text-align: center;
      line-height: 1.3;
    }
    .qr-url {
      font-size: 10px;
      color: var(--text-muted);
      text-align: center;
      overflow-wrap: break-word;
      line-height: 1.35;
      max-width: 100%;
    }
    .pill {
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
    .delta-hero-pill {
      color: var(--delta-color);
      background: var(--delta-bg);
      border-color: var(--delta-border);
    }
    .lang-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      display: inline-block;
      flex-shrink: 0;
    }
    .footer {
      border-top: 1px solid var(--divider);
      padding: 16px 32px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      color: var(--text-muted);
      gap: 16px;
    }
    """


def build_overview_html(
    data: Dict[str, Any],
    theme: str = "light",
    max_repos: int = 4,
    sort_by: str = "recent30d",
    list_sort: str = "stars",
    qr_url_override: Optional[str] = None,
) -> str:
    user = data["user"]
    lists = data["lists"]
    accents = ACCENTS_DARK if theme == "dark" else ACCENTS_LIGHT
    display_name = user["name"] or user["login"]
    qr_url = qr_url_override or user["starsUrl"]
    qr_svg = make_qr_svg(qr_url)
    lang_stats = compute_language_stats(lists, top_n=6)
    unique_repos = {r["nameWithOwner"] for lst in lists for r in lst["repos"]}
    total_list_repos = len(unique_repos) or user.get("totalStarred", 0)
    date_str = datetime.now().strftime("%Y-%m-%d")
    win_label, recent_field = recent_window_spec(sort_by, list_sort)
    recent_by_repo: Dict[str, int] = {}
    for lst in lists:
        for r in lst["repos"]:
            val = get_repo_recent(r, recent_field)
            if val is not None and r["nameWithOwner"] not in recent_by_repo:
                recent_by_repo[r["nameWithOwner"]] = val
    has_recent = len(recent_by_repo) > 0
    unique_recent_total = sum(recent_by_repo.values())
    overview_delta_pill = (
        f'<span class="pill delta-hero-pill mono">▲ +{format_stars(unique_recent_total)} · {win_label}</span>'
        if has_recent
        else ""
    )

    lang_bar_segments = "".join(
        f'<span style="width:{item["pct"]}%;background:{esc(item["color"])}"></span>'
        for item in lang_stats
    )
    lang_legend = "".join(
        f'<span class="lang-item"><span class="lang-dot" style="background:{esc(item["color"])}"></span>'
        f'{esc(item["name"])} <span class="lang-pct">{item["pct"]:.0f}%</span></span>'
        for item in lang_stats
    )

    cards_html: List[str] = []
    odd_total = len(lists) % 2 == 1
    for idx, lst in enumerate(lists):
        accent_fg, accent_bg = accents[idx % len(accents)]
        sorted_repos = sort_repos(lst["repos"], sort_by)
        shown = sorted_repos if max_repos <= 0 else sorted_repos[:max_repos]
        hidden_count = max(0, len(sorted_repos) - len(shown))
        is_wide = odd_total and (idx == len(lists) - 1)

        repo_rows: List[str] = []
        for r in shown:
            owner, repo_name = (r["nameWithOwner"].split("/", 1) + [""])[:2]
            desc = r["description"]
            desc_html = f'<div class="repo-desc">{esc(desc)}</div>' if desc else ""
            lang_dot = (
                f'<span class="lang-dot" style="background:{esc(r["languageColor"])}"></span>'
                if r.get("language")
                else '<span class="lang-dot" style="background:#8b949e"></span>'
            )
            delta = get_repo_recent(r, recent_field)
            delta_html = (
                f'<span class="delta-badge mono">+{format_stars(delta)}/{win_label}</span>'
                if delta is not None and delta > 0
                else ""
            )
            repo_rows.append(
                f'<div class="repo-row">'
                f'  <div class="repo-top">'
                f'    <div class="repo-name">{lang_dot}<span class="repo-owner">{esc(owner)}/</span><strong>{esc(repo_name)}</strong></div>'
                f'    <div class="repo-metrics">{delta_html}<span class="star-badge mono">★ {format_stars(r["stargazerCount"])}</span></div>'
                f'  </div>'
                f'  {desc_html}'
                f'</div>'
            )

        more_html = (
            f'<div class="more-pill">+{hidden_count} more · 扫码或查看专题卡</div>'
            if hidden_count > 0
            else ""
        )
        list_desc = lst.get("description") or ""
        list_desc_html = f'<p class="list-desc">{esc(list_desc)}</p>' if list_desc else ""
        wide_cls = " list-card-wide" if is_wide else ""
        repos_cls = "repo-list repo-list-2col" if (is_wide and len(shown) >= 2) else "repo-list"
        repo_unit = "repo" if lst["repoCount"] == 1 else "repos"

        cards_html.append(
            f'<section class="list-card{wide_cls}" style="--accent:{accent_fg};--accent-bg:{accent_bg}">'
            f'  <div class="list-accent-bar"></div>'
            f'  <div class="list-head">'
            f'    <div class="list-title-wrap">'
            f'      <span class="list-idx mono">{idx + 1:02d}</span>'
            f'      <h2 class="list-title">{esc(lst["name"])}</h2>'
            f'    </div>'
            f'    <span class="count-pill mono">{lst["repoCount"]} {repo_unit}</span>'
            f'  </div>'
            f'  {list_desc_html}'
            f'  <div class="{repos_cls}">{"".join(repo_rows)}</div>'
            f'  <div class="list-foot">'
            f'    <span class="list-slug mono">/lists/{esc(lst["slug"])}</span>'
            f'    {more_html}'
            f'  </div>'
            f'</section>'
        )

    bio_text = user.get("bio") or f"@{user['login']} 的 GitHub Star Lists 专题分类索引 · 扫码浏览完整开源清单"
    overview_list_unit = "List" if len(lists) == 1 else "Lists"
    overview_repo_unit = "Repository" if total_list_repos == 1 else "Repositories"

    extra_css = """
    .card-shell { width: 1180px; }
    .hero {
      padding: 30px 34px 24px;
      border-bottom: 1px solid var(--divider);
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 28px;
    }
    .hero-left { flex: 1; min-width: 0; }
    .eyebrow-row {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 14px;
    }
    .eyebrow {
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
    .profile-row {
      display: flex;
      align-items: center;
      gap: 18px;
      margin-bottom: 14px;
    }
    .hero-title {
      font-size: 30px;
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1.2;
      margin-bottom: 4px;
    }
    .hero-handle {
      font-size: 14px;
      color: var(--text-muted);
      margin-bottom: 6px;
    }
    .hero-bio {
      font-size: 14px;
      color: var(--text-secondary);
      line-height: 1.45;
    }
    .stats-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 14px;
    }
    .lang-bar {
      height: 8px;
      border-radius: 999px;
      overflow: hidden;
      display: flex;
      gap: 2px;
      background: var(--pill-bg);
      margin-bottom: 8px;
      max-width: 680px;
    }
    .lang-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 12px;
      color: var(--text-secondary);
    }
    .lang-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .lang-pct { color: var(--text-muted); }
    .grid {
      padding: 24px 32px 28px;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 18px;
    }
    .list-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 18px;
      padding: 16px 18px 14px;
      display: flex;
      flex-direction: column;
      position: relative;
      overflow: hidden;
    }
    .list-card-wide {
      grid-column: 1 / -1;
    }
    .list-accent-bar {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 3px;
      background: var(--accent);
    }
    .list-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-bottom: 6px;
    }
    .list-title-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .list-idx {
      font-size: 11px;
      font-weight: 700;
      color: var(--accent);
      background: var(--accent-bg);
      padding: 2px 7px;
      border-radius: 6px;
      flex-shrink: 0;
    }
    .list-title {
      font-size: 17px;
      font-weight: 750;
      line-height: 1.25;
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .count-pill {
      font-size: 11px;
      font-weight: 600;
      color: var(--text-secondary);
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      padding: 3px 8px;
      border-radius: 999px;
      flex-shrink: 0;
    }
    .list-desc {
      font-size: 12.5px;
      color: var(--text-secondary);
      line-height: 1.45;
      margin-bottom: 10px;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .repo-list {
      display: flex;
      flex-direction: column;
      gap: 7px;
      flex: 1;
    }
    .repo-list-2col {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .repo-row {
      background: var(--row-bg);
      border: 1px solid var(--row-border);
      border-radius: 10px;
      padding: 7px 10px;
    }
    .repo-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .repo-name {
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
    .repo-owner { color: var(--text-muted); font-weight: 400; }
    .star-badge {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--star-color);
      flex-shrink: 0;
    }
    .repo-metrics {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .delta-badge {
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
    .repo-desc {
      font-size: 11.5px;
      color: var(--text-muted);
      line-height: 1.35;
      margin-top: 3px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .list-foot {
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
    .more-pill {
      color: var(--accent);
      font-weight: 600;
    }
    """

    return f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<style>{theme_css(theme)}{extra_css}</style>
</head>
<body>
  <div class="card-shell">
    <header class="hero">
      <div class="hero-left">
        <div class="eyebrow-row">
          <span class="eyebrow">GitHub Stars Atlas</span>
          <span class="pill mono">{len(lists)} {overview_list_unit} · {total_list_repos} {overview_repo_unit}</span>
          {overview_delta_pill}
          <span class="pill mono">{date_str}</span>
        </div>
        <div class="profile-row">
          {avatar_markup(user, 72)}
          <div>
            <h1 class="hero-title">{esc(display_name)} 的 GitHub Stars 清单图谱</h1>
            <div class="hero-handle mono">@{esc(user["login"])} · {esc(short_url_label(user["starsUrl"]))}</div>
            <div class="hero-bio">{esc(bio_text)}</div>
          </div>
        </div>
        <div class="lang-bar">{lang_bar_segments}</div>
        <div class="lang-legend">{lang_legend}</div>
      </div>
      <div class="qr-panel">
        <div class="qr-box">{qr_svg}</div>
        <div class="qr-cta">扫码直达 Stars 清单</div>
        <div class="qr-url mono">{format_qr_url_html(qr_url)}</div>
      </div>
    </header>
    <main class="grid">
      {"".join(cards_html)}
    </main>
    <footer class="footer">
      <span>Curated by @{esc(user["login"])} · 扫码浏览全部实时仓库与更新</span>
      <span class="mono">{esc(short_url_label(qr_url))}</span>
    </footer>
  </div>
</body>
</html>"""


def build_list_html(
    user: Dict[str, Any],
    lst: Dict[str, Any],
    index: int,
    total_lists: int,
    theme: str = "light",
    sort_by: str = "recent30d",
) -> str:
    accents = ACCENTS_DARK if theme == "dark" else ACCENTS_LIGHT
    accent_fg, accent_bg = accents[index % len(accents)]
    qr_url = lst["url"]
    qr_svg = make_qr_svg(qr_url)
    all_repos = sort_repos(lst["repos"], sort_by)
    is_fallback = bool(lst.get("isFallbackStarred"))
    repos = all_repos[:24] if (is_fallback and len(all_repos) > 24) else all_repos
    two_col = len(repos) > 8
    lang_stats = compute_language_stats([lst], top_n=4)
    total_stars = sum(r["stargazerCount"] for r in all_repos)
    date_str = datetime.now().strftime("%Y-%m-%d")
    win_label, recent_field = recent_window_spec(sort_by)
    recent_vals = [v for v in (get_repo_recent(r, recent_field) for r in all_repos) if v is not None]
    has_recent = len(recent_vals) > 0
    list_recent_total = sum(recent_vals)
    list_delta_pill = (
        f'<span class="pill delta-hero-pill mono">▲ +{format_stars(list_recent_total)} · {win_label}</span>'
        if has_recent
        else ""
    )

    lang_pills = "".join(
        f'<span class="pill"><span class="lang-dot" style="background:{esc(item["color"])}"></span>'
        f'{esc(item["name"])} · {item["count"]}</span>'
        for item in lang_stats
    )

    repo_cards: List[str] = []
    for idx_r, r in enumerate(repos, 1):
        owner, repo_name = (r["nameWithOwner"].split("/", 1) + [""])[:2]
        desc = r["description"]
        desc_html = f'  <p class="repo-card-desc">{esc(desc)}</p>' if desc else ""
        lang_html = (
            f'<span class="repo-meta-item"><span class="lang-dot" style="background:{esc(r["languageColor"])}"></span>{esc(r["language"])}</span>'
            if r.get("language")
            else ""
        )
        topics = r.get("topics") or []
        topics_html = "".join(f'<span class="topic-tag">#{esc(t)}</span>' for t in topics[:3])
        topics_wrap = f'    <div class="topics-row">{topics_html}</div>' if topics_html else ""
        meta_html = (
            f'  <div class="repo-card-meta">{lang_html}{topics_wrap}</div>'
            if (lang_html or topics_wrap)
            else ""
        )
        delta = get_repo_recent(r, recent_field)
        delta_html = (
            f'<span class="delta-pill mono">▲ +{format_stars(delta)} · {win_label}</span>'
            if delta is not None and delta > 0
            else ""
        )
        repo_cards.append(
            f'<article class="repo-card">'
            f'  <div class="repo-card-head">'
            f'    <div class="repo-title-wrap">'
            f'      <span class="repo-num mono">{idx_r:02d}</span>'
            f'      <span class="repo-title"><span class="repo-owner">{esc(owner)}/</span><strong>{esc(repo_name)}</strong></span>'
            f'    </div>'
            f'    <div class="repo-card-metrics">{delta_html}<span class="star-pill mono">★ {format_stars(r["stargazerCount"])}</span></div>'
            f'  </div>'
            f'{desc_html}'
            f'{meta_html}'
            f'</article>'
        )

    grid_cls = "repo-grid repo-grid-2col" if two_col else "repo-grid"
    display_name = user["name"] or user["login"]
    if is_fallback:
        vis_label = "STARRED REPOS"
        badge_text = f"{vis_label} · TOP {len(repos)}" if len(repos) < len(all_repos) else vis_label
    else:
        vis_label = "PRIVATE LIST" if lst.get("isPrivate") else "PUBLIC STAR LIST"
        badge_text = f"{vis_label} · {index + 1:02d}/{total_lists:02d}"

    extra_css = f"""
    .card-shell {{
      width: 1024px;
      --accent: {accent_fg};
      --accent-bg: {accent_bg};
    }}
    .top-stripe {{
      height: 5px;
      background: var(--accent);
    }}
    .hero {{
      padding: 28px 32px 24px;
      border-bottom: 1px solid var(--divider);
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 24px;
    }}
    .hero-left {{ flex: 1; min-width: 0; }}
    .eyebrow-row {{
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 12px;
      flex-wrap: wrap;
    }}
    .list-badge {{
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: var(--accent);
      background: var(--accent-bg);
      padding: 4px 10px;
      border-radius: 999px;
    }}
    .hero-title {{
      font-size: 32px;
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1.18;
      margin-bottom: 8px;
      color: var(--text-primary);
      overflow-wrap: anywhere;
    }}
    .hero-desc {{
      font-size: 15px;
      color: var(--text-secondary);
      line-height: 1.5;
      margin-bottom: 14px;
    }}
    .author-bar {{
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }}
    .author-chip {{
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      font-weight: 600;
      color: var(--text-primary);
      padding-right: 4px;
    }}
    .repo-grid {{
      padding: 22px 32px 26px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }}
    .repo-grid-2col {{
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
    }}
    .repo-card {{
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 16px;
      padding: 15px 18px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }}
    .repo-card-head {{
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }}
    .repo-title-wrap {{
      display: flex;
      align-items: center;
      gap: 9px;
      min-width: 0;
    }}
    .repo-num {{
      font-size: 11px;
      font-weight: 700;
      color: var(--accent);
      background: var(--accent-bg);
      padding: 2px 7px;
      border-radius: 6px;
      flex-shrink: 0;
    }}
    .repo-title {{
      font-size: 16px;
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }}
    .repo-owner {{ color: var(--text-muted); font-weight: 400; }}
    .star-pill {{
      font-size: 12px;
      font-weight: 700;
      color: var(--star-color);
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      padding: 3px 10px;
      border-radius: 999px;
      flex-shrink: 0;
    }}
    .repo-card-metrics {{
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }}
    .delta-pill {{
      font-size: 11.5px;
      font-weight: 700;
      color: var(--delta-color);
      background: var(--delta-bg);
      border: 1px solid var(--delta-border);
      padding: 3px 9px;
      border-radius: 999px;
      flex-shrink: 0;
    }}
    .repo-card-desc {{
      font-size: 13.5px;
      color: var(--text-secondary);
      line-height: 1.48;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      overflow-wrap: anywhere;
    }}
    .repo-card-meta {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      font-size: 12px;
      color: var(--text-muted);
    }}
    .repo-meta-item {{
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 500;
    }}
    .topics-row {{
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }}
    .topic-tag {{
      font-size: 11px;
      color: var(--link-color);
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      padding: 2px 8px;
      border-radius: 999px;
    }}
    """

    desc_block = f'<p class="hero-desc">{esc(lst["description"])}</p>' if lst.get("description") else ""
    repo_unit = "Repository" if lst["repoCount"] == 1 else "Repositories"

    return f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<style>{theme_css(theme)}{extra_css}</style>
</head>
<body>
  <div class="card-shell">
    <div class="top-stripe"></div>
    <header class="hero">
      <div class="hero-left">
        <div class="eyebrow-row">
          <span class="list-badge mono">{badge_text}</span>
          <span class="pill mono">{lst["repoCount"]} {repo_unit}</span>
          <span class="pill mono">Total ★ {format_stars(total_stars)}</span>
          {list_delta_pill}
          <span class="pill mono">{date_str}</span>
        </div>
        <h1 class="hero-title">{esc(lst["name"])}</h1>
        {desc_block}
        <div class="author-bar">
          <span class="author-chip">{avatar_markup(user, 28)}<span>{esc(display_name)}</span><span class="mono" style="color:var(--text-muted);font-weight:400">@{esc(user["login"])}</span></span>
          {lang_pills}
        </div>
      </div>
      <div class="qr-panel">
        <div class="qr-box">{qr_svg}</div>
        <div class="qr-cta">{"扫码直达公开 Stars" if is_fallback else "扫码直达本专题清单"}</div>
        <div class="qr-url mono">{format_qr_url_html(qr_url)}</div>
      </div>
    </header>
    <main class="{grid_cls}">
      {"".join(repo_cards)}
    </main>
    <footer class="footer">
      <span>Curated by @{esc(user["login"])} · 扫码一键访问列表全部仓库</span>
      <span class="mono">{esc(short_url_label(qr_url))}</span>
    </footer>
  </div>
</body>
</html>"""
