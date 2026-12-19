import { domToBlob } from "./vendor/modern-screenshot.mjs";
import {
  buildListFragment,
  buildOverviewFragment,
  esc,
  sortLists,
  wrapStandaloneHtml,
} from "./card-renderer.js";
import {
  buildCanonicalStarsUrl,
  buildTargetKey,
  clearAllLocalCaches,
  clearUnavailableTrendEntries,
  countReadyTrendRepos,
  countUniqueRepos,
  createTaskState,
  createTaskStateFromData,
  exportTaskStateFile,
  fetchAvatarAsDataUri,
  getCachedUnavailableRepoSet,
  hydrateRecentStarsFromCache,
  listTaskStates,
  parseImportedPayload,
  parseStarsInput,
  patchTaskState,
  readTaskState,
  recomputeTaskEta,
  runDualQueueTask,
  stopSourceProbingKeepCurrentData,
  writeTaskState,
} from "./github-client.js";
import {
  buildGalleryExportBundle,
  buildGalleryShareUrl,
  buildSnapshotShareUrl,
  decodeShareSnapshot,
  encodeShareSnapshot,
  fetchGalleryEntryData,
  fetchGalleryIndex,
  readSnapshotTokenFromLocation,
} from "./snapshot.js";

const STORAGE_KEYS = {
  uiTheme: "gh_stars_share_ui_theme",
  lang: "gh_stars_share_lang",
  session: "gh_stars_share_session_v1",
};

const I18N = {
  zh: {
    brandTitle: "GitHub Stars 宣传图生成器",
    brandSub: "输入任意 GitHub Stars / Star List 链接，一键生成高清双主题图谱与专题分享卡",
    urlPlaceholder: "输入任意 GitHub Stars 链接，如 https://github.com/stars/SpellingDragon/lists/go-chinese-nlp 或 https://github.com/octocat?tab=stars",
    generateBtn: "生成宣传图",
    presetsLabel: "示例快速体验：",
    presetDemo: "内置全量示例 (@SpellingDragon)",
    presetSingleList: "单专题演示 (go-chinese-nlp)",
    importJsonBtn: "导入 JSON / 状态文件",
    modeLabel: "视图模式",
    modeOverview: "总览图谱",
    modeList: "专题卡片",
    listSelectLabel: "当前专题清单",
    cardThemeLabel: "卡片主题",
    themeLight: "浅色 Light",
    themeDark: "深色 Dark",
    repoSortLabel: "仓库排序",
    sortRecent30d: "近 30 天新增",
    sortRecent7d: "近 7 天新增",
    sortStars: "总星标降序",
    sortAdded: "添加顺序",
    listSortLabel: "清单排序",
    listSortStars: "总星标",
    listSortRecent30d: "近 30 天新增",
    listSortRecent7d: "近 7 天新增",
    listSortRepos: "仓库数",
    listSortName: "名称",
    listSortGithub: "原顺序",
    maxReposLabel: "每组展示",
    maxReposAll: "全部",
    qrOverrideLabel: "自定义二维码链接（可选）",
    qrOverridePlaceholder: "留空默认当前清单/Stars地址",
    shareSnapshotBtn: "公开分享链接",
    exportPngBtn: "下载 PNG (2x)",
    exportZipBtn: "批量导出 ZIP",
    exportHtmlBtn: "导出 HTML",
    exportJsonBtn: "导出 JSON",
    pauseTrendsBtn: "暂停队列",
    loadTrendsBtn: "继续队列",
    keepFallbackBtn: "保留当前结果",
    refreshUrlBtn: "刷新列表",
    exportStateBtn: "导出状态文件",
    saveCacheBtn: "保存到本地缓存",
    q1Title: "队列一 · 列表抓取",
    q2Title: "队列二 · 仓库趋势",
    galleryTitle: "精选画廊 Showcase",
    gallerySub: "免 Token 直接查看公开发布与缓存快照作品（支持短链分享）",
    shareModalTitle: "公开分享当前宣传图",
    shareModalSub: "生成的链接自包含当前渲染数据（含仅本地缓存/部分排队/导入数据），任何访客免 Token 打开即看完全一致的画面。",
    shareScopeFull: "完整数据快照",
    shareScopeCurrent: "轻量视图快照",
    copyLinkBtn: "复制分享链接",
    openLinkBtn: "新窗口查看",
    galleryContributeTitle: "投稿到静态精选画廊（获取 ?gallery=... 永久短链）",
    galleryContributeHint: "导出数据 JSON 并添加到仓库 docs/gallery/index.json 后，即可对全网提供极短的永久画廊访问链接。",
    downloadGalleryJsonBtn: "下载画廊数据 JSON",
    copyGalleryEntryBtn: "复制 index.json 条目",
    recentCacheLabel: "本地缓存与排队任务：",
    clearCacheBtn: "清空缓存",
    stageFetching: "任务已入队，正在拉取 GitHub Stars 数据...",
    stageEmpty: "尚未生成预览 — 请输入上方 GitHub Stars 链接、选择画廊作品或点击示例预设",
  },
  en: {
    brandTitle: "GitHub Stars Share Card Studio",
    brandSub: "Paste any GitHub Stars or Star List URL to generate Retina overview & list cards with QR codes",
    urlPlaceholder: "Paste any GitHub Stars URL, e.g. https://github.com/stars/SpellingDragon/lists/go-chinese-nlp or https://github.com/octocat?tab=stars",
    generateBtn: "Generate",
    presetsLabel: "Quick presets:",
    presetDemo: "Built-in Demo (@SpellingDragon)",
    presetSingleList: "Single List (go-chinese-nlp)",
    importJsonBtn: "Import JSON / State",
    modeLabel: "View Mode",
    modeOverview: "Overview Atlas",
    modeList: "List Card",
    listSelectLabel: "Select Star List",
    cardThemeLabel: "Card Theme",
    themeLight: "Light",
    themeDark: "Dark",
    repoSortLabel: "Repo Order",
    sortRecent30d: "30d Star Growth",
    sortRecent7d: "7d Star Growth",
    sortStars: "Total Stars",
    sortAdded: "Added Order",
    listSortLabel: "List Order",
    listSortStars: "Total Stars",
    listSortRecent30d: "30d Growth",
    listSortRecent7d: "7d Growth",
    listSortRepos: "Repo Count",
    listSortName: "Name",
    listSortGithub: "GitHub Order",
    maxReposLabel: "Repos / List",
    maxReposAll: "All",
    qrOverrideLabel: "QR URL Override (Optional)",
    qrOverridePlaceholder: "Defaults to current list or Stars URL",
    shareSnapshotBtn: "Share Public Link",
    exportPngBtn: "Download PNG (2x)",
    exportZipBtn: "Export All ZIP",
    exportHtmlBtn: "Export HTML",
    exportJsonBtn: "Export JSON",
    pauseTrendsBtn: "Pause Queues",
    loadTrendsBtn: "Resume Queues",
    keepFallbackBtn: "Keep Fallback Result",
    refreshUrlBtn: "Refresh",
    exportStateBtn: "Export State File",
    saveCacheBtn: "Save to Local Cache",
    q1Title: "Queue 1 · List Fetch",
    q2Title: "Queue 2 · Repo Trends",
    galleryTitle: "Showcase Gallery",
    gallerySub: "Open published & cache-snapshot cards without any token (short-link ready)",
    shareModalTitle: "Share Public Card Snapshot",
    shareModalSub: "The link embeds current card data (including local-cache-only, queued, or imported versions) so anyone can view the exact card without a token.",
    shareScopeFull: "Full Data Snapshot",
    shareScopeCurrent: "Compact View Snapshot",
    copyLinkBtn: "Copy Share Link",
    openLinkBtn: "Open in New Tab",
    galleryContributeTitle: "Add to Static Showcase Gallery (for ?gallery=... short link)",
    galleryContributeHint: "Download the JSON file and append the entry below to docs/gallery/index.json for a short permanent URL.",
    downloadGalleryJsonBtn: "Download Gallery JSON",
    copyGalleryEntryBtn: "Copy index.json Entry",
    recentCacheLabel: "Cached Tasks & URLs:",
    clearCacheBtn: "Clear Cache",
    stageFetching: "Task queued, fetching GitHub Stars data...",
    stageEmpty: "No preview loaded — paste a GitHub Stars URL, pick a gallery card, or try a Demo preset",
  },
};

const state = {
  data: null,
  viewSource: "demo",
  sourceLabel: "Built-in Demo",
  partialNotice: "",
  currentTargetKey: "preset:demo",
  currentParsed: null,
  fromLocalCache: false,
  activeGalleryId: "",
  snapshotMeta: null,
  galleryItems: [],
  shareScope: "full",
  mode: "overview",
  selectedListSlug: "",
  cardTheme: "light",
  repoSort: "recent30d",
  listSort: "stars",
  maxRepos: 4,
  qrOverride: "",
  uiTheme: localStorage.getItem(STORAGE_KEYS.uiTheme) || "light",
  lang: localStorage.getItem(STORAGE_KEYS.lang) || "zh",
  exportBusy: false,
  requestSeq: 0,
  taskRunner: {
    controller: null,
    countdownTimer: null,
    task: null,
  },
};

const $ = (id) => document.getElementById(id);

const els = {
  urlInput: $("url-input"),
  generateBtn: $("generate-btn"),
  importJsonInput: $("import-json-input"),
  importJsonBtn: $("import-json-btn"),
  recentCacheRow: $("recent-cache-row"),
  recentCacheChips: $("recent-cache-chips"),
  clearCacheBtn: $("clear-cache-btn"),
  statusBanner: $("status-banner"),
  statusText: $("status-text"),
  statusActions: $("status-actions"),
  pauseTrendsBtn: $("pause-trends-btn"),
  loadTrendsBtn: $("load-trends-btn"),
  keepFallbackBtn: $("keep-fallback-btn"),
  refreshUrlBtn: $("refresh-url-btn"),
  exportStateBtn: $("export-state-btn"),
  saveCacheBtn: $("save-cache-btn"),
  queueDetailPanel: $("queue-detail-panel"),
  q1Title: $("q1-title"),
  q1Badge: $("q1-badge"),
  q1Bar: $("q1-bar"),
  q1Meta: $("q1-meta"),
  q2Title: $("q2-title"),
  q2Badge: $("q2-badge"),
  q2Bar: $("q2-bar"),
  q2Meta: $("q2-meta"),
  queueEtaFoot: $("queue-eta-foot"),
  galleryDetails: $("gallery-details"),
  galleryCountPill: $("gallery-count-pill"),
  galleryGrid: $("gallery-grid"),
  modeSeg: $("mode-seg"),
  listSelectWrap: $("list-select-wrap"),
  listSelect: $("list-select"),
  themeSeg: $("theme-seg"),
  repoSortSelect: $("repo-sort-select"),
  listSortWrap: $("list-sort-wrap"),
  listSortSelect: $("list-sort-select"),
  maxReposWrap: $("max-repos-wrap"),
  maxReposSelect: $("max-repos-select"),
  qrOverrideInput: $("qr-override-input"),
  listPillsRow: $("list-pills-row"),
  shareSnapshotBtn: $("share-snapshot-btn"),
  exportPngBtn: $("export-png-btn"),
  exportZipBtn: $("export-zip-btn"),
  exportHtmlBtn: $("export-html-btn"),
  exportJsonBtn: $("export-json-btn"),
  stageMetaLeft: $("stage-meta-left"),
  stageMetaRight: $("stage-meta-right"),
  previewViewport: $("preview-viewport"),
  previewScaler: $("preview-scaler"),
  previewStyle: $("preview-card-style"),
  previewRoot: $("preview-card-root"),
  shareModal: $("share-modal"),
  shareModalClose: $("share-modal-close"),
  shareScopeSeg: $("share-scope-seg"),
  shareSizeBadge: $("share-size-badge"),
  shareLinkInput: $("share-link-input"),
  copyShareLinkBtn: $("copy-share-link-btn"),
  openShareLinkBtn: $("open-share-link-btn"),
  shareLinkHint: $("share-link-hint"),
  downloadGalleryJsonBtn: $("download-gallery-json-btn"),
  copyGalleryEntryBtn: $("copy-gallery-entry-btn"),
  galleryEntryPreview: $("gallery-entry-preview"),
  exportOffscreen: $("export-offscreen"),
  uiThemeBtn: $("ui-theme-btn"),
  langToggleBtn: $("lang-toggle-btn"),
};

function applyUiTheme() {
  document.documentElement.setAttribute("data-ui-theme", state.uiTheme);
  els.uiThemeBtn.textContent = state.uiTheme === "dark" ? "UI: Dark" : "UI: Light";
  localStorage.setItem(STORAGE_KEYS.uiTheme, state.uiTheme);
}

function formatDuration(ms, lang) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (lang === "en") {
    if (totalSec < 60) return `${secs}s`;
    if (hours === 0) return mins < 2 && secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  if (totalSec < 60) return `${secs} 秒`;
  if (hours === 0) return mins < 2 && secs > 0 ? `${mins} 分 ${secs} 秒` : `${mins} 分钟`;
  return mins > 0 ? `${hours} 小时 ${mins} 分钟` : `${hours} 小时`;
}

function formatClockTime(epochMs, lang) {
  const target = new Date(epochMs);
  const now = new Date();
  const hh = String(target.getHours()).padStart(2, "0");
  const mm = String(target.getMinutes()).padStart(2, "0");
  const sameDay =
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate();
  if (sameDay) return `${hh}:${mm}`;
  const m = String(target.getMonth() + 1).padStart(2, "0");
  const d = String(target.getDate()).padStart(2, "0");
  return lang === "en" ? `${m}-${d} ${hh}:${mm}` : `${m}-${d} ${hh}:${mm}`;
}

function formatSecCountdown(targetMs) {
  const secLeft = Math.max(0, Math.ceil((Number(targetMs || 0) - Date.now()) / 1000));
  const hours = Math.floor(secLeft / 3600);
  const mins = Math.floor((secLeft % 3600) / 60);
  const secs = secLeft % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

function setBanner(kind, text, opts = {}) {
  const {
    showPauseTrends = false,
    showLoadTrends = false,
    showKeepFallback = false,
    showRefreshUrl = false,
    showExportState = false,
    showSaveCache = false,
    loadLabel = "",
  } = opts || {};

  els.statusBanner.classList.remove("studio-hidden", "is-ok", "is-warn", "is-error");
  if (kind) els.statusBanner.classList.add(kind);
  els.statusText.textContent = text;
  if (loadLabel) els.loadTrendsBtn.textContent = loadLabel;
  else els.loadTrendsBtn.textContent = (I18N[state.lang] || I18N.zh).loadTrendsBtn;

  els.pauseTrendsBtn.classList.toggle("studio-hidden", !showPauseTrends);
  els.loadTrendsBtn.classList.toggle("studio-hidden", !showLoadTrends);
  els.keepFallbackBtn.classList.toggle("studio-hidden", !showKeepFallback);
  els.refreshUrlBtn.classList.toggle("studio-hidden", !showRefreshUrl);
  els.exportStateBtn.classList.toggle("studio-hidden", !showExportState);
  els.saveCacheBtn.classList.toggle("studio-hidden", !showSaveCache);

  const anyAction =
    showPauseTrends || showLoadTrends || showKeepFallback || showRefreshUrl || showExportState || showSaveCache;
  els.statusActions.classList.toggle("studio-hidden", !anyAction);
}

function clearCountdownTimer() {
  if (state.taskRunner.countdownTimer) {
    clearInterval(state.taskRunner.countdownTimer);
    state.taskRunner.countdownTimer = null;
  }
}

function syncCountdownTimer(task) {
  const sq = task?.sourceQueue;
  const rq = task?.repoQueue;
  const needsTick =
    Boolean(task) &&
    !task.paused &&
    task.status !== "completed" &&
    task.status !== "not_found" &&
    (sq?.status === "waiting_retry" ||
      sq?.status === "waiting_reset" ||
      rq?.status === "waiting_reset" ||
      rq?.status === "waiting_retry" ||
      Number(sq?.nextRetryAt || 0) > Date.now() ||
      Number(rq?.nextRetryAt || 0) > Date.now());

  if (needsTick && !state.taskRunner.countdownTimer) {
    state.taskRunner.countdownTimer = setInterval(() => {
      if (state.viewSource !== "task" || !state.taskRunner.task) {
        clearCountdownTimer();
        return;
      }
      recomputeTaskEta(state.taskRunner.task);
      renderTaskStatusUI();
    }, 1000);
  } else if (!needsTick) {
    clearCountdownTimer();
  }
}

function stopActiveTaskRunner({ clearTask = true } = {}) {
  if (state.taskRunner.controller) {
    state.taskRunner.controller.abort();
    state.taskRunner.controller = null;
  }
  clearCountdownTimer();
  if (clearTask) {
    state.taskRunner.task = null;
  }
}

function renderDemoBanner() {
  if (!state.data?.user?.login) return;
  els.queueDetailPanel.classList.add("studio-hidden");
  const nonEmpty = getSortedNonEmptyLists();
  setBanner(
    "is-ok",
    state.lang === "en"
      ? `Loaded built-in demo @${state.data.user.login} (${nonEmpty.length} public lists); paste any Stars URL above or browse the Showcase Gallery.`
      : `已加载内置示例 @${state.data.user.login}（${nonEmpty.length} 个公开清单）；输入任意 Stars 链接即可排队生成，或直接浏览下方精选画廊。`
  );
}

function renderSnapshotBanner() {
  if (!state.data?.user?.login) return;
  els.queueDetailPanel.classList.add("studio-hidden");
  const isEn = state.lang === "en";
  const login = state.data.user.login;
  const meta = state.snapshotMeta || {};
  const timeText = meta.capturedAt ? formatClockTime(meta.capturedAt, state.lang) : "";
  const trimmedNote = meta.trimmed
    ? isEn
      ? " (compact view snapshot)"
      : "（轻量视图快照）"
    : "";
  const msg = isEn
    ? `Viewing public snapshot for @${login}${trimmedNote}${timeText ? ` · Captured ${timeText}` : ""} · Works for anyone without a GitHub token.`
    : `正在查看公开分享快照 @${login}${trimmedNote}${timeText ? ` · 生成于 ${timeText}` : ""} · 含本地缓存快照数据，全网免 Token 均可直接查看。`;
  setBanner("is-ok", msg, { showSaveCache: true });
}

function renderGalleryBanner() {
  if (!state.data?.user?.login) return;
  els.queueDetailPanel.classList.add("studio-hidden");
  const isEn = state.lang === "en";
  const item = state.galleryItems.find((x) => x.id === state.activeGalleryId);
  const title = item ? (isEn ? item.titleEn || item.title : item.title) : `@${state.data.user.login}`;
  const msg = isEn
    ? `Showcase Gallery · ${title} · Static cached snapshot ready to share or export.`
    : `精选画廊 · ${title} · 静态快照秒开加载（支持切换主题/排序、下载 2x PNG 或保存至本地缓存）。`;
  setBanner("is-ok", msg, { showSaveCache: true });
}

function renderTaskStatusUI() {
  if (state.viewSource === "snapshot") {
    clearCountdownTimer();
    renderSnapshotBanner();
    return;
  }
  if (state.viewSource === "gallery") {
    clearCountdownTimer();
    renderGalleryBanner();
    return;
  }
  if (state.viewSource === "demo" || state.viewSource === "demo-list") {
    clearCountdownTimer();
    renderDemoBanner();
    return;
  }

  const task = state.taskRunner.task;
  if (!task) {
    els.queueDetailPanel.classList.add("studio-hidden");
    return;
  }

  const isEn = state.lang === "en";
  const nowMs = Date.now();
  const sq = task.sourceQueue;
  const rq = task.repoQueue;
  const eta = task.eta || recomputeTaskEta(task, nowMs);
  const login = task.data?.user?.login || task.parsed?.username || "";
  const totalUnique = task.data ? countUniqueRepos(task.data) : 0;
  const readyCount = task.data ? countReadyTrendRepos(task.data) : 0;
  const unavailableCount = task.data ? getCachedUnavailableRepoSet(task.data, nowMs).size : 0;
  const pendingReposCount = rq.pendingRepos.length;

  const canRefresh = task.targetKey && !task.targetKey.startsWith("import:");
  const hasExportableData = Boolean(task.data?.user?.login);
  const sqActive = Array.isArray(sq.activeItems) ? sq.activeItems : [];
  const sqPendingVisible = (sq.items || []).filter((it) => !it.isHedge || it._counted);
  const sqRemainingCount = sqActive.length + sqPendingVisible.length;
  const hasFallbackAndStillProbing =
    (task.data?.lists || []).some((l) => l.isFallbackStarred && (l.repos || []).length > 0) &&
    [...(sq.items || []), ...sqActive].some((it) => it.kind === "user_tab" || it.kind === "list_page");

  const etaRemMs = Math.max(0, Number(eta?.estimatedCompletionAt || nowMs) - nowMs);
  const etaDurStr = formatDuration(etaRemMs, state.lang);
  const etaClockStr = formatClockTime(eta?.estimatedCompletionAt || nowMs, state.lang);
  const etaSuffix =
    task.status === "completed" || task.status === "not_found" || etaRemMs <= 0
      ? ""
      : isEn
        ? ` · ETA ~${etaDurStr} (~${etaClockStr}${eta?.confidence === "initial" ? ", calibrating" : ""})`
        : ` · 预计 ${etaDurStr}后完成（约 ${etaClockStr}${eta?.confidence === "initial" ? "，抓取目录后将校准" : ""}）`;

  const restoredPrefix = state.fromLocalCache
    ? isEn
      ? `Resumed @${login} from cached state · `
      : `已识别并恢复 @${login} 缓存状态 · `
    : `@${login} · `;

  if (task.status === "not_found") {
    setBanner("is-error", sq.lastError || `GitHub target not found: @${login}`, {
      showRefreshUrl: canRefresh,
      showExportState: hasExportableData,
    });
  } else if (task.status === "completed") {
    const noticePrefix = task.partialNotice ? `${task.partialNotice} · ` : "";
    setBanner(
      task.partialNotice ? "is-warn" : "is-ok",
      isEn
        ? `${restoredPrefix}${noticePrefix}Completed all queues (${readyCount}/${totalUnique} repo trends ready${unavailableCount ? `, ${unavailableCount} unavailable` : ""}).`
        : `${restoredPrefix}${noticePrefix}双队列全部消费完成（${readyCount}/${totalUnique} 个仓库趋势就绪${unavailableCount ? `，无历史记录 ${unavailableCount}` : ""}）。`,
      {
        showRefreshUrl: canRefresh,
        showExportState: true,
      }
    );
  } else if (task.paused) {
    setBanner(
      "is-warn",
      isEn
        ? `${restoredPrefix}Queues paused (List ${sq.completedCount}/${sq.totalPlanned} · Trends ${readyCount}/${totalUnique}${etaSuffix}).`
        : `${restoredPrefix}双队列已暂停（队列一 ${sq.completedCount}/${sq.totalPlanned} · 队列二 ${readyCount}/${totalUnique}${etaSuffix}）。`,
      {
        showLoadTrends: sq.items.length > 0 || (sq.activeItems?.length || 0) > 0 || pendingReposCount > 0,
        showKeepFallback: hasFallbackAndStillProbing,
        showRefreshUrl: canRefresh,
        showExportState: true,
      }
    );
  } else if (task.status === "waiting") {
    const waitTarget = Math.min(
      ...[sq.nextRetryAt, rq.nextRetryAt].filter((t) => Number(t) > nowMs),
      Number(eta?.estimatedCompletionAt || nowMs + 60_000)
    );
    const cd = formatSecCountdown(waitTarget);
    const isRateWait = sq.status === "waiting_reset" || rq.status === "waiting_reset";
    const msg = isEn
      ? `${restoredPrefix}${isRateWait ? "GitHub REST rate limit reached" : "Upstream proxy retry scheduled"}, auto-resuming in ${cd}${etaSuffix}.`
      : `${restoredPrefix}${isRateWait ? "匿名 API 额度等待重置" : "公共代理波动排队退避中"}（${cd} 后自动续消费）${etaSuffix}。`;
    setBanner("is-warn", msg, {
      showPauseTrends: true,
      showKeepFallback: hasFallbackAndStillProbing,
      showRefreshUrl: canRefresh,
      showExportState: true,
    });
  } else {
    const msg = isEn
      ? `${restoredPrefix}Consuming queues (Lists ${sq.completedCount}/${sq.totalPlanned} · Trends ${readyCount}/${totalUnique}${etaSuffix}).`
      : `${restoredPrefix}排队消费中（队列一 ${sq.completedCount}/${sq.totalPlanned} · 队列二 ${readyCount}/${totalUnique}${etaSuffix}）。`;
    setBanner("", msg, {
      showPauseTrends: true,
      showKeepFallback: hasFallbackAndStillProbing,
      showRefreshUrl: canRefresh,
      showExportState: true,
    });
  }

  // Render dual-queue breakdown panel
  els.queueDetailPanel.classList.remove("studio-hidden");
  const q1Pct =
    sq.status === "done"
      ? 100
      : sq.totalPlanned > 0
        ? Math.min(99, Math.round((sq.completedCount * 100) / sq.totalPlanned))
        : 0;
  els.q1Bar.style.width = `${q1Pct}%`;
  els.q1Bar.className = `studio-progress-fill ${sq.status === "done" ? "is-ok" : sq.status === "waiting_retry" || sq.status === "waiting_reset" ? "is-warn" : ""}`;
  els.q1Badge.className = `studio-queue-badge ${sq.status === "done" ? "is-ok" : sq.status === "running" ? "is-running" : sq.status === "waiting_retry" || sq.status === "waiting_reset" ? "is-warn" : ""}`;

  const q1StatusText = {
    queued: isEn ? "Queued" : "排队中",
    running: isEn ? "Fetching" : "抓取中",
    waiting_retry: isEn ? `Retry ${formatSecCountdown(sq.nextRetryAt)}` : `等待重试 ${formatSecCountdown(sq.nextRetryAt)}`,
    waiting_reset: isEn ? `Reset ${formatSecCountdown(sq.nextRetryAt)}` : `等待重置 ${formatSecCountdown(sq.nextRetryAt)}`,
    paused: isEn ? "Paused" : "已暂停",
    done: isEn ? "Done" : "已完成",
    not_found: isEn ? "Not Found" : "未找到",
  }[sq.status] || sq.status;
  els.q1Badge.textContent = `${q1StatusText} · ${sq.completedCount}/${sq.totalPlanned}`;

  const nextQ1Item = sqPendingVisible[0];
  if (sq.status === "done") {
    const listNum = (task.data?.lists || []).filter((l) => (l.repos || []).length > 0).length;
    els.q1Meta.textContent = isEn
      ? `Fetched ${listNum} list(s), forwarded ${totalUnique} unique repo(s) into Queue 2.`
      : `已抓取 ${listNum} 个清单，并已将全部 ${totalUnique} 个去重仓库送入队列二。`;
  } else if (sq.status === "not_found") {
    els.q1Meta.textContent = sq.lastError || (isEn ? "Target not found." : "未找到目标账号或清单。");
  } else if (sq.lastError && (sq.status === "waiting_retry" || sq.status === "waiting_reset")) {
    els.q1Meta.textContent = isEn
      ? `Last notice: ${sq.lastError} (${sqRemainingCount} request(s) queued; retrying automatically)`
      : `最近状态：${sq.lastError}（剩余 ${sqRemainingCount} 个请求，将自动继续消费）`;
  } else if (sqActive.length > 0) {
    const activeDesc = sqActive[0] ? sqActive[0].listSlug || sqActive[0].username : "";
    els.q1Meta.textContent = isEn
      ? `Fetching ${activeDesc} · ${sqRemainingCount} request(s) remaining · Feeding repos into Queue 2`
      : `正在抓取 ${activeDesc} · 剩余 ${sqRemainingCount} 个请求 · 消费后自动送入队列二`;
  } else {
    const itemDesc = nextQ1Item ? nextQ1Item.listSlug || nextQ1Item.username : "";
    els.q1Meta.textContent = isEn
      ? `Pending ${sqRemainingCount} request(s)${itemDesc ? ` · Next: ${itemDesc}` : ""} · Feeding repos into Queue 2`
      : `队列剩余 ${sqRemainingCount} 个请求${itemDesc ? ` · 下一项: ${itemDesc}` : ""} · 消费后自动送入队列二`;
  }

  const processedQ2 = readyCount + unavailableCount;
  const q2Denom = Math.max(totalUnique, processedQ2 + pendingReposCount);
  const q2Completed = task.status === "completed" || (rq.status === "done" && sq.status === "done");
  const q2Pct = q2Completed
    ? 100
    : q2Denom > 0
      ? Math.min(99, Math.round((processedQ2 * 100) / q2Denom))
      : 0;
  els.q2Bar.style.width = `${q2Pct}%`;
  els.q2Bar.className = `studio-progress-fill ${q2Completed ? "is-ok" : rq.status === "waiting_reset" || rq.status === "waiting_retry" ? "is-warn" : ""}`;
  els.q2Badge.className = `studio-queue-badge ${q2Completed ? "is-ok" : rq.status === "running" ? "is-running" : rq.status === "waiting_reset" || rq.status === "waiting_retry" ? "is-warn" : ""}`;

  const q2StatusText = {
    idle: isEn ? "Waiting Q1" : "待送入",
    waiting_source: isEn ? "Waiting Q1" : "等待新列表",
    queued: isEn ? "Queued" : "排队中",
    running: isEn ? "Fetching" : "拉取中",
    waiting_reset: isEn ? `Reset ${formatSecCountdown(rq.nextRetryAt)}` : `等待额度 ${formatSecCountdown(rq.nextRetryAt)}`,
    waiting_retry: isEn ? `Retry ${formatSecCountdown(rq.nextRetryAt)}` : `重试等待 ${formatSecCountdown(rq.nextRetryAt)}`,
    paused: isEn ? "Paused" : "已暂停",
    done: isEn ? "Done" : "已完成",
  }[rq.status] || rq.status;
  els.q2Badge.textContent = `${q2StatusText} · ${readyCount}/${q2Denom}`;

  const quotaStr =
    eta?.quotaRemaining !== null && eta?.quotaRemaining !== undefined
      ? `${eta.quotaRemaining}/${eta.quotaLimit || 60}`
      : `?/${eta?.quotaLimit || 60}`;
  if (rq.status === "done" && sq.status === "done") {
    els.q2Meta.textContent = isEn
      ? `All ${totalUnique} repos processed (ready ${readyCount}${unavailableCount ? `, unavailable ${unavailableCount}` : ""}).`
      : `全部 ${totalUnique} 个仓库处理完成（已就绪 ${readyCount}${unavailableCount ? `，无历史记录 ${unavailableCount}` : ""}）。`;
  } else if (rq.status === "waiting_reset") {
    els.q2Meta.textContent = isEn
      ? `Quota ${quotaStr} · Resuming automatically in ${formatSecCountdown(rq.nextRetryAt)} (${pendingReposCount} queued).`
      : `匿名额度 ${quotaStr} · ${formatSecCountdown(rq.nextRetryAt)} 后自动续抓（剩余 ${pendingReposCount} 个仓库）。`;
  } else {
    els.q2Meta.textContent = isEn
      ? `Ready ${readyCount} · Pending ${pendingReposCount} · Quota ${quotaStr}${rq.currentRepo ? ` · Current: ${rq.currentRepo}` : ""}`
      : `已就绪 ${readyCount} · 待拉取 ${pendingReposCount} · 额度 ${quotaStr}${rq.currentRepo ? ` · 当前: ${rq.currentRepo}` : ""}`;
  }

  const footLeft = isEn
    ? `State File: ${task.targetKey} (auto-saved locally; reopening same URL restores progress)`
    : `状态文件: ${task.targetKey}（已自动本地缓存，关闭后下次同 URL 可识别恢复）`;
  const footRight =
    task.status === "completed" || task.status === "not_found"
      ? `${isEn ? "Updated" : "更新于"} ${formatClockTime(task.updatedAt, state.lang)}`
      : `${isEn ? "Est. Completion" : "预计完成"}: ${etaClockStr} (${etaDurStr})`;
  els.queueEtaFoot.innerHTML = `<span>${esc(footLeft)}</span><span>${esc(footRight)}</span>`;

  syncCountdownTimer(task);
}

function renderGalleryPanel() {
  if (!els.galleryGrid) return;
  const isEn = state.lang === "en";
  if (!state.galleryItems.length) {
    els.galleryCountPill.textContent = "0";
    els.galleryGrid.innerHTML = `<div class="studio-queue-meta">${esc(
      isEn ? "No static gallery items loaded." : "暂无精选画廊条目。"
    )}</div>`;
    return;
  }

  els.galleryCountPill.textContent = isEn ? `${state.galleryItems.length} cards` : `${state.galleryItems.length} 个作品`;
  els.galleryGrid.innerHTML = state.galleryItems
    .map((item) => {
      const active = state.viewSource === "gallery" && state.activeGalleryId === item.id ? " is-active" : "";
      const title = isEn ? item.titleEn || item.title : item.title;
      const subtitle = isEn ? item.subtitleEn || item.subtitle : item.subtitle;
      const modeTag =
        item.mode === "overview"
          ? isEn
            ? "Atlas"
            : "总览图谱"
          : isEn
            ? "Topic Card"
            : "专题卡片";
      const themeTag = item.cardTheme === "dark" ? "Dark" : "Light";
      const cacheTag = item.cacheSnapshot ? (isEn ? "Cached Snapshot" : "缓存快照") : isEn ? "Snapshot" : "静态快照";
      const fallbackLetter = esc((item.author || "G").slice(0, 1).toUpperCase());
      const avatarHtml = item.avatarUrl
        ? `<span class="studio-gallery-avatar-wrap">${fallbackLetter}<img class="studio-gallery-avatar" src="${esc(item.avatarUrl)}" alt="${esc(item.author)}" loading="lazy"/></span>`
        : `<span class="studio-gallery-avatar-wrap">${fallbackLetter}</span>`;
      return (
        `<div class="studio-gallery-card${active}" role="button" tabindex="0" data-gallery-id="${esc(item.id)}">` +
        `  <div class="studio-gallery-card-head">` +
        `    ${avatarHtml}` +
        `    <div style="min-width:0;flex:1;">` +
        `      <div class="studio-gallery-card-title">${esc(title)}</div>` +
        `    </div>` +
        `  </div>` +
        `  <div class="studio-gallery-card-sub">${esc(subtitle)}</div>` +
        `  <div class="studio-gallery-card-foot">` +
        `    <div class="studio-gallery-tags">` +
        `      <span class="studio-gallery-tag">${esc(modeTag)}</span>` +
        `      <span class="studio-gallery-tag">${esc(themeTag)}</span>` +
        `      <span class="studio-gallery-tag">${esc(cacheTag)}</span>` +
        `    </div>` +
        `    <button type="button" class="studio-gallery-copy" data-copy-gallery="${esc(item.id)}">${isEn ? "Short Link" : "短链"}</button>` +
        `  </div>` +
        `</div>`
      );
    })
    .join("");
  for (const img of els.galleryGrid.querySelectorAll("img.studio-gallery-avatar")) {
    img.addEventListener("error", () => img.remove(), { once: true });
  }
}

function syncPresetActiveChips() {
  for (const chip of document.querySelectorAll("[data-preset]")) {
    const preset = chip.getAttribute("data-preset");
    let active = false;
    if (preset === "demo") {
      active = state.viewSource === "demo";
    } else if (preset === "demo-list") {
      active = state.viewSource === "demo-list";
    } else if (state.viewSource === "task" && state.currentTargetKey) {
      try {
        active = buildTargetKey(parseStarsInput(preset)) === state.currentTargetKey;
      } catch {
        active = false;
      }
    }
    chip.classList.toggle("is-active", active);
  }
}

function renderRecentCacheBar() {
  if (!els.recentCacheRow || !els.recentCacheChips) return;
  syncPresetActiveChips();
  const tasks = listTaskStates();
  if (!tasks.length) {
    els.recentCacheRow.classList.add("studio-hidden");
    els.recentCacheChips.innerHTML = "";
    return;
  }

  const isEn = state.lang === "en";
  els.recentCacheRow.classList.remove("studio-hidden");
  els.recentCacheChips.innerHTML = tasks
    .slice(0, 8)
    .map((task) => {
      const login = task.data?.user?.login || task.parsed?.username || "unknown";
      const total = task.data ? countUniqueRepos(task.data) : 0;
      const ready = task.data ? countReadyTrendRepos(task.data) : 0;
      const active = state.viewSource === "task" && state.currentTargetKey === task.targetKey ? " is-active" : "";
      const slug = task.targetKey.startsWith("list:")
        ? `/${task.selectedListSlug || task.parsed?.listSlug || task.data?.lists?.[0]?.slug || ""}`
        : "";
      let badge = "";
      if (task.status === "completed") {
        badge = ` (${ready}/${total} ✓)`;
      } else if (task.status === "not_found") {
        badge = ` (404)`;
      } else if (task.paused) {
        badge = isEn
          ? ` (paused ${task.sourceQueue.completedCount}/${task.sourceQueue.totalPlanned})`
          : ` (已暂停 ${ready}/${total || "?"})`;
      } else {
        badge = isEn
          ? ` (queued ${task.sourceQueue.completedCount}/${task.sourceQueue.totalPlanned} · ${ready}/${total})`
          : ` (队列 ${task.sourceQueue.completedCount}/${task.sourceQueue.totalPlanned} · ${ready}/${total})`;
      }
      const label = `@${login}${slug}${badge}`;
      return `<button type="button" class="studio-chip${active}" data-cached-key="${esc(task.targetKey)}" title="${esc(task.canonicalUrl)}">${esc(label)}</button>`;
    })
    .join("");
}

function applyLanguage() {
  const t = I18N[state.lang] || I18N.zh;
  for (const node of document.querySelectorAll("[data-i18n]")) {
    const key = node.getAttribute("data-i18n");
    if (t[key]) node.textContent = t[key];
  }
  for (const node of document.querySelectorAll("[data-i18n-placeholder]")) {
    const key = node.getAttribute("data-i18n-placeholder");
    if (t[key]) node.setAttribute("placeholder", t[key]);
  }
  els.langToggleBtn.textContent = state.lang === "zh" ? "EN" : "中文";
  els.generateBtn.textContent = t.generateBtn;
  localStorage.setItem(STORAGE_KEYS.lang, state.lang);

  if (state.data) {
    renderCurrentCard();
  } else {
    els.stageMetaLeft.textContent = state.viewSource === "task" ? t.stageFetching : t.stageEmpty;
  }
  renderRecentCacheBar();
  renderGalleryPanel();
  renderTaskStatusUI();
  if (!els.shareModal.classList.contains("studio-hidden")) {
    void updateShareModalContent();
  }
}

function saveSessionState() {
  if (typeof localStorage === "undefined") return;
  const payload = {
    viewSource: state.viewSource,
    activeTargetKey: state.currentTargetKey,
    activeGalleryId: state.activeGalleryId,
    inputUrl: els.urlInput.value,
    mode: state.mode,
    selectedListSlug: state.selectedListSlug,
    cardTheme: state.cardTheme,
    repoSort: state.repoSort,
    listSort: state.listSort,
    maxRepos: state.maxRepos,
    qrOverride: state.qrOverride,
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(payload));
  } catch {
    // Ignore storage quota restrictions.
  }
}

function persistViewChangesToActiveTask() {
  if (state.viewSource === "task" && state.taskRunner.task) {
    state.taskRunner.task.mode = state.mode;
    state.taskRunner.task.selectedListSlug = state.selectedListSlug;
    writeTaskState(state.taskRunner.task);
  }
  saveSessionState();
}

function getSortedNonEmptyLists() {
  if (!state.data?.lists) return [];
  const nonEmpty = state.data.lists.filter((l) => (l.repos || []).length > 0);
  return sortLists(nonEmpty, state.listSort);
}

function currentCardInfo() {
  const lists = getSortedNonEmptyLists();
  if (!state.data || !lists.length) return null;

  if (state.mode === "overview") {
    const renderData = { user: state.data.user, lists };
    const frag = buildOverviewFragment(renderData, {
      theme: state.cardTheme,
      maxRepos: state.maxRepos,
      sortBy: state.repoSort,
      listSort: state.listSort,
      qrUrlOverride: state.qrOverride,
      lang: state.lang,
    });
    return {
      frag,
      filenameBase: `stars-overview-${state.cardTheme}`,
      title: `${state.data.user.login} - GitHub Stars Atlas`,
      lists,
    };
  }

  let idx = lists.findIndex((l) => l.slug.toLowerCase() === state.selectedListSlug.toLowerCase());
  if (idx < 0) idx = 0;
  const lst = lists[idx];
  state.selectedListSlug = lst.slug;

  const frag = buildListFragment(state.data.user, lst, idx, lists.length, {
    theme: state.cardTheme,
    sortBy: state.repoSort,
    qrUrlOverride: state.qrOverride,
    lang: state.lang,
  });
  return {
    frag,
    filenameBase: `${String(idx + 1).padStart(2, "0")}-${lst.slug}-${state.cardTheme}`,
    title: `${lst.name} - @${state.data.user.login}`,
    lists,
    currentList: lst,
  };
}

function syncControlsVisibility(lists) {
  const isOverview = state.mode === "overview";
  for (const btn of els.modeSeg.querySelectorAll("button")) {
    btn.classList.toggle("is-active", btn.dataset.mode === state.mode);
  }
  for (const btn of els.themeSeg.querySelectorAll("button")) {
    btn.classList.toggle("is-active", btn.dataset.theme === state.cardTheme);
  }

  els.listSelectWrap.classList.toggle("studio-hidden", isOverview || lists.length <= 1);
  els.listSortWrap.classList.toggle("studio-hidden", !isOverview);
  els.maxReposWrap.classList.toggle("studio-hidden", !isOverview);
  els.exportZipBtn.classList.toggle("studio-hidden", lists.length <= 1);

  els.listSelect.innerHTML = lists
    .map(
      (l, i) =>
        `<option value="${esc(l.slug)}">${String(i + 1).padStart(2, "0")}. ${esc(l.name)} (${l.repoCount})</option>`
    )
    .join("");
  els.listSelect.value = state.selectedListSlug;

  if (lists.length > 1) {
    els.listPillsRow.classList.remove("studio-hidden");
    els.listPillsRow.innerHTML = lists
      .map((l, i) => {
        const active = !isOverview && l.slug === state.selectedListSlug ? " is-active" : "";
        return `<button type="button" class="studio-list-pill${active}" data-slug="${esc(l.slug)}">${String(i + 1).padStart(2, "0")} ${esc(l.name)}</button>`;
      })
      .join("");
  } else {
    els.listPillsRow.classList.add("studio-hidden");
    els.listPillsRow.innerHTML = "";
  }
}

function updatePreviewScale() {
  const naturalW = els.previewRoot.offsetWidth;
  const naturalH = els.previewRoot.offsetHeight;
  const availW = els.previewViewport.clientWidth;
  if (!naturalW || !naturalH || !availW) return;

  const scale = Math.min(1, availW / naturalW);
  els.previewScaler.style.width = `${naturalW}px`;
  els.previewScaler.style.height = `${naturalH}px`;
  els.previewScaler.style.transform = `scale(${scale})`;
  els.previewViewport.style.height = `${Math.ceil(naturalH * scale)}px`;

  els.stageMetaRight.textContent = `${naturalW * 2} × ${naturalH * 2} px (2x Retina PNG) · Preview ${Math.round(scale * 100)}%`;
}

function renderCurrentCard() {
  const info = currentCardInfo();
  if (!info) return;

  syncControlsVisibility(info.lists);
  els.previewStyle.textContent = info.frag.css;
  els.previewRoot.innerHTML = info.frag.html;

  const cachePrefix =
    state.viewSource === "snapshot"
      ? state.lang === "en"
        ? "Public Snapshot · "
        : "公开快照 · "
      : state.viewSource === "gallery"
        ? state.lang === "en"
          ? "Gallery · "
          : "精选画廊 · "
        : state.fromLocalCache
          ? state.lang === "en"
            ? "Cached State · "
            : "状态缓存 · "
          : "";
  els.stageMetaLeft.textContent = `${cachePrefix}${state.sourceLabel} · @${state.data.user.login} · ${info.lists.length} ${info.lists.length === 1 ? "card" : "lists"}`;
  requestAnimationFrame(updatePreviewScale);
}

async function ensureAvatarDataUriForExport() {
  if (!state.data?.user) return;
  if (state.data.user.avatarDataUri || !state.data.user.avatarUrl) return;
  const uri = await fetchAvatarAsDataUri(state.data.user.avatarUrl);
  if (uri && state.data?.user) {
    state.data.user.avatarDataUri = uri;
    if (state.viewSource === "task" && state.taskRunner.task) {
      writeTaskState(state.taskRunner.task);
    }
    renderCurrentCard();
  }
}

async function captureFragmentPngBlob(frag) {
  const host = els.exportOffscreen;
  host.innerHTML = `<style>${frag.css}</style><div class="share-card-root">${frag.html}</div>`;
  const target = host.querySelector(".share-card-root");

  for (const img of target.querySelectorAll("img")) {
    if (!img.complete) {
      await new Promise((resolve) => {
        img.addEventListener("load", resolve, { once: true });
        img.addEventListener("error", resolve, { once: true });
      });
    }
  }
  await document.fonts.ready;

  const rect = target.getBoundingClientRect();
  const maxSafePixels = 120_000_000;
  const areaAt2x = rect.width * rect.height * 4;
  const scale = areaAt2x > maxSafePixels ? 1 : 2;

  try {
    const blob = await domToBlob(target, {
      scale,
      type: "image/png",
      width: Math.ceil(rect.width),
      height: Math.ceil(rect.height),
    });
    if (!blob) throw new Error("Empty PNG blob");
    return blob;
  } finally {
    host.innerHTML = "";
  }
}

function triggerDownload(blobOrUrl, filename) {
  const url = typeof blobOrUrl === "string" ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (typeof blobOrUrl !== "string") {
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}

async function handleExportPng() {
  if (!state.data || state.exportBusy) return;
  state.exportBusy = true;
  const oldLabel = els.exportPngBtn.textContent;
  els.exportPngBtn.disabled = true;
  els.exportPngBtn.textContent = "Rendering PNG...";
  try {
    await ensureAvatarDataUriForExport();
    const info = currentCardInfo();
    if (!info) return;
    const blob = await captureFragmentPngBlob(info.frag);
    triggerDownload(blob, `${info.filenameBase}.png`);
  } catch (err) {
    setBanner("is-error", `PNG export failed: ${err.message}`);
  } finally {
    state.exportBusy = false;
    els.exportPngBtn.disabled = false;
    els.exportPngBtn.textContent = oldLabel;
  }
}

async function handleExportZip() {
  const lists = getSortedNonEmptyLists();
  if (!state.data || !lists.length || state.exportBusy) return;
  if (typeof window.JSZip !== "function") {
    setBanner("is-error", "JSZip library failed to load.");
    return;
  }

  state.exportBusy = true;
  els.exportZipBtn.disabled = true;
  const zip = new window.JSZip();
  const totalJobs = lists.length + 1;
  let done = 0;

  try {
    await ensureAvatarDataUriForExport();
    const refreshedLists = getSortedNonEmptyLists();
    els.exportZipBtn.textContent = `Rendering ${++done}/${totalJobs}...`;
    const overviewFrag = buildOverviewFragment(
      { user: state.data.user, lists: refreshedLists },
      {
        theme: state.cardTheme,
        maxRepos: state.maxRepos,
        sortBy: state.repoSort,
        listSort: state.listSort,
        qrUrlOverride: state.qrOverride,
        lang: state.lang,
      }
    );
    zip.file(`stars-overview-${state.cardTheme}.png`, await captureFragmentPngBlob(overviewFrag));

    for (let i = 0; i < refreshedLists.length; i++) {
      const lst = refreshedLists[i];
      els.exportZipBtn.textContent = `Rendering ${++done}/${totalJobs}...`;
      const frag = buildListFragment(state.data.user, lst, i, refreshedLists.length, {
        theme: state.cardTheme,
        sortBy: state.repoSort,
        qrUrlOverride: state.qrOverride,
        lang: state.lang,
      });
      zip.file(
        `lists/${String(i + 1).padStart(2, "0")}-${lst.slug}-${state.cardTheme}.png`,
        await captureFragmentPngBlob(frag)
      );
    }

    els.exportZipBtn.textContent = "Packaging ZIP...";
    const zipBlob = await zip.generateAsync({ type: "blob" });
    triggerDownload(zipBlob, `${state.data.user.login}-stars-cards-${state.cardTheme}.zip`);
  } catch (err) {
    setBanner("is-error", `ZIP export failed: ${err.message}`);
  } finally {
    state.exportBusy = false;
    els.exportZipBtn.disabled = false;
    applyLanguage();
  }
}

async function handleExportHtml() {
  if (!state.data || state.exportBusy) return;
  await ensureAvatarDataUriForExport();
  const info = currentCardInfo();
  if (!info) return;
  let standaloneFrag;
  if (state.mode === "overview") {
    standaloneFrag = buildOverviewFragment(
      { user: state.data.user, lists: info.lists },
      {
        theme: state.cardTheme,
        maxRepos: state.maxRepos,
        sortBy: state.repoSort,
        listSort: state.listSort,
        qrUrlOverride: state.qrOverride,
        rootSel: "body",
        lang: state.lang,
      }
    );
  } else {
    const idx = info.lists.findIndex((l) => l.slug === info.currentList.slug);
    standaloneFrag = buildListFragment(state.data.user, info.currentList, idx, info.lists.length, {
      theme: state.cardTheme,
      sortBy: state.repoSort,
      qrUrlOverride: state.qrOverride,
      rootSel: "body",
      lang: state.lang,
    });
  }
  const htmlDoc = wrapStandaloneHtml(standaloneFrag, info.title, state.lang);
  triggerDownload(new Blob([htmlDoc], { type: "text/html;charset=utf-8" }), `${info.filenameBase}.html`);
}

function handleExportJson() {
  if (!state.data) return;
  const clean = JSON.stringify(state.data, null, 2);
  triggerDownload(
    new Blob([clean], { type: "application/json;charset=utf-8" }),
    `${state.data.user.login}-stars-data.json`
  );
}

function handleExportStateFile() {
  const task = state.taskRunner.task;
  if (!task) return;
  const payload = exportTaskStateFile(task);
  const login = task.data?.user?.login || task.parsed?.username || "task";
  triggerDownload(
    new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" }),
    `${login}-task-state.json`
  );
}

function currentViewMeta() {
  const task = state.taskRunner.task;
  const sourceKind =
    state.viewSource === "snapshot"
      ? state.snapshotMeta?.sourceKind || "cache"
      : state.viewSource === "gallery"
        ? "gallery"
        : state.viewSource === "demo" || state.viewSource === "demo-list"
          ? "demo"
          : task?.status === "completed" && !state.fromLocalCache
            ? "live"
            : task && task.status !== "completed"
              ? "partial"
              : "cache";
  return {
    view: {
      mode: state.mode,
      selectedListSlug: state.selectedListSlug,
      cardTheme: state.cardTheme,
      repoSort: state.repoSort,
      listSort: state.listSort,
      maxRepos: state.maxRepos,
      qrOverride: state.qrOverride,
      lang: state.lang,
    },
    meta: {
      sourceKind,
      capturedAt: Date.now(),
      sourceLabel: state.sourceLabel,
    },
  };
}

async function copyTextToClipboard(text, btnEl, resetLabel) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const tmp = document.createElement("textarea");
    tmp.value = text;
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand("copy");
    tmp.remove();
  }
  if (btnEl) {
    const doneLabel = state.lang === "en" ? "Copied ✓" : "已复制 ✓";
    btnEl.textContent = doneLabel;
    setTimeout(() => {
      btnEl.textContent = resetLabel;
    }, 1800);
  }
}

async function updateShareModalContent() {
  if (!state.data?.user?.login) return;
  const isEn = state.lang === "en";
  for (const btn of els.shareScopeSeg.querySelectorAll("button")) {
    btn.classList.toggle("is-active", btn.dataset.scope === state.shareScope);
  }

  const { view, meta } = currentViewMeta();
  try {
    const encoded = await encodeShareSnapshot({
      data: state.data,
      view,
      meta,
      scope: state.shareScope,
    });
    const shareUrl = buildSnapshotShareUrl(window.location.href, encoded.token);
    els.shareLinkInput.value = shareUrl;
    els.openShareLinkBtn.href = shareUrl;
    const kb = (shareUrl.length / 1024).toFixed(1);
    els.shareSizeBadge.textContent = `${shareUrl.length} chars (${kb} KB) · ${encoded.listCount} ${isEn ? "lists" : "清单"} / ${encoded.repoCount} ${isEn ? "repos" : "仓库"}`;

    if (shareUrl.length > 8000) {
      els.shareLinkHint.className = "studio-share-hint is-warn";
      els.shareLinkHint.textContent = isEn
        ? "Note: Link exceeds 8 KB. All modern browsers open #s=... directly, though some messaging apps may truncate long URLs — switch to 'Compact View Snapshot' or publish to the Static Gallery if needed."
        : "提示：当前完整快照链接超过 8 KB。现代浏览器可直开，但部分社交软件粘贴长链接可能被截断；如发帖推荐使用「轻量视图快照」或投稿入「静态精选画廊」。";
    } else {
      els.shareLinkHint.className = "studio-share-hint";
      els.shareLinkHint.textContent = isEn
        ? `Ready to share! Snapshot embeds ${encoded.trimmed ? "current view" : "full"} data (${meta.sourceKind}); anyone can open it without login or API quota.`
        : `链接已就绪！自包含${encoded.trimmed ? "当前视图" : "完整"}数据快照（来源: ${meta.sourceKind}），任何人打开无需 Token 或配额即可复现当前宣传图。`;
    }
  } catch (err) {
    els.shareLinkInput.value = "";
    els.shareLinkHint.className = "studio-share-hint is-warn";
    els.shareLinkHint.textContent = err.message;
  }

  const bundle = buildGalleryExportBundle({ data: state.data, view, meta });
  els.galleryEntryPreview.textContent = JSON.stringify(bundle.entry, null, 2);
}

function openShareModal() {
  if (!state.data?.user?.login) return;
  const nonEmpty = getSortedNonEmptyLists();
  const totalRepos = nonEmpty.reduce((s, l) => s + (l.repos?.length || 0), 0);
  state.shareScope = state.mode === "lists" && nonEmpty.length > 1 && totalRepos > 15 ? "current" : "full";
  els.shareModal.classList.remove("studio-hidden");
  void updateShareModalContent();
}

function closeShareModal() {
  els.shareModal.classList.add("studio-hidden");
}

function applyTaskViewDefaultsIfNeeded(task) {
  const nonEmpty = (task.data?.lists || []).filter((l) => (l.repos || []).length > 0);
  if (!nonEmpty.length) return;
  const realLists = nonEmpty.filter((l) => !l.isFallbackStarred);

  if (task.parsed?.listSlug) {
    const matched = nonEmpty.find((l) => l.slug.toLowerCase() === task.parsed.listSlug.toLowerCase());
    state.mode = "lists";
    state.selectedListSlug = matched ? matched.slug : nonEmpty[0].slug;
  } else if (realLists.length > 0) {
    const wantLists = task.mode === "lists" && task.modeUserChosen;
    if (wantLists) {
      const matched = realLists.find(
        (l) => l.slug.toLowerCase() === String(task.selectedListSlug || "").toLowerCase()
      );
      state.mode = "lists";
      state.selectedListSlug = (matched || realLists[0]).slug;
    } else {
      state.mode = "overview";
      const probeSlug = String(task.selectedListSlug || state.selectedListSlug || "").toLowerCase();
      const matched = realLists.find((l) => l.slug.toLowerCase() === probeSlug);
      state.selectedListSlug = (matched || realLists[0]).slug;
    }
  } else if (nonEmpty.length === 1 && nonEmpty[0].isFallbackStarred) {
    state.mode = "lists";
    state.selectedListSlug = nonEmpty[0].slug;
  } else {
    state.mode = "overview";
    state.selectedListSlug = nonEmpty[0]?.slug || "";
  }
  task.mode = state.mode;
  task.selectedListSlug = state.selectedListSlug;
}

async function startActiveTaskRunner(task) {
  stopActiveTaskRunner({ clearTask: false });
  const reqId = state.requestSeq;
  const controller = new AbortController();
  state.taskRunner.controller = controller;
  state.taskRunner.task = task;

  let lastRenderedListCount = (task.data?.lists || []).filter((l) => (l.repos || []).length > 0).length;
  let lastRenderedFetched = task.repoQueue?.fetchedCount || 0;
  let lastRenderedHasData = lastRenderedListCount > 0;
  let lastRenderedFallbackOnly =
    lastRenderedHasData &&
    (task.data?.lists || [])
      .filter((l) => (l.repos || []).length > 0)
      .every((l) => l.isFallbackStarred);

  await runDualQueueTask(task, {
    signal: controller.signal,
    onUpdate: (updatedTask, { dataChanged } = {}) => {
      if (controller.signal.aborted || reqId !== state.requestSeq || state.taskRunner.task !== updatedTask) {
        return;
      }

      const nonEmpty = (updatedTask.data?.lists || []).filter((l) => (l.repos || []).length > 0);
      if (dataChanged && nonEmpty.length > 0) {
        const hadData = lastRenderedHasData;
        const wasFallbackOnly = lastRenderedFallbackOnly;
        const hasRealListsNow = nonEmpty.some((l) => !l.isFallbackStarred);
        const viewReset = !hadData || (wasFallbackOnly && hasRealListsNow);
        state.data = updatedTask.data;
        state.sourceLabel = updatedTask.sourceLabel || state.sourceLabel;
        state.partialNotice = updatedTask.partialNotice || "";
        if (viewReset) {
          applyTaskViewDefaultsIfNeeded(updatedTask);
          writeTaskState(updatedTask);
        } else {
          const validSlug = nonEmpty.some((l) => l.slug.toLowerCase() === state.selectedListSlug.toLowerCase());
          if (!validSlug) state.selectedListSlug = nonEmpty[0].slug;
        }

        const fetchedNow = updatedTask.repoQueue?.fetchedCount || 0;
        const shouldRenderCard =
          viewReset ||
          nonEmpty.length !== lastRenderedListCount ||
          updatedTask.status === "completed" ||
          updatedTask.repoQueue.pendingRepos.length === 0 ||
          fetchedNow <= 5 ||
          fetchedNow - lastRenderedFetched >= 2;
        if (shouldRenderCard) {
          lastRenderedListCount = nonEmpty.length;
          lastRenderedFetched = fetchedNow;
          lastRenderedHasData = true;
          lastRenderedFallbackOnly = nonEmpty.every((l) => l.isFallbackStarred);
          renderCurrentCard();
        }
      }

      renderTaskStatusUI();
      renderRecentCacheBar();
      saveSessionState();
    },
  });

  if (state.taskRunner.controller === controller) {
    state.taskRunner.controller = null;
  }
}

async function startOrResumeUrlTarget(rawInput, { forceRefresh = false, autoResumePaused = true } = {}) {
  if (state.exportBusy) return;
  let parsed;
  try {
    parsed = parseStarsInput(rawInput);
  } catch (err) {
    setBanner("is-error", err.message);
    return;
  }

  const targetKey = buildTargetKey(parsed);
  if (
    !forceRefresh &&
    state.viewSource === "task" &&
    state.taskRunner.task?.targetKey === targetKey &&
    state.taskRunner.controller &&
    !state.taskRunner.task.paused
  ) {
    renderTaskStatusUI();
    return;
  }

  const reqId = ++state.requestSeq;
  persistViewChangesToActiveTask();
  stopActiveTaskRunner();

  const canonicalUrl = buildCanonicalStarsUrl(parsed);
  els.urlInput.value = canonicalUrl;
  state.viewSource = "task";
  state.currentTargetKey = targetKey;
  state.currentParsed = { username: parsed.username, listSlug: parsed.listSlug || null };
  state.activeGalleryId = "";
  state.snapshotMeta = null;

  let task = null;
  if (forceRefresh) {
    const prevTask = readTaskState(targetKey, parsed);
    if (prevTask?.data?.lists) {
      const repoNames = [];
      for (const lst of prevTask.data.lists) {
        for (const r of lst.repos || []) {
          if (r?.nameWithOwner) repoNames.push(r.nameWithOwner);
        }
      }
      if (repoNames.length) clearUnavailableTrendEntries(repoNames);
    }
  } else {
    task = readTaskState(targetKey, parsed);
  }

  if (task) {
    task.lastVisitedAt = Date.now();
    if (autoResumePaused && task.paused) {
      task.paused = false;
    }
    state.fromLocalCache = Boolean(task.data);
    state.sourceLabel = task.sourceLabel || "Task State Cache";
    state.partialNotice = task.partialNotice || "";
    writeTaskState(task);
  } else {
    task = createTaskState(parsed, {
      inputUrl: canonicalUrl,
      mode: parsed.listSlug ? "lists" : state.mode,
      selectedListSlug: parsed.listSlug || "",
      bypassCache: forceRefresh,
    });
    state.fromLocalCache = false;
    state.sourceLabel = "Queued Task";
    state.partialNotice = "";
    writeTaskState(task);
  }

  state.taskRunner.task = task;
  const nonEmpty = (task.data?.lists || []).filter((l) => (l.repos || []).length > 0);
  if (nonEmpty.length > 0) {
    state.data = task.data;
    applyTaskViewDefaultsIfNeeded(task);
    writeTaskState(task);
    renderCurrentCard();
  } else {
    state.data = null;
    els.previewStyle.textContent = "";
    els.previewRoot.innerHTML = "";
    els.previewViewport.style.height = "auto";
    els.stageMetaLeft.textContent = (I18N[state.lang] || I18N.zh).stageFetching;
    els.stageMetaRight.textContent = "";
  }

  renderRecentCacheBar();
  renderGalleryPanel();
  renderTaskStatusUI();
  saveSessionState();

  if (reqId !== state.requestSeq) return;
  if (task.status !== "completed" && task.status !== "not_found" && !task.paused) {
    void startActiveTaskRunner(task);
  }
}

function activateTaskInstance(task, { fromLocalCache = false, autoRun = true } = {}) {
  state.requestSeq += 1;
  persistViewChangesToActiveTask();
  stopActiveTaskRunner();

  state.viewSource = "task";
  state.currentTargetKey = task.targetKey;
  state.currentParsed = task.parsed;
  state.activeGalleryId = "";
  state.snapshotMeta = null;
  state.fromLocalCache = fromLocalCache;
  state.sourceLabel = task.sourceLabel || "Task State";
  state.partialNotice = task.partialNotice || "";
  state.taskRunner.task = task;
  els.urlInput.value = task.canonicalUrl || "";

  const nonEmpty = (task.data?.lists || []).filter((l) => (l.repos || []).length > 0);
  if (nonEmpty.length > 0) {
    state.data = task.data;
    applyTaskViewDefaultsIfNeeded(task);
    writeTaskState(task);
    renderCurrentCard();
  }
  renderRecentCacheBar();
  renderGalleryPanel();
  renderTaskStatusUI();
  saveSessionState();

  if (autoRun && !task.paused && task.status !== "completed" && task.status !== "not_found") {
    void startActiveTaskRunner(task);
  }
}

async function loadBuiltInDemo(presetSlug = "", { restoreView = false, savedMode = "", savedSelectedSlug = "" } = {}) {
  if (state.exportBusy) return;
  const reqId = ++state.requestSeq;
  persistViewChangesToActiveTask();
  stopActiveTaskRunner();
  try {
    const resp = await fetch("./demo-data.json");
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    if (reqId !== state.requestSeq) return;

    state.data = data;
    state.viewSource = presetSlug ? "demo-list" : "demo";
    state.sourceLabel = "Built-in Demo";
    state.partialNotice = "";
    state.currentTargetKey = presetSlug ? "preset:demo-list" : "preset:demo";
    state.currentParsed = null;
    state.fromLocalCache = false;
    state.activeGalleryId = "";
    state.snapshotMeta = null;

    const nonEmpty = getSortedNonEmptyLists();
    if (presetSlug) {
      state.mode = "lists";
      state.selectedListSlug = presetSlug;
      els.urlInput.value = `https://github.com/stars/${data.user.login}/lists/${presetSlug}`;
    } else if (restoreView && (savedMode === "lists" || savedMode === "overview")) {
      const matched = nonEmpty.find((l) => l.slug === savedSelectedSlug);
      state.mode = savedMode;
      state.selectedListSlug = matched ? matched.slug : nonEmpty[0]?.slug || "";
      els.urlInput.value = data.user.starsUrl || `https://github.com/${data.user.login}?tab=stars`;
    } else {
      state.mode = "overview";
      state.selectedListSlug = nonEmpty[0]?.slug || "";
      els.urlInput.value = data.user.starsUrl || `https://github.com/${data.user.login}?tab=stars`;
    }
    renderCurrentCard();
    renderRecentCacheBar();
    renderGalleryPanel();
    renderTaskStatusUI();
    saveSessionState();
  } catch (err) {
    setBanner("is-error", `Failed to load demo-data.json: ${err.message}`);
  }
}

function resolveDisplayParsedAndUrl(data, mode, selectedListSlug) {
  const login = data?.user?.login || "";
  const nonEmpty = (data?.lists || []).filter((l) => (l.repos || []).length > 0);
  const matched =
    mode === "lists"
      ? nonEmpty.find((l) => l.slug?.toLowerCase() === String(selectedListSlug || "").toLowerCase()) || nonEmpty[0]
      : null;
  const listSlug = matched && !matched.isFallbackStarred ? matched.slug : null;
  return {
    parsed: { username: login, listSlug },
    url: listSlug
      ? buildCanonicalStarsUrl({ username: login, listSlug })
      : data?.user?.starsUrl || `https://github.com/${login}?tab=stars`,
  };
}

async function loadFromSnapshotToken(token) {
  const reqId = ++state.requestSeq;
  persistViewChangesToActiveTask();
  stopActiveTaskRunner();

  try {
    const { data, view, meta } = await decodeShareSnapshot(token);
    if (reqId !== state.requestSeq) return;

    hydrateRecentStarsFromCache(data);
    state.data = data;
    state.viewSource = "snapshot";
    state.sourceLabel = meta.sourceLabel || "Public Snapshot";
    state.partialNotice = "";
    state.currentTargetKey = `snapshot:${data.user.login.toLowerCase()}`;
    state.fromLocalCache = false;
    state.activeGalleryId = "";
    state.snapshotMeta = meta;

    state.mode = view.mode === "lists" ? "lists" : "overview";
    state.selectedListSlug = view.selectedListSlug || data.lists[0]?.slug || "";
    state.cardTheme = view.cardTheme === "dark" ? "dark" : "light";
    state.repoSort = view.repoSort || "recent30d";
    state.listSort = view.listSort || "stars";
    state.maxRepos = Number.isFinite(Number(view.maxRepos)) ? Number(view.maxRepos) : 4;
    state.qrOverride = view.qrOverride || "";

    const resolved = resolveDisplayParsedAndUrl(data, state.mode, state.selectedListSlug);
    state.currentParsed = resolved.parsed;

    els.repoSortSelect.value = state.repoSort;
    els.listSortSelect.value = state.listSort;
    els.maxReposSelect.value = String(state.maxRepos);
    els.qrOverrideInput.value = state.qrOverride;
    els.urlInput.value = resolved.url;

    renderCurrentCard();
    renderRecentCacheBar();
    renderGalleryPanel();
    renderTaskStatusUI();
  } catch (err) {
    setBanner("is-error", `Failed to decode share snapshot: ${err.message}`);
    void loadBuiltInDemo("");
  }
}

async function loadGalleryEntryById(galleryId, { fallbackToDemo = false } = {}) {
  if (!state.galleryItems.length) {
    try {
      state.galleryItems = await fetchGalleryIndex();
    } catch {
      state.galleryItems = [];
    }
  }
  const entry = state.galleryItems.find((it) => it.id === galleryId);
  if (!entry) {
    if (fallbackToDemo) {
      setBanner("is-warn", `Gallery item "${galleryId}" not found; showing built-in demo.`);
      await loadBuiltInDemo("");
    }
    return;
  }

  const reqId = ++state.requestSeq;
  persistViewChangesToActiveTask();
  stopActiveTaskRunner();

  try {
    const data = await fetchGalleryEntryData(entry);
    if (reqId !== state.requestSeq) return;
    hydrateRecentStarsFromCache(data);
    state.data = data;
    state.viewSource = "gallery";
    state.sourceLabel = entry.sourceLabel || "Static Gallery";
    state.partialNotice = "";
    state.currentTargetKey = `gallery:${entry.id}`;
    state.fromLocalCache = false;
    state.activeGalleryId = entry.id;
    state.snapshotMeta = null;

    state.mode = entry.mode === "lists" ? "lists" : "overview";
    state.selectedListSlug = entry.selectedListSlug || data.lists[0]?.slug || "";
    state.cardTheme = entry.cardTheme === "dark" ? "dark" : "light";
    state.repoSort = entry.repoSort || "recent30d";
    state.listSort = entry.listSort || "stars";
    state.maxRepos = Number.isFinite(Number(entry.maxRepos)) ? Number(entry.maxRepos) : 4;
    state.qrOverride = "";

    const resolved = resolveDisplayParsedAndUrl(data, state.mode, state.selectedListSlug);
    state.currentParsed = resolved.parsed;

    els.repoSortSelect.value = state.repoSort;
    els.listSortSelect.value = state.listSort;
    els.maxReposSelect.value = String(state.maxRepos);
    els.qrOverrideInput.value = "";
    els.urlInput.value = resolved.url;

    renderCurrentCard();
    renderRecentCacheBar();
    renderGalleryPanel();
    renderTaskStatusUI();
    saveSessionState();
  } catch (err) {
    setBanner("is-error", `Failed to load gallery item: ${err.message}`);
  }
}

function saveCurrentViewToLocalCache() {
  if (!state.data?.user?.login) return;
  const nonEmpty = getSortedNonEmptyLists();
  const resolved = resolveDisplayParsedAndUrl(state.data, state.mode, state.selectedListSlug);
  const parsed = nonEmpty.length === 1 ? resolved.parsed : { username: state.data.user.login, listSlug: null };
  const targetKey = buildTargetKey(parsed);
  const canonicalUrl = buildCanonicalStarsUrl(parsed);

  const task = createTaskStateFromData(state.data, {
    targetKey,
    canonicalUrl,
    sourceLabel: state.viewSource === "snapshot" ? "Saved Snapshot" : "Saved Gallery",
    paused: true,
    mode: state.mode,
    selectedListSlug: state.selectedListSlug,
  });
  if (!task) return;
  task.parsed = parsed;
  writeTaskState(task);
  activateTaskInstance(task, { fromLocalCache: true, autoRun: false });
}

function pauseActiveTask() {
  const task = state.taskRunner.task;
  if (!task) return;
  task.paused = true;
  if (state.taskRunner.controller) {
    state.taskRunner.controller.abort();
    state.taskRunner.controller = null;
  }
  clearCountdownTimer();
  task.status = "paused";
  recomputeTaskEta(task);
  writeTaskState(task);
  renderRecentCacheBar();
  renderTaskStatusUI();
}

function resumeActiveTask() {
  const task = state.taskRunner.task;
  if (!task) return;
  task.paused = false;
  task.status = "queued";
  const nowMs = Date.now();
  for (const it of task.sourceQueue?.items || []) {
    if (!it.waitingRateReset) it.nextRetryAt = Math.min(Number(it.nextRetryAt || 0), nowMs);
  }
  if (task.repoQueue && task.repoQueue.status !== "waiting_reset") {
    task.repoQueue.nextRetryAt = 0;
  }
  writeTaskState(task);
  renderTaskStatusUI();
  void startActiveTaskRunner(task);
}

function restoreLastSessionOrDemo() {
  let session = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.session);
    if (raw) session = JSON.parse(raw);
  } catch {
    session = null;
  }

  if (session && typeof session === "object") {
    if (session.cardTheme === "light" || session.cardTheme === "dark") {
      state.cardTheme = session.cardTheme;
    }
    if (session.repoSort) state.repoSort = session.repoSort;
    if (session.listSort) state.listSort = session.listSort;
    if (session.maxRepos !== undefined && Number.isFinite(Number(session.maxRepos))) {
      state.maxRepos = Number(session.maxRepos);
    }
    if (typeof session.qrOverride === "string") {
      state.qrOverride = session.qrOverride;
    }
    els.repoSortSelect.value = state.repoSort;
    els.listSortSelect.value = state.listSort;
    els.maxReposSelect.value = String(state.maxRepos);
    els.qrOverrideInput.value = state.qrOverride;

    if (session.viewSource === "gallery" && session.activeGalleryId) {
      void loadGalleryEntryById(session.activeGalleryId, { fallbackToDemo: true });
      return;
    }

    if (session.viewSource === "task" && session.activeTargetKey) {
      const savedTask = readTaskState(session.activeTargetKey);
      if (savedTask) {
        if (session.mode === "lists" || session.mode === "overview") savedTask.mode = session.mode;
        if (session.selectedListSlug) savedTask.selectedListSlug = session.selectedListSlug;
        activateTaskInstance(savedTask, { fromLocalCache: Boolean(savedTask.data), autoRun: true });
        return;
      }
      if (session.inputUrl) {
        void startOrResumeUrlTarget(session.inputUrl, { autoResumePaused: false });
        return;
      }
    }

    if (session.viewSource === "demo-list") {
      void loadBuiltInDemo("go-chinese-nlp", { restoreView: true });
      return;
    }

    void loadBuiltInDemo("", {
      restoreView: true,
      savedMode: session.mode,
      savedSelectedSlug: session.selectedListSlug,
    });
    return;
  }

  void loadBuiltInDemo("");
}

function initEvents() {
  els.repoSortSelect.value = state.repoSort;
  els.listSortSelect.value = state.listSort;
  els.maxReposSelect.value = String(state.maxRepos);

  els.generateBtn.addEventListener("click", () => void startOrResumeUrlTarget(els.urlInput.value));
  els.urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void startOrResumeUrlTarget(els.urlInput.value);
    }
  });

  for (const chip of document.querySelectorAll("[data-preset]")) {
    chip.addEventListener("click", () => {
      const preset = chip.getAttribute("data-preset");
      if (preset === "demo") {
        void loadBuiltInDemo("");
      } else if (preset === "demo-list") {
        void loadBuiltInDemo("go-chinese-nlp");
      } else {
        els.urlInput.value = preset;
        void startOrResumeUrlTarget(preset);
      }
    });
  }

  els.recentCacheChips.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-cached-key]");
    if (!btn) return;
    const key = btn.getAttribute("data-cached-key");
    if (!key) return;
    const savedTask = readTaskState(key);
    if (!savedTask) return;
    activateTaskInstance(savedTask, { fromLocalCache: Boolean(savedTask.data), autoRun: true });
  });

  els.clearCacheBtn.addEventListener("click", () => {
    stopActiveTaskRunner({ clearTask: false });
    clearAllLocalCaches();
    try {
      localStorage.removeItem(STORAGE_KEYS.session);
    } catch {
      // Ignore storage restrictions.
    }
    state.fromLocalCache = false;
    state.taskRunner.task = null;
    if (state.data) renderCurrentCard();
    renderRecentCacheBar();
    els.queueDetailPanel.classList.add("studio-hidden");
    setBanner(
      "is-ok",
      state.lang === "en"
        ? "All local task state files and trend caches cleared."
        : "已清空本地任务状态文件、URL 与星标趋势缓存；点击「刷新列表」或输入链接可重新入队。",
      { showRefreshUrl: Boolean(state.currentParsed) }
    );
  });

  els.pauseTrendsBtn.addEventListener("click", pauseActiveTask);
  els.loadTrendsBtn.addEventListener("click", resumeActiveTask);
  els.keepFallbackBtn.addEventListener("click", () => {
    const task = state.taskRunner.task;
    if (!task) return;
    stopSourceProbingKeepCurrentData(task);
    renderTaskStatusUI();
    renderRecentCacheBar();
  });
  els.refreshUrlBtn.addEventListener("click", () => {
    const targetUrl = els.urlInput.value || (state.currentParsed ? buildCanonicalStarsUrl(state.currentParsed) : "");
    if (targetUrl) {
      void startOrResumeUrlTarget(targetUrl, { forceRefresh: true });
    }
  });
  els.exportStateBtn.addEventListener("click", handleExportStateFile);
  els.saveCacheBtn.addEventListener("click", saveCurrentViewToLocalCache);

  els.galleryGrid.addEventListener("click", (e) => {
    const copyBtn = e.target.closest("button[data-copy-gallery]");
    if (copyBtn) {
      e.stopPropagation();
      const id = copyBtn.getAttribute("data-copy-gallery");
      const url = buildGalleryShareUrl(window.location.href, id);
      void copyTextToClipboard(url, copyBtn, state.lang === "en" ? "Short Link" : "短链");
      return;
    }
    const card = e.target.closest("[data-gallery-id]");
    if (!card) return;
    const id = card.getAttribute("data-gallery-id");
    if (id) void loadGalleryEntryById(id);
  });

  els.galleryGrid.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const card = e.target.closest("[data-gallery-id]");
    if (!card || e.target.closest("button[data-copy-gallery]")) return;
    e.preventDefault();
    const id = card.getAttribute("data-gallery-id");
    if (id) void loadGalleryEntryById(id);
  });

  els.importJsonBtn.addEventListener("click", () => els.importJsonInput.click());
  els.importJsonInput.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rawObj = JSON.parse(await file.text());
      const imported = parseImportedPayload(rawObj);
      if (imported.kind === "taskState") {
        const task = imported.taskState;
        writeTaskState(task);
        activateTaskInstance(task, { fromLocalCache: true, autoRun: !task.paused });
      } else {
        const task = createTaskStateFromData(imported.data, {
          sourceLabel: `Imported JSON (${file.name})`,
          paused: true,
        });
        writeTaskState(task);
        activateTaskInstance(task, { fromLocalCache: false, autoRun: false });
      }
    } catch (err) {
      setBanner("is-error", `Import failed: ${err.message}`);
    } finally {
      els.importJsonInput.value = "";
    }
  });

  els.modeSeg.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-mode]");
    if (!btn) return;
    state.mode = btn.dataset.mode;
    if (state.taskRunner.task) state.taskRunner.task.modeUserChosen = true;
    renderCurrentCard();
    persistViewChangesToActiveTask();
  });

  els.themeSeg.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-theme]");
    if (!btn) return;
    state.cardTheme = btn.dataset.theme;
    renderCurrentCard();
    saveSessionState();
  });

  els.listSelect.addEventListener("change", () => {
    state.selectedListSlug = els.listSelect.value;
    state.mode = "lists";
    if (state.taskRunner.task) state.taskRunner.task.modeUserChosen = true;
    renderCurrentCard();
    persistViewChangesToActiveTask();
  });

  els.listPillsRow.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-slug]");
    if (!btn) return;
    state.selectedListSlug = btn.dataset.slug;
    state.mode = "lists";
    if (state.taskRunner.task) state.taskRunner.task.modeUserChosen = true;
    renderCurrentCard();
    persistViewChangesToActiveTask();
  });

  els.repoSortSelect.addEventListener("change", () => {
    state.repoSort = els.repoSortSelect.value;
    renderCurrentCard();
    saveSessionState();
  });

  els.listSortSelect.addEventListener("change", () => {
    state.listSort = els.listSortSelect.value;
    renderCurrentCard();
    saveSessionState();
  });

  els.maxReposSelect.addEventListener("change", () => {
    state.maxRepos = Number(els.maxReposSelect.value);
    renderCurrentCard();
    saveSessionState();
  });

  els.qrOverrideInput.addEventListener("input", () => {
    state.qrOverride = els.qrOverrideInput.value;
    renderCurrentCard();
    saveSessionState();
  });

  els.shareSnapshotBtn.addEventListener("click", openShareModal);
  els.shareModalClose.addEventListener("click", closeShareModal);
  els.shareModal.addEventListener("click", (e) => {
    if (e.target === els.shareModal) closeShareModal();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !els.shareModal.classList.contains("studio-hidden")) {
      closeShareModal();
    }
  });
  els.shareScopeSeg.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-scope]");
    if (!btn) return;
    state.shareScope = btn.dataset.scope === "current" ? "current" : "full";
    void updateShareModalContent();
  });
  els.copyShareLinkBtn.addEventListener("click", () => {
    if (!els.shareLinkInput.value) return;
    els.shareLinkInput.select();
    void copyTextToClipboard(
      els.shareLinkInput.value,
      els.copyShareLinkBtn,
      (I18N[state.lang] || I18N.zh).copyLinkBtn
    );
  });
  els.downloadGalleryJsonBtn.addEventListener("click", () => {
    if (!state.data) return;
    const { view, meta } = currentViewMeta();
    const bundle = buildGalleryExportBundle({ data: state.data, view, meta });
    triggerDownload(
      new Blob([JSON.stringify(bundle.data, null, 2)], { type: "application/json;charset=utf-8" }),
      `${bundle.id}.json`
    );
  });
  els.copyGalleryEntryBtn.addEventListener("click", () => {
    if (!els.galleryEntryPreview.textContent) return;
    void copyTextToClipboard(
      els.galleryEntryPreview.textContent,
      els.copyGalleryEntryBtn,
      (I18N[state.lang] || I18N.zh).copyGalleryEntryBtn
    );
  });

  els.exportPngBtn.addEventListener("click", handleExportPng);
  els.exportZipBtn.addEventListener("click", handleExportZip);
  els.exportHtmlBtn.addEventListener("click", handleExportHtml);
  els.exportJsonBtn.addEventListener("click", handleExportJson);

  els.uiThemeBtn.addEventListener("click", () => {
    state.uiTheme = state.uiTheme === "light" ? "dark" : "light";
    applyUiTheme();
  });

  els.langToggleBtn.addEventListener("click", () => {
    state.lang = state.lang === "zh" ? "en" : "zh";
    applyLanguage();
  });

  window.addEventListener("hashchange", () => {
    const token = readSnapshotTokenFromLocation(window.location);
    if (token) {
      void loadFromSnapshotToken(token);
    }
  });

  const ro = new ResizeObserver(() => updatePreviewScale());
  ro.observe(els.previewViewport);
}

async function boot() {
  applyUiTheme();
  applyLanguage();
  initEvents();

  const galleryPromise = fetchGalleryIndex().catch(() => []);

  const snapshotToken = readSnapshotTokenFromLocation(window.location);
  if (snapshotToken) {
    state.galleryItems = await galleryPromise;
    renderGalleryPanel();
    await loadFromSnapshotToken(snapshotToken);
    return;
  }

  const urlParams = new URLSearchParams(window.location.search);
  const galleryId = urlParams.get("gallery");
  if (galleryId) {
    state.galleryItems = await galleryPromise;
    renderGalleryPanel();
    await loadGalleryEntryById(galleryId, { fallbackToDemo: true });
    return;
  }

  const queryUrl = urlParams.get("url") || urlParams.get("u");
  if (queryUrl) {
    els.urlInput.value = queryUrl;
    const targetPromise = startOrResumeUrlTarget(queryUrl, { autoResumePaused: true });
    state.galleryItems = await galleryPromise;
    renderGalleryPanel();
    await targetPromise;
    return;
  }

  state.galleryItems = await galleryPromise;
  renderGalleryPanel();
  restoreLastSessionOrDemo();
}

void boot();
