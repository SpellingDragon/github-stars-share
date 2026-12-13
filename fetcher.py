import base64
from concurrent.futures import ThreadPoolExecutor
import http.client
import json
import os
import re
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional


REPO_FIELDS = """
  nameWithOwner
  name
  owner { login }
  description
  stargazerCount
  url
  primaryLanguage { name color }
  repositoryTopics(first: 5) {
    nodes { topic { name } }
  }
"""

USER_FIELDS = f"""
  login
  name
  bio
  avatarUrl
  url
  followers {{ totalCount }}
  starredRepositories {{ totalCount }}
  lists(first: 50, after: $listCursor) {{
    totalCount
    pageInfo {{ hasNextPage endCursor }}
    nodes {{
      id
      name
      slug
      description
      isPrivate
      updatedAt
      items(first: 100) {{
        totalCount
        pageInfo {{ hasNextPage endCursor }}
        nodes {{
          ... on Repository {{
            {REPO_FIELDS}
          }}
        }}
      }}
    }}
  }}
"""

LIST_ITEMS_QUERY = f"""
query($id: ID!, $cursor: String!) {{
  node(id: $id) {{
    ... on UserList {{
      items(first: 100, after: $cursor) {{
        pageInfo {{ hasNextPage endCursor }}
        nodes {{
          ... on Repository {{
            {REPO_FIELDS}
          }}
        }}
      }}
    }}
  }}
}}
"""

STARRED_REPOS_QUERY = f"""
query($login: String!) {{
  user(login: $login) {{
    starredRepositories(first: 100, orderBy: {{field: STARRED_AT, direction: DESC}}) {{
      nodes {{
        {REPO_FIELDS}
      }}
    }}
  }}
}}
"""

_VALID_USER_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$")


def parse_stars_target(target: Optional[str]) -> Dict[str, Optional[str]]:
    if not target or not target.strip():
        return {"username": None, "list_slug": None}

    raw = target.strip()
    if raw.startswith("@") and "/" not in raw and "://" not in raw:
        username = raw[1:].strip()
        if not _VALID_USER_RE.match(username):
            raise ValueError(f"Invalid GitHub username: {target!r}")
        return {"username": username, "list_slug": None}

    if "://" in raw or raw.lower().startswith("github.com/"):
        url_str = raw if "://" in raw else f"https://{raw}"
        parsed = urllib.parse.urlparse(url_str)
        host = (parsed.netloc or "").lower()
        if host not in ("github.com", "www.github.com"):
            raise ValueError(f"Unsupported host in URL: {target!r}")
        segments = [urllib.parse.unquote(seg) for seg in parsed.path.split("/") if seg]
        if len(segments) >= 4 and segments[0].lower() == "stars" and segments[2].lower() == "lists":
            username, list_slug = segments[1], segments[3]
            if not _VALID_USER_RE.match(username):
                raise ValueError(f"Invalid GitHub username in URL: {target!r}")
            return {"username": username, "list_slug": list_slug}
        if len(segments) >= 2 and segments[0].lower() == "stars":
            username = segments[1]
            if not _VALID_USER_RE.match(username):
                raise ValueError(f"Invalid GitHub username in URL: {target!r}")
            return {"username": username, "list_slug": None}
        if len(segments) == 1:
            username = segments[0]
            if not _VALID_USER_RE.match(username):
                raise ValueError(f"Invalid GitHub username in URL: {target!r}")
            return {"username": username, "list_slug": None}
        raise ValueError(
            f"Unsupported GitHub URL {target!r}. Expected https://github.com/<user>?tab=stars or https://github.com/stars/<user>/lists/<slug>."
        )

    username = raw.strip("/")
    if not _VALID_USER_RE.match(username):
        raise ValueError(f"Invalid GitHub username or URL: {target!r}")
    return {"username": username, "list_slug": None}


def resolve_token() -> str:
    for env_key in ("GITHUB_TOKEN", "GH_TOKEN"):
        val = os.environ.get(env_key, "").strip()
        if val:
            return val
    try:
        token = subprocess.check_output(
            ["gh", "auth", "token"], stderr=subprocess.DEVNULL, text=True
        ).strip()
        if token:
            return token
    except (FileNotFoundError, subprocess.CalledProcessError):
        pass
    raise RuntimeError(
        "No GitHub token found. Set GITHUB_TOKEN/GH_TOKEN or authenticate via `gh auth login`."
    )


def graphql(token: str, query: str, variables: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    conn = http.client.HTTPSConnection("api.github.com", timeout=30)
    payload = json.dumps({"query": query, "variables": variables or {}})
    headers = {
        "Authorization": f"bearer {token}",
        "User-Agent": "github-stars-share",
        "Content-Type": "application/json",
    }
    try:
        conn.request("POST", "/graphql", body=payload, headers=headers)
        resp = conn.getresponse()
        raw = resp.read().decode("utf-8")
    finally:
        conn.close()

    data = json.loads(raw)
    if resp.status >= 400 or data.get("errors"):
        messages = "; ".join(e.get("message", str(e)) for e in data.get("errors", []))
        raise RuntimeError(f"GitHub GraphQL error ({resp.status}): {messages or raw}")
    return data["data"]


def fetch_avatar_data_uri(url: str) -> str:
    if not url:
        return ""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "github-stars-share"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            ctype = resp.headers.get_content_type() or "image/png"
            b64 = base64.b64encode(resp.read()).decode("ascii")
            return f"data:{ctype};base64,{b64}"
    except Exception:
        return ""


def normalize_repo(node: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if not node or "nameWithOwner" not in node:
        return None
    lang = node.get("primaryLanguage") or {}
    topics = [
        t["topic"]["name"]
        for t in (node.get("repositoryTopics") or {}).get("nodes", [])
        if t and t.get("topic")
    ]
    return {
        "nameWithOwner": node["nameWithOwner"],
        "name": node.get("name") or node["nameWithOwner"].split("/", 1)[-1],
        "owner": (node.get("owner") or {}).get("login") or node["nameWithOwner"].split("/", 1)[0],
        "description": (node.get("description") or "").strip(),
        "stargazerCount": int(node.get("stargazerCount") or 0),
        "url": node.get("url") or f"https://github.com/{node['nameWithOwner']}",
        "language": lang.get("name") or "",
        "languageColor": lang.get("color") or "#8b949e",
        "topics": topics,
    }


def compute_recent_stars_from_history(
    weeks: Any, now_sec: Optional[int] = None
) -> Optional[Dict[str, int]]:
    if not isinstance(weeks, list):
        return None
    if not weeks:
        return {"recentStars7d": 0, "recentStars30d": 0}

    buckets: Dict[int, int] = {}
    newest_week: Optional[int] = None
    for entry in weeks:
        if not isinstance(entry, dict):
            continue
        week_ts = entry.get("week")
        days = entry.get("days")
        if not isinstance(week_ts, (int, float)) or not isinstance(days, list):
            continue
        week_int = int(week_ts)
        if newest_week is None or week_int > newest_week:
            newest_week = week_int
        for idx, val in enumerate(days[:7]):
            day_start = week_int + idx * 86400
            if day_start not in buckets:
                buckets[day_start] = max(0, int(val or 0))

    if not buckets or newest_week is None:
        return None

    now_ts = int(time.time()) if now_sec is None else int(now_sec)
    latest_day: Optional[int] = None
    for ds in sorted(buckets.keys(), reverse=True):
        if ds <= now_ts or buckets[ds] > 0:
            latest_day = ds
            break

    if latest_day is None:
        return {"recentStars7d": 0, "recentStars30d": 0}

    if newest_week + 7 * 86400 <= now_ts:
        cutoff_7d = now_ts - 7 * 86400
        cutoff_30d = now_ts - 30 * 86400
        hi = now_ts + 86400
    else:
        cutoff_7d = latest_day - 6 * 86400
        cutoff_30d = latest_day - 29 * 86400
        hi = latest_day

    return {
        "recentStars7d": sum(cnt for ds, cnt in buckets.items() if cutoff_7d <= ds <= hi),
        "recentStars30d": sum(cnt for ds, cnt in buckets.items() if cutoff_30d <= ds <= hi),
    }


def fetch_repo_star_history(
    full_name: str, token: Optional[str] = None
) -> Dict[str, Any]:
    parts = [p for p in full_name.split("/") if p]
    if len(parts) != 2:
        return {"metrics": None, "rate_limited": False}
    owner_enc = urllib.parse.quote(parts[0], safe="")
    repo_enc = urllib.parse.quote(parts[1], safe="")
    url = f"https://api.github.com/repos/{owner_enc}/{repo_enc}/stargazers/history?per_page=8"
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "github-stars-share",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"

    for attempt in range(2):
        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                if resp.status == 202 and attempt == 0:
                    time.sleep(1.0)
                    continue
                if resp.status != 200:
                    return {"metrics": None, "rate_limited": False}
                payload = json.loads(resp.read().decode("utf-8"))
                return {
                    "metrics": compute_recent_stars_from_history(payload),
                    "rate_limited": False,
                }
        except urllib.error.HTTPError as exc:
            if exc.code == 403 and exc.headers.get("X-RateLimit-Remaining") == "0":
                return {"metrics": None, "rate_limited": True}
            return {"metrics": None, "rate_limited": False}
        except Exception:
            return {"metrics": None, "rate_limited": False}

    return {"metrics": None, "rate_limited": False}


def enrich_recent_stars(
    data: Dict[str, Any], token: Optional[str] = None, max_workers: int = 8
) -> None:
    unique_names: List[str] = []
    seen = set()
    for lst in data.get("lists", []):
        for repo in lst.get("repos", []):
            name = repo.get("nameWithOwner")
            if not name or name in seen:
                continue
            if repo.get("recentStars30d") is not None and repo.get("recentStars7d") is not None:
                continue
            seen.add(name)
            unique_names.append(name)

    if not unique_names:
        return

    stop_event = threading.Event()
    results: Dict[str, Dict[str, int]] = {}

    def worker(full_name: str) -> None:
        if stop_event.is_set():
            return
        res = fetch_repo_star_history(full_name, token=token)
        if res["rate_limited"]:
            stop_event.set()
            return
        if res["metrics"] is not None:
            results[full_name] = res["metrics"]

    with ThreadPoolExecutor(max_workers=min(max_workers, len(unique_names))) as pool:
        list(pool.map(worker, unique_names))

    for lst in data.get("lists", []):
        for repo in lst.get("repos", []):
            metrics = results.get(repo.get("nameWithOwner", ""))
            if metrics is not None:
                repo["recentStars7d"] = metrics["recentStars7d"]
                repo["recentStars30d"] = metrics["recentStars30d"]


def fetch_stars_lists(
    username: Optional[str] = None,
    include_private: bool = False,
    token: Optional[str] = None,
    fallback_starred: bool = True,
    include_recent: bool = True,
) -> Dict[str, Any]:
    tok = token or resolve_token()
    use_viewer = username is None or include_private

    if use_viewer:
        query = f"query($listCursor: String) {{ viewer {{ {USER_FIELDS} }} }}"
        root_key = "viewer"
        base_vars: Dict[str, Any] = {}
    else:
        query = f"query($login: String!, $listCursor: String) {{ user(login: $login) {{ {USER_FIELDS} }} }}"
        root_key = "user"
        base_vars = {"login": username}

    user_info: Optional[Dict[str, Any]] = None
    raw_lists: List[Dict[str, Any]] = []
    list_cursor: Optional[str] = None

    while True:
        vars_page = dict(base_vars, listCursor=list_cursor)
        data = graphql(tok, query, vars_page)
        account = data.get(root_key)
        if not account:
            raise RuntimeError(f"GitHub user not found: {username}")

        if username and use_viewer and account["login"].lower() != username.lower():
            use_viewer = False
            query = f"query($login: String!, $listCursor: String) {{ user(login: $login) {{ {USER_FIELDS} }} }}"
            root_key = "user"
            base_vars = {"login": username}
            raw_lists = []
            list_cursor = None
            continue

        if user_info is None:
            user_info = {
                "login": account["login"],
                "name": (account.get("name") or "").strip(),
                "bio": (account.get("bio") or "").strip(),
                "avatarUrl": account.get("avatarUrl") or "",
                "avatarDataUri": fetch_avatar_data_uri(account.get("avatarUrl") or ""),
                "url": account.get("url") or f"https://github.com/{account['login']}",
                "starsUrl": f"https://github.com/{account['login']}?tab=stars",
                "followers": (account.get("followers") or {}).get("totalCount", 0),
                "totalStarred": (account.get("starredRepositories") or {}).get("totalCount", 0),
            }

        lists_conn = account["lists"]
        raw_lists.extend(lists_conn.get("nodes") or [])
        page_info = lists_conn.get("pageInfo") or {}
        if not page_info.get("hasNextPage"):
            break
        list_cursor = page_info.get("endCursor")

    assert user_info is not None
    login = user_info["login"]

    lists: List[Dict[str, Any]] = []
    for raw in raw_lists:
        if raw.get("isPrivate") and not include_private:
            continue

        items_conn = raw["items"]
        repo_nodes = list(items_conn.get("nodes") or [])
        item_page = items_conn.get("pageInfo") or {}
        while item_page.get("hasNextPage"):
            more = graphql(tok, LIST_ITEMS_QUERY, {"id": raw["id"], "cursor": item_page["endCursor"]})
            more_conn = (more.get("node") or {}).get("items") or {}
            repo_nodes.extend(more_conn.get("nodes") or [])
            item_page = more_conn.get("pageInfo") or {}

        repos = [r for r in (normalize_repo(n) for n in repo_nodes) if r is not None]
        lists.append(
            {
                "id": raw["id"],
                "name": raw["name"],
                "slug": raw["slug"],
                "description": (raw.get("description") or "").strip(),
                "isPrivate": bool(raw.get("isPrivate")),
                "updatedAt": raw.get("updatedAt") or "",
                "url": f"https://github.com/stars/{login}/lists/{raw['slug']}",
                "repoCount": len(repos),
                "totalStars": sum(r["stargazerCount"] for r in repos),
                "repos": repos,
            }
        )

    if fallback_starred and not any(lst["repos"] for lst in lists) and user_info["totalStarred"] > 0:
        starred_data = graphql(tok, STARRED_REPOS_QUERY, {"login": login})
        starred_nodes = ((starred_data.get("user") or {}).get("starredRepositories") or {}).get("nodes") or []
        starred_repos = [r for r in (normalize_repo(n) for n in starred_nodes) if r is not None]
        if starred_repos:
            lists.append(
                {
                    "id": f"fallback-starred-{login}",
                    "name": "Starred Repositories",
                    "slug": "starred-repositories",
                    "description": f"@{login} 近期公开 Star 仓库精选（基于公开 Stars 自动聚合）",
                    "isPrivate": False,
                    "isFallbackStarred": True,
                    "updatedAt": "",
                    "url": user_info["starsUrl"],
                    "repoCount": len(starred_repos),
                    "totalStars": sum(r["stargazerCount"] for r in starred_repos),
                    "repos": starred_repos,
                }
            )

    result = {
        "user": user_info,
        "lists": lists,
    }
    if include_recent and lists:
        enrich_recent_stars(result, token=tok)
    return result
