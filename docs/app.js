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
  estimateTrendQueueEtaMs,
  fetchViaHtmlOrRest,
  getCachedUnavailableRepoSet,
  getPendingTrendRepoNames,
  hydrateRecentStarsFromCache,
  listUrlCacheEntries,
  parseStarsInput,
  patchUrlCacheEntry,
  readPersistedRateLimit,
  readUrlCacheEntry,
  runRecentStarsQueue,
  writeUrlCacheEntry,
} from "./github-client.js";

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
    generatingBtn: "抓取中...",
    presetsLabel: "示例快速体验：",
    presetDemo: "内置全量示例 (@SpellingDragon)",
    presetSingleList: "单专题演示 (go-chinese-nlp)",
    importJsonBtn: "导入 stars-data.json",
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
    exportPngBtn: "下载当前 PNG (2x)",
    exportZipBtn: "批量导出 ZIP",
    exportHtmlBtn: "导出 HTML",
    exportJsonBtn: "导出 JSON",
    pauseTrendsBtn: "暂停队列",
    loadTrendsBtn: "继续队列",
    startTrendsBtn: "按队列抓取趋势",
    refreshUrlBtn: "刷新列表",
    recentCacheLabel: "本地缓存切换：",
    clearCacheBtn: "清空缓存",
    stageFetching: "正在抓取 GitHub Stars 数据...",
    stageEmpty: "尚未生成预览 — 请输入上方 GitHub Stars 链接或点击示例预设体验",
  },
  en: {
    brandTitle: "GitHub Stars Share Card Studio",
    brandSub: "Paste any GitHub Stars or Star List URL to generate Retina overview & list cards with QR codes",
    urlPlaceholder: "Paste any GitHub Stars URL, e.g. https://github.com/stars/SpellingDragon/lists/go-chinese-nlp or https://github.com/octocat?tab=stars",
    generateBtn: "Generate",
    generatingBtn: "Fetching...",
    presetsLabel: "Quick presets:",
    presetDemo: "Built-in Demo (@SpellingDragon)",
    presetSingleList: "Single List (go-chinese-nlp)",
    importJsonBtn: "Import stars-data.json",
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
    exportPngBtn: "Download PNG (2x)",
    exportZipBtn: "Export All ZIP",
    exportHtmlBtn: "Export HTML",
    exportJsonBtn: "Export JSON",
    pauseTrendsBtn: "Pause Queue",
    loadTrendsBtn: "Resume Queue",
    startTrendsBtn: "Fetch Trends Queue",
    refreshUrlBtn: "Refresh",
    recentCacheLabel: "Cached URLs:",
    clearCacheBtn: "Clear Cache",
    stageFetching: "Fetching GitHub Stars data...",
    stageEmpty: "No preview loaded — paste a GitHub Stars URL above or pick a Demo preset",
  },
};

const state = {
  data: null,
  sourceLabel: "Built-in Demo",
  partialNotice: "",
  sessionKind: "demo",
  currentTargetKey: "preset:demo",
  currentParsed: null,
  fromUrlCache: false,
  mode: "overview",
  selectedListSlug: "",
  cardTheme: "light",
  repoSort: "recent30d",
  listSort: "stars",
  maxRepos: 4,
  qrOverride: "",
  uiTheme: localStorage.getItem(STORAGE_KEYS.uiTheme) || "light",
  lang: localStorage.getItem(STORAGE_KEYS.lang) || "zh",
  busy: false,
  exportBusy: false,
  fetchController: null,
  requestSeq: 0,
  trendQueue: {
    controller: null,
    countdownTimer: null,
    snapshot: null,
    paused: false,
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
  refreshUrlBtn: $("refresh-url-btn"),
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
  exportOffscreen: $("export-offscreen"),
  uiThemeBtn: $("ui-theme-btn"),
  langToggleBtn: $("lang-toggle-btn"),
};

function applyUiTheme() {
  document.documentElement.setAttribute("data-ui-theme", state.uiTheme);
  els.uiThemeBtn.textContent = state.uiTheme === "dark" ? "UI: Dark" : "UI: Light";
  localStorage.setItem(STORAGE_KEYS.uiTheme, state.uiTheme);
}

function renderDemoBanner() {
  if (!state.data?.user?.login) return;
  const nonEmpty = getSortedNonEmptyLists();
  setBanner(
    "is-ok",
    state.lang === "en"
      ? `Loaded built-in demo @${state.data.user.login} (${nonEmpty.length} public lists); paste any Stars URL above to generate.`
      : `已加载内置示例 @${state.data.user.login}（${nonEmpty.length} 个公开清单）；输入任意 Stars 链接即可生成新图。`
  );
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
  els.generateBtn.textContent = state.busy ? t.generatingBtn : t.generateBtn;
  localStorage.setItem(STORAGE_KEYS.lang, state.lang);
  if (state.data) {
    renderCurrentCard();
  } else {
    els.stageMetaLeft.textContent = state.busy ? t.stageFetching : t.stageEmpty;
  }
  renderRecentCacheBar();
  if (state.trendQueue.snapshot) {
    renderTrendQueueBanner();
  } else if (state.data && (state.sessionKind === "demo" || state.sessionKind === "demo-list")) {
    renderDemoBanner();
  }
}

function setBanner(kind, text, opts = {}) {
  const { showPauseTrends = false, showLoadTrends = false, showRefreshUrl = false, loadLabel = "" } = opts || {};
  els.statusBanner.classList.remove("studio-hidden", "is-ok", "is-warn", "is-error");
  if (kind) els.statusBanner.classList.add(kind);
  els.statusText.textContent = text;
  if (loadLabel) els.loadTrendsBtn.textContent = loadLabel;
  els.pauseTrendsBtn.classList.toggle("studio-hidden", !showPauseTrends);
  els.loadTrendsBtn.classList.toggle("studio-hidden", !showLoadTrends);
  els.refreshUrlBtn.classList.toggle("studio-hidden", !showRefreshUrl);
  els.statusActions.classList.toggle("studio-hidden", !showPauseTrends && !showLoadTrends && !showRefreshUrl);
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

function formatCountdown(resetSec) {
  const secLeft = Math.max(0, Math.ceil((resetSec || 0) - Date.now() / 1000));
  const hours = Math.floor(secLeft / 3600);
  const mins = Math.floor((secLeft % 3600) / 60);
  const secs = secLeft % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

function clearQueueCountdown() {
  if (state.trendQueue.countdownTimer) {
    clearInterval(state.trendQueue.countdownTimer);
    state.trendQueue.countdownTimer = null;
  }
}

function ensureQueueCountdown() {
  if (state.trendQueue.countdownTimer) return;
  state.trendQueue.countdownTimer = setInterval(() => {
    if (state.trendQueue.snapshot?.phase === "waiting_reset" && !state.trendQueue.paused) {
      renderTrendQueueBanner();
    } else {
      clearQueueCountdown();
    }
  }, 1000);
}

function stopTrendQueue({ resetSnapshot = true } = {}) {
  if (state.trendQueue.controller) {
    state.trendQueue.controller.abort();
    state.trendQueue.controller = null;
  }
  clearQueueCountdown();
  if (resetSnapshot) {
    state.trendQueue.snapshot = null;
    state.trendQueue.paused = false;
  }
}

function syncPresetActiveChips() {
  for (const chip of document.querySelectorAll("[data-preset]")) {
    const preset = chip.getAttribute("data-preset");
    let active = false;
    if (preset === "demo") {
      active = state.sessionKind === "demo";
    } else if (preset === "demo-list") {
      active = state.sessionKind === "demo-list";
    } else if (state.sessionKind === "url" && state.currentTargetKey) {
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
  const entries = listUrlCacheEntries();
  if (!entries.length) {
    els.recentCacheRow.classList.add("studio-hidden");
    els.recentCacheChips.innerHTML = "";
    return;
  }
  els.recentCacheRow.classList.remove("studio-hidden");
  els.recentCacheChips.innerHTML = entries
    .slice(0, 8)
    .map((entry) => {
      hydrateRecentStarsFromCache(entry.data);
      const total = countUniqueRepos(entry.data);
      const ready = countReadyTrendRepos(entry.data);
      const active = state.sessionKind === "url" && state.currentTargetKey === entry.targetKey ? " is-active" : "";
      const slug = entry.targetKey.startsWith("list:")
        ? `/${entry.selectedListSlug || entry.data?.lists?.[0]?.slug || ""}`
        : "";
      const label = `@${entry.data.user.login}${slug} (${ready}/${total})`;
      return `<button type="button" class="studio-chip${active}" data-cached-url="${esc(entry.canonicalUrl)}" title="${esc(entry.canonicalUrl)}">${esc(label)}</button>`;
    })
    .join("");
}

function saveSessionState() {
  if (typeof localStorage === "undefined") return;
  const payload = {
    activeTargetKey: state.currentTargetKey,
    sessionKind: state.sessionKind,
    activeParsed: state.currentParsed,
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
  if (state.sessionKind === "import" && state.data) {
    payload.importedData = state.data;
    payload.importedSource = state.sourceLabel;
    payload.importedPaused = state.trendQueue.paused;
  }
  try {
    localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(payload));
  } catch {
    if (payload.importedData) {
      delete payload.importedData;
      try {
        localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(payload));
      } catch {
        // Ignore storage quota restrictions.
      }
    }
  }
}

function persistCurrentUrlViewState() {
  if (state.sessionKind === "url" && state.currentTargetKey && state.data) {
    patchUrlCacheEntry(state.currentTargetKey, {
      data: state.data,
      mode: state.mode,
      selectedListSlug: state.selectedListSlug,
      queuePaused: state.trendQueue.paused,
    });
  }
  saveSessionState();
}

function buildInitialTrendSnapshot({ targetKey, data, fromUrlCache = false, paused = false, fromPause = false }) {
  hydrateRecentStarsFromCache(data);
  const totalUnique = countUniqueRepos(data);
  const readyCount = countReadyTrendRepos(data);
  const unavailableSet = getCachedUnavailableRepoSet(data);
  const unavailableCount = unavailableSet.size;
  const pendingNames = getPendingTrendRepoNames(data, { excludeNames: unavailableSet });
  const pendingCount = pendingNames.length;
  const persistedRate = readPersistedRateLimit();
  const quotaLimit = persistedRate?.limit || 60;
  const quotaRemaining = persistedRate?.remaining ?? null;
  const resetSec = persistedRate?.reset ?? null;
  const avgItemMs = persistedRate?.avgItemMs || 650;
  const etaMs = estimateTrendQueueEtaMs({
    pendingCount,
    quotaRemaining,
    quotaLimit,
    resetSec,
    avgItemMs,
  });
  let phase = "done";
  if (pendingCount > 0) {
    if (paused) {
      phase = "paused";
    } else if (quotaRemaining === 0 && typeof resetSec === "number" && resetSec * 1000 > Date.now()) {
      phase = "waiting_reset";
    } else {
      phase = "preparing";
    }
  }
  return {
    targetKey,
    login: data?.user?.login || "",
    fromUrlCache,
    phase,
    fromPause,
    totalUnique,
    readyCount,
    cachedHits: readyCount,
    totalToFetch: pendingCount,
    fetchedCount: 0,
    unavailableCount,
    failedCount: 0,
    pendingCount,
    currentRepo: pendingNames[0] || "",
    quotaRemaining,
    quotaLimit,
    resetSec,
    etaMs,
  };
}

function renderTrendQueueBanner() {
  const snap = state.trendQueue.snapshot;
  if (!snap) return;
  const isEn = state.lang === "en";
  const t = I18N[state.lang] || I18N.zh;
  const login = snap.login || state.data?.user?.login || "";
  const userPrefix = login ? `@${login} · ` : "";
  const readyNow = snap.readyCount ?? (snap.cachedHits + snap.fetchedCount);
  const unavailNow = snap.unavailableCount ?? snap.failedCount ?? 0;
  const processed = readyNow + unavailNow;
  const etaRemainingMs = Math.max(0, (snap.etaMs || Date.now()) - Date.now());
  const etaDur = formatDuration(etaRemainingMs, state.lang);
  const etaClock = formatClockTime(snap.etaMs || Date.now(), state.lang);
  const cleanNotice = state.partialNotice ? state.partialNotice.replace(/[。.\s]+$/, "") : "";
  const noticePrefix = cleanNotice ? `${cleanNotice} · ` : "";
  const cachePrefix = snap.fromUrlCache
    ? isEn
      ? `Restored @${login} from local cache · `
      : `已从本地缓存恢复 @${login} · `
    : userPrefix;
  const canRefresh = state.sessionKind === "url" && Boolean(state.currentTargetKey);

  if (state.trendQueue.paused && snap.pendingCount > 0) {
    clearQueueCountdown();
    const isFreshImport = state.sessionKind === "import" && snap.fetchedCount === 0 && snap.failedCount === 0 && !snap.fromPause;
    const msg = isEn
      ? `${cachePrefix}${noticePrefix}Trend queue paused (${readyNow}/${snap.totalUnique} ready, ${snap.pendingCount} pending · ETA ~${etaDur}, ~${etaClock}).`
      : `${cachePrefix}${noticePrefix}趋势队列待继续（已就绪 ${readyNow}/${snap.totalUnique}，待抓取 ${snap.pendingCount} · 预计 ${etaDur}后完成，约 ${etaClock}）。`;
    setBanner("is-warn", msg, {
      showLoadTrends: true,
      showRefreshUrl: canRefresh,
      loadLabel: isFreshImport ? t.startTrendsBtn : t.loadTrendsBtn,
    });
    return;
  }

  if (snap.phase === "preparing") {
    clearQueueCountdown();
    const msg = isEn
      ? `${cachePrefix}${noticePrefix}Preparing queue (${readyNow}/${snap.totalUnique} cached, ${snap.pendingCount} pending · ETA ~${etaDur}, ~${etaClock}) · Checking quota...`
      : `${cachePrefix}${noticePrefix}队列准备中（已命中缓存 ${readyNow}/${snap.totalUnique}，待抓取 ${snap.pendingCount} · 预计 ${etaDur}后完成，约 ${etaClock}）· 正在核对额度...`;
    setBanner("", msg, { showPauseTrends: true, showRefreshUrl: canRefresh });
    return;
  }

  if (snap.phase === "running") {
    clearQueueCountdown();
    const queueDone = snap.totalToFetch - snap.pendingCount;
    const quotaText = snap.quotaRemaining !== null ? `${snap.quotaRemaining}/${snap.quotaLimit}` : `?/${snap.quotaLimit}`;
    const msg = isEn
      ? `${userPrefix}Queue fetching ${queueDone}/${snap.totalToFetch} (${readyNow}/${snap.totalUnique} ready, quota ${quotaText}) · Current: ${snap.currentRepo} · ETA ~${etaDur} (~${etaClock})`
      : `${userPrefix}队列有序抓取中 ${queueDone}/${snap.totalToFetch}（已就绪 ${readyNow}/${snap.totalUnique} · 剩余额度 ${quotaText}）· 当前: ${snap.currentRepo} · 预计 ${etaDur}后完成（约 ${etaClock}）`;
    setBanner("", msg, { showPauseTrends: true, showRefreshUrl: canRefresh });
    return;
  }

  if (snap.phase === "waiting_reset") {
    ensureQueueCountdown();
    const countdown = formatCountdown(snap.resetSec);
    const msg = isEn
      ? `${cachePrefix}${noticePrefix}${processed}/${snap.totalUnique} cached locally; quota exhausted, auto-resuming in ${countdown} (${snap.pendingCount} left · ETA ~${etaDur}, ~${etaClock}).`
      : `${cachePrefix}${noticePrefix}已完成 ${processed}/${snap.totalUnique}（已存本地缓存），匿名额度已用尽，等待重置自动续抓（倒计时 ${countdown}）· 剩余 ${snap.pendingCount} 个 · 预计 ${etaDur}后完成（约 ${etaClock}）。`;
    setBanner("is-warn", msg, { showPauseTrends: true, showRefreshUrl: canRefresh });
    return;
  }

  if (snap.phase === "network_paused") {
    clearQueueCountdown();
    const msg = isEn
      ? `${cachePrefix}Network issue paused the trend queue (${processed}/${snap.totalUnique} saved locally, ${snap.pendingCount} pending · ETA ~${etaDur}, ~${etaClock}).`
      : `${cachePrefix}网络异常已暂停趋势队列（已保存 ${processed}/${snap.totalUnique} 至本地缓存，剩余 ${snap.pendingCount} 个 · 预计 ${etaDur}后完成，约 ${etaClock}）。`;
    setBanner("is-warn", msg, { showLoadTrends: true, showRefreshUrl: canRefresh, loadLabel: t.loadTrendsBtn });
    return;
  }

  if (snap.phase === "done") {
    clearQueueCountdown();
    let msg;
    if (snap.fromUrlCache && snap.fetchedCount === 0) {
      msg = isEn
        ? `Restored @${login} from local cache · ${noticePrefix}All ${snap.totalUnique} repos ready (${readyNow} cached${unavailNow ? `, ${unavailNow} unavailable` : ""}).`
        : `已从本地缓存恢复 @${login} · ${noticePrefix}全部 ${snap.totalUnique} 个仓库近期趋势已就绪（命中缓存 ${readyNow}${unavailNow ? `，无历史记录 ${unavailNow}` : ""}）。`;
    } else {
      const sourcePrefix = state.sourceLabel ? `${state.sourceLabel} · ` : "";
      msg = isEn
        ? `${sourcePrefix}${userPrefix}${noticePrefix}All ${snap.totalUnique} repos ready (cache hits ${snap.cachedHits}, fetched ${snap.fetchedCount}${unavailNow ? `, unavailable ${unavailNow}` : ""}).`
        : `${sourcePrefix}${userPrefix}${noticePrefix}全部 ${snap.totalUnique} 个仓库近期趋势已就绪（本地缓存命中 ${snap.cachedHits}，新抓取 ${snap.fetchedCount}${unavailNow ? `，无历史记录 ${unavailNow}` : ""}）。`;
    }
    setBanner(state.partialNotice ? "is-warn" : "is-ok", msg, { showRefreshUrl: canRefresh });
  }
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

  const cachePrefix = state.fromUrlCache ? (state.lang === "en" ? "Cached · " : "本地缓存 · ") : "";
  els.stageMetaLeft.textContent = `${cachePrefix}${state.sourceLabel} · @${state.data.user.login} · ${info.lists.length} ${info.lists.length === 1 ? "card" : "lists"}`;
  requestAnimationFrame(updatePreviewScale);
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
  const info = currentCardInfo();
  if (!info || state.busy || state.exportBusy) return;
  state.exportBusy = true;
  const oldLabel = els.exportPngBtn.textContent;
  els.exportPngBtn.disabled = true;
  els.exportPngBtn.textContent = "Rendering PNG...";
  try {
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
  if (!state.data || !lists.length || state.busy || state.exportBusy) return;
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
    els.exportZipBtn.textContent = `Rendering ${++done}/${totalJobs}...`;
    const overviewFrag = buildOverviewFragment(
      { user: state.data.user, lists },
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

    for (let i = 0; i < lists.length; i++) {
      const lst = lists[i];
      els.exportZipBtn.textContent = `Rendering ${++done}/${totalJobs}...`;
      const frag = buildListFragment(state.data.user, lst, i, lists.length, {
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

function handleExportHtml() {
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

async function startTrendQueue({ fromUrlCache = state.fromUrlCache } = {}) {
  if (!state.data) return;
  stopTrendQueue({ resetSnapshot: false });
  const targetData = state.data;
  const ownerTargetKey = state.currentTargetKey;
  const ownerSessionKind = state.sessionKind;
  const controller = new AbortController();
  state.trendQueue.controller = controller;
  state.trendQueue.paused = false;

  if (ownerSessionKind === "url" && ownerTargetKey) {
    patchUrlCacheEntry(ownerTargetKey, { queuePaused: false });
  } else if (ownerSessionKind === "import") {
    saveSessionState();
  }

  const extraHits = hydrateRecentStarsFromCache(targetData);
  if (extraHits > 0 && !state.busy && state.data === targetData) {
    renderCurrentCard();
  }

  let wasWaiting = false;
  await runRecentStarsQueue(targetData, {
    signal: controller.signal,
    onProgress: (snap) => {
      if (controller.signal.aborted || state.data !== targetData) return;
      state.trendQueue.snapshot = {
        ...snap,
        targetKey: ownerTargetKey,
        login: targetData.user.login,
        fromUrlCache,
      };
      if (snap.phase === "waiting_reset") {
        if (!wasWaiting) {
          wasWaiting = true;
          if (!state.busy) renderCurrentCard();
          ensureQueueCountdown();
        }
      } else {
        if (wasWaiting) {
          wasWaiting = false;
          clearQueueCountdown();
        }
        if (snap.phase === "done" && !state.busy) {
          renderCurrentCard();
        }
      }
      if (snap.phase === "waiting_reset" || snap.phase === "network_paused" || snap.phase === "done") {
        if (ownerSessionKind === "url" && ownerTargetKey) {
          patchUrlCacheEntry(ownerTargetKey, { data: targetData });
        }
        renderRecentCacheBar();
      }
      renderTrendQueueBanner();
    },
    onRepoApplied: ({ fetchedCount, pendingCount }) => {
      if (controller.signal.aborted || state.data !== targetData || state.busy) return;
      if (fetchedCount % 3 === 0 || pendingCount === 0) {
        if (ownerSessionKind === "url" && ownerTargetKey) {
          patchUrlCacheEntry(ownerTargetKey, { data: targetData });
        }
        renderCurrentCard();
        renderRecentCacheBar();
      }
    },
  });

  if (state.trendQueue.controller === controller) {
    state.trendQueue.controller = null;
  }
}

function pauseTrendQueue() {
  if (!state.data) return;
  if (state.trendQueue.controller) {
    state.trendQueue.controller.abort();
    state.trendQueue.controller = null;
  }
  clearQueueCountdown();
  state.trendQueue.paused = true;
  const prev = state.trendQueue.snapshot || {};
  const unavailableSet = getCachedUnavailableRepoSet(state.data);
  const pendingCount = getPendingTrendRepoNames(state.data, { excludeNames: unavailableSet }).length;
  const readyCount = countReadyTrendRepos(state.data);
  const persistedRate = readPersistedRateLimit();
  const quotaRemaining = prev.quotaRemaining ?? persistedRate?.remaining ?? null;
  const quotaLimit = prev.quotaLimit || persistedRate?.limit || 60;
  const resetSec = prev.resetSec ?? persistedRate?.reset ?? null;
  const avgItemMs = persistedRate?.avgItemMs || 650;

  state.trendQueue.snapshot = {
    ...prev,
    targetKey: state.currentTargetKey,
    login: state.data.user?.login || prev.login || "",
    fromUrlCache: state.fromUrlCache,
    phase: "paused",
    fromPause: true,
    totalUnique: prev.totalUnique || countUniqueRepos(state.data),
    readyCount,
    cachedHits: readyCount,
    fetchedCount: 0,
    unavailableCount: unavailableSet.size,
    failedCount: prev.failedCount || 0,
    pendingCount,
    quotaRemaining,
    quotaLimit,
    resetSec,
    etaMs: estimateTrendQueueEtaMs({
      pendingCount,
      quotaRemaining,
      quotaLimit,
      resetSec,
      avgItemMs,
    }),
  };
  persistCurrentUrlViewState();
  renderRecentCacheBar();
  renderTrendQueueBanner();
}

function abortPendingUrlFetch() {
  if (state.fetchController) {
    state.fetchController.abort();
    state.fetchController = null;
  }
  state.busy = false;
  els.generateBtn.disabled = false;
}

function activateUrlSession({
  parsed,
  targetKey,
  data,
  sourceLabel,
  partialNotice = "",
  fromUrlCache = false,
  fetchedAt = null,
  savedMode = "",
  savedSelectedSlug = "",
  queuePaused = false,
}) {
  const nonEmpty = (data.lists || []).filter((l) => (l.repos || []).length > 0);
  if (!nonEmpty.length) {
    throw new Error(`No non-empty public Star Lists or starred repositories found for @${data.user.login}.`);
  }

  hydrateRecentStarsFromCache(data);
  state.data = data;
  state.sourceLabel = sourceLabel;
  state.partialNotice = partialNotice || "";
  state.sessionKind = "url";
  state.currentTargetKey = targetKey;
  state.currentParsed = { username: data.user.login, listSlug: parsed.listSlug || null };
  state.fromUrlCache = fromUrlCache;

  if (parsed.listSlug) {
    const matched = nonEmpty.find((l) => l.slug.toLowerCase() === parsed.listSlug.toLowerCase());
    state.mode = "lists";
    state.selectedListSlug = matched ? matched.slug : nonEmpty[0].slug;
  } else if (fromUrlCache && (savedMode === "lists" || savedMode === "overview")) {
    const matched = nonEmpty.find((l) => l.slug.toLowerCase() === String(savedSelectedSlug || "").toLowerCase());
    state.mode = savedMode;
    state.selectedListSlug = matched ? matched.slug : nonEmpty[0].slug;
  } else if (nonEmpty.length === 1 && nonEmpty[0].isFallbackStarred) {
    state.mode = "lists";
    state.selectedListSlug = nonEmpty[0].slug;
  } else {
    state.mode = "overview";
    state.selectedListSlug = nonEmpty[0].slug;
  }

  const canonicalUrl = buildCanonicalStarsUrl({
    username: data.user.login,
    listSlug: parsed.listSlug || null,
  });
  els.urlInput.value = canonicalUrl;

  writeUrlCacheEntry({
    targetKey,
    canonicalUrl,
    inputUrl: canonicalUrl,
    fetchedAt: typeof fetchedAt === "number" ? fetchedAt : Date.now(),
    sourceLabel,
    partialNotice: state.partialNotice,
    data,
    queuePaused,
    mode: state.mode,
    selectedListSlug: state.selectedListSlug,
  });

  renderCurrentCard();
  renderRecentCacheBar();
  saveSessionState();

  const initialSnap = buildInitialTrendSnapshot({
    targetKey,
    data,
    fromUrlCache,
    paused: queuePaused,
    fromPause: false,
  });
  state.trendQueue.paused = Boolean(queuePaused && initialSnap.pendingCount > 0);
  state.trendQueue.snapshot = initialSnap;
  renderTrendQueueBanner();

  if (initialSnap.pendingCount > 0 && !state.trendQueue.paused) {
    void startTrendQueue({ fromUrlCache });
  }
}

async function generateFromInput(rawInput, { forceRefresh = false } = {}) {
  if (state.exportBusy) return;
  let parsed;
  try {
    parsed = parseStarsInput(rawInput);
  } catch (err) {
    setBanner("is-error", err.message);
    return;
  }

  const reqId = ++state.requestSeq;
  persistCurrentUrlViewState();
  abortPendingUrlFetch();
  stopTrendQueue();

  const targetKey = buildTargetKey(parsed);
  if (forceRefresh) {
    const repoNames = [];
    if (state.currentTargetKey === targetKey && state.data) {
      for (const lst of state.data.lists || []) {
        for (const r of lst.repos || []) {
          if (r?.nameWithOwner) repoNames.push(r.nameWithOwner);
        }
      }
    }
    if (repoNames.length) clearUnavailableTrendEntries(repoNames);
  } else {
    const cachedEntry = readUrlCacheEntry(targetKey, parsed);
    if (cachedEntry) {
      try {
        activateUrlSession({
          parsed,
          targetKey,
          data: cachedEntry.data,
          sourceLabel: cachedEntry.sourceLabel || "Local Cache",
          partialNotice: cachedEntry.partialNotice || "",
          fromUrlCache: true,
          fetchedAt: cachedEntry.fetchedAt,
          savedMode: cachedEntry.mode,
          savedSelectedSlug: cachedEntry.selectedListSlug,
          queuePaused: Boolean(cachedEntry.queuePaused),
        });
        return;
      } catch {
        // Fall back to live fetch if cached entry has no non-empty lists.
      }
    }
  }

  const controller = new AbortController();
  state.fetchController = controller;
  state.busy = true;
  els.generateBtn.disabled = true;
  applyLanguage();
  setBanner("", `Preparing to fetch @${parsed.username}...`);

  let result = null;
  let fetchError = null;
  try {
    result = await fetchViaHtmlOrRest({
      username: parsed.username,
      listSlug: parsed.listSlug,
      signal: controller.signal,
      onStatus: (msg) => {
        if (reqId === state.requestSeq && !controller.signal.aborted) {
          setBanner("", msg);
        }
      },
    });
  } catch (err) {
    fetchError = err;
  } finally {
    if (state.fetchController === controller) {
      state.fetchController = null;
    }
    if (reqId === state.requestSeq) {
      state.busy = false;
      els.generateBtn.disabled = false;
      const t = I18N[state.lang] || I18N.zh;
      els.generateBtn.textContent = t.generateBtn;
    }
  }

  if (reqId !== state.requestSeq || controller.signal.aborted || fetchError?.name === "AbortError") {
    return;
  }

  if (fetchError) {
    if (state.data) {
      renderCurrentCard();
    } else {
      els.stageMetaLeft.textContent = (I18N[state.lang] || I18N.zh).stageEmpty;
    }
    setBanner("is-error", fetchError.message);
    return;
  }

  try {
    activateUrlSession({
      parsed,
      targetKey,
      data: result.data,
      sourceLabel: result.sourceLabel,
      partialNotice: result.partialNotice || "",
      fromUrlCache: false,
      queuePaused: false,
    });
  } catch (err) {
    setBanner("is-error", err.message);
  }
}

async function loadBuiltInDemo(presetSlug = "", { restoreView = false, savedMode = "", savedSelectedSlug = "" } = {}) {
  if (state.exportBusy) return;
  const reqId = ++state.requestSeq;
  persistCurrentUrlViewState();
  abortPendingUrlFetch();
  stopTrendQueue();
  try {
    const resp = await fetch("./demo-data.json");
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    if (reqId !== state.requestSeq) return;
    state.data = data;
    state.sourceLabel = "Built-in Demo";
    state.partialNotice = "";
    state.sessionKind = presetSlug ? "demo-list" : "demo";
    state.currentTargetKey = presetSlug ? "preset:demo-list" : "preset:demo";
    state.currentParsed = null;
    state.fromUrlCache = false;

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
    saveSessionState();
    renderDemoBanner();
  } catch (err) {
    setBanner("is-error", `Failed to load demo-data.json: ${err.message}`);
  }
}

function applyImportedData(parsed, sourceLabel, { paused = true, savedMode = "", savedSelectedSlug = "" } = {}) {
  hydrateRecentStarsFromCache(parsed);
  state.data = parsed;
  state.sourceLabel = sourceLabel;
  state.partialNotice = "";
  state.sessionKind = "import";
  state.currentTargetKey = `import:${parsed.user.login.toLowerCase()}`;
  state.currentParsed = null;
  state.fromUrlCache = false;

  const nonEmpty = getSortedNonEmptyLists();
  const matched = nonEmpty.find((l) => l.slug === savedSelectedSlug);
  state.mode = savedMode === "lists" ? "lists" : "overview";
  state.selectedListSlug = matched ? matched.slug : nonEmpty[0]?.slug || "";
  els.urlInput.value = parsed.user.starsUrl || `https://github.com/${parsed.user.login}?tab=stars`;

  renderCurrentCard();
  renderRecentCacheBar();

  const snap = buildInitialTrendSnapshot({
    targetKey: state.currentTargetKey,
    data: parsed,
    fromUrlCache: false,
    paused,
    fromPause: false,
  });
  state.trendQueue.paused = Boolean(paused && snap.pendingCount > 0);
  state.trendQueue.snapshot = snap;
  saveSessionState();
  renderTrendQueueBanner();
  if (snap.pendingCount > 0 && !state.trendQueue.paused) {
    void startTrendQueue({ fromUrlCache: false });
  }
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

    if (session.sessionKind === "url" && session.activeTargetKey) {
      let parsed = session.activeParsed?.username ? session.activeParsed : null;
      if (!parsed && session.inputUrl) {
        try {
          parsed = parseStarsInput(session.inputUrl);
        } catch {
          parsed = null;
        }
      }
      if (parsed) {
        const cachedEntry = readUrlCacheEntry(session.activeTargetKey, parsed);
        if (cachedEntry) {
          try {
            activateUrlSession({
              parsed,
              targetKey: session.activeTargetKey,
              data: cachedEntry.data,
              sourceLabel: cachedEntry.sourceLabel || "Local Cache",
              partialNotice: cachedEntry.partialNotice || "",
              fromUrlCache: true,
              fetchedAt: cachedEntry.fetchedAt,
              savedMode: cachedEntry.mode || session.mode,
              savedSelectedSlug: cachedEntry.selectedListSlug || session.selectedListSlug,
              queuePaused: Boolean(cachedEntry.queuePaused),
            });
            return;
          } catch {
            // Fall through to re-fetch or demo.
          }
        }
        if (session.inputUrl) {
          els.urlInput.value = session.inputUrl;
          void generateFromInput(session.inputUrl);
          return;
        }
      }
    }

    if (session.sessionKind === "import" && session.importedData?.user?.login && Array.isArray(session.importedData?.lists)) {
      applyImportedData(session.importedData, session.importedSource || "Imported JSON", {
        paused: Boolean(session.importedPaused),
        savedMode: session.mode,
        savedSelectedSlug: session.selectedListSlug,
      });
      return;
    }

    if (session.sessionKind === "demo-list") {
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

  els.generateBtn.addEventListener("click", () => void generateFromInput(els.urlInput.value));
  els.urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void generateFromInput(els.urlInput.value);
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
        void generateFromInput(preset);
      }
    });
  }

  els.recentCacheChips.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-cached-url]");
    if (!btn) return;
    const url = btn.getAttribute("data-cached-url");
    if (!url) return;
    els.urlInput.value = url;
    void generateFromInput(url);
  });

  els.clearCacheBtn.addEventListener("click", () => {
    stopTrendQueue({ resetSnapshot: false });
    clearAllLocalCaches();
    try {
      localStorage.removeItem(STORAGE_KEYS.session);
    } catch {
      // Ignore storage restrictions.
    }
    state.fromUrlCache = false;
    if (state.data) renderCurrentCard();
    renderRecentCacheBar();
    setBanner(
      "is-ok",
      state.lang === "en"
        ? "Local URL and star-trend cache cleared. Click Refresh or switch URLs to fetch fresh data."
        : "已清空本地 URL 与星标趋势缓存；点击「刷新列表」或切换链接可重新抓取。",
      { showRefreshUrl: state.sessionKind === "url" && Boolean(state.currentTargetKey) }
    );
  });

  els.pauseTrendsBtn.addEventListener("click", pauseTrendQueue);
  els.loadTrendsBtn.addEventListener("click", () => void startTrendQueue());
  els.refreshUrlBtn.addEventListener("click", () => {
    const targetUrl = els.urlInput.value || (state.currentParsed ? buildCanonicalStarsUrl(state.currentParsed) : "");
    if (targetUrl) {
      void generateFromInput(targetUrl, { forceRefresh: true });
    }
  });

  els.importJsonBtn.addEventListener("click", () => els.importJsonInput.click());
  els.importJsonInput.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    state.requestSeq += 1;
    abortPendingUrlFetch();
    stopTrendQueue();
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed?.user?.login || !Array.isArray(parsed?.lists)) {
        throw new Error("Invalid JSON schema (expected { user, lists }).");
      }
      applyImportedData(parsed, `Imported JSON (${file.name})`, { paused: true });
    } catch (err) {
      setBanner("is-error", `JSON import failed: ${err.message}`);
    } finally {
      els.importJsonInput.value = "";
    }
  });

  els.modeSeg.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-mode]");
    if (!btn) return;
    state.mode = btn.dataset.mode;
    renderCurrentCard();
    persistCurrentUrlViewState();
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
    renderCurrentCard();
    persistCurrentUrlViewState();
  });

  els.listPillsRow.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-slug]");
    if (!btn) return;
    state.selectedListSlug = btn.dataset.slug;
    state.mode = "lists";
    renderCurrentCard();
    persistCurrentUrlViewState();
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

  const ro = new ResizeObserver(() => updatePreviewScale());
  ro.observe(els.previewViewport);
}

applyUiTheme();
applyLanguage();
initEvents();

const urlParams = new URLSearchParams(window.location.search);
const queryUrl = urlParams.get("url") || urlParams.get("u");
if (queryUrl) {
  els.urlInput.value = queryUrl;
  void generateFromInput(queryUrl);
} else {
  restoreLastSessionOrDemo();
}
