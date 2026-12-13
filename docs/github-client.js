const VALID_USER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const VALID_SLUG_RE = /^[A-Za-z0-9_.-]+$/;

export const TREND_CACHE_KEY = "gh_stars_share_trend_cache_v1";
export const TREND_UNAVAILABLE_CACHE_KEY = "gh_stars_share_trend_unavailable_v1";
export const RATE_LIMIT_CACHE_KEY = "gh_stars_share_rate_limit_v1";
export const URL_CACHE_KEY = "gh_stars_share_url_cache_v1";
export const TREND_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const URL_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TREND_UNAVAILABLE_TTL_MS = 30 * 60 * 1000;
const TREND_CACHE_MAX_ENTRIES = 2000;
const TREND_UNAVAILABLE_MAX_ENTRIES = 500;
const URL_CACHE_MAX_ENTRIES = 12;
const RATE_LIMIT_STALE_MS = 2 * 60 * 60 * 1000;
const DEFAULT_ITEM_MS = 650;
const DEFAULT_TOKEN_CONCURRENCY = 4;

const LANG_COLORS = {
  Python: "#3572A5",
  Go: "#00ADD8",
  TypeScript: "#3178c6",
  JavaScript: "#f1e05a",
  Rust: "#dea584",
  "C++": "#f34b7d",
  C: "#555555",
  "C#": "#178600",
  Java: "#b07219",
  Kotlin: "#A97BFF",
  Swift: "#F05138",
  Ruby: "#701516",
  PHP: "#4F5D95",
  Shell: "#89e051",
  HTML: "#e34c26",
  CSS: "#563d7c",
  Vue: "#41b883",
  Svelte: "#ff3e00",
  Dart: "#00B4AB",
  Lua: "#000080",
  Zig: "#ec915c",
  Elixir: "#6e4a7e",
  Scala: "#c22d40",
  Haskell: "#5e5086",
  R: "#198CE7",
  Julia: "#a270ba",
  Jupyter: "#DA5B0B",
  "Jupyter Notebook": "#DA5B0B",
  Dockerfile: "#384d54",
  Makefile: "#427819",
  Nix: "#7e7eff",
  Solidity: "#AA6746",
  ObjectiveC: "#438eff",
  "Objective-C": "#438eff",
  PowerShell: "#012456",
  Assembly: "#6E4C13",
  Perl: "#0298c3",
  Clojure: "#db5855",
  Erlang: "#B83998",
  OCaml: "#ef7a08",
  Astro: "#ff5a03",
  MDX: "#fcb32c",
  Markdown: "#083fa1",
};

const REPO_FIELDS = `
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
`;

const USER_FIELDS = `
  login
  name
  bio
  avatarUrl
  url
  followers { totalCount }
  starredRepositories { totalCount }
  lists(first: 50, after: $listCursor) {
    totalCount
    pageInfo { hasNextPage endCursor }
    nodes {
      id
      name
      slug
      description
      isPrivate
      updatedAt
      items(first: 100) {
        totalCount
        pageInfo { hasNextPage endCursor }
        nodes {
          ... on Repository {
            ${REPO_FIELDS}
          }
        }
      }
    }
  }
`;

const LIST_ITEMS_QUERY = `
query($id: ID!, $cursor: String!) {
  node(id: $id) {
    ... on UserList {
      items(first: 100, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          ... on Repository {
            ${REPO_FIELDS}
          }
        }
      }
    }
  }
}
`;

const STARRED_REPOS_QUERY = `
query($login: String!) {
  user(login: $login) {
    starredRepositories(first: 100, orderBy: {field: STARRED_AT, direction: DESC}) {
      nodes {
        ${REPO_FIELDS}
      }
    }
  }
}
`;

export function parseStarsInput(rawInput) {
  const raw = (rawInput || "").trim();
  if (!raw) {
    throw new Error("Please enter a GitHub Stars URL, Star List URL, or username.");
  }

  if (raw.startsWith("@") && !raw.includes("/") && !raw.includes("://")) {
    const username = raw.slice(1).trim();
    if (!VALID_USER_RE.test(username)) {
      throw new Error(`Invalid GitHub username: ${raw}`);
    }
    return { username, listSlug: null };
  }

  if (raw.includes("://") || raw.toLowerCase().startsWith("github.com/")) {
    const normalized = raw.includes("://") ? raw : `https://${raw}`;
    let parsed;
    try {
      parsed = new URL(normalized);
    } catch {
      throw new Error(`Invalid URL: ${raw}`);
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== "github.com" && host !== "www.github.com") {
      throw new Error("Only github.com links are supported.");
    }
    const segments = parsed.pathname
      .split("/")
      .filter(Boolean)
      .map((s) => decodeURIComponent(s));

    if (segments.length >= 4 && segments[0].toLowerCase() === "stars" && segments[2].toLowerCase() === "lists") {
      const username = segments[1];
      const listSlug = segments[3];
      if (!VALID_USER_RE.test(username) || !VALID_SLUG_RE.test(listSlug)) {
        throw new Error(`Invalid Star List URL: ${raw}`);
      }
      return { username, listSlug };
    }
    if (segments.length >= 2 && segments[0].toLowerCase() === "stars") {
      const username = segments[1];
      if (!VALID_USER_RE.test(username)) {
        throw new Error(`Invalid GitHub username in URL: ${raw}`);
      }
      return { username, listSlug: null };
    }
    if (segments.length === 1) {
      const username = segments[0];
      if (!VALID_USER_RE.test(username)) {
        throw new Error(`Invalid GitHub username in URL: ${raw}`);
      }
      return { username, listSlug: null };
    }
    throw new Error(
      "Unsupported GitHub URL. Use https://github.com/<user>?tab=stars or https://github.com/stars/<user>/lists/<slug>."
    );
  }

  const username = raw.replace(/^\/+|\/+$/g, "");
  if (!VALID_USER_RE.test(username)) {
    throw new Error(`Invalid GitHub username or URL: ${raw}`);
  }
  return { username, listSlug: null };
}

export function buildTargetKey({ username, listSlug }) {
  const user = String(username || "").trim().toLowerCase();
  const slug = String(listSlug || "").trim().toLowerCase();
  return slug ? `list:${user}/${slug}` : `user:${user}`;
}

export function buildCanonicalStarsUrl({ username, listSlug }) {
  const user = String(username || "").trim();
  const slug = String(listSlug || "").trim();
  return slug ? `https://github.com/stars/${user}/lists/${slug}` : `https://github.com/${user}?tab=stars`;
}

function makeAbortError() {
  return new DOMException("Aborted", "AbortError");
}

function createLinkedAbortControl(externalSignal, timeoutMs) {
  if (externalSignal?.aborted) {
    throw makeAbortError();
  }
  const controller = new AbortController();
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  const onAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onAbort, { once: true });
  return {
    signal: controller.signal,
    cleanup() {
      if (timer) clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onAbort);
    },
  };
}

export async function fetchAvatarAsDataUri(url, externalSignal = null) {
  if (!url) return "";
  let linked;
  try {
    linked = createLinkedAbortControl(externalSignal, 8000);
    const resp = await fetch(url, { mode: "cors", signal: linked.signal });
    if (!resp.ok) return "";
    const blob = await resp.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => resolve("");
      reader.readAsDataURL(blob);
    });
  } catch (err) {
    if (externalSignal?.aborted || err?.name === "AbortError") {
      if (externalSignal?.aborted) throw makeAbortError();
    }
    return "";
  } finally {
    linked?.cleanup();
  }
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 15000) {
  const externalSignal = options.signal || null;
  const linked = createLinkedAbortControl(externalSignal, timeoutMs);
  try {
    const resp = await fetch(url, { ...options, signal: linked.signal });
    const text = await resp.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { resp, text, json };
  } catch (err) {
    if (externalSignal?.aborted) throw makeAbortError();
    throw err;
  } finally {
    linked.cleanup();
  }
}

async function runGraphQL(token, query, variables = {}) {
  const { resp, text, json } = await fetchJsonWithTimeout(
    "https://api.github.com/graphql",
    {
      method: "POST",
      headers: {
        Authorization: `bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
    },
    20000
  );
  if (!resp.ok || !json || (json.errors && json.errors.length)) {
    const msgs = json?.errors?.map((e) => e.message).join("; ") || json?.message || text.slice(0, 200);
    throw new Error(`GitHub GraphQL (${resp.status}): ${msgs}`);
  }
  return json.data;
}

function normalizeGraphQLRepo(node) {
  if (!node || !node.nameWithOwner) return null;
  const lang = node.primaryLanguage || {};
  const topics = (node.repositoryTopics?.nodes || [])
    .map((t) => t?.topic?.name)
    .filter(Boolean);
  return {
    nameWithOwner: node.nameWithOwner,
    name: node.name || node.nameWithOwner.split("/").slice(1).join("/"),
    owner: node.owner?.login || node.nameWithOwner.split("/")[0],
    description: (node.description || "").trim(),
    stargazerCount: Number(node.stargazerCount || 0),
    url: node.url || `https://github.com/${node.nameWithOwner}`,
    language: lang.name || "",
    languageColor: lang.color || LANG_COLORS[lang.name] || "#8b949e",
    topics,
  };
}

function normalizeRestRepo(item) {
  if (!item || !item.full_name) return null;
  const lang = item.language || "";
  return {
    nameWithOwner: item.full_name,
    name: item.name || item.full_name.split("/").slice(1).join("/"),
    owner: item.owner?.login || item.full_name.split("/")[0],
    description: (item.description || "").trim(),
    stargazerCount: Number(item.stargazers_count || 0),
    url: item.html_url || `https://github.com/${item.full_name}`,
    language: lang,
    languageColor: LANG_COLORS[lang] || "#8b949e",
    topics: Array.isArray(item.topics) ? item.topics.slice(0, 5) : [],
  };
}

export async function fetchViaGraphQL({ username, listSlug, token, includePrivate = false, onStatus }) {
  onStatus?.(`GraphQL fetching @${username}...`);
  let useViewer = Boolean(includePrivate);
  let query = useViewer
    ? `query($listCursor: String) { viewer { ${USER_FIELDS} } }`
    : `query($login: String!, $listCursor: String) { user(login: $login) { ${USER_FIELDS} } }`;
  let rootKey = useViewer ? "viewer" : "user";
  let baseVars = useViewer ? {} : { login: username };

  let userInfo = null;
  const rawLists = [];
  let listCursor = null;

  while (true) {
    const data = await runGraphQL(token, query, { ...baseVars, listCursor });
    const account = data?.[rootKey];
    if (!account) {
      throw new Error(`GitHub user not found: @${username}`);
    }

    if (useViewer && account.login.toLowerCase() !== username.toLowerCase()) {
      useViewer = false;
      query = `query($login: String!, $listCursor: String) { user(login: $login) { ${USER_FIELDS} } }`;
      rootKey = "user";
      baseVars = { login: username };
      rawLists.length = 0;
      listCursor = null;
      continue;
    }

    if (!userInfo) {
      userInfo = {
        login: account.login,
        name: (account.name || "").trim(),
        bio: (account.bio || "").trim(),
        avatarUrl: account.avatarUrl || "",
        avatarDataUri: "",
        url: account.url || `https://github.com/${account.login}`,
        starsUrl: `https://github.com/${account.login}?tab=stars`,
        followers: account.followers?.totalCount || 0,
        totalStarred: account.starredRepositories?.totalCount || 0,
      };
    }

    const conn = account.lists || {};
    rawLists.push(...(conn.nodes || []));
    if (!conn.pageInfo?.hasNextPage) break;
    listCursor = conn.pageInfo.endCursor;
  }

  userInfo.avatarDataUri = await fetchAvatarAsDataUri(userInfo.avatarUrl);
  const login = userInfo.login;
  const lists = [];

  for (const raw of rawLists) {
    if (raw.isPrivate && !includePrivate) continue;
    const repoNodes = [...(raw.items?.nodes || [])];
    let itemPage = raw.items?.pageInfo || {};
    while (itemPage.hasNextPage) {
      onStatus?.(`GraphQL loading list "${raw.name}" (${repoNodes.length}+ repos)...`);
      const more = await runGraphQL(token, LIST_ITEMS_QUERY, { id: raw.id, cursor: itemPage.endCursor });
      const moreConn = more?.node?.items || {};
      repoNodes.push(...(moreConn.nodes || []));
      itemPage = moreConn.pageInfo || {};
    }
    const repos = repoNodes.map(normalizeGraphQLRepo).filter(Boolean);
    lists.push({
      id: raw.id,
      name: raw.name,
      slug: raw.slug,
      description: (raw.description || "").trim(),
      isPrivate: Boolean(raw.isPrivate),
      updatedAt: raw.updatedAt || "",
      url: `https://github.com/stars/${login}/lists/${raw.slug}`,
      repoCount: repos.length,
      totalStars: repos.reduce((sum, r) => sum + r.stargazerCount, 0),
      repos,
    });
  }

  if (listSlug) {
    const matched = lists.find((l) => l.slug.toLowerCase() === listSlug.toLowerCase());
    if (!matched) {
      throw new Error(`Star list "${listSlug}" not found for @${login} (or it is private).`);
    }
  } else if (!lists.some((l) => l.repos.length > 0) && userInfo.totalStarred > 0) {
    onStatus?.(`No Star Lists found for @${login}; loading starred repositories...`);
    const starredData = await runGraphQL(token, STARRED_REPOS_QUERY, { login });
    const nodes = starredData?.user?.starredRepositories?.nodes || [];
    const starredRepos = nodes.map(normalizeGraphQLRepo).filter(Boolean);
    if (starredRepos.length) {
      lists.push({
        id: `fallback-starred-${login}`,
        name: "Starred Repositories",
        slug: "starred-repositories",
        description: `@${login} 近期公开 Star 仓库精选（基于公开 Stars 自动聚合）`,
        isPrivate: false,
        isFallbackStarred: true,
        updatedAt: "",
        url: userInfo.starsUrl,
        repoCount: starredRepos.length,
        totalStars: starredRepos.reduce((sum, r) => sum + r.stargazerCount, 0),
        repos: starredRepos,
      });
    }
  }

  return {
    data: { user: userInfo, lists },
    sourceLabel: "GitHub GraphQL API (Full Fields)",
    partialNotice: "",
  };
}

function buildProxyUrls(targetUrl, customProxy) {
  const encoded = encodeURIComponent(targetUrl);
  if (customProxy && customProxy.trim()) {
    const p = customProxy.trim();
    if (p.includes("{url}")) {
      return [{ label: "Custom Proxy", url: p.replace("{url}", encoded), type: "raw" }];
    }
    if (p.endsWith("=")) {
      return [{ label: "Custom Proxy", url: `${p}${encoded}`, type: "raw" }];
    }
    const sep = p.includes("?") ? "&" : "?";
    return [{ label: "Custom Proxy", url: `${p}${sep}url=${encoded}`, type: "raw" }];
  }
  return [
    { label: "allorigins-get", url: `https://api.allorigins.win/get?url=${encoded}`, type: "allorigins" },
    { label: "allorigins-raw", url: `https://api.allorigins.win/raw?url=${encoded}`, type: "raw" },
    { label: "codetabs", url: `https://api.codetabs.com/v1/proxy?quest=${encoded}`, type: "raw" },
  ];
}

function isLikelyGitHubHtml(html) {
  if (!html || html.length < 1500) return false;
  return (
    html.includes('content="GitHub"') ||
    html.includes("user-list-repositories") ||
    html.includes("vcard-username") ||
    html.includes("github.githubassets.com")
  );
}

async function probeProxyEndpoint(ep, timeoutMs, signal = null) {
  const { resp, text, json } = await fetchJsonWithTimeout(ep.url, { signal }, timeoutMs);
  if (!resp.ok) {
    throw new Error(`${ep.label}: HTTP ${resp.status}`);
  }
  const html = ep.type === "allorigins" ? json?.contents || "" : text;
  const upstreamStatus = ep.type === "allorigins" ? Number(json?.status?.http_code || 200) : resp.status;
  if (
    upstreamStatus === 404 ||
    html.includes("<title>Page not found · GitHub") ||
    html.includes("This is not the web page you are looking for")
  ) {
    const notFoundErr = new Error("NOT_FOUND");
    notFoundErr.isNotFound = true;
    throw notFoundErr;
  }
  if (!isLikelyGitHubHtml(html)) {
    throw new Error(`${ep.label}: non-GitHub response`);
  }
  return { html, proxyLabel: ep.label };
}

async function fetchHtmlViaProxy(targetUrl, customProxy, signal = null) {
  if (signal?.aborted) throw makeAbortError();
  const endpoints = buildProxyUrls(targetUrl, customProxy);
  const hasCustomProxy = Boolean(customProxy && customProxy.trim());
  if (hasCustomProxy) {
    try {
      return await probeProxyEndpoint(endpoints[0], 14000, signal);
    } catch (err) {
      if (signal?.aborted) throw makeAbortError();
      if (err?.isNotFound) throw new Error("NOT_FOUND");
      throw new Error(err?.name === "AbortError" ? `${endpoints[0].label}: timeout` : err?.message || "CORS proxy request failed");
    }
  }

  try {
    return await Promise.any(endpoints.map((ep) => probeProxyEndpoint(ep, 12000, signal)));
  } catch (aggErr) {
    if (signal?.aborted) throw makeAbortError();
    const errs = Array.isArray(aggErr?.errors) ? aggErr.errors : [aggErr];
    if (errs.some((e) => e?.isNotFound)) {
      throw new Error("NOT_FOUND");
    }
    const msgs = errs.map((e) => (e?.name === "AbortError" ? "public proxy timeout" : e?.message || "failed"));
    throw new Error(msgs.join("; ") || "CORS proxy request failed");
  }
}

function parseRepoCardElement(el) {
  const link = el.querySelector("h2 a[href], h3 a[href]");
  if (!link) return null;
  const href = (link.getAttribute("href") || "").trim();
  const parts = href.replace(/^\/+|\/+$/g, "").split("/");
  if (parts.length !== 2) return null;
  const [owner, name] = parts;
  const nameWithOwner = `${owner}/${name}`;

  const descEl = el.querySelector('p[itemprop="description"]');
  const langEl = el.querySelector('[itemprop="programmingLanguage"]');
  const colorEl = el.querySelector(".repo-language-color");
  const starEl = el.querySelector(`a[href$="/stargazers"]`);

  let languageColor = "#8b949e";
  if (colorEl) {
    const bg = colorEl.style?.backgroundColor || "";
    const styleAttr = colorEl.getAttribute("style") || "";
    const m = styleAttr.match(/background-color:\s*([^;]+)/i);
    languageColor = (m ? m[1] : bg).trim() || "#8b949e";
  }

  let stargazerCount = 0;
  if (starEl) {
    const digits = (starEl.textContent || "").replace(/[^\d]/g, "");
    if (digits) stargazerCount = Number(digits);
  }

  const language = (langEl?.textContent || "").trim();
  if (languageColor === "#8b949e" && LANG_COLORS[language]) {
    languageColor = LANG_COLORS[language];
  }

  return {
    nameWithOwner,
    name,
    owner,
    description: (descEl?.textContent || "").trim(),
    stargazerCount,
    url: `https://github.com/${nameWithOwner}`,
    language,
    languageColor,
    topics: [],
  };
}

function parseUserStarsTabHtml(html, fallbackUsername) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const login =
    (doc.querySelector('.p-nickname[itemprop="additionalName"]')?.textContent || "").trim() ||
    fallbackUsername;
  const name = (doc.querySelector('.p-name[itemprop="name"]')?.textContent || "").trim();
  const bioEl = doc.querySelector(".user-profile-bio");
  const bio = bioEl && !bioEl.hasAttribute("hidden") ? (bioEl.textContent || "").trim() : "";

  const avatarImg =
    doc.querySelector('img.avatar-user[src*="avatars.githubusercontent.com"]') ||
    doc.querySelector('meta[property="og:image"]');
  const rawAvatar =
    avatarImg?.getAttribute("src") || avatarImg?.getAttribute("content") || "";
  const avatarUrl = rawAvatar.replace(/([?&])s=\d+/, "$1s=200");

  const counterEl = doc.querySelector('a[href$="?tab=stars"] .Counter, #stars-tab .Counter');
  const totalStarredText = counterEl?.getAttribute("title") || counterEl?.textContent || "0";
  const totalStarred = Number(totalStarredText.replace(/[^\d]/g, "")) || 0;

  const listSummaries = [];
  const seenSlugs = new Set();
  const prefix = `/stars/${login.toLowerCase()}/lists/`;

  for (const anchor of doc.querySelectorAll('a[href*="/stars/"][href*="/lists/"]')) {
    const href = anchor.getAttribute("href") || "";
    const lowerHref = href.toLowerCase();
    if (!lowerHref.startsWith(prefix)) continue;
    const slug = href.slice(prefix.length).split(/[/?#]/)[0];
    if (!slug || seenSlugs.has(slug.toLowerCase())) continue;
    seenSlugs.add(slug.toLowerCase());

    const titleText = (anchor.querySelector("h3")?.textContent || "").trim() || slug;
    const descText = (anchor.querySelector("span")?.textContent || "").trim();
    const countMatch = (anchor.textContent || "").match(/(\d+)\s+repositor/i);
    listSummaries.push({
      id: `html-${login}-${slug}`,
      name: titleText,
      slug,
      description: descText,
      isPrivate: false,
      updatedAt: "",
      url: `https://github.com/stars/${login}/lists/${slug}`,
      expectedCount: countMatch ? Number(countMatch[1]) : 0,
    });
  }

  const starredRepos = [];
  for (const item of doc.querySelectorAll("div.col-12.border-bottom")) {
    const repo = parseRepoCardElement(item);
    if (repo) starredRepos.push(repo);
  }

  return {
    user: {
      login,
      name,
      bio,
      avatarUrl,
      avatarDataUri: "",
      url: `https://github.com/${login}`,
      starsUrl: `https://github.com/${login}?tab=stars`,
      followers: 0,
      totalStarred: totalStarred || starredRepos.length,
    },
    listSummaries,
    starredRepos,
  };
}

function parseListPageHtml(html, username, slug) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const container = doc.querySelector("#user-list-repositories");
  const headerWrap = container?.previousElementSibling;
  const h1 = headerWrap?.querySelector("h1") || doc.querySelector("main h1");
  const title = (h1?.textContent || "").trim() || slug;
  const descEl = headerWrap?.querySelector(".f4") || h1?.parentElement?.nextElementSibling;
  const description = descEl && !descEl.classList.contains("color-fg-muted")
    ? (descEl.textContent || "").trim()
    : "";

  const repos = [];
  const seen = new Set();
  const repoScope = container || doc;
  for (const el of repoScope.querySelectorAll("div.col-12.border-bottom")) {
    const repo = parseRepoCardElement(el);
    if (repo && !seen.has(repo.nameWithOwner)) {
      seen.add(repo.nameWithOwner);
      repos.push(repo);
    }
  }

  const nextLink =
    doc.querySelector('a.next_page[href], a[rel="next"][href], .paginate-container a[href*="page="]') ||
    null;
  let nextUrl = null;
  if (nextLink && nextLink.textContent?.toLowerCase().includes("next")) {
    const rawHref = nextLink.getAttribute("href");
    if (rawHref) {
      nextUrl = rawHref.startsWith("http") ? rawHref : `https://github.com${rawHref}`;
    }
  }

  const avatarImg = doc.querySelector(`img.avatar-user[alt="@${username}"], img.avatar-user`);
  const avatarUrl = (avatarImg?.getAttribute("src") || "").replace(/([?&])s=\d+/, "$1s=200");

  return {
    name: title,
    slug,
    description,
    repos,
    nextUrl,
    avatarUrl,
  };
}

export function readPersistedRateLimit(nowMs = Date.now()) {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(RATE_LIMIT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const updatedAt = Number(parsed.updatedAt || 0);
    if (!updatedAt || nowMs - updatedAt > RATE_LIMIT_STALE_MS) return null;
    const limit = Number(parsed.limit) > 0 ? Math.trunc(Number(parsed.limit)) : 60;
    let remaining =
      parsed.remaining !== null && parsed.remaining !== undefined && Number.isFinite(Number(parsed.remaining))
        ? Math.max(0, Math.trunc(Number(parsed.remaining)))
        : null;
    let reset =
      parsed.reset !== null && parsed.reset !== undefined && Number.isFinite(Number(parsed.reset)) && Number(parsed.reset) > 0
        ? Math.trunc(Number(parsed.reset))
        : null;
    const avgItemMs =
      Number(parsed.avgItemMs) >= 50 && Number.isFinite(Number(parsed.avgItemMs))
        ? Number(parsed.avgItemMs)
        : DEFAULT_ITEM_MS;

    if (reset !== null && reset * 1000 <= nowMs && updatedAt < reset * 1000) {
      remaining = limit;
      reset = null;
    }
    return { limit, remaining, reset, avgItemMs, updatedAt };
  } catch {
    return null;
  }
}

export function writePersistedRateLimit(patch, nowMs = Date.now()) {
  if (typeof localStorage === "undefined" || !patch || typeof patch !== "object") return;
  try {
    const prev = readPersistedRateLimit(nowMs) || {};
    const next = {
      limit: Number(patch.limit) > 0 ? Math.trunc(Number(patch.limit)) : prev.limit || 60,
      remaining:
        patch.remaining !== undefined && patch.remaining !== null && Number.isFinite(Number(patch.remaining))
          ? Math.max(0, Math.trunc(Number(patch.remaining)))
          : prev.remaining ?? null,
      reset:
        patch.reset !== undefined
          ? patch.reset !== null && Number.isFinite(Number(patch.reset)) && Number(patch.reset) > 0
            ? Math.trunc(Number(patch.reset))
            : null
          : prev.reset ?? null,
      avgItemMs:
        patch.avgItemMs !== undefined && Number(patch.avgItemMs) >= 50 && Number.isFinite(Number(patch.avgItemMs))
          ? Math.round(Number(patch.avgItemMs))
          : prev.avgItemMs || DEFAULT_ITEM_MS,
      updatedAt: nowMs,
    };
    localStorage.setItem(RATE_LIMIT_CACHE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

function extractRateLimitFromResponse(resp, retryAfterSec = 0) {
  if (!resp?.headers) return { limit: null, remaining: null, reset: null };
  const limitHeader = resp.headers.get("x-ratelimit-limit");
  const remHeader = resp.headers.get("x-ratelimit-remaining");
  const resetHeader = resp.headers.get("x-ratelimit-reset");
  const limit =
    limitHeader !== null && limitHeader !== "" && Number.isFinite(Number(limitHeader)) ? Number(limitHeader) : null;
  const remaining =
    remHeader !== null && remHeader !== "" && Number.isFinite(Number(remHeader)) ? Number(remHeader) : null;
  let reset =
    resetHeader !== null && resetHeader !== "" && Number.isFinite(Number(resetHeader)) ? Number(resetHeader) : null;
  if (retryAfterSec > 0 && (remaining !== 0 || !reset)) {
    reset = Math.floor(Date.now() / 1000) + retryAfterSec;
  }
  return { limit, remaining, reset };
}

async function fetchFullListHtml(username, slug, customProxy, summary = null, signal = null) {
  const baseUrl = `https://github.com/stars/${username}/lists/${slug}`;
  let pageUrl = baseUrl;
  let meta = null;
  const allRepos = [];
  const seen = new Set();

  for (let page = 0; page < 5 && pageUrl; page++) {
    if (signal?.aborted) throw makeAbortError();
    const { html, proxyLabel } = await fetchHtmlViaProxy(pageUrl, customProxy, signal);
    const parsed = parseListPageHtml(html, username, slug);
    if (!meta) meta = { ...parsed, proxyLabel };
    for (const r of parsed.repos) {
      if (!seen.has(r.nameWithOwner)) {
        seen.add(r.nameWithOwner);
        allRepos.push(r);
      }
    }
    pageUrl = parsed.nextUrl;
  }

  return {
    list: {
      id: summary?.id || `html-${username}-${slug}`,
      name: summary?.name || meta?.name || slug,
      slug,
      description: summary?.description || meta?.description || "",
      isPrivate: false,
      updatedAt: "",
      url: baseUrl,
      repoCount: allRepos.length,
      totalStars: allRepos.reduce((sum, r) => sum + r.stargazerCount, 0),
      repos: allRepos,
    },
    avatarUrl: meta?.avatarUrl || "",
    proxyLabel: meta?.proxyLabel || "CORS Proxy",
  };
}

async function fetchRestProfileAndStarred(username, signal = null) {
  const userRes = await fetchJsonWithTimeout(
    `https://api.github.com/users/${encodeURIComponent(username)}`,
    { signal },
    12000
  );
  const userRate = extractRateLimitFromResponse(userRes.resp);
  if (userRate.remaining !== null || userRate.limit !== null) {
    writePersistedRateLimit(userRate);
  }
  if (!userRes.resp.ok || !userRes.json) {
    if (userRes.resp.status === 403 && /rate limit/i.test(userRes.json?.message || "")) {
      writePersistedRateLimit({ ...userRate, remaining: 0 });
      throw new Error("GitHub REST API anonymous rate limit exceeded (60 req/hr)");
    }
    throw new Error(userRes.json?.message || `GitHub REST /users/${username} (${userRes.resp.status})`);
  }
  const u = userRes.json;
  const starRes = await fetchJsonWithTimeout(
    `https://api.github.com/users/${encodeURIComponent(username)}/starred?per_page=100`,
    { headers: { Accept: "application/vnd.github+json" }, signal },
    15000
  );
  const starRate = extractRateLimitFromResponse(starRes.resp);
  if (starRate.remaining !== null || starRate.limit !== null) {
    writePersistedRateLimit(starRate);
  }
  if (!starRes.resp.ok || !Array.isArray(starRes.json)) {
    if (starRes.resp.status === 403 && /rate limit/i.test(starRes.json?.message || "")) {
      writePersistedRateLimit({ ...starRate, remaining: 0 });
      throw new Error("GitHub REST API anonymous rate limit exceeded (60 req/hr)");
    }
    throw new Error(starRes.json?.message || `GitHub REST starred (${starRes.resp.status})`);
  }
  const starredRepos = starRes.json.map(normalizeRestRepo).filter(Boolean);
  return {
    user: {
      login: u.login || username,
      name: (u.name || "").trim(),
      bio: (u.bio || "").trim(),
      avatarUrl: u.avatar_url || "",
      avatarDataUri: "",
      url: u.html_url || `https://github.com/${username}`,
      starsUrl: `https://github.com/${u.login || username}?tab=stars`,
      followers: Number(u.followers || 0),
      totalStarred: starredRepos.length,
    },
    starredRepos,
  };
}

async function mapWithConcurrency(items, limit, worker, signal = null) {
  const results = new Array(items.length);
  let idx = 0;
  async function run() {
    while (idx < items.length && !signal?.aborted) {
      const current = idx++;
      results[current] = await worker(items[current], current);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(workers);
  return results;
}

export async function fetchViaHtmlOrRest({ username, listSlug, customProxy, signal = null, onStatus }) {
  if (signal?.aborted) throw makeAbortError();
  if (listSlug) {
    onStatus?.(`Fetching Star List @${username}/${listSlug} via ${customProxy ? "custom proxy" : "public proxy"}...`);
    let listResult;
    try {
      listResult = await fetchFullListHtml(username, listSlug, customProxy, null, signal);
    } catch (err) {
      if (signal?.aborted || err?.name === "AbortError") throw makeAbortError();
      if (err?.message === "NOT_FOUND") {
        throw new Error(`Star list "${listSlug}" not found for @${username} (or it is private).`);
      }
      throw new Error(
        `暂时无法拉取 @${username} 的专题清单（${err.message}），请稍后重试或导入本地 stars-data.json。`
      );
    }

    let userInfo = null;
    try {
      const restUser = await fetchJsonWithTimeout(
        `https://api.github.com/users/${encodeURIComponent(username)}`,
        { signal },
        8000
      );
      const restRate = extractRateLimitFromResponse(restUser.resp);
      if (restRate.remaining !== null || restRate.limit !== null) {
        writePersistedRateLimit(restRate);
      }
      if (restUser.resp.ok && restUser.json) {
        const u = restUser.json;
        userInfo = {
          login: u.login || username,
          name: (u.name || "").trim(),
          bio: (u.bio || "").trim(),
          avatarUrl: u.avatar_url || listResult.avatarUrl || "",
          avatarDataUri: "",
          url: u.html_url || `https://github.com/${username}`,
          starsUrl: `https://github.com/${u.login || username}?tab=stars`,
          followers: Number(u.followers || 0),
          totalStarred: 0,
        };
      }
    } catch (err) {
      if (signal?.aborted || err?.name === "AbortError") throw makeAbortError();
      // Optional REST profile enrichment failed; fall back to basic identity below.
    }

    if (!userInfo) {
      userInfo = {
        login: username,
        name: "",
        bio: "",
        avatarUrl: listResult.avatarUrl || "",
        avatarDataUri: "",
        url: `https://github.com/${username}`,
        starsUrl: `https://github.com/${username}?tab=stars`,
        followers: 0,
        totalStarred: 0,
      };
    }

    userInfo.avatarDataUri = await fetchAvatarAsDataUri(userInfo.avatarUrl, signal);
    return {
      data: { user: userInfo, lists: [listResult.list] },
      sourceLabel: `Public HTML (${listResult.proxyLabel})`,
      partialNotice: "",
    };
  }

  onStatus?.(`Fetching @${username}?tab=stars via public proxy...`);
  let tabParsed = null;
  let tabProxyLabel = "";
  let proxyFailure = null;

  try {
    const { html, proxyLabel } = await fetchHtmlViaProxy(`https://github.com/${username}?tab=stars`, customProxy, signal);
    tabProxyLabel = proxyLabel;
    tabParsed = parseUserStarsTabHtml(html, username);
  } catch (err) {
    if (signal?.aborted || err?.name === "AbortError") throw makeAbortError();
    if (err?.message === "NOT_FOUND") {
      throw new Error(`GitHub user not found: @${username}`);
    }
    proxyFailure = err;
  }

  if (tabParsed && tabParsed.listSummaries.length > 0) {
    const summaries = tabParsed.listSummaries;
    let done = 0;
    const fetchedLists = await mapWithConcurrency(
      summaries,
      3,
      async (summary) => {
        onStatus?.(`Fetching list ${++done}/${summaries.length}: ${summary.name}...`);
        try {
          const res = await fetchFullListHtml(tabParsed.user.login, summary.slug, customProxy, summary, signal);
          return res.list;
        } catch (err) {
          if (signal?.aborted || err?.name === "AbortError") throw makeAbortError();
          return null;
        }
      },
      signal
    );
    if (signal?.aborted) throw makeAbortError();

    const lists = fetchedLists.filter((l) => l && l.repos.length > 0);
    if (lists.length > 0) {
      tabParsed.user.avatarDataUri = await fetchAvatarAsDataUri(tabParsed.user.avatarUrl, signal);
      const skipped = fetchedLists.length - lists.length;
      const noticeParts = [];
      if (skipped > 0) {
        noticeParts.push(`其中 ${skipped} 个列表因代理超时或为空未完整加载。`);
      }
      return {
        data: { user: tabParsed.user, lists },
        sourceLabel: `Public HTML (${tabProxyLabel})`,
        partialNotice: noticeParts.join(" "),
      };
    }
  }

  onStatus?.(`Trying direct GitHub REST API for @${username} starred repos...`);
  try {
    const rest = await fetchRestProfileAndStarred(username, signal);
    if (!rest.starredRepos.length) {
      throw new Error(`No public Star Lists or starred repositories found for @${username}.`);
    }
    rest.user.avatarDataUri = await fetchAvatarAsDataUri(rest.user.avatarUrl, signal);
    const fallbackList = {
      id: `fallback-starred-${rest.user.login}`,
      name: "Starred Repositories",
      slug: "starred-repositories",
      description: `@${rest.user.login} 近期公开 Star 仓库精选（基于公开 Stars 自动聚合）`,
      isPrivate: false,
      isFallbackStarred: true,
      updatedAt: "",
      url: rest.user.starsUrl,
      repoCount: rest.starredRepos.length,
      totalStars: rest.starredRepos.reduce((sum, r) => sum + r.stargazerCount, 0),
      repos: rest.starredRepos,
    };
    return {
      data: { user: rest.user, lists: [fallbackList] },
      sourceLabel: "GitHub REST API (Starred Fallback)",
      partialNotice: proxyFailure
        ? "公共列表抓取暂不可用，已自动直连 GitHub 公开数据生成近期 Star 精选卡。"
        : "",
    };
  } catch (restErr) {
    if (signal?.aborted || restErr?.name === "AbortError") throw makeAbortError();
    if (tabParsed && tabParsed.starredRepos.length > 0) {
      tabParsed.user.avatarDataUri = await fetchAvatarAsDataUri(tabParsed.user.avatarUrl, signal);
      const fallbackList = {
        id: `fallback-starred-${tabParsed.user.login}`,
        name: "Starred Repositories",
        slug: "starred-repositories",
        description: `@${tabParsed.user.login} 近期公开 Star 仓库精选`,
        isPrivate: false,
        isFallbackStarred: true,
        updatedAt: "",
        url: tabParsed.user.starsUrl,
        repoCount: tabParsed.starredRepos.length,
        totalStars: tabParsed.starredRepos.reduce((sum, r) => sum + r.stargazerCount, 0),
        repos: tabParsed.starredRepos,
      };
      return {
        data: { user: tabParsed.user, lists: [fallbackList] },
        sourceLabel: `Public HTML (${tabProxyLabel})`,
        partialNotice: "已从公开 Stars 页解析近期加星仓库。",
      };
    }

    throw new Error(
      `暂无法获取 @${username} 的公开 Stars 数据（${proxyFailure ? `公开代理: ${proxyFailure.message}；` : ""}REST: ${restErr.message}），请稍后重试或导入离线 stars-data.json。`
    );
  }
}

function cloneJsonData(val) {
  return val ? JSON.parse(JSON.stringify(val)) : val;
}

function readStorageObject(key) {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readTrendCacheMap(nowMs = Date.now()) {
  const parsed = readStorageObject(TREND_CACHE_KEY);
  if (!parsed) return {};
  const clean = {};
  for (const [name, entry] of Object.entries(parsed)) {
    if (
      entry &&
      typeof entry.recentStars7d === "number" &&
      typeof entry.recentStars30d === "number" &&
      typeof entry.cachedAt === "number" &&
      nowMs - entry.cachedAt < TREND_CACHE_TTL_MS
    ) {
      clean[name] = entry;
    }
  }
  return clean;
}

function writeTrendCacheEntries(updates, nowMs = Date.now()) {
  if (typeof localStorage === "undefined" || !updates || !Object.keys(updates).length) return;
  try {
    const merged = { ...readTrendCacheMap(nowMs), ...updates };
    const entries = Object.entries(merged);
    if (entries.length > TREND_CACHE_MAX_ENTRIES) {
      entries.sort((a, b) => b[1].cachedAt - a[1].cachedAt);
      entries.length = TREND_CACHE_MAX_ENTRIES;
    }
    localStorage.setItem(TREND_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

function readUnavailableTrendMap(nowMs = Date.now()) {
  const parsed = readStorageObject(TREND_UNAVAILABLE_CACHE_KEY);
  if (!parsed) return {};
  const clean = {};
  for (const [name, entry] of Object.entries(parsed)) {
    if (
      entry &&
      typeof entry.cachedAt === "number" &&
      typeof entry.expiresAt === "number" &&
      nowMs < entry.expiresAt
    ) {
      clean[name] = entry;
    }
  }
  return clean;
}

function writeUnavailableTrendEntries(updates, nowMs = Date.now()) {
  if (typeof localStorage === "undefined" || !updates || !Object.keys(updates).length) return;
  try {
    const merged = { ...readUnavailableTrendMap(nowMs), ...updates };
    const entries = Object.entries(merged);
    if (entries.length > TREND_UNAVAILABLE_MAX_ENTRIES) {
      entries.sort((a, b) => b[1].cachedAt - a[1].cachedAt);
      entries.length = TREND_UNAVAILABLE_MAX_ENTRIES;
    }
    localStorage.setItem(TREND_UNAVAILABLE_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function clearUnavailableTrendEntries(repoNames = null) {
  if (typeof localStorage === "undefined") return;
  try {
    if (!repoNames) {
      localStorage.removeItem(TREND_UNAVAILABLE_CACHE_KEY);
      return;
    }
    const drop = new Set(repoNames);
    const current = readUnavailableTrendMap();
    let changed = false;
    for (const name of Object.keys(current)) {
      if (drop.has(name)) {
        delete current[name];
        changed = true;
      }
    }
    if (changed) {
      localStorage.setItem(TREND_UNAVAILABLE_CACHE_KEY, JSON.stringify(current));
    }
  } catch {
    // Ignore storage restrictions.
  }
}

export function hydrateRecentStarsFromCache(data, nowMs = Date.now()) {
  const cache = readTrendCacheMap(nowMs);
  const hydratedNames = new Set();
  for (const lst of data?.lists || []) {
    for (const r of lst.repos || []) {
      const name = r?.nameWithOwner;
      if (!name) continue;
      if (typeof r.recentStars30d === "number" && typeof r.recentStars7d === "number") continue;
      const hit = cache[name];
      if (hit) {
        r.recentStars7d = hit.recentStars7d;
        r.recentStars30d = hit.recentStars30d;
        hydratedNames.add(name);
      }
    }
  }
  return hydratedNames.size;
}

export function countUniqueRepos(data) {
  const seen = new Set();
  for (const lst of data?.lists || []) {
    for (const r of lst.repos || []) {
      if (r?.nameWithOwner) seen.add(r.nameWithOwner);
    }
  }
  return seen.size;
}

export function countReadyTrendRepos(data) {
  const seen = new Set();
  for (const lst of data?.lists || []) {
    for (const r of lst.repos || []) {
      const name = r?.nameWithOwner;
      if (!name || seen.has(name)) continue;
      if (
        typeof r.recentStars30d === "number" &&
        Number.isFinite(r.recentStars30d) &&
        typeof r.recentStars7d === "number" &&
        Number.isFinite(r.recentStars7d)
      ) {
        seen.add(name);
      }
    }
  }
  return seen.size;
}

export function getCachedUnavailableRepoSet(data, nowMs = Date.now()) {
  const unavailMap = readUnavailableTrendMap(nowMs);
  const found = new Set();
  for (const lst of data?.lists || []) {
    for (const r of lst.repos || []) {
      const name = r?.nameWithOwner;
      if (!name || found.has(name)) continue;
      if (
        typeof r.recentStars30d === "number" &&
        Number.isFinite(r.recentStars30d) &&
        typeof r.recentStars7d === "number" &&
        Number.isFinite(r.recentStars7d)
      ) {
        continue;
      }
      if (unavailMap[name]) found.add(name);
    }
  }
  return found;
}

export function readUrlCacheMap(nowMs = Date.now()) {
  const parsed = readStorageObject(URL_CACHE_KEY);
  if (!parsed) return {};
  const clean = {};
  for (const [key, entry] of Object.entries(parsed)) {
    if (
      entry &&
      entry.data?.user?.login &&
      Array.isArray(entry.data?.lists) &&
      typeof entry.fetchedAt === "number" &&
      nowMs - entry.fetchedAt < URL_CACHE_TTL_MS
    ) {
      clean[key] = entry;
    }
  }
  return clean;
}

export function listUrlCacheEntries(nowMs = Date.now()) {
  return Object.values(readUrlCacheMap(nowMs)).sort(
    (a, b) => (b.lastVisitedAt || b.fetchedAt || 0) - (a.lastVisitedAt || a.fetchedAt || 0)
  );
}

export function readUrlCacheEntry(targetKey, { username = "", listSlug = "", nowMs = Date.now() } = {}) {
  const map = readUrlCacheMap(nowMs);
  if (map[targetKey]) {
    return cloneJsonData(map[targetKey]);
  }
  if (listSlug && username) {
    const userEntry = map[`user:${username.toLowerCase()}`];
    const matched = userEntry?.data?.lists?.find(
      (l) => !l.isFallbackStarred && (l.repos || []).length > 0 && l.slug?.toLowerCase() === listSlug.toLowerCase()
    );
    if (matched) {
      const login = userEntry.data.user.login || username;
      const canonicalUrl = buildCanonicalStarsUrl({ username: login, listSlug: matched.slug });
      return {
        targetKey,
        canonicalUrl,
        inputUrl: canonicalUrl,
        fetchedAt: userEntry.fetchedAt,
        lastVisitedAt: nowMs,
        sourceLabel: userEntry.sourceLabel,
        partialNotice: "",
        data: { user: cloneJsonData(userEntry.data.user), lists: [cloneJsonData(matched)] },
        queuePaused: false,
        mode: "lists",
        selectedListSlug: matched.slug,
        derivedFromUserCache: true,
      };
    }
  }
  return null;
}

function stripEntryAvatar(entry) {
  if (!entry?.data?.user?.avatarDataUri) return entry;
  const copy = cloneJsonData(entry);
  copy.data.user.avatarDataUri = "";
  return copy;
}

export function writeUrlCacheEntry(entry, nowMs = Date.now()) {
  if (typeof localStorage === "undefined" || !entry?.targetKey || !entry?.data?.user?.login) return;
  const map = readUrlCacheMap(nowMs);
  map[entry.targetKey] = {
    targetKey: entry.targetKey,
    canonicalUrl: entry.canonicalUrl || "",
    inputUrl: entry.inputUrl || entry.canonicalUrl || "",
    fetchedAt: typeof entry.fetchedAt === "number" ? entry.fetchedAt : nowMs,
    lastVisitedAt: nowMs,
    sourceLabel: entry.sourceLabel || "",
    partialNotice: entry.partialNotice || "",
    data: cloneJsonData(entry.data),
    queuePaused: Boolean(entry.queuePaused),
    mode: entry.mode || "overview",
    selectedListSlug: entry.selectedListSlug || "",
  };

  let ordered = Object.entries(map).sort(
    (a, b) => (b[1].lastVisitedAt || b[1].fetchedAt || 0) - (a[1].lastVisitedAt || a[1].fetchedAt || 0)
  );
  if (ordered.length > URL_CACHE_MAX_ENTRIES) {
    ordered.length = URL_CACHE_MAX_ENTRIES;
  }

  const tryPersist = (pairs) => {
    try {
      localStorage.setItem(URL_CACHE_KEY, JSON.stringify(Object.fromEntries(pairs)));
      return true;
    } catch {
      return false;
    }
  };

  if (tryPersist(ordered)) return;

  // Strip avatars on older entries first, then trim oldest entries on storage quota limits.
  let trimmed = ordered.map(([k, v], i) => [k, i === 0 ? v : stripEntryAvatar(v)]);
  if (tryPersist(trimmed)) return;

  while (trimmed.length > 1) {
    trimmed.pop();
    if (tryPersist(trimmed)) return;
  }

  if (trimmed.length === 1) {
    tryPersist([[trimmed[0][0], stripEntryAvatar(trimmed[0][1])]]);
  }
}

export function patchUrlCacheEntry(targetKey, patch, nowMs = Date.now()) {
  if (typeof localStorage === "undefined" || !targetKey || !patch) return;
  const map = readUrlCacheMap(nowMs);
  const existing = map[targetKey];
  if (!existing) return;
  writeUrlCacheEntry({ ...existing, ...patch, targetKey, lastVisitedAt: patch.lastVisitedAt ?? existing.lastVisitedAt }, nowMs);
}

export function clearAllLocalCaches() {
  if (typeof localStorage === "undefined") return;
  for (const key of [URL_CACHE_KEY, TREND_CACHE_KEY, TREND_UNAVAILABLE_CACHE_KEY, RATE_LIMIT_CACHE_KEY]) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore storage restrictions.
    }
  }
}

export function computeRecentStarsFromHistory(weeks, nowSec = Math.floor(Date.now() / 1000)) {
  if (!Array.isArray(weeks)) return null;
  if (weeks.length === 0) return { recentStars7d: 0, recentStars30d: 0 };

  const buckets = new Map();
  let newestWeek = null;
  for (const entry of weeks) {
    if (!entry || typeof entry.week !== "number" || !Array.isArray(entry.days)) continue;
    const weekInt = Math.trunc(entry.week);
    if (newestWeek === null || weekInt > newestWeek) newestWeek = weekInt;
    const days = entry.days.slice(0, 7);
    for (let i = 0; i < days.length; i++) {
      const dayStart = weekInt + i * 86400;
      if (!buckets.has(dayStart)) {
        buckets.set(dayStart, Math.max(0, Math.trunc(Number(days[i] || 0))));
      }
    }
  }
  if (!buckets.size || newestWeek === null) return null;

  const sortedDays = Array.from(buckets.keys()).sort((a, b) => b - a);
  let latestDay = null;
  for (const ds of sortedDays) {
    if (ds <= nowSec || buckets.get(ds) > 0) {
      latestDay = ds;
      break;
    }
  }
  if (latestDay === null) return { recentStars7d: 0, recentStars30d: 0 };

  let cutoff7d;
  let cutoff30d;
  let hi;
  if (newestWeek + 7 * 86400 <= nowSec) {
    cutoff7d = nowSec - 7 * 86400;
    cutoff30d = nowSec - 30 * 86400;
    hi = nowSec + 86400;
  } else {
    cutoff7d = latestDay - 6 * 86400;
    cutoff30d = latestDay - 29 * 86400;
    hi = latestDay;
  }

  let recentStars7d = 0;
  let recentStars30d = 0;
  for (const [ds, cnt] of buckets.entries()) {
    if (ds <= hi) {
      if (ds >= cutoff7d) recentStars7d += cnt;
      if (ds >= cutoff30d) recentStars30d += cnt;
    }
  }
  return { recentStars7d, recentStars30d };
}

export function getPendingTrendRepoNames(data, { excludeNames = null } = {}) {
  const perList = [];
  for (const lst of data?.lists || []) {
    const items = [];
    const listSeen = new Set();
    for (const r of lst.repos || []) {
      const name = r?.nameWithOwner;
      if (!name || listSeen.has(name)) continue;
      if (typeof r.recentStars30d === "number" && typeof r.recentStars7d === "number") continue;
      if (excludeNames?.has(name)) continue;
      listSeen.add(name);
      items.push({ name, stars: Number(r.stargazerCount || 0) });
    }
    items.sort((a, b) => b.stars - a.stars || a.name.localeCompare(b.name));
    if (items.length) perList.push(items);
  }

  // Round-robin across lists so every topic list gets its top repositories enriched in order.
  const queue = [];
  const seen = new Set();
  let depth = 0;
  while (true) {
    let pushed = false;
    for (const listItems of perList) {
      if (depth < listItems.length) {
        pushed = true;
        const name = listItems[depth].name;
        if (!seen.has(name)) {
          seen.add(name);
          queue.push(name);
        }
      }
    }
    if (!pushed) break;
    depth += 1;
  }
  return queue;
}

export function estimateTrendQueueEtaMs({
  pendingCount,
  quotaRemaining = null,
  quotaLimit = 60,
  resetSec = null,
  avgItemMs = DEFAULT_ITEM_MS,
  concurrency = 1,
  nowMs = Date.now(),
}) {
  const pending = Math.max(0, Math.trunc(Number(pendingCount || 0)));
  if (pending === 0) return nowMs;

  const limit = Math.max(1, Math.trunc(Number(quotaLimit || 60)));
  const stepMs = Math.max(50, Number(avgItemMs || DEFAULT_ITEM_MS) / Math.max(1, concurrency));
  const effectiveRem =
    quotaRemaining === null || !Number.isFinite(quotaRemaining)
      ? limit
      : Math.max(0, Math.trunc(Number(quotaRemaining)));

  const nowBatch = Math.min(pending, effectiveRem);
  const afterNow = pending - nowBatch;
  if (afterNow === 0) {
    return nowMs + pending * stepMs;
  }

  const firstResetMs =
    typeof resetSec === "number" && Number.isFinite(resetSec) && resetSec > 0
      ? Math.max(nowMs + nowBatch * stepMs + 2000, resetSec * 1000 + 2000)
      : nowMs + 3600_000;
  const extraFullWindows = Math.floor((afterNow - 1) / limit);
  const lastBatchCount = ((afterNow - 1) % limit) + 1;
  return firstResetMs + extraFullWindows * 3600_000 + lastBatchCount * stepMs;
}

function applyRepoMetrics(data, fullName, metrics) {
  for (const lst of data?.lists || []) {
    for (const r of lst.repos || []) {
      if (r?.nameWithOwner === fullName) {
        r.recentStars7d = metrics.recentStars7d;
        r.recentStars30d = metrics.recentStars30d;
      }
    }
  }
}

async function fetchCoreRateLimit(token, signal) {
  let linked;
  try {
    const headers = { Accept: "application/vnd.github+json" };
    if (token) headers.Authorization = `bearer ${token}`;
    linked = createLinkedAbortControl(signal, 8000);
    const resp = await fetch("https://api.github.com/rate_limit", { headers, signal: linked.signal });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.resources?.core) return null;
    const core = json.resources.core;
    const info = {
      remaining: Number(core.remaining ?? 0),
      limit: Number(core.limit ?? 0),
      reset: Number(core.reset ?? 0),
    };
    writePersistedRateLimit(info);
    return info;
  } catch {
    return null;
  } finally {
    linked?.cleanup();
  }
}

async function sleepAbortable(ms, signal) {
  if (ms <= 0 || signal?.aborted) return;
  await new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function fetchRepoStarHistory(fullName, token, signal) {
  const parts = fullName.split("/").filter(Boolean);
  if (parts.length !== 2) {
    return { metrics: null, rateLimited: false, networkError: false, httpStatus: 0, limit: null, remaining: null, reset: null };
  }
  const url = `https://api.github.com/repos/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}/stargazers/history?per_page=8`;
  const headers = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `bearer ${token}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    let linked;
    try {
      linked = createLinkedAbortControl(signal, 12000);
      const resp = await fetch(url, { headers, signal: linked.signal });
      const text = await resp.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }

      const retryAfterHeader = resp.headers.get("retry-after");
      const ra = retryAfterHeader !== null && retryAfterHeader !== "" ? Number(retryAfterHeader) : NaN;
      const retryAfterSec = Number.isFinite(ra) && ra > 0 ? ra : 0;
      const { limit, remaining, reset } = extractRateLimitFromResponse(resp, retryAfterSec);

      if (resp.status === 202 && attempt === 0) {
        linked.cleanup();
        linked = null;
        await sleepAbortable(1000, signal);
        continue;
      }
      if (
        (resp.status === 403 || resp.status === 429) &&
        (remaining === 0 || retryAfterSec > 0 || /rate limit/i.test(json?.message || ""))
      ) {
        const minWaitSec = retryAfterSec > 0 ? retryAfterSec : remaining !== 0 ? 60 : 0;
        return { metrics: null, rateLimited: true, networkError: false, httpStatus: resp.status, limit, remaining: 0, reset, minWaitSec };
      }
      if (!resp.ok || !Array.isArray(json)) {
        return { metrics: null, rateLimited: false, networkError: false, httpStatus: resp.status, limit, remaining, reset };
      }
      return {
        metrics: computeRecentStarsFromHistory(json),
        rateLimited: false,
        networkError: false,
        httpStatus: resp.status,
        limit,
        remaining,
        reset,
      };
    } catch {
      if (signal?.aborted) {
        return { metrics: null, rateLimited: false, networkError: false, aborted: true, httpStatus: 0, limit: null, remaining: null, reset: null };
      }
      return { metrics: null, rateLimited: false, networkError: true, httpStatus: 0, limit: null, remaining: null, reset: null };
    } finally {
      linked?.cleanup();
    }
  }
  return { metrics: null, rateLimited: false, networkError: false, httpStatus: 0, limit: null, remaining: null, reset: null };
}

export async function runRecentStarsQueue(
  data,
  { token = "", signal, onProgress, onRepoApplied } = {}
) {
  const totalUnique = countUniqueRepos(data);
  hydrateRecentStarsFromCache(data);
  const readyBeforeQueue = countReadyTrendRepos(data);
  const unavailableSet = getCachedUnavailableRepoSet(data);
  const preUnavailableCount = unavailableSet.size;
  const queue = getPendingTrendRepoNames(data, { excludeNames: unavailableSet });
  const totalToFetch = queue.length;

  const persistedRate = readPersistedRateLimit();
  let quotaLimit = persistedRate?.limit || (token ? 5000 : 60);
  let quotaRemaining = persistedRate?.remaining ?? null;
  let resetSec = persistedRate?.reset ?? null;
  let avgItemMs = persistedRate?.avgItemMs || DEFAULT_ITEM_MS;

  let fetchedCount = 0;
  let failedCount = 0;
  let consecutiveNetErrors = 0;
  let pendingMinWaitSec = 0;
  let nextIdx = 0;
  let lastRateCheckMs = 0;

  const concurrency = token ? DEFAULT_TOKEN_CONCURRENCY : 1;

  const emitProgress = (phase, currentRepo = "") => {
    const pendingCount = Math.max(0, totalToFetch - nextIdx);
    const etaMs = estimateTrendQueueEtaMs({
      pendingCount,
      quotaRemaining,
      quotaLimit,
      resetSec,
      avgItemMs,
      concurrency,
    });
    onProgress?.({
      phase,
      totalUnique,
      readyCount: readyBeforeQueue + fetchedCount,
      cachedHits: readyBeforeQueue,
      totalToFetch,
      fetchedCount,
      unavailableCount: preUnavailableCount + failedCount,
      failedCount,
      pendingCount,
      currentRepo,
      quotaRemaining,
      quotaLimit,
      resetSec,
      etaMs,
    });
  };

  if (!totalToFetch) {
    emitProgress("done");
    return {
      phase: "done",
      totalUnique,
      readyCount: readyBeforeQueue,
      cachedHits: readyBeforeQueue,
      fetchedCount: 0,
      unavailableCount: preUnavailableCount,
      failedCount: 0,
      pendingCount: 0,
    };
  }

  const initialPhase =
    quotaRemaining === 0 && typeof resetSec === "number" && resetSec * 1000 > Date.now()
      ? "waiting_reset"
      : "preparing";
  emitProgress(initialPhase, queue[0] || "");

  const rateInfo = await fetchCoreRateLimit(token, signal);
  lastRateCheckMs = Date.now();
  if (signal?.aborted) {
    return {
      phase: "aborted",
      totalUnique,
      readyCount: readyBeforeQueue,
      cachedHits: readyBeforeQueue,
      fetchedCount: 0,
      unavailableCount: preUnavailableCount,
      failedCount: 0,
      pendingCount: totalToFetch,
    };
  }
  if (rateInfo) {
    quotaLimit = rateInfo.limit || quotaLimit;
    quotaRemaining = rateInfo.remaining;
    resetSec = rateInfo.reset || resetSec;
  }

  async function waitForQuotaReset() {
    while (!signal?.aborted) {
      if (pendingMinWaitSec <= 0 && Date.now() - lastRateCheckMs >= 3000) {
        const fresh = await fetchCoreRateLimit(token, signal);
        lastRateCheckMs = Date.now();
        if (signal?.aborted) return false;
        if (fresh) {
          quotaLimit = fresh.limit || quotaLimit;
          quotaRemaining = fresh.remaining;
          resetSec = fresh.reset || resetSec;
          if (fresh.remaining > 0) return true;
        }
      }

      const nowMs = Date.now();
      const minWaitMs = pendingMinWaitSec > 0 ? pendingMinWaitSec * 1000 : 0;
      pendingMinWaitSec = 0;
      const targetMs = Math.max(
        nowMs + minWaitMs,
        typeof resetSec === "number" && Number.isFinite(resetSec) && resetSec * 1000 > nowMs
          ? resetSec * 1000 + 2000
          : nowMs + 60_000
      );
      resetSec = Math.ceil(targetMs / 1000);
      writePersistedRateLimit({ limit: quotaLimit, remaining: 0, reset: resetSec, avgItemMs });
      emitProgress("waiting_reset", queue[nextIdx] || "");
      await sleepAbortable(targetMs - nowMs, signal);
      if (signal?.aborted) return false;

      const afterWait = await fetchCoreRateLimit(token, signal);
      lastRateCheckMs = Date.now();
      if (signal?.aborted) return false;
      if (afterWait) {
        quotaLimit = afterWait.limit || quotaLimit;
        quotaRemaining = afterWait.remaining;
        resetSec = afterWait.reset || resetSec;
        if (afterWait.remaining > 0) return true;
      } else {
        quotaRemaining = quotaLimit;
        return true;
      }
    }
    return false;
  }

  function recordUnavailable(fullName, httpStatus, unavailableUpdates) {
    const ttlMs = httpStatus === 202 ? 5 * 60 * 1000 : TREND_UNAVAILABLE_TTL_MS;
    const now = Date.now();
    unavailableUpdates[fullName] = { status: httpStatus || 0, cachedAt: now, expiresAt: now + ttlMs };
    failedCount += 1;
    consecutiveNetErrors = 0;
  }

  while (nextIdx < totalToFetch && !signal?.aborted) {
    if (quotaRemaining !== null && quotaRemaining <= 0) {
      const ok = await waitForQuotaReset();
      if (!ok) break;
    }

    if (token && concurrency > 1) {
      const batchSize =
        quotaRemaining !== null
          ? Math.min(concurrency, quotaRemaining, totalToFetch - nextIdx)
          : Math.min(concurrency, totalToFetch - nextIdx);
      const batchIndices = [];
      for (let i = 0; i < Math.max(1, batchSize); i++) {
        batchIndices.push(nextIdx++);
      }
      emitProgress("running", queue[batchIndices[0]]);
      const t0 = Date.now();
      let hitRateLimit = false;
      const cacheUpdates = {};
      const unavailableUpdates = {};
      const retryIndices = [];

      await Promise.all(
        batchIndices.map(async (idx) => {
          const fullName = queue[idx];
          const res = await fetchRepoStarHistory(fullName, token, signal);
          if (res.aborted) return;
          if (res.limit) quotaLimit = res.limit;
          if (res.remaining !== null && Number.isFinite(res.remaining)) {
            quotaRemaining = quotaRemaining === null ? res.remaining : Math.min(quotaRemaining, res.remaining);
          }
          if (res.reset && Number.isFinite(res.reset)) {
            resetSec = res.reset;
          }
          if (res.rateLimited) {
            hitRateLimit = true;
            quotaRemaining = 0;
            retryIndices.push(idx);
          } else if (res.metrics) {
            applyRepoMetrics(data, fullName, res.metrics);
            cacheUpdates[fullName] = { ...res.metrics, cachedAt: Date.now() };
            fetchedCount += 1;
            consecutiveNetErrors = 0;
          } else if (res.networkError) {
            consecutiveNetErrors += 1;
            retryIndices.push(idx);
          } else {
            recordUnavailable(fullName, res.httpStatus, unavailableUpdates);
          }
        })
      );

      writeTrendCacheEntries(cacheUpdates);
      writeUnavailableTrendEntries(unavailableUpdates);
      const elapsed = Math.max(80, Date.now() - t0);
      avgItemMs = avgItemMs * 0.7 + (elapsed / batchIndices.length) * 0.3;

      if (retryIndices.length) {
        nextIdx = Math.min(nextIdx, ...retryIndices);
      }
      if (hitRateLimit) {
        quotaRemaining = 0;
      }
      writePersistedRateLimit({ limit: quotaLimit, remaining: quotaRemaining, reset: resetSec, avgItemMs });
      if (Object.keys(cacheUpdates).length || Object.keys(unavailableUpdates).length) {
        onRepoApplied?.({
          fetchedCount,
          cachedHits: readyBeforeQueue,
          readyCount: readyBeforeQueue + fetchedCount,
          unavailableCount: preUnavailableCount + failedCount,
          pendingCount: Math.max(0, totalToFetch - nextIdx),
        });
      }
      if (consecutiveNetErrors >= 3) {
        emitProgress("network_paused", queue[nextIdx] || "");
        return {
          phase: "network_paused",
          totalUnique,
          readyCount: readyBeforeQueue + fetchedCount,
          cachedHits: readyBeforeQueue,
          fetchedCount,
          unavailableCount: preUnavailableCount + failedCount,
          failedCount,
          pendingCount: Math.max(0, totalToFetch - nextIdx),
        };
      }
    } else {
      const idx = nextIdx;
      const fullName = queue[idx];
      emitProgress("running", fullName);
      const t0 = Date.now();
      const res = await fetchRepoStarHistory(fullName, token, signal);
      if (res.aborted || signal?.aborted) break;

      if (res.limit) quotaLimit = res.limit;
      if (res.remaining !== null && Number.isFinite(res.remaining)) {
        quotaRemaining = res.remaining;
      }
      if (res.reset && Number.isFinite(res.reset)) {
        resetSec = res.reset;
      }

      if (res.rateLimited) {
        quotaRemaining = 0;
        if (res.minWaitSec) pendingMinWaitSec = Math.max(pendingMinWaitSec, res.minWaitSec);
        writePersistedRateLimit({ limit: quotaLimit, remaining: 0, reset: resetSec, avgItemMs });
        continue;
      }

      if (res.networkError) {
        consecutiveNetErrors += 1;
        if (consecutiveNetErrors >= 3) {
          emitProgress("network_paused", fullName);
          return {
            phase: "network_paused",
            totalUnique,
            readyCount: readyBeforeQueue + fetchedCount,
            cachedHits: readyBeforeQueue,
            fetchedCount,
            unavailableCount: preUnavailableCount + failedCount,
            failedCount,
            pendingCount: Math.max(0, totalToFetch - nextIdx),
          };
        }
        await sleepAbortable(1500, signal);
        continue;
      }

      consecutiveNetErrors = 0;
      nextIdx += 1;
      const elapsed = Math.max(80, Date.now() - t0);
      avgItemMs = avgItemMs * 0.7 + elapsed * 0.3;
      writePersistedRateLimit({ limit: quotaLimit, remaining: quotaRemaining, reset: resetSec, avgItemMs });

      if (res.metrics) {
        applyRepoMetrics(data, fullName, res.metrics);
        writeTrendCacheEntries({ [fullName]: { ...res.metrics, cachedAt: Date.now() } });
        fetchedCount += 1;
      } else {
        const unavailableUpdates = {};
        recordUnavailable(fullName, res.httpStatus, unavailableUpdates);
        writeUnavailableTrendEntries(unavailableUpdates);
      }
      onRepoApplied?.({
        fetchedCount,
        cachedHits: readyBeforeQueue,
        readyCount: readyBeforeQueue + fetchedCount,
        unavailableCount: preUnavailableCount + failedCount,
        pendingCount: Math.max(0, totalToFetch - nextIdx),
      });
    }
  }

  const phase = signal?.aborted ? "aborted" : "done";
  emitProgress(phase);
  return {
    phase,
    totalUnique,
    readyCount: readyBeforeQueue + fetchedCount,
    cachedHits: readyBeforeQueue,
    fetchedCount,
    unavailableCount: preUnavailableCount + failedCount,
    failedCount,
    pendingCount: Math.max(0, totalToFetch - nextIdx),
  };
}
