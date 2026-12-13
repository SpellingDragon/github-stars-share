const VALID_USER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const VALID_SLUG_RE = /^[A-Za-z0-9_.-]+$/;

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

export async function fetchAvatarAsDataUri(url) {
  if (!url) return "";
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const resp = await fetch(url, { mode: "cors", signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) return "";
    const blob = await resp.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => resolve("");
      reader.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { ...options, signal: controller.signal });
    const text = await resp.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { resp, text, json };
  } finally {
    clearTimeout(timer);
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

async function probeProxyEndpoint(ep, timeoutMs) {
  const { resp, text, json } = await fetchJsonWithTimeout(ep.url, {}, timeoutMs);
  if (!resp.ok) {
    throw new Error(`${ep.label}: HTTP ${resp.status}`);
  }
  const html = ep.type === "allorigins" ? json?.contents || "" : text;
  const upstreamStatus = ep.type === "allorigins" ? Number(json?.status?.http_code || 200) : resp.status;
  if (upstreamStatus === 404) {
    const notFoundErr = new Error("NOT_FOUND");
    notFoundErr.isNotFound = true;
    throw notFoundErr;
  }
  if (!isLikelyGitHubHtml(html)) {
    throw new Error(`${ep.label}: non-GitHub response`);
  }
  return { html, proxyLabel: ep.label };
}

async function fetchHtmlViaProxy(targetUrl, customProxy) {
  const endpoints = buildProxyUrls(targetUrl, customProxy);
  const hasCustomProxy = Boolean(customProxy && customProxy.trim());
  if (hasCustomProxy) {
    try {
      return await probeProxyEndpoint(endpoints[0], 14000);
    } catch (err) {
      if (err?.isNotFound) throw new Error("NOT_FOUND");
      throw new Error(err?.name === "AbortError" ? `${endpoints[0].label}: timeout` : err?.message || "CORS proxy request failed");
    }
  }

  try {
    return await Promise.any(endpoints.map((ep) => probeProxyEndpoint(ep, 6000)));
  } catch (aggErr) {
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

async function fetchFullListHtml(username, slug, customProxy, summary = null) {
  const baseUrl = `https://github.com/stars/${username}/lists/${slug}`;
  let pageUrl = baseUrl;
  let meta = null;
  const allRepos = [];
  const seen = new Set();

  for (let page = 0; page < 5 && pageUrl; page++) {
    const { html, proxyLabel } = await fetchHtmlViaProxy(pageUrl, customProxy);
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

async function fetchRestProfileAndStarred(username) {
  const userRes = await fetchJsonWithTimeout(`https://api.github.com/users/${encodeURIComponent(username)}`, {}, 12000);
  if (!userRes.resp.ok || !userRes.json) {
    if (userRes.resp.status === 403 && /rate limit/i.test(userRes.json?.message || "")) {
      throw new Error("GitHub REST API anonymous rate limit exceeded (60 req/hr)");
    }
    throw new Error(userRes.json?.message || `GitHub REST /users/${username} (${userRes.resp.status})`);
  }
  const u = userRes.json;
  const starRes = await fetchJsonWithTimeout(
    `https://api.github.com/users/${encodeURIComponent(username)}/starred?per_page=100`,
    { headers: { Accept: "application/vnd.github+json" } },
    15000
  );
  if (!starRes.resp.ok || !Array.isArray(starRes.json)) {
    if (starRes.resp.status === 403 && /rate limit/i.test(starRes.json?.message || "")) {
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

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let idx = 0;
  async function run() {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await worker(items[current], current);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(workers);
  return results;
}

export async function fetchViaHtmlOrRest({ username, listSlug, customProxy, onStatus }) {
  if (listSlug) {
    onStatus?.(`Fetching Star List @${username}/${listSlug} via ${customProxy ? "custom proxy" : "public proxy"}...`);
    let listResult;
    try {
      listResult = await fetchFullListHtml(username, listSlug, customProxy);
    } catch (err) {
      if (err?.message === "NOT_FOUND") {
        throw new Error(`Star list "${listSlug}" not found for @${username} (or it is private).`);
      }
      throw new Error(
        `Could not fetch Star List without a Token (${err.message}). GitHub blocks direct browser requests to github.com; please enter a GitHub Token or configure a Cloudflare Worker URL in Connection Settings.`
      );
    }

    let userInfo = null;
    try {
      const restUser = await fetchJsonWithTimeout(`https://api.github.com/users/${encodeURIComponent(username)}`, {}, 8000);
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
    } catch {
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

    userInfo.avatarDataUri = await fetchAvatarAsDataUri(userInfo.avatarUrl);
    return {
      data: { user: userInfo, lists: [listResult.list] },
      sourceLabel: `Public HTML (${listResult.proxyLabel})`,
      partialNotice: "HTML 公开抓取模式不包含仓库 #topics 标签；填写只读 GitHub Token 可获得完整字段。",
    };
  }

  onStatus?.(`Fetching @${username}?tab=stars via ${customProxy ? "custom proxy" : "public proxy"}...`);
  let tabParsed = null;
  let tabProxyLabel = "";
  let proxyFailure = null;

  try {
    const { html, proxyLabel } = await fetchHtmlViaProxy(`https://github.com/${username}?tab=stars`, customProxy);
    tabProxyLabel = proxyLabel;
    tabParsed = parseUserStarsTabHtml(html, username);
  } catch (err) {
    if (err?.message === "NOT_FOUND") {
      throw new Error(`GitHub user not found: @${username}`);
    }
    proxyFailure = err;
  }

  if (tabParsed && tabParsed.listSummaries.length > 0) {
    const summaries = tabParsed.listSummaries;
    let done = 0;
    const fetchedLists = await mapWithConcurrency(summaries, 3, async (summary) => {
      onStatus?.(`Fetching list ${++done}/${summaries.length}: ${summary.name}...`);
      try {
        const res = await fetchFullListHtml(tabParsed.user.login, summary.slug, customProxy, summary);
        return res.list;
      } catch {
        return null;
      }
    });

    const lists = fetchedLists.filter((l) => l && l.repos.length > 0);
    if (lists.length > 0) {
      tabParsed.user.avatarDataUri = await fetchAvatarAsDataUri(tabParsed.user.avatarUrl);
      const skipped = fetchedLists.length - lists.length;
      const noticeParts = ["HTML 公开抓取模式不包含仓库 #topics 标签；填写只读 GitHub Token 可获得完整字段。"];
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
    const rest = await fetchRestProfileAndStarred(username);
    if (!rest.starredRepos.length) {
      throw new Error(`No public Star Lists or starred repositories found for @${username}.`);
    }
    rest.user.avatarDataUri = await fetchAvatarAsDataUri(rest.user.avatarUrl);
    const fallbackList = {
      id: `fallback-starred-${rest.user.login}`,
      name: "Starred Repositories",
      slug: "starred-repositories",
      description: proxyFailure
        ? `@${rest.user.login} 公开 Star 仓库精选（REST 直连降级，如需分类清单请填 Token 或自建代理）`
        : `@${rest.user.login} 近期公开 Star 仓库精选（基于公开 Stars 自动聚合）`,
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
        ? `公共 HTML 代理暂不可用（${proxyFailure.message}），已直连 GitHub REST 生成最近 Star 精选卡；如需完整 Star Lists 请填写只读 Token 或 Worker 代理。`
        : "",
    };
  } catch (restErr) {
    if (tabParsed && tabParsed.starredRepos.length > 0) {
      tabParsed.user.avatarDataUri = await fetchAvatarAsDataUri(tabParsed.user.avatarUrl);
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
      `Failed to fetch @${username}: ${proxyFailure ? `Proxy (${proxyFailure.message}); ` : ""}REST (${restErr.message}). Try adding a read-only GitHub Token or deploying worker/cors-proxy.js.`
    );
  }
}
