import { sortLists, sortRepos } from "./card-renderer.js";
import { LANG_COLORS } from "./github-client.js";

const VALID_USER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

function sanitizeWebUrl(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  try {
    const parsed = new URL(val);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}

function sanitizeAvatarUrl(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (SAFE_DATA_IMAGE_RE.test(val)) return val;
  return sanitizeWebUrl(val);
}

function bytesToBase64Url(bytes) {
  const chunkSize = 8192;
  let bin = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(b64u) {
  const normalized = String(b64u || "").replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const bin = atob(normalized + "=".repeat(padLen));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function runStreamTransform(bytes, stream) {
  const writer = stream.writable.getWriter();
  const writeDone = writer.write(bytes).then(() => writer.close());
  const chunks = [];
  const reader = stream.readable.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  await writeDone;
  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function compressPayloadBytes(utf8Bytes) {
  if (typeof CompressionStream === "function") {
    const compressed = await runStreamTransform(utf8Bytes, new CompressionStream("deflate-raw"));
    return `z:${bytesToBase64Url(compressed)}`;
  }
  return `j:${bytesToBase64Url(utf8Bytes)}`;
}

async function decompressPayloadToken(token) {
  const raw = String(token || "").trim();
  if (raw.startsWith("z:")) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("Current browser does not support compressed share snapshots (DecompressionStream).");
    }
    const bytes = base64UrlToBytes(raw.slice(2));
    return await runStreamTransform(bytes, new DecompressionStream("deflate-raw"));
  }
  if (raw.startsWith("j:")) {
    return base64UrlToBytes(raw.slice(2));
  }
  throw new Error("Unsupported snapshot format.");
}

function selectSnapshotLists(data, view = {}, scope = "full") {
  const nonEmpty = (data?.lists || []).filter((l) => (l?.repos || []).length > 0);
  if (!nonEmpty.length) return { lists: [], trimmed: false };

  if (scope !== "current") {
    return { lists: nonEmpty, trimmed: false };
  }

  const ordered = sortLists(nonEmpty, view.listSort || "stars");
  if (view.mode === "lists") {
    const targetSlug = String(view.selectedListSlug || "").toLowerCase();
    const matched = ordered.find((l) => String(l.slug || "").toLowerCase() === targetSlug) || ordered[0];
    return {
      lists: [matched],
      trimmed: ordered.length > 1,
    };
  }

  const maxRepos = Number(view.maxRepos ?? 4);
  if (!Number.isFinite(maxRepos) || maxRepos <= 0) {
    return { lists: ordered, trimmed: false };
  }

  let trimmed = false;
  const sliced = ordered.map((lst) => {
    const sortedRepos = sortRepos(lst.repos || [], view.repoSort || "recent30d");
    if (sortedRepos.length > maxRepos) trimmed = true;
    return {
      ...lst,
      repoCount: Number(lst.repoCount || sortedRepos.length),
      totalStars: Number(
        lst.totalStars || sortedRepos.reduce((sum, r) => sum + Number(r.stargazerCount || 0), 0)
      ),
      repos: sortedRepos.slice(0, maxRepos),
    };
  });
  return { lists: sliced, trimmed };
}

export async function encodeShareSnapshot({ data, view = {}, meta = {}, scope = "full" }) {
  if (!data?.user?.login) {
    throw new Error("No preview data available to share.");
  }
  const { lists, trimmed } = selectSnapshotLists(data, view, scope);
  if (!lists.length) {
    throw new Error("No non-empty repository lists available to share.");
  }

  // Prefer lightweight remote avatarUrl inside share links; keep data URI only when no remote URL exists.
  const compactAvatar = sanitizeWebUrl(data.user.avatarUrl) || sanitizeAvatarUrl(data.user.avatarDataUri);

  const payload = [
    1,
    [
      view.mode === "lists" ? 1 : 0,
      String(view.selectedListSlug || ""),
      view.cardTheme === "dark" ? 1 : 0,
      String(view.repoSort || "recent30d"),
      String(view.listSort || "stars"),
      Number(view.maxRepos ?? 4),
      sanitizeWebUrl(view.qrOverride),
      view.lang === "en" ? 1 : 0,
      String(meta.sourceKind || "cache"),
      Number(meta.capturedAt || Date.now()),
      String(meta.sourceLabel || ""),
      trimmed ? 1 : 0,
    ],
    [
      String(data.user.login),
      String(data.user.name || ""),
      String(data.user.bio || ""),
      compactAvatar,
      Number(data.user.followers || 0),
      Number(data.user.totalStarred || 0),
    ],
    lists.map((lst) => [
      String(lst.name || lst.slug || "Starred Repositories"),
      String(lst.slug || "starred-repositories"),
      String(lst.description || ""),
      lst.isFallbackStarred ? 1 : 0,
      Number(lst.repoCount || lst.repos?.length || 0),
      Number(lst.totalStars || 0),
      (lst.repos || []).map((r) => [
        String(r.nameWithOwner || ""),
        String(r.description || ""),
        Number(r.stargazerCount || 0),
        String(r.language || ""),
        Array.isArray(r.topics) ? r.topics.slice(0, 5).map(String) : [],
        typeof r.recentStars7d === "number" && Number.isFinite(r.recentStars7d) ? Math.max(0, Math.trunc(r.recentStars7d)) : -1,
        typeof r.recentStars30d === "number" && Number.isFinite(r.recentStars30d) ? Math.max(0, Math.trunc(r.recentStars30d)) : -1,
      ]),
    ]),
  ];

  const utf8Bytes = new TextEncoder().encode(JSON.stringify(payload));
  const token = await compressPayloadBytes(utf8Bytes);
  return {
    token,
    rawBytes: utf8Bytes.length,
    encodedLength: token.length,
    trimmed,
    listCount: lists.length,
    repoCount: lists.reduce((sum, l) => sum + (l.repos?.length || 0), 0),
  };
}

export async function decodeShareSnapshot(rawToken) {
  const rawBytes = await decompressPayloadToken(rawToken);
  const parsed = JSON.parse(new TextDecoder().decode(rawBytes));
  if (!Array.isArray(parsed) || parsed[0] !== 1 || !Array.isArray(parsed[2]) || !Array.isArray(parsed[3])) {
    throw new Error("Invalid snapshot payload.");
  }

  const [, viewTuple = [], userTuple, rawLists] = parsed;
  const login = String(userTuple[0] || "").trim();
  if (!VALID_USER_RE.test(login)) {
    throw new Error("Invalid GitHub username in snapshot.");
  }

  const avatar = sanitizeAvatarUrl(userTuple[3]);
  const user = {
    login,
    name: String(userTuple[1] || ""),
    bio: String(userTuple[2] || ""),
    avatarUrl: avatar.startsWith("data:") ? "" : avatar,
    avatarDataUri: avatar.startsWith("data:") ? avatar : "",
    url: `https://github.com/${login}`,
    starsUrl: `https://github.com/${login}?tab=stars`,
    followers: Number(userTuple[4] || 0),
    totalStarred: Number(userTuple[5] || 0),
  };

  const lists = rawLists
    .map((lstTuple, idx) => {
      if (!Array.isArray(lstTuple)) return null;
      const slug = String(lstTuple[1] || `list-${idx + 1}`).trim();
      const isFallbackStarred = Boolean(lstTuple[3]);
      const rawRepos = Array.isArray(lstTuple[6]) ? lstTuple[6] : [];
      const repos = rawRepos
        .map((rTuple) => {
          if (!Array.isArray(rTuple)) return null;
          const nameWithOwner = String(rTuple[0] || "").trim();
          const slashIdx = nameWithOwner.indexOf("/");
          if (slashIdx <= 0 || slashIdx >= nameWithOwner.length - 1) return null;
          const owner = nameWithOwner.slice(0, slashIdx);
          const name = nameWithOwner.slice(slashIdx + 1);
          const language = String(rTuple[3] || "");
          const repo = {
            nameWithOwner,
            name,
            owner,
            description: String(rTuple[1] || ""),
            stargazerCount: Number(rTuple[2] || 0),
            url: `https://github.com/${nameWithOwner}`,
            language,
            languageColor: LANG_COLORS[language] || "#8b949e",
            topics: Array.isArray(rTuple[4]) ? rTuple[4].slice(0, 5).map(String) : [],
          };
          const r7 = Number(rTuple[5]);
          const r30 = Number(rTuple[6]);
          if (Number.isFinite(r7) && r7 >= 0) repo.recentStars7d = Math.trunc(r7);
          if (Number.isFinite(r30) && r30 >= 0) repo.recentStars30d = Math.trunc(r30);
          return repo;
        })
        .filter(Boolean);

      return {
        id: `snap-${login}-${slug}`,
        name: String(lstTuple[0] || slug),
        slug,
        description: String(lstTuple[2] || ""),
        isPrivate: false,
        isFallbackStarred,
        updatedAt: "",
        url: isFallbackStarred ? user.starsUrl : `https://github.com/stars/${login}/lists/${slug}`,
        repoCount: Number(lstTuple[4] || repos.length),
        totalStars: Number(
          lstTuple[5] || repos.reduce((sum, r) => sum + Number(r.stargazerCount || 0), 0)
        ),
        repos,
      };
    })
    .filter((l) => l && l.repos.length > 0);

  if (!lists.length) {
    throw new Error("Snapshot contains no repositories.");
  }

  const view = {
    mode: viewTuple[0] === 1 ? "lists" : "overview",
    selectedListSlug: String(viewTuple[1] || ""),
    cardTheme: viewTuple[2] === 1 ? "dark" : "light",
    repoSort: String(viewTuple[3] || "recent30d"),
    listSort: String(viewTuple[4] || "stars"),
    maxRepos: Number.isFinite(Number(viewTuple[5])) ? Number(viewTuple[5]) : 4,
    qrOverride: sanitizeWebUrl(viewTuple[6]),
    lang: viewTuple[7] === 1 ? "en" : "zh",
  };

  const meta = {
    sourceKind: String(viewTuple[8] || "cache"),
    capturedAt: Number(viewTuple[9] || 0),
    sourceLabel: String(viewTuple[10] || ""),
    trimmed: Boolean(viewTuple[11]),
  };

  return { data: { user, lists }, view, meta };
}

export function readSnapshotTokenFromLocation(loc = typeof window !== "undefined" ? window.location : null) {
  if (!loc) return "";
  const rawHash = String(loc.hash || "");
  if (rawHash.startsWith("#")) {
    const hashParams = new URLSearchParams(rawHash.slice(1));
    const hashToken = hashParams.get("s") || hashParams.get("snap");
    if (hashToken) return hashToken.trim();
  }
  const rawSearch = String(loc.search || "");
  if (rawSearch) {
    const searchParams = new URLSearchParams(rawSearch);
    const searchToken = searchParams.get("s") || searchParams.get("snap");
    if (searchToken) return searchToken.trim();
  }
  return "";
}

function cleanBasePageUrl(baseHref) {
  const url = new URL(baseHref);
  url.search = "";
  url.hash = "";
  return url;
}

export function buildSnapshotShareUrl(baseHref, token) {
  const url = cleanBasePageUrl(baseHref);
  url.hash = `s=${token}`;
  return url.toString();
}

export function buildGalleryShareUrl(baseHref, galleryId) {
  const url = cleanBasePageUrl(baseHref);
  url.searchParams.set("gallery", String(galleryId || "").trim());
  return url.toString();
}

export async function fetchGalleryIndex(indexUrl = "./gallery/index.json") {
  const resp = await fetch(indexUrl);
  if (!resp.ok) throw new Error(`Failed to load gallery index (HTTP ${resp.status})`);
  const json = await resp.json();
  return Array.isArray(json?.items) ? json.items : [];
}

export async function fetchGalleryEntryData(entry) {
  if (!entry?.dataFile) throw new Error("Invalid gallery entry.");
  const resp = await fetch(entry.dataFile);
  if (!resp.ok) throw new Error(`Failed to load gallery data (HTTP ${resp.status})`);
  const data = await resp.json();
  if (!data?.user?.login || !Array.isArray(data?.lists)) {
    throw new Error("Invalid gallery data schema.");
  }
  return data;
}

export function buildGalleryExportBundle({ data, view = {}, meta = {} }) {
  const login = String(data?.user?.login || "user");
  const slug = view.mode === "lists" && view.selectedListSlug ? view.selectedListSlug : "atlas";
  const safeId = `${login}-${slug}`.toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
  const nonEmpty = (data?.lists || []).filter((l) => (l?.repos || []).length > 0);
  const selected =
    view.mode === "lists"
      ? nonEmpty.find((l) => l.slug?.toLowerCase() === String(view.selectedListSlug || "").toLowerCase()) || nonEmpty[0]
      : null;

  const cleanData = {
    user: {
      ...data.user,
      avatarDataUri: data.user.avatarUrl ? "" : data.user.avatarDataUri || "",
    },
    lists: nonEmpty,
  };

  const entry = {
    id: safeId,
    title: selected ? `${login} · ${selected.name}` : `${login} · GitHub Stars 图谱`,
    titleEn: selected ? `${login} · ${selected.name}` : `${login} · GitHub Stars Atlas`,
    subtitle: selected
      ? `专题分享卡 · ${selected.repoCount} 个仓库 · 静态快照`
      : `${nonEmpty.length} 个专题清单 · ${nonEmpty.reduce((s, l) => s + (l.repos?.length || 0), 0)} 个仓库 · 静态快照`,
    subtitleEn: selected
      ? `Topic card · ${selected.repoCount} repos · static snapshot`
      : `${nonEmpty.length} lists · ${nonEmpty.reduce((s, l) => s + (l.repos?.length || 0), 0)} repos · static snapshot`,
    author: login,
    avatarUrl: data.user.avatarUrl || "",
    mode: view.mode === "lists" ? "lists" : "overview",
    selectedListSlug: selected ? selected.slug : "",
    cardTheme: view.cardTheme === "dark" ? "dark" : "light",
    repoSort: view.repoSort || "recent30d",
    listSort: view.listSort || "stars",
    maxRepos: Number(view.maxRepos ?? 4),
    listCount: selected ? 1 : nonEmpty.length,
    repoCount: selected ? selected.repos.length : nonEmpty.reduce((s, l) => s + (l.repos?.length || 0), 0),
    cacheSnapshot: meta.sourceKind === "cache" || meta.sourceKind === "partial",
    sourceLabel: meta.sourceLabel || "Static Gallery Snapshot",
    createdAt: new Date(meta.capturedAt || Date.now()).toISOString().slice(0, 10),
    dataFile: `./gallery/${safeId}.json`,
  };

  return { id: safeId, data: cleanData, entry };
}
