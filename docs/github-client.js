const VALID_USER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const VALID_SLUG_RE = /^[A-Za-z0-9_.-]+$/;

export const TREND_CACHE_KEY = "gh_stars_share_trend_cache_v1";
export const TREND_UNAVAILABLE_CACHE_KEY = "gh_stars_share_trend_unavailable_v1";
export const RATE_LIMIT_CACHE_KEY = "gh_stars_share_rate_limit_v1";
export const URL_CACHE_KEY = "gh_stars_share_url_cache_v1";
export const TASK_STATE_CACHE_KEY = "gh_stars_share_task_state_v1";
export const TREND_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const URL_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DIRECT_CACHE_REUSE_TTL_MS = 24 * 60 * 60 * 1000;
const TREND_UNAVAILABLE_TTL_MS = 30 * 60 * 1000;
const TREND_CACHE_MAX_ENTRIES = 2000;
const TREND_UNAVAILABLE_MAX_ENTRIES = 500;
const URL_CACHE_MAX_ENTRIES = 12;
const RATE_LIMIT_STALE_MS = 2 * 60 * 60 * 1000;
const DEFAULT_ITEM_MS = 650;
const DEFAULT_SOURCE_STEP_MS = 1400;
const SOURCE_QUEUE_CONCURRENCY = 3;
const REPO_TREND_CONCURRENCY = 2;
const USER_TAB_HEDGE_DELAY_MS = 2000;
const PROXY_COOLDOWN_BASE_MS = 30_000;
const PROXY_COOLDOWN_MAX_MS = 5 * 60_000;

export const LANG_COLORS = {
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

async function fetchTextWithTimeout(url, options = {}, timeoutMs = 15000) {
  const externalSignal = options.signal || null;
  const linked = createLinkedAbortControl(externalSignal, timeoutMs);
  try {
    const resp = await fetch(url, { ...options, signal: linked.signal });
    const text = await resp.text();
    return { resp, text };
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

const proxyHealth = new Map();

function markProxySuccess(label, latencyMs) {
  proxyHealth.set(label, { failCount: 0, cooldownUntil: 0, lastLatencyMs: latencyMs || 0 });
}

function markProxyFailure(label) {
  const prev = proxyHealth.get(label) || { failCount: 0, cooldownUntil: 0, lastLatencyMs: 0 };
  const failCount = prev.failCount + 1;
  const cooldownMs = Math.min(PROXY_COOLDOWN_MAX_MS, PROXY_COOLDOWN_BASE_MS * 2 ** Math.min(failCount - 1, 4));
  proxyHealth.set(label, {
    failCount,
    cooldownUntil: Date.now() + cooldownMs,
    lastLatencyMs: prev.lastLatencyMs || 0,
  });
}

function getOrderedProxyCandidates(endpoints) {
  const nowMs = Date.now();
  const healthy = endpoints.filter((ep) => (proxyHealth.get(ep.label)?.cooldownUntil || 0) <= nowMs);
  return healthy.length > 0 ? healthy : endpoints;
}

function buildProxyUrls(targetUrl, customProxy) {
  const encoded = encodeURIComponent(targetUrl);
  if (customProxy && customProxy.trim()) {
    const p = customProxy.trim();
    if (p.includes("{url}")) {
      return [{ label: "Custom Proxy", url: p.replace("{url}", encoded), timeoutMs: 14000 }];
    }
    if (p.endsWith("=")) {
      return [{ label: "Custom Proxy", url: `${p}${encoded}`, timeoutMs: 14000 }];
    }
    const sep = p.includes("?") ? "&" : "?";
    return [{ label: "Custom Proxy", url: `${p}${sep}url=${encoded}`, timeoutMs: 14000 }];
  }
  return [
    { label: "cors.dev", url: `https://proxy.cors.dev/${targetUrl}`, timeoutMs: 7000 },
    { label: "allorigins-raw", url: `https://api.allorigins.win/raw?url=${encoded}`, timeoutMs: 6000 },
    { label: "codetabs", url: `https://api.codetabs.com/v1/proxy?quest=${encoded}`, timeoutMs: 4000 },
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
  try {
    const { resp, text } = await fetchTextWithTimeout(ep.url, { signal }, timeoutMs);
    if (
      resp.status === 404 ||
      text.includes("<title>Page not found · GitHub") ||
      text.includes("This is not the web page you are looking for")
    ) {
      const notFoundErr = new Error("NOT_FOUND");
      notFoundErr.isNotFound = true;
      throw notFoundErr;
    }
    if (!resp.ok) {
      throw new Error(`${ep.label}: HTTP ${resp.status}`);
    }
    if (!isLikelyGitHubHtml(text)) {
      throw new Error(`${ep.label}: non-GitHub response`);
    }
    return { html: text, proxyLabel: ep.label };
  } catch (err) {
    if (err && !err.proxyLabel) err.proxyLabel = ep.label;
    throw err;
  }
}

async function fetchHtmlViaProxy(targetUrl, customProxy, signal = null) {
  if (signal?.aborted) throw makeAbortError();
  const endpoints = buildProxyUrls(targetUrl, customProxy);
  const hasCustomProxy = Boolean(customProxy && customProxy.trim());
  if (hasCustomProxy) {
    const ep = endpoints[0];
    const t0 = Date.now();
    try {
      const res = await probeProxyEndpoint(ep, ep.timeoutMs || 14000, signal);
      markProxySuccess(ep.label, Date.now() - t0);
      return res;
    } catch (err) {
      if (signal?.aborted) throw makeAbortError();
      if (err?.isNotFound) throw new Error("NOT_FOUND");
      markProxyFailure(ep.label);
      throw new Error(err?.name === "AbortError" ? `${ep.label}: timeout` : err?.message || "CORS proxy request failed");
    }
  }

  const candidates = getOrderedProxyCandidates(endpoints);
  const primary = candidates[0];
  const primaryCtrl = new AbortController();
  const onPrimaryAbort = () => primaryCtrl.abort();
  signal?.addEventListener("abort", onPrimaryAbort, { once: true });
  let primaryErr = null;
  try {
    const t0 = Date.now();
    try {
      const res = await probeProxyEndpoint(primary, primary.timeoutMs || 7000, primaryCtrl.signal);
      markProxySuccess(primary.label, Date.now() - t0);
      return res;
    } catch (err) {
      if (signal?.aborted) throw makeAbortError();
      if (err?.isNotFound) throw new Error("NOT_FOUND");
      markProxyFailure(primary.label);
      primaryErr = err;
    }
  } finally {
    signal?.removeEventListener("abort", onPrimaryAbort);
    primaryCtrl.abort();
  }

  const fallbacks = candidates.slice(1);
  if (!fallbacks.length) {
    throw new Error(primaryErr?.name === "AbortError" ? `${primary.label}: timeout` : primaryErr?.message || "CORS proxy request failed");
  }

  const raceController = new AbortController();
  const onOuterAbort = () => raceController.abort();
  signal?.addEventListener("abort", onOuterAbort, { once: true });
  try {
    return await Promise.any(
      fallbacks.map(async (ep) => {
        const t0 = Date.now();
        try {
          const res = await probeProxyEndpoint(ep, ep.timeoutMs || 5000, raceController.signal);
          markProxySuccess(ep.label, Date.now() - t0);
          return res;
        } catch (err) {
          if (!raceController.signal.aborted && !signal?.aborted && !err?.isNotFound) {
            markProxyFailure(ep.label);
          }
          throw err;
        }
      })
    );
  } catch (aggErr) {
    if (signal?.aborted) throw makeAbortError();
    const errs = Array.isArray(aggErr?.errors) ? aggErr.errors : [aggErr];
    if (errs.some((e) => e?.isNotFound)) {
      throw new Error("NOT_FOUND");
    }
    const msgs = [
      primaryErr?.name === "AbortError" ? `${primary.label}: timeout` : primaryErr?.message,
      ...errs.map((e) => (e?.name === "AbortError" ? `${e?.proxyLabel || "proxy"}: timeout` : e?.message || "failed")),
    ];
    throw new Error([...new Set(msgs.filter(Boolean))].join("; ") || "CORS proxy request failed");
  } finally {
    raceController.abort();
    signal?.removeEventListener("abort", onOuterAbort);
  }
}

function parseStarCountText(text) {
  const m = String(text || "").match(/([\d,.]+)\s*([kKmM])?/);
  if (!m) return 0;
  let num = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(num)) return 0;
  if (/k/i.test(m[2] || "")) num *= 1000;
  else if (/m/i.test(m[2] || "")) num *= 1_000_000;
  return Math.round(num);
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

  let stargazerCount = starEl ? parseStarCountText(starEl.textContent) : 0;
  if (!stargazerCount) {
    const starWrap = el.querySelector('svg[aria-label="star"]')?.closest("span");
    stargazerCount = parseStarCountText(starWrap?.textContent || "");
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
  const bio =
    bioEl && !bioEl.hasAttribute("hidden")
      ? (bioEl.getAttribute("data-bio-text") || bioEl.textContent || "").trim()
      : "";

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

  const login =
    (doc.querySelector('.p-nickname[itemprop="additionalName"]')?.textContent || "").trim() || username;
  const name = (doc.querySelector('.p-name[itemprop="name"]')?.textContent || "").trim();
  const bioEl = doc.querySelector(".user-profile-bio");
  const bio =
    bioEl && !bioEl.hasAttribute("hidden")
      ? (bioEl.getAttribute("data-bio-text") || bioEl.textContent || "").trim()
      : "";

  const avatarImg =
    doc.querySelector(`img.avatar-user[src*="avatars.githubusercontent.com"]`) ||
    doc.querySelector("img.avatar-user");
  const avatarUrl = (avatarImg?.getAttribute("src") || "").replace(/([?&])s=\d+/, "$1s=200");

  return {
    name: title,
    slug,
    description,
    repos,
    nextUrl,
    avatarUrl,
    user: { login, name, bio, avatarUrl },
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

async function fetchRestJson(url, signal = null, timeoutMs = 15000) {
  let linked;
  try {
    linked = createLinkedAbortControl(signal, timeoutMs);
    const resp = await fetch(url, {
      headers: { Accept: "application/vnd.github+json" },
      signal: linked.signal,
    });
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
    const rate = extractRateLimitFromResponse(resp, retryAfterSec);
    if (rate.remaining !== null || rate.limit !== null) {
      writePersistedRateLimit(rate);
    }

    if (resp.status === 404) {
      return { ok: false, notFound: true, rateLimited: false, networkError: false, httpStatus: 404, rate, message: json?.message || "Not Found" };
    }
    if (
      (resp.status === 403 || resp.status === 429) &&
      (rate.remaining === 0 || retryAfterSec > 0 || /rate limit|secondary rate/i.test(json?.message || ""))
    ) {
      writePersistedRateLimit({ ...rate, remaining: 0 });
      const minWaitSec = retryAfterSec > 0 ? retryAfterSec : rate.remaining !== 0 ? 60 : 0;
      return {
        ok: false,
        notFound: false,
        rateLimited: true,
        networkError: false,
        httpStatus: resp.status,
        rate: { ...rate, remaining: 0 },
        minWaitSec,
        message: json?.message || "GitHub REST API anonymous rate limit exceeded (60 req/hr)",
      };
    }
    if (!resp.ok || json === null) {
      return {
        ok: false,
        notFound: false,
        rateLimited: false,
        networkError: false,
        httpStatus: resp.status,
        rate,
        message: json?.message || `GitHub REST (${resp.status})`,
      };
    }
    return { ok: true, data: json, httpStatus: resp.status, rate };
  } catch (err) {
    if (signal?.aborted) throw makeAbortError();
    return {
      ok: false,
      notFound: false,
      rateLimited: false,
      networkError: true,
      httpStatus: 0,
      rate: { limit: null, remaining: null, reset: null },
      message: err?.message || "Network error",
    };
  } finally {
    linked?.cleanup();
  }
}

async function fetchRestUserProfile(username, signal = null) {
  const res = await fetchRestJson(
    `https://api.github.com/users/${encodeURIComponent(username)}`,
    signal,
    12000
  );
  if (!res.ok) return res;
  const u = res.data;
  return {
    ok: true,
    rate: res.rate,
    user: {
      login: u.login || username,
      name: (u.name || "").trim(),
      bio: (u.bio || "").trim(),
      avatarUrl: u.avatar_url || "",
      avatarDataUri: "",
      url: u.html_url || `https://github.com/${username}`,
      starsUrl: `https://github.com/${u.login || username}?tab=stars`,
      followers: Number(u.followers || 0),
      totalStarred: 0,
    },
  };
}

async function fetchRestStarredRepos(username, signal = null, existingUser = null) {
  const baseUser = existingUser?.login ? cloneJsonData(existingUser) : null;
  const needsProfile = !baseUser || !baseUser.avatarUrl;
  const profilePromise = needsProfile ? fetchRestUserProfile(username, signal) : Promise.resolve(null);
  const starPromise = fetchRestJson(
    `https://api.github.com/users/${encodeURIComponent(baseUser?.login || username)}/starred?per_page=100`,
    signal,
    15000
  );

  let profileRes = null;
  let starRes = null;
  try {
    [profileRes, starRes] = await Promise.all([profilePromise, starPromise]);
  } catch (err) {
    if (signal?.aborted) throw makeAbortError();
    return {
      ok: false,
      notFound: false,
      rateLimited: false,
      networkError: true,
      httpStatus: 0,
      rate: { limit: null, remaining: null, reset: null },
      partialUser: baseUser,
      message: err?.message || "Network error",
    };
  }

  let user = baseUser;
  if (profileRes?.ok) {
    const p = profileRes.user;
    const login =
      baseUser?.login && baseUser.login.toLowerCase() === p.login.toLowerCase() ? baseUser.login : p.login || username;
    user = {
      login,
      name: p.name || baseUser?.name || "",
      bio: p.bio || baseUser?.bio || "",
      avatarUrl: p.avatarUrl || baseUser?.avatarUrl || "",
      avatarDataUri: baseUser?.avatarDataUri || "",
      url: baseUser?.url || p.url || `https://github.com/${login}`,
      starsUrl: baseUser?.starsUrl || p.starsUrl || `https://github.com/${login}?tab=stars`,
      followers: Math.max(Number(p.followers || 0), Number(baseUser?.followers || 0)),
      totalStarred: Math.max(Number(p.totalStarred || 0), Number(baseUser?.totalStarred || 0)),
    };
  } else if (!user) {
    if (!starRes.ok) {
      const failure = starRes.rateLimited || starRes.notFound ? starRes : profileRes && !profileRes.ok ? profileRes : starRes;
      return { ...failure, partialUser: profileRes?.ok ? profileRes.user : null };
    }
    user = {
      login: username,
      name: "",
      bio: "",
      avatarUrl: "",
      avatarDataUri: "",
      url: `https://github.com/${username}`,
      starsUrl: `https://github.com/${username}?tab=stars`,
      followers: 0,
      totalStarred: 0,
    };
  }

  if (!starRes.ok) {
    return { ...starRes, partialUser: user || profileRes?.user || null };
  }
  if (!Array.isArray(starRes.data)) {
    return {
      ok: false,
      notFound: false,
      rateLimited: false,
      networkError: false,
      httpStatus: starRes.httpStatus,
      rate: starRes.rate,
      partialUser: user,
      message: "Unexpected GitHub REST starred payload",
    };
  }
  const starredRepos = starRes.data.map(normalizeRestRepo).filter(Boolean);
  user.totalStarred = Math.max(Number(user.totalStarred || 0), starredRepos.length);
  return {
    ok: true,
    user,
    starredRepos,
    rate: starRes.rate,
  };
}

async function fetchUserStarsTabOnce(username, customProxy, signal = null) {
  const { html, proxyLabel } = await fetchHtmlViaProxy(
    `https://github.com/${username}?tab=stars`,
    customProxy,
    signal
  );
  return {
    parsed: parseUserStarsTabHtml(html, username),
    proxyLabel,
  };
}

async function fetchListPageOnce(username, slug, pageUrl, customProxy, signal = null) {
  const targetUrl = pageUrl || `https://github.com/stars/${username}/lists/${slug}`;
  const { html, proxyLabel } = await fetchHtmlViaProxy(targetUrl, customProxy, signal);
  return {
    parsed: parseListPageHtml(html, username, slug),
    proxyLabel,
  };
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

function makeInitialSourceItems(parsed, nowMs = Date.now()) {
  if (!parsed?.username) return [];
  if (parsed.listSlug) {
    return [
      {
        id: `list:${parsed.listSlug}:p1`,
        kind: "list_page",
        username: parsed.username,
        listSlug: parsed.listSlug,
        page: 1,
        pageUrl: buildCanonicalStarsUrl(parsed),
        summary: null,
        optional: false,
        attempts: 0,
        nextRetryAt: 0,
        lastError: "",
      },
    ];
  }
  return [
    {
      id: `user_tab:${parsed.username}`,
      kind: "user_tab",
      username: parsed.username,
      optional: false,
      attempts: 0,
      nextRetryAt: 0,
      lastError: "",
    },
    {
      id: `rest_starred:${parsed.username}:hedge`,
      kind: "rest_starred",
      username: parsed.username,
      optional: true,
      isFallbackProbe: false,
      isHedge: true,
      attempts: 0,
      nextRetryAt: nowMs + USER_TAB_HEDGE_DELAY_MS,
      lastError: "",
    },
  ];
}

function normalizeTaskState(raw, nowMs = Date.now()) {
  if (!raw || typeof raw !== "object" || !raw.targetKey) return null;
  const parsed = raw.parsed?.username
    ? { username: String(raw.parsed.username), listSlug: raw.parsed.listSlug ? String(raw.parsed.listSlug) : null }
    : raw.data?.user?.login
      ? { username: String(raw.data.user.login), listSlug: raw.targetKey.startsWith("list:") ? String(raw.selectedListSlug || "") || null : null }
      : null;
  if (!parsed?.username) return null;

  const data = raw.data?.user?.login && Array.isArray(raw.data?.lists) ? cloneJsonData(raw.data) : null;
  if (data) hydrateRecentStarsFromCache(data, nowMs);

  const sq = raw.sourceQueue && typeof raw.sourceQueue === "object" ? raw.sourceQueue : {};
  const rq = raw.repoQueue && typeof raw.repoQueue === "object" ? raw.repoQueue : {};
  const sqItems = Array.isArray(sq.items) ? cloneJsonData(sq.items) : [];
  const sqActiveItems = Array.isArray(sq.activeItems) ? cloneJsonData(sq.activeItems) : [];
  for (const act of sqActiveItems) {
    if (act?.id && !sqItems.some((x) => x.id === act.id)) {
      sqItems.unshift(act);
    }
  }
  const sqStatus = sq.status || (sqItems.length ? "queued" : "done");
  const persistedRate = readPersistedRateLimit(nowMs);

  const task = {
    version: 1,
    taskId: String(raw.taskId || `task_${nowMs.toString(36)}`),
    targetKey: String(raw.targetKey),
    canonicalUrl: String(raw.canonicalUrl || buildCanonicalStarsUrl(parsed)),
    inputUrl: String(raw.inputUrl || raw.canonicalUrl || buildCanonicalStarsUrl(parsed)),
    parsed,
    createdAt: Number(raw.createdAt || raw.fetchedAt || nowMs),
    updatedAt: Number(raw.updatedAt || raw.fetchedAt || nowMs),
    fetchedAt: Number(raw.fetchedAt || raw.updatedAt || nowMs),
    lastVisitedAt: Number(raw.lastVisitedAt || raw.updatedAt || raw.fetchedAt || nowMs),
    status: String(raw.status || (sqItems.length ? "queued" : "completed")),
    paused: Boolean(raw.paused),
    mode: raw.mode === "lists" ? "lists" : raw.mode === "overview" ? "overview" : parsed.listSlug ? "lists" : "overview",
    modeUserChosen: Boolean(raw.modeUserChosen),
    bypassCache: Boolean(raw.bypassCache),
    selectedListSlug: String(raw.selectedListSlug || parsed.listSlug || data?.lists?.[0]?.slug || ""),
    sourceLabel: String(raw.sourceLabel || ""),
    partialNotice: String(raw.partialNotice || ""),
    data,
    sourceQueue: {
      status: sqStatus,
      items: sqItems,
      activeItems: [],
      completedCount: Number(sq.completedCount || 0),
      totalPlanned: Math.max(
        Number(sq.totalPlanned || 0),
        Number(sq.completedCount || 0) +
          sqItems.reduce((n, it) => n + (it?.isHedge && !it?._counted ? 0 : 1), 0)
      ),
      nextRetryAt: Number(sq.nextRetryAt || 0),
      lastError: String(sq.lastError || ""),
      avgStepMs: Number(sq.avgStepMs) >= 100 ? Number(sq.avgStepMs) : DEFAULT_SOURCE_STEP_MS,
      expectedRepoHint: Number(sq.expectedRepoHint || 0),
    },
    repoQueue: {
      status: String(rq.status || "idle"),
      pendingRepos: Array.isArray(rq.pendingRepos) ? [...new Set(rq.pendingRepos.filter(Boolean))] : [],
      enqueuedRepos: Array.isArray(rq.enqueuedRepos) ? [...new Set(rq.enqueuedRepos.filter(Boolean))] : [],
      fetchedCount: Number(rq.fetchedCount || 0),
      failedCount: Number(rq.failedCount || 0),
      nextRetryAt: Number(rq.nextRetryAt || 0),
      lastError: String(rq.lastError || ""),
      avgItemMs: Number(rq.avgItemMs) >= 50 ? Number(rq.avgItemMs) : persistedRate?.avgItemMs || DEFAULT_ITEM_MS,
      currentRepo: String(rq.currentRepo || ""),
    },
    eta: raw.eta && typeof raw.eta === "object" ? cloneJsonData(raw.eta) : null,
  };

  if (task.data) {
    enqueueDataReposToTask(task, nowMs);
  }
  const hasPendingWork = task.sourceQueue.items.length > 0 || task.repoQueue.pendingRepos.length > 0;
  if (!hasPendingWork && task.sourceQueue.status !== "not_found") {
    task.paused = false;
    task.status = "completed";
    task.repoQueue.status = "done";
  } else if (task.paused) {
    task.status = "paused";
  } else if (task.status === "paused" || task.status === "completed") {
    task.status = "queued";
  }
  recomputeTaskEta(task, nowMs);
  return task;
}

function normalizeLegacyUrlCacheEntry(key, entry, nowMs = Date.now()) {
  if (!entry?.data?.user?.login || !Array.isArray(entry.data?.lists)) return null;
  const parsed = key.startsWith("list:")
    ? {
        username: entry.data.user.login,
        listSlug: entry.selectedListSlug || entry.data.lists[0]?.slug || null,
      }
    : { username: entry.data.user.login, listSlug: null };
  return normalizeTaskState(
    {
      targetKey: key,
      canonicalUrl: entry.canonicalUrl || buildCanonicalStarsUrl(parsed),
      inputUrl: entry.inputUrl || entry.canonicalUrl || "",
      parsed,
      createdAt: entry.fetchedAt,
      updatedAt: entry.fetchedAt,
      fetchedAt: entry.fetchedAt,
      lastVisitedAt: entry.lastVisitedAt || entry.fetchedAt,
      paused: Boolean(entry.queuePaused),
      mode: entry.mode || (parsed.listSlug ? "lists" : "overview"),
      selectedListSlug: entry.selectedListSlug || parsed.listSlug || "",
      sourceLabel: entry.sourceLabel || "Local Cache",
      partialNotice: entry.partialNotice || "",
      data: entry.data,
      sourceQueue: { status: "done", items: [], completedCount: 1, totalPlanned: 1 },
      repoQueue: { status: "idle", pendingRepos: [], enqueuedRepos: [] },
    },
    nowMs
  );
}

export function createTaskState(parsed, { inputUrl = "", mode = "", selectedListSlug = "", nowMs = Date.now(), bypassCache = false } = {}) {
  const targetKey = buildTargetKey(parsed);
  const canonicalUrl = buildCanonicalStarsUrl(parsed);
  const initialItems = makeInitialSourceItems(parsed, nowMs);
  const initialPlanned = initialItems.filter((it) => !(it.isHedge && !it._counted)).length;
  const task = {
    version: 1,
    taskId: `task_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    targetKey,
    canonicalUrl,
    inputUrl: inputUrl || canonicalUrl,
    parsed: { username: parsed.username, listSlug: parsed.listSlug || null },
    createdAt: nowMs,
    updatedAt: nowMs,
    fetchedAt: nowMs,
    lastVisitedAt: nowMs,
    status: "queued",
    paused: false,
    mode: parsed.listSlug ? "lists" : mode === "lists" ? "lists" : "overview",
    modeUserChosen: false,
    bypassCache: Boolean(bypassCache),
    selectedListSlug: parsed.listSlug || selectedListSlug || "",
    sourceLabel: "",
    partialNotice: "",
    data: null,
    sourceQueue: {
      status: "queued",
      items: initialItems,
      activeItems: [],
      completedCount: 0,
      totalPlanned: initialPlanned,
      nextRetryAt: 0,
      lastError: "",
      avgStepMs: DEFAULT_SOURCE_STEP_MS,
      expectedRepoHint: 0,
    },
    repoQueue: {
      status: "idle",
      pendingRepos: [],
      enqueuedRepos: [],
      fetchedCount: 0,
      failedCount: 0,
      nextRetryAt: 0,
      lastError: "",
      avgItemMs: readPersistedRateLimit(nowMs)?.avgItemMs || DEFAULT_ITEM_MS,
      currentRepo: "",
    },
    eta: null,
  };
  recomputeTaskEta(task, nowMs);
  return task;
}

export function createTaskStateFromData(
  data,
  {
    targetKey = "",
    canonicalUrl = "",
    sourceLabel = "Imported JSON",
    partialNotice = "",
    paused = true,
    mode = "overview",
    selectedListSlug = "",
    nowMs = Date.now(),
  } = {}
) {
  const login = data?.user?.login || "unknown";
  const computedKey = targetKey || `import:${login.toLowerCase()}`;
  const cleanData = cloneJsonData(data);
  hydrateRecentStarsFromCache(cleanData, nowMs);
  const task = normalizeTaskState(
    {
      targetKey: computedKey,
      canonicalUrl: canonicalUrl || data?.user?.starsUrl || `https://github.com/${login}?tab=stars`,
      inputUrl: canonicalUrl || data?.user?.starsUrl || `https://github.com/${login}?tab=stars`,
      parsed: { username: login, listSlug: null },
      createdAt: nowMs,
      updatedAt: nowMs,
      fetchedAt: nowMs,
      lastVisitedAt: nowMs,
      paused,
      mode,
      selectedListSlug,
      sourceLabel,
      partialNotice,
      data: cleanData,
      sourceQueue: { status: "done", items: [], completedCount: 1, totalPlanned: 1 },
      repoQueue: { status: "idle", pendingRepos: [], enqueuedRepos: [] },
    },
    nowMs
  );
  if (task) {
    task.status = task.repoQueue.pendingRepos.length > 0 ? (paused ? "paused" : "queued") : "completed";
    recomputeTaskEta(task, nowMs);
  }
  return task;
}

export function readTaskStateMap(nowMs = Date.now()) {
  const clean = {};
  const taskParsed = readStorageObject(TASK_STATE_CACHE_KEY);
  if (taskParsed) {
    for (const [key, entry] of Object.entries(taskParsed)) {
      const refTime = Number(entry?.updatedAt || entry?.fetchedAt || 0);
      if (!refTime || nowMs - refTime >= URL_CACHE_TTL_MS) continue;
      const normalized = normalizeTaskState(entry, nowMs);
      if (normalized) clean[key] = normalized;
    }
  }

  // Transparently migrate active entries from legacy URL_CACHE_KEY.
  const legacyParsed = readStorageObject(URL_CACHE_KEY);
  if (legacyParsed) {
    for (const [key, entry] of Object.entries(legacyParsed)) {
      if (clean[key]) continue;
      if (!entry || typeof entry.fetchedAt !== "number" || nowMs - entry.fetchedAt >= URL_CACHE_TTL_MS) continue;
      const migrated = normalizeLegacyUrlCacheEntry(key, entry, nowMs);
      if (migrated) clean[key] = migrated;
    }
  }
  return clean;
}

export function listTaskStates(nowMs = Date.now()) {
  return Object.values(readTaskStateMap(nowMs)).sort(
    (a, b) => (b.lastVisitedAt || b.updatedAt || b.fetchedAt || 0) - (a.lastVisitedAt || a.updatedAt || a.fetchedAt || 0)
  );
}

export function readTaskState(targetKey, { username = "", listSlug = "", nowMs = Date.now() } = {}) {
  const map = readTaskStateMap(nowMs);
  if (map[targetKey]) {
    return cloneJsonData(map[targetKey]);
  }
  if (listSlug && username) {
    const userTask = map[`user:${username.toLowerCase()}`];
    const matched = userTask?.data?.lists?.find(
      (l) => !l.isFallbackStarred && (l.repos || []).length > 0 && l.slug?.toLowerCase() === listSlug.toLowerCase()
    );
    if (matched) {
      const login = userTask.data.user.login || username;
      const canonicalUrl = buildCanonicalStarsUrl({ username: login, listSlug: matched.slug });
      const derived = normalizeTaskState(
        {
          targetKey,
          canonicalUrl,
          inputUrl: canonicalUrl,
          parsed: { username: login, listSlug: matched.slug },
          createdAt: userTask.createdAt,
          updatedAt: userTask.updatedAt,
          fetchedAt: userTask.fetchedAt,
          lastVisitedAt: nowMs,
          paused: false,
          mode: "lists",
          selectedListSlug: matched.slug,
          sourceLabel: userTask.sourceLabel || "Local Cache",
          partialNotice: "",
          data: { user: cloneJsonData(userTask.data.user), lists: [cloneJsonData(matched)] },
          sourceQueue: { status: "done", items: [], completedCount: 1, totalPlanned: 1 },
          repoQueue: { status: "idle", pendingRepos: [], enqueuedRepos: [] },
        },
        nowMs
      );
      if (derived) derived.derivedFromUserCache = true;
      return derived;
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

export function writeTaskState(taskState, nowMs = Date.now()) {
  if (typeof localStorage === "undefined" || !taskState?.targetKey) return;
  const map = readTaskStateMap(nowMs);
  const copy = cloneJsonData(taskState);
  copy.updatedAt = nowMs;
  copy.lastVisitedAt = taskState.lastVisitedAt || nowMs;
  map[copy.targetKey] = copy;

  let ordered = Object.entries(map).sort(
    (a, b) => (b[1].lastVisitedAt || b[1].updatedAt || b[1].fetchedAt || 0) - (a[1].lastVisitedAt || a[1].updatedAt || a[1].fetchedAt || 0)
  );
  if (ordered.length > URL_CACHE_MAX_ENTRIES) {
    ordered.length = URL_CACHE_MAX_ENTRIES;
  }

  const tryPersist = (pairs) => {
    try {
      localStorage.setItem(TASK_STATE_CACHE_KEY, JSON.stringify(Object.fromEntries(pairs)));
      return true;
    } catch {
      return false;
    }
  };

  if (tryPersist(ordered)) return;

  let trimmed = ordered.map(([k, v]) => [k, k === copy.targetKey ? v : stripEntryAvatar(v)]);
  if (tryPersist(trimmed)) return;

  while (trimmed.length > 1) {
    const dropIdx = trimmed.findIndex(([k]) => k !== copy.targetKey);
    if (dropIdx >= 0) {
      trimmed.splice(dropIdx, 1);
    } else {
      trimmed.pop();
    }
    if (tryPersist(trimmed)) return;
  }

  if (trimmed.length === 1) {
    tryPersist([[trimmed[0][0], stripEntryAvatar(trimmed[0][1])]]);
  }
}

export function patchTaskState(targetKey, patch, nowMs = Date.now()) {
  if (typeof localStorage === "undefined" || !targetKey || !patch) return null;
  const existing = readTaskState(targetKey, { nowMs });
  if (!existing) return null;
  const merged = {
    ...existing,
    ...patch,
    targetKey,
    lastVisitedAt: patch.lastVisitedAt ?? existing.lastVisitedAt,
  };
  writeTaskState(merged, nowMs);
  return merged;
}

export function removeTaskState(targetKey, nowMs = Date.now()) {
  if (typeof localStorage === "undefined" || !targetKey) return;
  const map = readTaskStateMap(nowMs);
  if (map[targetKey]) {
    delete map[targetKey];
    try {
      localStorage.setItem(TASK_STATE_CACHE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota restrictions.
    }
  }
}

export function exportTaskStateFile(taskState) {
  return {
    format: "github-stars-share-task-state",
    version: 1,
    exportedAt: new Date().toISOString(),
    taskState: cloneJsonData(taskState),
  };
}

export function parseImportedPayload(rawObj, nowMs = Date.now()) {
  if (!rawObj || typeof rawObj !== "object") {
    throw new Error("Invalid JSON file.");
  }
  if (rawObj.format === "github-stars-share-task-state" && rawObj.taskState) {
    const restored = normalizeTaskState(rawObj.taskState, nowMs);
    if (!restored) {
      throw new Error("Invalid task state file payload.");
    }
    return { kind: "taskState", taskState: restored };
  }
  if (rawObj.user?.login && Array.isArray(rawObj.lists)) {
    return { kind: "data", data: rawObj };
  }
  throw new Error("Invalid JSON schema (expected { user, lists } or task state file).");
}

export function clearAllLocalCaches() {
  if (typeof localStorage === "undefined") return;
  for (const key of [
    TASK_STATE_CACHE_KEY,
    URL_CACHE_KEY,
    TREND_CACHE_KEY,
    TREND_UNAVAILABLE_CACHE_KEY,
    RATE_LIMIT_CACHE_KEY,
  ]) {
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

export function getPendingTrendRepoNames(data, { excludeNames = null, preferredSlug = "" } = {}) {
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
    if (items.length) {
      perList.push({ slug: String(lst.slug || "").toLowerCase(), items });
    }
  }

  const preferred = String(preferredSlug || "").toLowerCase();
  if (preferred) {
    const preferredIdx = perList.findIndex((entry) => entry.slug === preferred);
    if (preferredIdx > 0) {
      const [prefList] = perList.splice(preferredIdx, 1);
      perList.unshift(prefList);
    }
  }

  // Round-robin across lists so every topic list gets its top repositories enriched in order.
  const queue = [];
  const seen = new Set();
  let depth = 0;
  while (true) {
    let pushed = false;
    for (const listEntry of perList) {
      if (depth < listEntry.items.length) {
        pushed = true;
        const name = listEntry.items[depth].name;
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

function ensureTaskUser(taskState, partialUser = {}) {
  const login = partialUser.login || taskState.data?.user?.login || taskState.parsed?.username || "";
  const prev = taskState.data?.user || {};
  const merged = {
    login: prev.login && prev.login.toLowerCase() === login.toLowerCase() ? prev.login : login,
    name: partialUser.name || prev.name || "",
    bio: partialUser.bio || prev.bio || "",
    avatarUrl: partialUser.avatarUrl || prev.avatarUrl || "",
    avatarDataUri: prev.avatarDataUri || partialUser.avatarDataUri || "",
    url: prev.url || partialUser.url || `https://github.com/${login}`,
    starsUrl: prev.starsUrl || partialUser.starsUrl || `https://github.com/${login}?tab=stars`,
    followers: Math.max(Number(prev.followers || 0), Number(partialUser.followers || 0)),
    totalStarred: Math.max(Number(prev.totalStarred || 0), Number(partialUser.totalStarred || 0)),
  };
  if (!taskState.data) {
    taskState.data = { user: merged, lists: [] };
  } else {
    taskState.data.user = merged;
  }
  return merged;
}

function mergeListPageIntoTaskData(taskState, pageParsed, item, proxyLabel) {
  ensureTaskUser(taskState, {
    login: pageParsed.user?.login || item.username,
    name: pageParsed.user?.name || "",
    bio: pageParsed.user?.bio || "",
    avatarUrl: pageParsed.user?.avatarUrl || pageParsed.avatarUrl || "",
  });

  const slug = item.listSlug;
  const baseUrl = `https://github.com/stars/${taskState.data.user.login}/lists/${slug}`;
  if (!Array.isArray(taskState.data.lists)) taskState.data.lists = [];

  if (pageParsed.repos.length > 0) {
    taskState.data.lists = taskState.data.lists.filter((l) => !l.isFallbackStarred);
  }

  let targetList = taskState.data.lists.find(
    (l) => !l.isFallbackStarred && String(l.slug || "").toLowerCase() === slug.toLowerCase()
  );
  if (!targetList) {
    targetList = {
      id: item.summary?.id || `html-${taskState.data.user.login}-${slug}`,
      name: item.summary?.name || pageParsed.name || slug,
      slug,
      description: item.summary?.description || pageParsed.description || "",
      isPrivate: false,
      updatedAt: "",
      url: baseUrl,
      repoCount: 0,
      totalStars: 0,
      repos: [],
    };
    taskState.data.lists.push(targetList);
  } else {
    if (!targetList.name || targetList.name === slug) {
      targetList.name = item.summary?.name || pageParsed.name || targetList.name;
    }
    if (!targetList.description) {
      targetList.description = item.summary?.description || pageParsed.description || "";
    }
  }

  const seen = new Set(targetList.repos.map((r) => r.nameWithOwner));
  for (const repo of pageParsed.repos) {
    if (!seen.has(repo.nameWithOwner)) {
      seen.add(repo.nameWithOwner);
      targetList.repos.push(repo);
    }
  }
  targetList.repoCount = targetList.repos.length;
  targetList.totalStars = targetList.repos.reduce((sum, r) => sum + Number(r.stargazerCount || 0), 0);

  if (!String(taskState.sourceLabel || "").startsWith("Cache +")) {
    taskState.sourceLabel = `Public HTML (${proxyLabel || "CORS Proxy"})`;
  }
}

function mergeFallbackStarredIntoTaskData(taskState, user, starredRepos, sourceLabel, partialNotice = "") {
  ensureTaskUser(taskState, user);
  const hasRealStarList = (taskState.data.lists || []).some((l) => !l.isFallbackStarred && (l.repos || []).length > 0);
  if (hasRealStarList || !starredRepos.length) {
    if (partialNotice && !taskState.partialNotice) taskState.partialNotice = partialNotice;
    return false;
  }

  const login = taskState.data.user.login;
  const fallbackList = {
    id: `fallback-starred-${login}`,
    name: "Starred Repositories",
    slug: "starred-repositories",
    description: `@${login} 近期公开 Star 仓库精选（基于公开 Stars 自动聚合）`,
    isPrivate: false,
    isFallbackStarred: true,
    updatedAt: "",
    url: taskState.data.user.starsUrl,
    repoCount: starredRepos.length,
    totalStars: starredRepos.reduce((sum, r) => sum + Number(r.stargazerCount || 0), 0),
    repos: starredRepos,
  };
  taskState.data.lists = [fallbackList];
  if (sourceLabel) taskState.sourceLabel = sourceLabel;
  if (partialNotice !== undefined) taskState.partialNotice = partialNotice;
  return true;
}

function findCachedListTasksBySlug(username, nowMs = Date.now()) {
  const hits = new Map();
  const prefix = `list:${String(username || "").toLowerCase()}/`;
  for (const [key, task] of Object.entries(readTaskStateMap(nowMs))) {
    if (!key.startsWith(prefix)) continue;
    const pulledAt = Number(task.fetchedAt || task.updatedAt || 0);
    if (!pulledAt || nowMs - pulledAt > DIRECT_CACHE_REUSE_TTL_MS) continue;
    for (const lst of task.data?.lists || []) {
      if (!lst || lst.isFallbackStarred || !lst.slug || !(lst.repos || []).length) continue;
      const slugKey = lst.slug.toLowerCase();
      const prev = hits.get(slugKey);
      if (!prev || (task.updatedAt || 0) > prev.updatedAt) {
        hits.set(slugKey, { list: lst, updatedAt: task.updatedAt || 0 });
      }
    }
  }
  return hits;
}

export function enqueueDataReposToTask(taskState, nowMs = Date.now()) {
  if (!taskState?.repoQueue) return { addedCount: 0, totalUnique: 0, readyCount: 0, pendingCount: 0, unavailableCount: 0 };
  if (!taskState.data?.lists) {
    taskState.repoQueue.pendingRepos = [];
    return { addedCount: 0, totalUnique: 0, readyCount: 0, pendingCount: 0, unavailableCount: 0 };
  }

  hydrateRecentStarsFromCache(taskState.data, nowMs);
  const totalUnique = countUniqueRepos(taskState.data);
  const readyCount = countReadyTrendRepos(taskState.data);
  const unavailableSet = getCachedUnavailableRepoSet(taskState.data, nowMs);
  const preferredSlug =
    taskState.mode === "lists" ? taskState.selectedListSlug || taskState.parsed?.listSlug || "" : "";
  const orderedPending = getPendingTrendRepoNames(taskState.data, { excludeNames: unavailableSet, preferredSlug });

  const prevPending = Array.isArray(taskState.repoQueue.pendingRepos) ? taskState.repoQueue.pendingRepos : [];
  const prevPendingSet = new Set(prevPending);
  const addedCount = orderedPending.filter((name) => !prevPendingSet.has(name)).length;
  taskState.repoQueue.pendingRepos = orderedPending;

  const enqueuedSet = new Set(Array.isArray(taskState.repoQueue.enqueuedRepos) ? taskState.repoQueue.enqueuedRepos : []);
  for (const lst of taskState.data.lists || []) {
    for (const r of lst.repos || []) {
      if (r?.nameWithOwner) enqueuedSet.add(r.nameWithOwner);
    }
  }
  taskState.repoQueue.enqueuedRepos = Array.from(enqueuedSet);

  const sourceDone = taskState.sourceQueue?.status === "done" || taskState.sourceQueue?.status === "not_found";
  if (orderedPending.length === 0) {
    taskState.repoQueue.status = sourceDone ? "done" : totalUnique > 0 ? "waiting_source" : "idle";
  } else if (
    taskState.repoQueue.status === "idle" ||
    taskState.repoQueue.status === "done" ||
    taskState.repoQueue.status === "waiting_source"
  ) {
    taskState.repoQueue.status = "queued";
  }

  return {
    addedCount,
    totalUnique,
    readyCount,
    pendingCount: orderedPending.length,
    unavailableCount: unavailableSet.size,
  };
}

export function recomputeTaskEta(taskState, nowMs = Date.now()) {
  if (!taskState) return null;
  const sq = taskState.sourceQueue || {};
  const rq = taskState.repoQueue || {};
  const persistedRate = readPersistedRateLimit(nowMs);
  const quotaLimit = persistedRate?.limit || 60;
  const quotaRemaining = persistedRate?.remaining ?? null;
  const resetSec = persistedRate?.reset ?? null;
  const avgItemMs = rq.avgItemMs || persistedRate?.avgItemMs || DEFAULT_ITEM_MS;
  const avgStepMs = sq.avgStepMs || DEFAULT_SOURCE_STEP_MS;

  let sourceRemainingMs = 0;
  let confidence = "refined";
  const sqItems = Array.isArray(sq.items) ? sq.items : [];
  const sqActive = Array.isArray(sq.activeItems) ? sq.activeItems : [];
  const sourceQueuedCount = sqItems.length + sqActive.length;
  if (sq.status !== "done" && sq.status !== "not_found" && sourceQueuedCount > 0) {
    if (
      [...sqItems, ...sqActive].some((it) => it.kind === "user_tab") &&
      !taskState.parsed?.listSlug &&
      sq.completedCount === 0
    ) {
      confidence = "initial";
    }
    const readyAtList = sqItems.map((it) => Math.max(0, Number(it.nextRetryAt || 0) - nowMs));
    const minWaitMs = readyAtList.length ? Math.min(...readyAtList) : 0;
    let restWaitMs = 0;
    if (
      [...sqItems, ...sqActive].some((it) => it.kind === "rest_starred") &&
      quotaRemaining === 0 &&
      typeof resetSec === "number" &&
      resetSec * 1000 > nowMs
    ) {
      restWaitMs = resetSec * 1000 + 2000 - nowMs;
    }
    const waveEstimateMs = Math.max(
      avgStepMs,
      Math.ceil((sourceQueuedCount * avgStepMs) / SOURCE_QUEUE_CONCURRENCY)
    );
    sourceRemainingMs = Math.max(minWaitMs, restWaitMs) + waveEstimateMs;
  }

  const totalUnique = taskState.data ? countUniqueRepos(taskState.data) : 0;
  const readyCount = taskState.data ? countReadyTrendRepos(taskState.data) : 0;
  const unavailableCount = taskState.data ? getCachedUnavailableRepoSet(taskState.data, nowMs).size : 0;
  const knownPending = Array.isArray(rq.pendingRepos) ? rq.pendingRepos.length : 0;
  const unexpandedHint =
    sq.status !== "done" && sq.status !== "not_found" && sq.expectedRepoHint > 0
      ? Math.max(0, Math.round(sq.expectedRepoHint * 0.85) - Math.max(totalUnique, readyCount + knownPending + unavailableCount))
      : 0;
  const estimatedPendingRepos = knownPending + unexpandedHint;

  let repoRemainingMs = 0;
  if (estimatedPendingRepos > 0) {
    const absRepoEta = estimateTrendQueueEtaMs({
      pendingCount: estimatedPendingRepos,
      quotaRemaining,
      quotaLimit,
      resetSec,
      avgItemMs,
      concurrency: REPO_TREND_CONCURRENCY,
      nowMs,
    });
    repoRemainingMs = Math.max(0, absRepoEta - nowMs);
    if (rq.nextRetryAt > nowMs) {
      repoRemainingMs = Math.max(repoRemainingMs, rq.nextRetryAt - nowMs);
    }
  }

  const totalRemainingMs =
    sourceRemainingMs > 0 && estimatedPendingRepos === 0
      ? sourceRemainingMs
      : Math.max(sourceRemainingMs, repoRemainingMs);

  const eta = {
    sourceRemainingMs,
    repoRemainingMs,
    totalRemainingMs,
    estimatedCompletionAt: nowMs + totalRemainingMs,
    estimatedPendingRepos,
    quotaRemaining,
    quotaLimit,
    resetSec,
    confidence,
  };
  taskState.eta = eta;
  return eta;
}

export function stopSourceProbingKeepCurrentData(taskState, nowMs = Date.now()) {
  if (!taskState?.sourceQueue) return taskState;
  taskState.sourceQueue.items = [];
  taskState.sourceQueue.activeItems = [];
  taskState.sourceQueue.stopped = true;
  taskState.sourceQueue.status = "done";
  taskState.sourceQueue.nextRetryAt = 0;
  taskState.partialNotice = "";
  enqueueDataReposToTask(taskState, nowMs);
  taskState.status = taskState.repoQueue.pendingRepos.length > 0 ? (taskState.paused ? "paused" : "running") : "completed";
  recomputeTaskEta(taskState, nowMs);
  writeTaskState(taskState, nowMs);
  return taskState;
}

export async function runDualQueueTask(taskState, { signal, onUpdate } = {}) {
  if (!taskState) return null;
  if (taskState.paused) {
    recomputeTaskEta(taskState);
    writeTaskState(taskState);
    onUpdate?.(taskState, { dataChanged: false });
    return taskState;
  }

  const persistedRate = readPersistedRateLimit();
  let quotaLimit = persistedRate?.limit || 60;
  let quotaRemaining = persistedRate?.remaining ?? null;
  let resetSec = persistedRate?.reset ?? null;
  let avgItemMs = taskState.repoQueue.avgItemMs || persistedRate?.avgItemMs || DEFAULT_ITEM_MS;
  let lastRateCheckMs = 0;
  let wakeRepoResolve = null;

  const wakeRepoLoop = () => {
    if (wakeRepoResolve) {
      const fn = wakeRepoResolve;
      wakeRepoResolve = null;
      fn();
    }
  };

  const waitRepoSignal = () =>
    new Promise((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      const onAbort = () => {
        wakeRepoResolve = null;
        resolve();
      };
      wakeRepoResolve = () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      signal?.addEventListener("abort", onAbort, { once: true });
    });

  const syncOverallStatus = () => {
    const sqDone = taskState.sourceQueue.status === "done" || taskState.sourceQueue.status === "not_found";
    const rqDone = taskState.repoQueue.pendingRepos.length === 0 && sqDone;
    if (taskState.sourceQueue.status === "not_found") {
      taskState.status = "not_found";
    } else if (taskState.paused) {
      taskState.status = "paused";
    } else if (sqDone && rqDone) {
      taskState.status = "completed";
      taskState.repoQueue.status = "done";
      taskState.repoQueue.currentRepo = "";
    } else if (
      (taskState.sourceQueue.status === "waiting_retry" || taskState.sourceQueue.status === "waiting_reset") &&
      (taskState.repoQueue.status === "idle" ||
        taskState.repoQueue.status === "waiting_source" ||
        taskState.repoQueue.status === "waiting_reset" ||
        taskState.repoQueue.status === "waiting_retry")
    ) {
      taskState.status = "waiting";
    } else if (
      taskState.sourceQueue.status === "done" &&
      (taskState.repoQueue.status === "waiting_reset" || taskState.repoQueue.status === "waiting_retry")
    ) {
      taskState.status = "waiting";
    } else {
      taskState.status = "running";
    }
  };

  const persistAndEmit = (opts = {}) => {
    enqueueDataReposToTask(taskState);
    syncOverallStatus();
    recomputeTaskEta(taskState);
    writeTaskState(taskState);
    onUpdate?.(taskState, opts);
  };

  enqueueDataReposToTask(taskState);
  persistAndEmit({ dataChanged: Boolean(taskState.data) });

  let avatarFetchPromise = null;
  const ensureAvatarDataUri = () => {
    const url = taskState.data?.user?.avatarUrl;
    if (!url || taskState.data?.user?.avatarDataUri || avatarFetchPromise) return;
    avatarFetchPromise = fetchAvatarAsDataUri(url, signal)
      .then((uri) => {
        if (uri && taskState.data?.user && !signal?.aborted) {
          taskState.data.user.avatarDataUri = uri;
          writeTaskState(taskState);
        }
      })
      .catch(() => {})
      .finally(() => {
        avatarFetchPromise = null;
      });
  };

  const sourceWaiters = new Set();
  const wakeSourceLoop = () => {
    for (const wake of [...sourceWaiters]) wake();
  };
  const waitSourceSignal = (timeoutMs = null) =>
    new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const done = () => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        signal?.removeEventListener("abort", done);
        sourceWaiters.delete(done);
        resolve();
      };
      if (signal?.aborted) {
        done();
        return;
      }
      if (timeoutMs !== null && timeoutMs >= 0) timer = setTimeout(done, timeoutMs);
      sourceWaiters.add(done);
      signal?.addEventListener("abort", done, { once: true });
    });

  const dropPendingFallbackItems = (sq) => {
    const dropped = sq.items.filter((x) => x.isFallbackProbe || x.isHedge);
    if (!dropped.length) return;
    sq.items = sq.items.filter((x) => !x.isFallbackProbe && !x.isHedge);
    const droppedCounted = dropped.filter((x) => x._counted || !x.isHedge).length;
    sq.totalPlanned = Math.max(
      sq.completedCount + (sq.activeItems?.length || 0) + sq.items.length,
      sq.totalPlanned - droppedCounted
    );
  };

  const processSourceItem = async (item, sq, stepT0) => {
    try {
        if (item.kind === "user_tab") {
          const { parsed: tabParsed, proxyLabel } = await fetchUserStarsTabOnce(item.username, "", signal);
          if (signal?.aborted) {
            sq.items.unshift(item);
            return;
          }
          if (sq.stopped) return;
          ensureTaskUser(taskState, tabParsed.user);
          taskState.sourceLabel = `Public HTML (${proxyLabel})`;
          ensureAvatarDataUri();

          if (tabParsed.listSummaries.length > 0) {
            // Drop temporary REST fallback items if the proxy returned real Star Lists.
            dropPendingFallbackItems(sq);
            const expectedHint = tabParsed.listSummaries.reduce((sum, s) => sum + Number(s.expectedCount || 0), 0);
            sq.expectedRepoHint = Math.max(sq.expectedRepoHint || 0, expectedHint);
            const cachedHits = taskState.bypassCache
              ? new Map()
              : findCachedListTasksBySlug(tabParsed.user.login);
            if (!Array.isArray(taskState.data.lists)) taskState.data.lists = [];
            for (const lst of taskState.data.lists) {
              if (!lst || lst.isFallbackStarred || !lst.slug || !(lst.repos || []).length) continue;
              const key = lst.slug.toLowerCase();
              if (!cachedHits.has(key)) cachedHits.set(key, { list: lst, updatedAt: Date.now() });
            }
            if (cachedHits.size > 0) {
              taskState.data.lists = taskState.data.lists.filter((l) => !l.isFallbackStarred);
            }
            let reusedCount = 0;
            let reusedFromCache = 0;
            const listItems = [];
            for (const summary of tabParsed.listSummaries) {
              const hit = cachedHits.get(String(summary.slug || "").toLowerCase());
              if (hit) {
                const slugKey = String(summary.slug || hit.list.slug).toLowerCase();
                const alreadyPresent = taskState.data.lists.some(
                  (l) => !l.isFallbackStarred && String(l.slug || "").toLowerCase() === slugKey
                );
                if (!alreadyPresent) {
                  const cloned = cloneJsonData(hit.list);
                  if (summary.name) cloned.name = summary.name;
                  if (!cloned.description && summary.description) cloned.description = summary.description;
                  if (summary.url) cloned.url = summary.url;
                  cloned.repoCount = (cloned.repos || []).length;
                  cloned.totalStars = (cloned.repos || []).reduce((s, r) => s + Number(r.stargazerCount || 0), 0);
                  taskState.data.lists.push(cloned);
                  reusedFromCache += 1;
                }
                reusedCount += 1;
                continue;
              }
              listItems.push({
                id: `list:${summary.slug}:p1`,
                kind: "list_page",
                username: tabParsed.user.login,
                listSlug: summary.slug,
                page: 1,
                pageUrl: `https://github.com/stars/${tabParsed.user.login}/lists/${summary.slug}`,
                summary,
                optional: false,
                attempts: 0,
                nextRetryAt: 0,
                lastError: "",
              });
            }
            sq.items.push(...listItems);
            sq.totalPlanned += listItems.length + reusedCount;
            sq.completedCount += reusedCount;
            if (reusedFromCache > 0) {
              taskState.sourceLabel = `Cache + Public HTML (${proxyLabel})`;
            }
            taskState.partialNotice = "";
          } else {
            if (tabParsed.starredRepos.length > 0) {
              mergeFallbackStarredIntoTaskData(
                taskState,
                tabParsed.user,
                tabParsed.starredRepos,
                `Public HTML (${proxyLabel})`,
                ""
              );
              dropPendingFallbackItems(sq);
            }
            const hasFallbackData = (taskState.data?.lists || []).some(
              (l) => l.isFallbackStarred && (l.repos || []).length > 0
            );
            const hasRestStarred =
              sq.items.some((x) => x.kind === "rest_starred") ||
              (sq.activeItems || []).some((x) => x.kind === "rest_starred");
            if (!hasFallbackData && !hasRestStarred) {
              sq.items.push({
                id: `rest_starred:${tabParsed.user.login}`,
                kind: "rest_starred",
                username: tabParsed.user.login,
                optional: false,
                isFallbackProbe: false,
                attempts: 0,
                nextRetryAt: 0,
                lastError: "",
              });
              sq.totalPlanned += 1;
            }
          }
          sq.completedCount += 1;
          sq.lastError = "";
          sq.avgStepMs = sq.avgStepMs * 0.65 + Math.max(120, Date.now() - stepT0) * 0.35;
          persistAndEmit({ dataChanged: true });
          wakeRepoLoop();
        } else if (item.kind === "list_page") {
          const { parsed: pageParsed, proxyLabel } = await fetchListPageOnce(
            item.username,
            item.listSlug,
            item.pageUrl,
            "",
            signal
          );
          if (signal?.aborted) {
            sq.items.unshift(item);
            return;
          }
          if (sq.stopped) return;
          mergeListPageIntoTaskData(taskState, pageParsed, item, proxyLabel);
          ensureAvatarDataUri();

          if (pageParsed.nextUrl && item.page < 5) {
            sq.items.unshift({
              id: `list:${item.listSlug}:p${item.page + 1}`,
              kind: "list_page",
              username: item.username,
              listSlug: item.listSlug,
              page: item.page + 1,
              pageUrl: pageParsed.nextUrl,
              summary: item.summary,
              optional: false,
              attempts: 0,
              nextRetryAt: 0,
              lastError: "",
            });
            sq.totalPlanned += 1;
          }
          sq.completedCount += 1;
          sq.lastError = "";
          sq.avgStepMs = sq.avgStepMs * 0.65 + Math.max(120, Date.now() - stepT0) * 0.35;
          persistAndEmit({ dataChanged: true });
          wakeRepoLoop();
        } else if (item.kind === "rest_profile") {
          const profRes = await fetchRestUserProfile(item.username, signal);
          if (signal?.aborted) {
            sq.items.unshift(item);
            return;
          }
          if (sq.stopped) return;
          if (profRes.ok) {
            ensureTaskUser(taskState, profRes.user);
            ensureAvatarDataUri();
          } else if (profRes.notFound && !(taskState.data?.lists || []).length) {
            sq.status = "not_found";
            sq.items = [];
            sq.lastError = `GitHub user not found: @${item.username}`;
            persistAndEmit({ dataChanged: false });
            wakeRepoLoop();
            return;
          }
          // Single-list enrichment is optional; skip gracefully on REST limit/error so card stays ready.
          sq.completedCount += 1;
          persistAndEmit({ dataChanged: Boolean(profRes.ok) });
        } else if (item.kind === "rest_starred") {
          const restRes = await fetchRestStarredRepos(item.username, signal, taskState.data?.user || null);
          if (signal?.aborted) {
            sq.items.unshift(item);
            return;
          }
          if (sq.stopped) return;
          if (restRes.rate) {
            if (restRes.rate.limit) quotaLimit = restRes.rate.limit;
            if (restRes.rate.remaining !== null) quotaRemaining = restRes.rate.remaining;
            if (restRes.rate.reset) resetSec = restRes.rate.reset;
          }
          if (restRes.ok) {
            if (restRes.starredRepos.length > 0) {
              const hasRealListWork =
                (taskState.data?.lists || []).some(
                  (l) => !l.isFallbackStarred && (l.repos || []).length > 0
                ) ||
                sq.items.some((x) => x.kind === "list_page") ||
                (sq.activeItems || []).some((x) => x.kind === "list_page");
              if (!hasRealListWork) {
                const notice = item.isFallbackProbe
                  ? "公共列表代理暂不可用，已先通过 GitHub REST 拉取近期 Stars 并送入趋势队列；原始专题列表仍在队列重试中。"
                  : "";
                mergeFallbackStarredIntoTaskData(
                  taskState,
                  restRes.user,
                  restRes.starredRepos,
                  "GitHub REST API (Starred Fallback)",
                  notice
                );
                ensureAvatarDataUri();
              }
            }
            sq.completedCount += 1;
            sq.lastError = "";
            persistAndEmit({ dataChanged: true });
            wakeRepoLoop();
          } else if (restRes.notFound) {
            sq.status = "not_found";
            sq.items = [];
            sq.lastError = `GitHub user not found: @${item.username}`;
            persistAndEmit({ dataChanged: false });
            wakeRepoLoop();
            return;
          } else if (restRes.rateLimited) {
            quotaRemaining = 0;
            const now = Date.now();
            const minWaitMs = restRes.minWaitSec ? restRes.minWaitSec * 1000 : 0;
            const targetMs = Math.max(
              now + minWaitMs,
              typeof resetSec === "number" && resetSec * 1000 > now ? resetSec * 1000 + 2000 : now + 60_000
            );
            resetSec = Math.ceil(targetMs / 1000);
            writePersistedRateLimit({ limit: quotaLimit, remaining: 0, reset: resetSec, avgItemMs });
            if (restRes.partialUser) ensureTaskUser(taskState, restRes.partialUser);
            item.attempts = Number(item.attempts || 0) + 1;
            item.nextRetryAt = targetMs;
            item.waitingRateReset = true;
            item.lastError = restRes.message || "GitHub REST rate limit exceeded";
            sq.items.unshift(item);
            sq.lastError = item.lastError;
            persistAndEmit({ dataChanged: false });
          } else if (item.optional && (taskState.data?.lists || []).length > 0) {
            sq.completedCount += 1;
            persistAndEmit({ dataChanged: false });
          } else {
            item.attempts = Number(item.attempts || 0) + 1;
            const backoffMs = Math.min(60_000, 4000 * (2 ** Math.min(item.attempts - 1, 4)));
            item.nextRetryAt = Date.now() + backoffMs;
            item.waitingRateReset = false;
            item.lastError = restRes.message || "REST request failed";
            sq.items.push(item);
            sq.lastError = item.lastError;
            persistAndEmit({ dataChanged: false });
          }
        }
      } catch (err) {
        if (sq.stopped) return;
        if (signal?.aborted || err?.name === "AbortError") {
          sq.items.unshift(item);
          return;
        }

        if (err?.message === "NOT_FOUND") {
          const checkUser = await fetchRestUserProfile(item.username, signal);
          if (signal?.aborted) {
            sq.items.unshift(item);
            return;
          }
          if (sq.stopped) return;
          if (checkUser.notFound) {
            sq.status = "not_found";
            sq.items = [];
            sq.lastError = `GitHub user not found: @${item.username}`;
            persistAndEmit({ dataChanged: false });
            wakeRepoLoop();
            return;
          }
          if (item.kind === "list_page") {
            const hasRealLists = (taskState.data?.lists || []).some(
              (l) => !l.isFallbackStarred && (l.repos || []).length > 0
            );
            if (item.page === 1) {
              if (!taskState.parsed?.listSlug && (sq.items.some((x) => x.kind === "list_page") || hasRealLists)) {
                sq.completedCount += 1;
                taskState.partialNotice = `${taskState.partialNotice ? taskState.partialNotice + " " : ""}清单 ${item.listSlug} 暂不可访问或已私密，已跳过。`;
                persistAndEmit({ dataChanged: false });
                return;
              }
              sq.status = "not_found";
              sq.items = [];
              sq.lastError = `Star list "${item.listSlug}" not found for @${item.username} (or it is private).`;
              persistAndEmit({ dataChanged: false });
              wakeRepoLoop();
              return;
            }
            sq.completedCount += 1;
            persistAndEmit({ dataChanged: false });
            return;
          }
        }

        item.attempts = Number(item.attempts || 0) + 1;
        const hasFallbackData = (taskState.data?.lists || []).some((l) => l.isFallbackStarred && (l.repos || []).length > 0);
        const maxFastBackoff = hasFallbackData && item.attempts >= 5 ? 120_000 : 60_000;
        const backoffMs = Math.min(maxFastBackoff, 4000 * (2 ** Math.min(item.attempts - 1, 4)));
        item.nextRetryAt = Date.now() + backoffMs;
        item.waitingRateReset = false;
        item.lastError = err?.message || "CORS proxy request failed";
        sq.lastError = item.lastError;
        if (item.kind === "user_tab" && hasFallbackData) {
          taskState.partialNotice =
            taskState.partialNotice || "公共列表代理暂不可用，已先通过 GitHub REST 拉取近期 Stars；原始 Star List 仍在后台重试。";
        }

        // If user_tab proxy failed and no REST fallback is queued/running yet, queue it immediately.
        if (item.kind === "user_tab" && !item.probedFallback && !hasFallbackData) {
          const hasRestStarred =
            sq.items.some((x) => x.kind === "rest_starred") ||
            (sq.activeItems || []).some((x) => x.kind === "rest_starred");
          if (!hasRestStarred) {
            item.probedFallback = true;
            sq.items.unshift({
              id: `rest_starred:${item.username}:fallback`,
              kind: "rest_starred",
              username: item.username,
              optional: false,
              isFallbackProbe: true,
              attempts: 0,
              nextRetryAt: 0,
              lastError: "",
            });
            sq.totalPlanned += 1;
          }
        }
        sq.items.push(item);
        persistAndEmit({ dataChanged: false });
      }
  };

  const markSourceDoneIfIdle = (sq) => {
    if (signal?.aborted) return;
    if (sq.status === "not_found" || sq.status === "done") return;
    if (sq.items.length > 0 || (sq.activeItems || []).length > 0) return;
    sq.status = "done";
    sq.nextRetryAt = 0;
    const hasLists = (taskState.data?.lists || []).some((l) => (l.repos || []).length > 0);
    if (!hasLists) {
      sq.status = "not_found";
      sq.lastError = `No public Star Lists or starred repositories found for @${taskState.parsed.username}.`;
    }
    persistAndEmit({ dataChanged: false });
    wakeRepoLoop();
    wakeSourceLoop();
  };

  const sourceWorker = async () => {
    while (!signal?.aborted) {
      const sq = taskState.sourceQueue;
      if (sq.stopped || sq.status === "not_found" || sq.status === "done") break;
      if (!Array.isArray(sq.activeItems)) sq.activeItems = [];
      const nowMs = Date.now();
      const readyIdx = sq.items.findIndex((it) => Number(it.nextRetryAt || 0) <= nowMs);
      if (readyIdx < 0) {
        const activeCount = sq.activeItems.length;
        if (sq.items.length === 0 && activeCount === 0) {
          markSourceDoneIfIdle(sq);
          break;
        }
        let waitMs = null;
        if (sq.items.length > 0) {
          const soonest = [...sq.items].sort(
            (a, b) => Number(a.nextRetryAt || 0) - Number(b.nextRetryAt || 0)
          )[0];
          const waitTargetMs = Number(soonest?.nextRetryAt || nowMs);
          waitMs = Math.min(Math.max(50, waitTargetMs - nowMs), 1000);
          if (activeCount === 0) {
            const nextStatus = soonest?.waitingRateReset ? "waiting_reset" : "waiting_retry";
            const nextError = soonest?.lastError || sq.lastError;
            if (sq.status !== nextStatus || sq.nextRetryAt !== waitTargetMs || sq.lastError !== nextError) {
              sq.status = nextStatus;
              sq.nextRetryAt = waitTargetMs;
              sq.lastError = nextError;
              persistAndEmit({ dataChanged: false });
            }
          }
        }
        await waitSourceSignal(waitMs);
        continue;
      }

      const item = sq.items.splice(readyIdx, 1)[0];
      if (item.isHedge && !item._counted) {
        item._counted = true;
        sq.totalPlanned += 1;
      }
      sq.activeItems.push(item);
      sq.status = "running";
      sq.nextRetryAt = 0;
      persistAndEmit({ dataChanged: false });
      wakeSourceLoop();

      const stepT0 = Date.now();
      try {
        await processSourceItem(item, sq, stepT0);
      } finally {
        sq.activeItems = (sq.activeItems || []).filter((x) => x !== item && x.id !== item.id);
        wakeSourceLoop();
        wakeRepoLoop();
      }
    }
  };

  const runSourceLoop = async () => {
    const workers = [];
    for (let i = 0; i < SOURCE_QUEUE_CONCURRENCY; i++) workers.push(sourceWorker());
    await Promise.all(workers);
  };

  const runRepoLoop = async () => {
    const rq = taskState.repoQueue;
    let consecutiveNetErrors = 0;
    let pendingMinWaitSec = 0;
    let checkedInitialRate = false;
    const inFlight = new Map();

    const waitForQuotaReset = async () => {
      while (!signal?.aborted) {
        if (pendingMinWaitSec <= 0 && Date.now() - lastRateCheckMs >= 3000) {
          const fresh = await fetchCoreRateLimit("", signal);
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
        rq.status = "waiting_reset";
        rq.nextRetryAt = targetMs;
        persistAndEmit({ dataChanged: false });
        await sleepAbortable(targetMs - nowMs, signal);
        if (signal?.aborted) return false;

        const afterWait = await fetchCoreRateLimit("", signal);
        lastRateCheckMs = Date.now();
        if (signal?.aborted) return false;
        if (afterWait) {
          quotaLimit = afterWait.limit || quotaLimit;
          quotaRemaining = afterWait.remaining;
          resetSec = afterWait.reset || resetSec;
          if (afterWait.remaining > 0) {
            rq.nextRetryAt = 0;
            return true;
          }
        } else {
          quotaRemaining = quotaLimit;
          rq.nextRetryAt = 0;
          return true;
        }
      }
      return false;
    };

    const launchTrendFetch = (fullName) => {
      const t0 = Date.now();
      const promise = fetchRepoStarHistory(fullName, "", signal).then((res) => ({ fullName, res, t0 }));
      inFlight.set(fullName, promise);
      return promise;
    };

    while (!signal?.aborted) {
      enqueueDataReposToTask(taskState);
      if (rq.pendingRepos.length === 0) {
        if (taskState.sourceQueue.status === "done" || taskState.sourceQueue.status === "not_found") {
          rq.status = "done";
          rq.currentRepo = "";
          rq.nextRetryAt = 0;
          break;
        }
        rq.status = taskState.data ? "waiting_source" : "idle";
        rq.currentRepo = "";
        persistAndEmit({ dataChanged: false });
        await waitRepoSignal();
        continue;
      }

      // Let urgent source REST items use the last 1-2 requests before Queue 2 consumes them.
      const sourceRestItems = [
        ...taskState.sourceQueue.items,
        ...(taskState.sourceQueue.activeItems || []),
      ];
      const sourceNeedsRestSoon = sourceRestItems.some(
        (it) => it.kind === "rest_starred" && Number(it.nextRetryAt || 0) <= Date.now()
      );
      if (sourceNeedsRestSoon && quotaRemaining !== null && quotaRemaining <= 2) {
        await sleepAbortable(600, signal);
        continue;
      }

      if (!checkedInitialRate) {
        checkedInitialRate = true;
        const rateInfo = await fetchCoreRateLimit("", signal);
        lastRateCheckMs = Date.now();
        if (signal?.aborted) break;
        if (rateInfo) {
          quotaLimit = rateInfo.limit || quotaLimit;
          quotaRemaining = rateInfo.remaining;
          resetSec = rateInfo.reset || resetSec;
        }
      }

      let launchedCount = 0;
      if (quotaRemaining === null || quotaRemaining > 0) {
        while (inFlight.size < REPO_TREND_CONCURRENCY) {
          if (quotaRemaining !== null && quotaRemaining <= inFlight.size) break;
          const nextRepo = rq.pendingRepos.find((name) => !inFlight.has(name));
          if (!nextRepo) break;
          launchTrendFetch(nextRepo);
          launchedCount += 1;
          rq.status = "running";
          rq.currentRepo = nextRepo;
          rq.nextRetryAt = 0;
        }
      }
      if (launchedCount > 0) {
        persistAndEmit({ dataChanged: false });
      }

      if (inFlight.size === 0) {
        if (quotaRemaining !== null && quotaRemaining <= 0) {
          const ok = await waitForQuotaReset();
          if (!ok) break;
          continue;
        }
        await sleepAbortable(200, signal);
        continue;
      }

      const { fullName, res, t0 } = await Promise.race(inFlight.values());
      inFlight.delete(fullName);
      if (signal?.aborted || res.aborted) break;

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
        rq.lastError = "GitHub REST rate limit reached; waiting for quota reset.";
        persistAndEmit({ dataChanged: false });
        continue;
      }

      if (res.networkError) {
        consecutiveNetErrors += 1;
        const waitMs = consecutiveNetErrors >= 3 ? Math.min(45_000, 10_000 * (consecutiveNetErrors - 1)) : 2000;
        rq.status = consecutiveNetErrors >= 3 ? "waiting_retry" : "running";
        rq.nextRetryAt = Date.now() + waitMs;
        rq.lastError = "Network connection issue; retrying repo trend queue automatically.";
        persistAndEmit({ dataChanged: false });
        await sleepAbortable(waitMs, signal);
        continue;
      }

      consecutiveNetErrors = 0;
      rq.pendingRepos = rq.pendingRepos.filter((name) => name !== fullName);
      const elapsed = Math.max(80, Date.now() - t0);
      avgItemMs = avgItemMs * 0.7 + elapsed * 0.3;
      rq.avgItemMs = Math.round(avgItemMs);
      writePersistedRateLimit({ limit: quotaLimit, remaining: quotaRemaining, reset: resetSec, avgItemMs });

      if (res.metrics) {
        applyRepoMetrics(taskState.data, fullName, res.metrics);
        writeTrendCacheEntries({ [fullName]: { ...res.metrics, cachedAt: Date.now() } });
        rq.fetchedCount += 1;
      } else {
        const ttlMs = res.httpStatus === 202 ? 5 * 60 * 1000 : TREND_UNAVAILABLE_TTL_MS;
        const now = Date.now();
        writeUnavailableTrendEntries({ [fullName]: { status: res.httpStatus || 0, cachedAt: now, expiresAt: now + ttlMs } });
        rq.failedCount += 1;
      }

      rq.lastError = "";
      if (inFlight.size === 0) rq.currentRepo = "";
      persistAndEmit({ dataChanged: true });
    }
  };

  await Promise.all([runSourceLoop(), runRepoLoop()]);

  if (signal?.aborted) {
    enqueueDataReposToTask(taskState);
    recomputeTaskEta(taskState);
    writeTaskState(taskState);
    return taskState;
  }

  persistAndEmit({ dataChanged: true });
  return taskState;
}
