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

async function probeProxyEndpoint(ep, timeoutMs) {
  const { resp, text, json } = await fetchJsonWithTimeout(ep.url, {}, timeoutMs);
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
    return await Promise.any(endpoints.map((ep) => probeProxyEndpoint(ep, 12000)));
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
        `暂时无法拉取 @${username} 的专题清单（${err.message}），请稍后重试或导入本地 stars-data.json。`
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
      partialNotice: "",
    };
  }

  onStatus?.(`Fetching @${username}?tab=stars via public proxy...`);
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
    const rest = await fetchRestProfileAndStarred(username);
    if (!rest.starredRepos.length) {
      throw new Error(`No public Star Lists or starred repositories found for @${username}.`);
    }
    rest.user.avatarDataUri = await fetchAvatarAsDataUri(rest.user.avatarUrl);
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
      `暂无法获取 @${username} 的公开 Stars 数据（${proxyFailure ? `公开代理: ${proxyFailure.message}；` : ""}REST: ${restErr.message}），请稍后重试或导入离线 stars-data.json。`
    );
  }
}

export const TREND_CACHE_KEY = "gh_stars_share_trend_cache_v1";
export const TREND_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const TREND_CACHE_MAX_ENTRIES = 2000;
const DEFAULT_ITEM_MS = 650;
const DEFAULT_TOKEN_CONCURRENCY = 4;

function readTrendCacheMap(nowMs = Date.now()) {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(TREND_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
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
  } catch {
    return {};
  }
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

export function getPendingTrendRepoNames(data) {
  const perList = [];
  for (const lst of data?.lists || []) {
    const items = [];
    const listSeen = new Set();
    for (const r of lst.repos || []) {
      const name = r?.nameWithOwner;
      if (!name || listSeen.has(name)) continue;
      if (typeof r.recentStars30d === "number" && typeof r.recentStars7d === "number") continue;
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

  if (quotaRemaining === null || !Number.isFinite(quotaRemaining)) {
    return nowMs + pending * stepMs;
  }

  const rem = Math.max(0, Math.trunc(Number(quotaRemaining)));
  const nowBatch = Math.min(pending, rem);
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
  try {
    const headers = { Accept: "application/vnd.github+json" };
    if (token) headers.Authorization = `bearer ${token}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const resp = await fetch("https://api.github.com/rate_limit", { headers, signal: controller.signal });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.resources?.core) return null;
      const core = json.resources.core;
      return {
        remaining: Number(core.remaining ?? 0),
        limit: Number(core.limit ?? 0),
        reset: Number(core.reset ?? 0),
      };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  } catch {
    return null;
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
    return { metrics: null, rateLimited: false, networkError: false, remaining: null, reset: null };
  }
  const url = `https://api.github.com/repos/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}/stargazers/history?per_page=8`;
  const headers = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `bearer ${token}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) {
      return { metrics: null, rateLimited: false, networkError: false, aborted: true, remaining: null, reset: null };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });

    try {
      const resp = await fetch(url, { headers, signal: controller.signal });
      const text = await resp.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }

      const remHeader = resp.headers.get("x-ratelimit-remaining");
      const resetHeader = resp.headers.get("x-ratelimit-reset");
      const retryAfterHeader = resp.headers.get("retry-after");
      const remaining = remHeader !== null && remHeader !== "" ? Number(remHeader) : null;
      const ra = retryAfterHeader !== null && retryAfterHeader !== "" ? Number(retryAfterHeader) : NaN;
      const retryAfterSec = Number.isFinite(ra) && ra > 0 ? ra : 0;
      let reset = resetHeader !== null && resetHeader !== "" ? Number(resetHeader) : null;
      if (retryAfterSec > 0 && (remaining !== 0 || !reset || !Number.isFinite(reset))) {
        reset = Math.floor(Date.now() / 1000) + retryAfterSec;
      }

      if (resp.status === 202 && attempt === 0) {
        await sleepAbortable(1000, signal);
        continue;
      }
      if (
        (resp.status === 403 || resp.status === 429) &&
        (remaining === 0 || retryAfterSec > 0 || /rate limit/i.test(json?.message || ""))
      ) {
        const minWaitSec = retryAfterSec > 0 ? retryAfterSec : remaining !== 0 ? 60 : 0;
        return { metrics: null, rateLimited: true, networkError: false, remaining: 0, reset, minWaitSec };
      }
      if (!resp.ok || !Array.isArray(json)) {
        return { metrics: null, rateLimited: false, networkError: false, remaining, reset };
      }
      return {
        metrics: computeRecentStarsFromHistory(json),
        rateLimited: false,
        networkError: false,
        remaining,
        reset,
      };
    } catch {
      if (signal?.aborted) {
        return { metrics: null, rateLimited: false, networkError: false, aborted: true, remaining: null, reset: null };
      }
      return { metrics: null, rateLimited: false, networkError: true, remaining: null, reset: null };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
  return { metrics: null, rateLimited: false, networkError: false, remaining: null, reset: null };
}

export async function runRecentStarsQueue(
  data,
  { token = "", preCachedHits = 0, signal, onProgress, onRepoApplied } = {}
) {
  const totalUnique = countUniqueRepos(data);
  const cachedHits = preCachedHits + hydrateRecentStarsFromCache(data);
  const queue = getPendingTrendRepoNames(data);
  const totalToFetch = queue.length;

  const rateInfo = await fetchCoreRateLimit(token, signal);
  let quotaLimit = rateInfo?.limit || (token ? 5000 : 60);
  let quotaRemaining = rateInfo ? rateInfo.remaining : null;
  let resetSec = rateInfo?.reset || null;

  let avgItemMs = DEFAULT_ITEM_MS;
  let fetchedCount = 0;
  let failedCount = 0;
  let consecutiveNetErrors = 0;
  let pendingMinWaitSec = 0;
  let nextIdx = 0;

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
      cachedHits,
      totalToFetch,
      fetchedCount,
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
      cachedHits,
      fetchedCount: 0,
      failedCount: 0,
      pendingCount: 0,
    };
  }

  async function waitForQuotaReset() {
    while (!signal?.aborted) {
      if (pendingMinWaitSec <= 0) {
        const fresh = await fetchCoreRateLimit(token, signal);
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
      emitProgress("waiting_reset", queue[nextIdx] || "");
      await sleepAbortable(targetMs - nowMs, signal);
      if (signal?.aborted) return false;

      // Re-check /rate_limit after wakeup; if client clock skewed slightly early, loop waits cleanly.
      const afterWait = await fetchCoreRateLimit(token, signal);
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

  while (nextIdx < totalToFetch && !signal?.aborted) {
    if (quotaRemaining !== null && quotaRemaining <= 0) {
      const ok = await waitForQuotaReset();
      if (!ok) break;
    }

    if (token && concurrency > 1) {
      const batchSize =
        quotaRemaining !== null ? Math.min(concurrency, quotaRemaining, totalToFetch - nextIdx) : Math.min(concurrency, totalToFetch - nextIdx);
      const batchIndices = [];
      for (let i = 0; i < Math.max(1, batchSize); i++) {
        batchIndices.push(nextIdx++);
      }
      emitProgress("running", queue[batchIndices[0]]);
      const t0 = Date.now();
      let hitRateLimit = false;
      const cacheUpdates = {};
      const retryIndices = [];

      await Promise.all(
        batchIndices.map(async (idx) => {
          const fullName = queue[idx];
          const res = await fetchRepoStarHistory(fullName, token, signal);
          if (res.aborted) return;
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
            failedCount += 1;
            consecutiveNetErrors = 0;
          }
        })
      );

      writeTrendCacheEntries(cacheUpdates);
      const elapsed = Math.max(80, Date.now() - t0);
      avgItemMs = avgItemMs * 0.7 + (elapsed / batchIndices.length) * 0.3;

      if (retryIndices.length) {
        nextIdx = Math.min(nextIdx, ...retryIndices);
      }
      if (Object.keys(cacheUpdates).length) {
        onRepoApplied?.({ fetchedCount, cachedHits, pendingCount: Math.max(0, totalToFetch - nextIdx) });
      }
      if (consecutiveNetErrors >= 3) {
        emitProgress("network_paused", queue[nextIdx] || "");
        return {
          phase: "network_paused",
          totalUnique,
          cachedHits,
          fetchedCount,
          failedCount,
          pendingCount: Math.max(0, totalToFetch - nextIdx),
        };
      }
      if (hitRateLimit) {
        quotaRemaining = 0;
      }
    } else {
      const idx = nextIdx;
      const fullName = queue[idx];
      emitProgress("running", fullName);
      const t0 = Date.now();
      const res = await fetchRepoStarHistory(fullName, token, signal);
      if (res.aborted || signal?.aborted) break;

      if (res.remaining !== null && Number.isFinite(res.remaining)) {
        quotaRemaining = res.remaining;
      }
      if (res.reset && Number.isFinite(res.reset)) {
        resetSec = res.reset;
      }

      if (res.rateLimited) {
        quotaRemaining = 0;
        if (res.minWaitSec) pendingMinWaitSec = Math.max(pendingMinWaitSec, res.minWaitSec);
        continue;
      }

      if (res.networkError) {
        consecutiveNetErrors += 1;
        if (consecutiveNetErrors >= 3) {
          emitProgress("network_paused", fullName);
          return {
            phase: "network_paused",
            totalUnique,
            cachedHits,
            fetchedCount,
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

      if (res.metrics) {
        applyRepoMetrics(data, fullName, res.metrics);
        writeTrendCacheEntries({ [fullName]: { ...res.metrics, cachedAt: Date.now() } });
        fetchedCount += 1;
        onRepoApplied?.({ fetchedCount, cachedHits, pendingCount: Math.max(0, totalToFetch - nextIdx) });
      } else {
        failedCount += 1;
      }
    }
  }

  const phase = signal?.aborted ? "aborted" : "done";
  emitProgress(phase);
  return {
    phase,
    totalUnique,
    cachedHits,
    fetchedCount,
    failedCount,
    pendingCount: Math.max(0, totalToFetch - nextIdx),
  };
}
