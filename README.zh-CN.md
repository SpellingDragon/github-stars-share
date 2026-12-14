<div align="center">

# GitHub Stars 宣传图生成器

**输入任意 GitHub Stars 或 Star List 链接，一键生成高清双主题总览图谱与专题分享卡（内置扫码直达二维码）。**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![GitHub Pages](https://img.shields.io/badge/在线体验-GitHub%20Pages-0969da)](https://spellingdragon.github.io/github-stars-share/)
[![Zero Build](https://img.shields.io/badge/前端架构-零构建静态页-1a7f37)](./docs)

[English](./README.md) | 简体中文

<p>
  <a href="https://spellingdragon.github.io/github-stars-share/"><strong>立即打开在线生成器 (GitHub Pages) &rarr;</strong></a>
</p>

![GitHub Stars 宣传图生成器全景展示](./docs/assets/showcase-hero.png)

</div>

---

## 项目简介

GitHub Star Lists 非常适合整理开源项目专题，但在社交媒体、博客文章或分享交流中往往只能贴一串冷冰冰的链接。

**github-stars-share** 提供两套开箱即用的工作方式：
1. **纯静态在线工作台（`docs/`）**：直接部署在 GitHub Pages。粘贴任意 GitHub Stars 或专题清单链接，实时切换浅色/深色主题、排序方式与二维码链接，并在浏览器端一键导出 **2x Retina 高清 PNG、全套批量 ZIP、独立 HTML 或 JSON 数据**。
2. **本地自动化命令行（`stars_share.py`）**：通过 GitHub GraphQL / `gh` CLI 拉取完整数据，并调用无头 Chromium 批量渲染全套亮/暗双色高清长图与专题卡片。

---

## 核心特性

- **兼容任意 GitHub Stars 输入形态**：支持用户星标页（`https://github.com/<user>?tab=stars`）、单个专题清单（`https://github.com/stars/<user>/lists/<slug>`）、`@用户名` 或纯用户名。
- **无专题清单账号自动降级**：若目标账号尚未创建公开 Star List，Web 工作台与 CLI 均会自动聚合其近期公开 Star 仓库，生成专属 `Starred Repositories` 精选分享卡。
- **免配置浏览器直出与趋势队列续抓**：
  - 无需用户填写 GitHub Token 或配置 CORS 代理，内置公共代理竞速与 GitHub REST 自动降级，开箱可用。
  - **本地缓存 + 有序队列自动续抓**：按清单轮询有序抓取近 30 天 / 近 7 天星标增量并实时写入浏览器 `localStorage` 缓存；触发匿名额度上限时自动显示倒计时与预计完成时间，额度重置后自动续抓。
- **双模式排版 × 亮暗双主题**：
  - **总览清单图谱（`2472px` Retina 宽度）**：展示账号头像与简介、全局编程语言分布条、直达二维码及全部专题索引卡片。
  - **专题分享卡片（`2160px` Retina 宽度）**：按清单序号自动切换配色条、编号条目、Star 数、语言色点、`#topics` 标签与二维码，并在超过 8 个仓库时自动切换为双栏网格。
- **离线打包依赖，零运行时 CDN**：`modern-screenshot`、`qrcode-generator` 与 `JSZip` 均已本地打包至 `docs/vendor/`，无需外部构建或第三方图床。
- **界面与卡片中英双语（`中文 / EN`）**：点击右上角语言按钮即可实时切换工作台与分享卡内文语言。

---

## 成品视觉预览

<details open>
<summary><strong>总览图谱与专题卡片（Light 浅色 &amp; Dark 深色）</strong></summary>

| 总览图谱（浅色 Light） | 总览图谱（深色 Dark） |
| :---: | :---: |
| ![Overview Light](./docs/assets/overview-light.png) | ![Overview Dark](./docs/assets/overview-dark.png) |

| 专题分享卡（浅色 Light） | 专题分享卡（深色 Dark） |
| :---: | :---: |
| ![List Light](./docs/assets/list-light.png) | ![List Dark](./docs/assets/list-dark.png) |

</details>

---

## 在线静态页使用指南

打开在线工具：**[https://spellingdragon.github.io/github-stars-share/](https://spellingdragon.github.io/github-stars-share/)**

也支持通过 URL 查询参数直接指定目标链接并自动生成：
```text
https://spellingdragon.github.io/github-stars-share/?url=https://github.com/stars/SpellingDragon/lists/go-chinese-nlp
```

### 浏览器端数据源与公开分享能力

| 模式 | 是否需要配置 | 数据范围 | 说明 |
| :--- | :---: | :--- | :--- |
| **双级排队抓取引擎** | 不需要 | 公开代理抓 Star Lists，受阻时自动退避重试或 REST 兜底 | 请求先进入队列一（列表抓取与退避/限额重置等待），消费到仓库后自动送入队列二（7d/30d 趋势拉取），实时估算完成时间并持久化状态文件（支持同 URL 自动恢复与导出 `.state.json`） |
| **公开快照链接（`#s=...`）** | 不需要 | 自包含当前卡片渲染数据（含仅本地缓存、半途排队、导入 JSON 版本） | 全网任何人免 Token、零 API 消耗打开即看完全一致的宣传图，并可转存至本地缓存 |
| **静态精选画廊（`?gallery=...`）** | 不需要 | `docs/gallery/` 内置静态快照作品 | 提供极短永久访问链接，开箱即览总览图谱与热门专题卡，支持导出新增画廊条目 |
| **导入 `stars-data.json` / 状态文件** | 不需要 | CLI 导出 JSON 或工作台任务状态文件 | 支持纯离线渲染、二次导出，以及从导出的状态文件继续消费未完队列 |

> 如需获取 100% `#topics` 标签、私有清单或高速拉取大量仓库，可使用下方 **本地 CLI 命令行（`stars_share.py`）**（自动复用本机 `gh` 登录态），生成的 `stars-data.json` 也可直接导入 Web 工作台渲染。

---

## 本地 CLI 命令行用法

### 环境依赖

- Python `3.10+`（依赖 `qrcode>=7.4`）
- Node.js `18+` 与全局 `playwright`（调用本机 Chromium / Chrome 渲染 2x PNG）
- 已登录的 [GitHub CLI (`gh`)](https://cli.github.com/)（`gh auth login`），或环境变量 `GITHUB_TOKEN` / `GH_TOKEN`

```bash
pip install -r requirements.txt
npm install -g playwright
```

### 快速上手

```bash
# 默认提取当前 gh 登录账号的全部非空公开清单并渲染亮/暗双主题图谱与专题卡
python3 stars_share.py

# 直接传入任意 GitHub Stars 链接、专题清单链接或 @用户名
python3 stars_share.py https://github.com/stars/SpellingDragon/lists/go-chinese-nlp
python3 stars_share.py https://github.com/torvalds?tab=stars
python3 stars_share.py -u octocat

# 筛选指定清单、指定主题/模式或从 JSON 离线重绘
python3 stars_share.py -l ai-coding-agents -t dark -m lists
python3 stars_share.py --save-json output/stars-data.json
python3 stars_share.py --from-json docs/demo-data.json -t both
```

### 命令行参数一览

| 参数 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `target` / `-u, --user` | GitHub 用户名、`@handle`、Stars 链接或专题清单链接 | 当前 `gh` 登录用户 |
| `-l, --list` | 按 slug 或清单名过滤（可重复传参或逗号分隔） | 全部非空清单 |
| `-m, --mode` | `all`、`overview` 或 `lists` | 单专题/降级默认 `lists`，其余默认 `all` |
| `-t, --theme` | `both`、`light` 或 `dark` | `both` |
| `-o, --out` | 输出目录 | `./output` |
| `--max-repos` | 总览图谱中每组展示的最大仓库数（`0` 为全部展示） | `4` |
| `--sort` | 仓库排序：`recent30d`（近 30 天新增）、`recent7d`（近 7 天新增）、`stars`（总星标降序）或 `added`（添加顺序） | `recent30d` |
| `--list-sort` | 总览图谱清单排序：`stars`、`recent30d`、`recent7d`、`repos`、`name`、`github` | `stars` |
| `--include-private` | 查询自身账号时包含私有清单 | `false` |
| `--qr-url` | 自定义总览图谱二维码目标链接 | 用户 `?tab=stars` 主页 |
| `--save-json` | 将提取的数据保存为 JSON 文件 | — |
| `--from-json` | 从本地 JSON 直接渲染，不请求 GitHub 接口 | — |
| `--keep-html` | 保留中间生成的 HTML 文件至 `<out>/html` | `false` |

---

## 目录结构

```text
github-stars-share/
├── docs/                     # 纯静态 Web 生成器（直接作为 GitHub Pages 根目录）
│   ├── index.html            # 页面入口
│   ├── app.js                # 状态管理、画廊/快照视图、双语切换与 PNG/ZIP/HTML/JSON 导出
│   ├── github-client.js      # URL 解析、双级队列引擎、ETA 估算与状态文件持久化
│   ├── snapshot.js           # 自包含压缩快照编解码与静态画廊加载器
│   ├── card-renderer.js      # 总览图谱与专题卡片模板、内置离线二维码生成
│   ├── styles.css            # 控制台浅色/深色样式
│   ├── demo-data.json        # 轻量公开示例数据
│   ├── gallery/              # 静态精选画廊索引与快照数据
│   ├── assets/               # README 预览与全景宣传图
│   └── vendor/               # 本地打包的 modern-screenshot、qrcode-generator 与 JSZip
├── worker/
│   └── cors-proxy.js         # 仅放行 GitHub Stars 路径的 Cloudflare Worker 代理模板
├── stars_share.py            # Python CLI 主入口
├── fetcher.py                # 链接解析与 GitHub GraphQL 数据提取（含无清单降级）
├── templates.py              # CLI 版 HTML/CSS/QR 渲染模板
├── renderer.mjs              # Playwright 无头浏览器 2 倍高清截图器
├── requirements.txt
├── package.json
└── LICENSE                   # MIT 开源许可
```

---

## 开源许可

[MIT](./LICENSE)
