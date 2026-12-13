import { domToBlob } from "./vendor/modern-screenshot.mjs";
import {
  buildListFragment,
  buildOverviewFragment,
  esc,
  sortLists,
  wrapStandaloneHtml,
} from "./card-renderer.js";
import {
  fetchViaGraphQL,
  fetchViaHtmlOrRest,
  parseStarsInput,
} from "./github-client.js";

const STORAGE_KEYS = {
  token: "gh_stars_share_token",
  saveToken: "gh_stars_share_save_token",
  proxy: "gh_stars_share_proxy",
  uiTheme: "gh_stars_share_ui_theme",
  lang: "gh_stars_share_lang",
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
    settingsSummary: "数据源与连接设置（GitHub Token / 自建 Worker 代理 / 导入 JSON）",
    tokenLabel: "GitHub Token（可选，只读公开权限即可）",
    tokenHint: "仅存于浏览器本地，直连 api.github.com/graphql；填写后可获得 100% 完整字段（含 #topics 标签与全量分页）。",
    saveTokenLabel: "记住 Token 到本机浏览器 (localStorage)",
    proxyLabel: "自定义 CORS 代理 / Cloudflare Worker（可选）",
    proxyHint: "未填 Token 且留空时自动尝试公开代理及 GitHub REST 降级；可部署仓库内 worker/cors-proxy.js 获取稳定免 Token 抓取。",
    includePrivateLabel: "包含私有清单（仅当 Token 属于当前查询账号时有效）",
    importJsonBtn: "导入 stars-data.json",
    modeLabel: "视图模式",
    modeOverview: "总览图谱",
    modeList: "专题卡片",
    listSelectLabel: "当前专题清单",
    cardThemeLabel: "卡片主题",
    themeLight: "浅色 Light",
    themeDark: "深色 Dark",
    repoSortLabel: "仓库排序",
    sortStars: "星标降序",
    sortAdded: "添加顺序",
    listSortLabel: "清单排序",
    listSortStars: "总星标",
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
    openSettingsBtn: "配置 Token / 代理",
    stageFetching: "正在抓取 GitHub Stars 数据...",
    stageEmpty: "尚未生成预览 — 请在上方配置 Token 或代理，或点击示例预设体验",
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
    settingsSummary: "Connection & Data Source Settings (GitHub Token / Worker Proxy / Import JSON)",
    tokenLabel: "GitHub Token (Optional, zero-scope public read)",
    tokenHint: "Stays in your browser and talks directly to api.github.com/graphql for 100% complete fields (#topics & pagination).",
    saveTokenLabel: "Save token locally in browser (localStorage)",
    proxyLabel: "Custom CORS Proxy / Cloudflare Worker (Optional)",
    proxyHint: "When empty without a token, falls back to public CORS proxies and GitHub REST API; deploy worker/cors-proxy.js for reliable tokenless access.",
    includePrivateLabel: "Include private star lists (requires matching viewer token)",
    importJsonBtn: "Import stars-data.json",
    modeLabel: "View Mode",
    modeOverview: "Overview Atlas",
    modeList: "List Card",
    listSelectLabel: "Select Star List",
    cardThemeLabel: "Card Theme",
    themeLight: "Light",
    themeDark: "Dark",
    repoSortLabel: "Repo Order",
    sortStars: "Most Stars",
    sortAdded: "Added Order",
    listSortLabel: "List Order",
    listSortStars: "Total Stars",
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
    openSettingsBtn: "Configure Token / Proxy",
    stageFetching: "Fetching GitHub Stars data...",
    stageEmpty: "No preview loaded — configure Token/Proxy above or pick a Demo preset",
  },
};

const state = {
  data: null,
  sourceLabel: "Built-in Demo",
  partialNotice: "",
  mode: "overview",
  selectedListSlug: "",
  cardTheme: "light",
  repoSort: "stars",
  listSort: "stars",
  maxRepos: 4,
  qrOverride: "",
  uiTheme: localStorage.getItem(STORAGE_KEYS.uiTheme) || "light",
  lang: localStorage.getItem(STORAGE_KEYS.lang) || "zh",
  busy: false,
};

const $ = (id) => document.getElementById(id);

const els = {
  urlInput: $("url-input"),
  generateBtn: $("generate-btn"),
  settingsDetails: $("settings-details"),
  tokenInput: $("token-input"),
  toggleTokenBtn: $("toggle-token-btn"),
  saveTokenCheck: $("save-token-check"),
  clearTokenBtn: $("clear-token-btn"),
  proxyInput: $("proxy-input"),
  includePrivateCheck: $("include-private-check"),
  importJsonInput: $("import-json-input"),
  importJsonBtn: $("import-json-btn"),
  statusBanner: $("status-banner"),
  statusText: $("status-text"),
  statusActions: $("status-actions"),
  openSettingsBtn: $("open-settings-btn"),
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
}

function setBanner(kind, text, showSettingsButton = false) {
  els.statusBanner.classList.remove("studio-hidden", "is-ok", "is-warn", "is-error");
  if (kind) els.statusBanner.classList.add(kind);
  els.statusText.textContent = text;
  els.statusActions.classList.toggle("studio-hidden", !showSettingsButton);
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

  els.stageMetaLeft.textContent = `${state.sourceLabel} · @${state.data.user.login} · ${info.lists.length} ${info.lists.length === 1 ? "card" : "lists"}`;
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
  if (!info || state.busy) return;
  const oldLabel = els.exportPngBtn.textContent;
  els.exportPngBtn.disabled = true;
  els.exportPngBtn.textContent = "Rendering PNG...";
  try {
    const blob = await captureFragmentPngBlob(info.frag);
    triggerDownload(blob, `${info.filenameBase}.png`);
  } catch (err) {
    setBanner("is-error", `PNG export failed: ${err.message}`);
  } finally {
    els.exportPngBtn.disabled = false;
    els.exportPngBtn.textContent = oldLabel;
  }
}

async function handleExportZip() {
  const lists = getSortedNonEmptyLists();
  if (!state.data || !lists.length || state.busy) return;
  if (typeof window.JSZip !== "function") {
    setBanner("is-error", "JSZip library failed to load.");
    return;
  }

  state.busy = true;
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
    state.busy = false;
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

async function generateFromInput(rawInput) {
  if (state.busy) return;
  let parsed;
  try {
    parsed = parseStarsInput(rawInput);
  } catch (err) {
    setBanner("is-error", err.message);
    return;
  }

  state.busy = true;
  els.generateBtn.disabled = true;
  applyLanguage();
  setBanner("", `Preparing to fetch @${parsed.username}...`);

  try {
    const token = els.tokenInput.value.trim();
    const customProxy = els.proxyInput.value.trim();
    const includePrivate = els.includePrivateCheck.checked;

    const result = token
      ? await fetchViaGraphQL({
          username: parsed.username,
          listSlug: parsed.listSlug,
          token,
          includePrivate,
          onStatus: (msg) => setBanner("", msg),
        })
      : await fetchViaHtmlOrRest({
          username: parsed.username,
          listSlug: parsed.listSlug,
          customProxy,
          onStatus: (msg) => setBanner("", msg),
        });

    const nonEmpty = (result.data.lists || []).filter((l) => (l.repos || []).length > 0);
    if (!nonEmpty.length) {
      throw new Error(`No non-empty public Star Lists or starred repositories found for @${result.data.user.login}.`);
    }

    state.data = result.data;
    state.sourceLabel = result.sourceLabel;
    state.partialNotice = result.partialNotice;

    if (parsed.listSlug) {
      state.mode = "lists";
      state.selectedListSlug = parsed.listSlug;
    } else if (nonEmpty.length === 1 && nonEmpty[0].isFallbackStarred) {
      state.mode = "lists";
      state.selectedListSlug = nonEmpty[0].slug;
    } else {
      state.mode = "overview";
      state.selectedListSlug = nonEmpty[0].slug;
    }

    renderCurrentCard();
    if (result.partialNotice) {
      setBanner("is-warn", `${result.sourceLabel} · ${result.partialNotice}`, !token);
    } else {
      setBanner("is-ok", `Loaded @${result.data.user.login} (${nonEmpty.length} lists) via ${result.sourceLabel}.`);
    }
  } catch (err) {
    setBanner("is-error", err.message, true);
    if (!els.tokenInput.value.trim()) {
      els.settingsDetails.open = true;
    }
  } finally {
    state.busy = false;
    els.generateBtn.disabled = false;
    applyLanguage();
  }
}

async function loadBuiltInDemo(presetSlug = "") {
  try {
    const resp = await fetch("./demo-data.json");
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    state.data = data;
    state.sourceLabel = "Built-in Demo";
    state.partialNotice = "";
    const nonEmpty = getSortedNonEmptyLists();
    if (presetSlug) {
      state.mode = "lists";
      state.selectedListSlug = presetSlug;
      els.urlInput.value = `https://github.com/stars/${data.user.login}/lists/${presetSlug}`;
    } else {
      state.mode = "overview";
      state.selectedListSlug = nonEmpty[0]?.slug || "";
      els.urlInput.value = data.user.starsUrl || `https://github.com/${data.user.login}?tab=stars`;
    }
    renderCurrentCard();
    setBanner(
      "is-ok",
      `已加载内置示例 @${data.user.login}（${nonEmpty.length} 个公开清单）；输入任意 Stars 链接即可生成新图。`
    );
  } catch (err) {
    setBanner("is-error", `Failed to load demo-data.json: ${err.message}`);
  }
}

function initEvents() {
  const savedSaveFlag = localStorage.getItem(STORAGE_KEYS.saveToken) === "1";
  els.saveTokenCheck.checked = savedSaveFlag;
  if (savedSaveFlag) {
    els.tokenInput.value = localStorage.getItem(STORAGE_KEYS.token) || "";
  }
  els.proxyInput.value = localStorage.getItem(STORAGE_KEYS.proxy) || "";

  els.saveTokenCheck.addEventListener("change", () => {
    localStorage.setItem(STORAGE_KEYS.saveToken, els.saveTokenCheck.checked ? "1" : "0");
    if (els.saveTokenCheck.checked) {
      localStorage.setItem(STORAGE_KEYS.token, els.tokenInput.value.trim());
    } else {
      localStorage.removeItem(STORAGE_KEYS.token);
    }
  });

  els.tokenInput.addEventListener("input", () => {
    if (els.saveTokenCheck.checked) {
      localStorage.setItem(STORAGE_KEYS.token, els.tokenInput.value.trim());
    }
  });

  els.clearTokenBtn.addEventListener("click", () => {
    els.tokenInput.value = "";
    localStorage.removeItem(STORAGE_KEYS.token);
  });

  els.toggleTokenBtn.addEventListener("click", () => {
    els.tokenInput.type = els.tokenInput.type === "password" ? "text" : "password";
  });

  els.proxyInput.addEventListener("input", () => {
    localStorage.setItem(STORAGE_KEYS.proxy, els.proxyInput.value.trim());
  });

  els.generateBtn.addEventListener("click", () => generateFromInput(els.urlInput.value));
  els.urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      generateFromInput(els.urlInput.value);
    }
  });

  for (const chip of document.querySelectorAll("[data-preset]")) {
    chip.addEventListener("click", () => {
      const preset = chip.getAttribute("data-preset");
      if (preset === "demo") {
        loadBuiltInDemo("");
      } else if (preset === "demo-list") {
        loadBuiltInDemo("go-chinese-nlp");
      } else {
        els.urlInput.value = preset;
        generateFromInput(preset);
      }
    });
  }

  els.openSettingsBtn.addEventListener("click", () => {
    els.settingsDetails.open = true;
    els.tokenInput.focus();
  });

  els.importJsonBtn.addEventListener("click", () => els.importJsonInput.click());
  els.importJsonInput.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed?.user?.login || !Array.isArray(parsed?.lists)) {
        throw new Error("Invalid JSON schema (expected { user, lists }).");
      }
      state.data = parsed;
      state.sourceLabel = `Imported JSON (${file.name})`;
      state.partialNotice = "";
      state.mode = "overview";
      state.selectedListSlug = getSortedNonEmptyLists()[0]?.slug || "";
      els.urlInput.value = parsed.user.starsUrl || `https://github.com/${parsed.user.login}?tab=stars`;
      renderCurrentCard();
      setBanner("is-ok", `Imported ${file.name} for @${parsed.user.login}.`);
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
  });

  els.themeSeg.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-theme]");
    if (!btn) return;
    state.cardTheme = btn.dataset.theme;
    renderCurrentCard();
  });

  els.listSelect.addEventListener("change", () => {
    state.selectedListSlug = els.listSelect.value;
    state.mode = "lists";
    renderCurrentCard();
  });

  els.listPillsRow.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-slug]");
    if (!btn) return;
    state.selectedListSlug = btn.dataset.slug;
    state.mode = "lists";
    renderCurrentCard();
  });

  els.repoSortSelect.addEventListener("change", () => {
    state.repoSort = els.repoSortSelect.value;
    renderCurrentCard();
  });

  els.listSortSelect.addEventListener("change", () => {
    state.listSort = els.listSortSelect.value;
    renderCurrentCard();
  });

  els.maxReposSelect.addEventListener("change", () => {
    state.maxRepos = Number(els.maxReposSelect.value);
    renderCurrentCard();
  });

  els.qrOverrideInput.addEventListener("input", () => {
    state.qrOverride = els.qrOverrideInput.value;
    renderCurrentCard();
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
  generateFromInput(queryUrl);
} else {
  loadBuiltInDemo("");
}
