#!/usr/bin/env python3
import argparse
import json
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Dict, List

from fetcher import fetch_stars_lists, parse_stars_target
from templates import build_list_html, build_overview_html


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Extract GitHub Stars Lists and render social share cards with QR codes."
    )
    parser.add_argument(
        "target",
        nargs="?",
        help="GitHub username, @handle, Stars URL, or Star List URL (defaults to authenticated gh user)",
    )
    parser.add_argument(
        "-u",
        "--user",
        help="GitHub username or Stars/List URL (alternative to positional target)",
    )
    parser.add_argument(
        "-l",
        "--list",
        action="append",
        default=[],
        help="Filter specific list slug or name (repeatable or comma-separated)",
    )
    parser.add_argument(
        "-m",
        "--mode",
        choices=("all", "overview", "lists"),
        default=None,
        help="Render overview card, per-list cards, or both (default: lists for a list URL, otherwise all)",
    )
    parser.add_argument(
        "-t",
        "--theme",
        choices=("light", "dark", "both"),
        default="light",
        help="Card color theme (default: light)",
    )
    parser.add_argument(
        "-o",
        "--out",
        default="output",
        help="Output directory for generated PNG images (default: ./output)",
    )
    parser.add_argument(
        "--max-repos",
        type=int,
        default=4,
        help="Max repositories shown per list in overview mode, 0 for all (default: 4)",
    )
    parser.add_argument(
        "--sort",
        choices=("recent30d", "recent7d", "stars", "added"),
        default="recent30d",
        help="Repository sort order within each card (default: recent30d)",
    )
    parser.add_argument(
        "--list-sort",
        choices=("recent30d", "recent7d", "stars", "repos", "name", "github"),
        default="stars",
        help="Star list sort order across cards (default: stars)",
    )
    parser.add_argument(
        "--include-private",
        action="store_true",
        help="Include private star lists (default: public only)",
    )
    parser.add_argument(
        "--strict-lists",
        action="store_true",
        help="Fail when an account has no Star Lists instead of falling back to starred repositories",
    )
    parser.add_argument(
        "--qr-url",
        help="Override QR code URL on the overview card",
    )
    parser.add_argument(
        "--save-json",
        help="Save extracted star lists data to JSON file",
    )
    parser.add_argument(
        "--from-json",
        help="Load star lists data from a previously saved JSON file",
    )
    parser.add_argument(
        "--keep-html",
        action="store_true",
        help="Keep intermediate HTML files inside output/html/",
    )
    return parser.parse_args()


def list_recent_total(lst: Dict[str, Any], field: str) -> Any:
    total = 0
    has_data = False
    for repo in lst.get("repos", []):
        val = repo.get(field)
        if isinstance(val, (int, float)) and not isinstance(val, bool):
            total += max(0, int(val))
            has_data = True
    return total if has_data else None


def sort_lists(lists: List[Dict[str, Any]], list_sort: str) -> List[Dict[str, Any]]:
    if list_sort in ("recent30d", "recent7d"):
        field = "recentStars7d" if list_sort == "recent7d" else "recentStars30d"

        def key_fn(lst: Dict[str, Any]) -> Any:
            recent = list_recent_total(lst, field)
            return (
                0 if recent is not None else 1,
                -(recent or 0),
                -int(lst.get("totalStars", 0)),
                -int(lst.get("repoCount", 0)),
                lst["name"].lower(),
            )

        return sorted(lists, key=key_fn)
    if list_sort == "stars":
        return sorted(
            lists,
            key=lambda lst: (-int(lst.get("totalStars", 0)), -int(lst.get("repoCount", 0)), lst["name"].lower()),
        )
    if list_sort == "repos":
        return sorted(
            lists,
            key=lambda lst: (-int(lst.get("repoCount", 0)), -int(lst.get("totalStars", 0)), lst["name"].lower()),
        )
    if list_sort == "name":
        return sorted(lists, key=lambda lst: lst["name"].lower())
    return list(lists)


def filter_lists(lists: List[Dict[str, Any]], filters: List[str]) -> List[Dict[str, Any]]:
    if not filters:
        return list(lists)
    wanted = {part.strip().lower() for f in filters for part in f.split(",") if part.strip()}
    matched = [
        lst
        for lst in lists
        if lst["slug"].lower() in wanted or lst["name"].lower() in wanted
    ]
    if not matched:
        available = ", ".join(lst["slug"] for lst in lists)
        raise SystemExit(f"No matching star lists for {sorted(wanted)}. Available: {available}")
    return matched


def run_renderer(jobs: List[Dict[str, Any]], work_dir: Path) -> None:
    renderer = Path(__file__).resolve().parent / "renderer.mjs"
    manifest_path = work_dir / "manifest.json"
    manifest_path.write_text(json.dumps(jobs, ensure_ascii=False, indent=2), encoding="utf-8")

    node_bin = shutil.which("node") or "/opt/homebrew/opt/node@20/bin/node"
    subprocess.run([node_bin, str(renderer), str(manifest_path)], check=True)


def main() -> None:
    args = parse_args()
    if args.target and args.user:
        raise SystemExit("Pass either positional target or -u/--user, not both.")

    try:
        parsed = parse_stars_target(args.target or args.user)
    except ValueError as exc:
        raise SystemExit(str(exc))

    list_filters = list(args.list)
    if parsed["list_slug"] and parsed["list_slug"] not in list_filters:
        list_filters.append(parsed["list_slug"])

    mode = args.mode or ("lists" if parsed["list_slug"] and not args.list else "all")

    if args.from_json:
        data = json.loads(Path(args.from_json).read_text(encoding="utf-8"))
    else:
        data = fetch_stars_lists(
            username=parsed["username"],
            include_private=args.include_private,
            fallback_starred=not args.strict_lists,
        )

    if args.save_json:
        save_path = Path(args.save_json)
        save_path.parent.mkdir(parents=True, exist_ok=True)
        save_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

    all_lists = sort_lists([lst for lst in data["lists"] if lst.get("repos")], args.list_sort)
    if not all_lists:
        raise SystemExit(f"No non-empty star lists found for @{data['user']['login']}.")

    total_lists = len(all_lists)
    index_by_key = {(lst.get("id") or lst["slug"]): idx for idx, lst in enumerate(all_lists)}
    selected_lists = filter_lists(all_lists, list_filters)
    render_data = {"user": data["user"], "lists": selected_lists}

    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    themes = ["light", "dark"] if args.theme == "both" else [args.theme]

    if args.keep_html:
        html_dir = out_dir / "html"
        html_dir.mkdir(parents=True, exist_ok=True)
        cleanup_dir = None
    else:
        cleanup_dir = tempfile.TemporaryDirectory(prefix="gh_stars_share_")
        html_dir = Path(cleanup_dir.name)

    try:
        jobs: List[Dict[str, Any]] = []

        for theme in themes:
            if mode in ("all", "overview"):
                overview_html = html_dir / f"overview-{theme}.html"
                overview_html.write_text(
                    build_overview_html(
                        render_data,
                        theme=theme,
                        max_repos=args.max_repos,
                        sort_by=args.sort,
                        list_sort=args.list_sort,
                        qr_url_override=args.qr_url,
                    ),
                    encoding="utf-8",
                )
                jobs.append(
                    {
                        "htmlPath": str(overview_html),
                        "pngPath": str(out_dir / f"stars-overview-{theme}.png"),
                        "width": 1236,
                    }
                )

            if mode in ("all", "lists"):
                lists_dir = out_dir / "lists"
                lists_dir.mkdir(parents=True, exist_ok=True)
                for lst in selected_lists:
                    idx = index_by_key[lst.get("id") or lst["slug"]]
                    list_html = html_dir / f"{lst['slug']}-{theme}.html"
                    list_html.write_text(
                        build_list_html(
                            user=data["user"],
                            lst=lst,
                            index=idx,
                            total_lists=total_lists,
                            theme=theme,
                            sort_by=args.sort,
                        ),
                        encoding="utf-8",
                    )
                    jobs.append(
                        {
                            "htmlPath": str(list_html),
                            "pngPath": str(lists_dir / f"{idx + 1:02d}-{lst['slug']}-{theme}.png"),
                            "width": 1080,
                        }
                    )

        run_renderer(jobs, html_dir)
    finally:
        if cleanup_dir is not None:
            cleanup_dir.cleanup()


if __name__ == "__main__":
    main()
