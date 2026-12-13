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
- **浏览器端双引擎抓取架构**：
  - **免配置公开抓取**：内置公共 CORS 代理竞速与 GitHub REST API 自动降级，无需 Token 即可直接出图；亦附带单文件 Cloudflare Worker（`worker/cors-proxy.js`）供自建稳定代理。
  - **GitHub Token 完整模式**：在浏览器本地填写只读（可零权限勾选）GitHub Token，即可直连 `api.github.com/graphql`，获取 100% 完整的 `#topics` 标签、全量分页与可选私有清单。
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

### 浏览器端数据源说明

| 数据模式 | 是否需要 Token | 字段完整度 | 说明 |
| :--- | :---: | :--- | :--- |
| **GitHub GraphQL API** | 需只读 Token | 完整 Star Lists、全量分页、`#topics`、支持可选私有清单 | Token 仅留在当前浏览器内存（勾选记住后才存入 `localStorage`） |
| **自建 Cloudflare Worker** | 不需要 | 公开 Star Lists 与精选降级（HTML 模式不含 `#topics`） | 部署仓库内 `worker/cors-proxy.js` 约 1 分钟，仅放行 `github.com` Stars 路径 |
| **默认公共代理 + REST 降级** | 不需要 | 公共代理可用时抓取公开清单，超时则直连 REST 生成精选卡 | 受公共代理稳定性及 GitHub 匿名 REST 每小时 60 次限额影响 |
| **导入 `stars-data.json`** | 不需要 | 与 CLI 导出 JSON 完全一致 | 支持纯离线渲染与二次导出 |

---

## 可选：1 分钟自建 Cloudflare Worker 代理

由于 `github.com/<user>?tab=stars` 与列表页面不返回浏览器 CORS 响应头，若希望免 Token 稳定抓取任意公开专题清单，可部署仓库内的 [`worker/cors-proxy.js`](./worker/cors-proxy.js)：

1. 在 Cloudflare Workers 新建 Worker，粘贴 [`worker/cors-proxy.js`](./worker/cors-proxy.js) 的代码并部署。
2. 该脚本内置严格白名单，仅允许代理 `GET` 请求访问 `https://github.com/<user>?tab=stars` 与 `https://github.com/stars/<user>/lists/<slug>`。
3. 在 Web 工作台展开「数据源与连接设置」，填入你的 Worker 地址即可：
   ```text
   https://your-worker.workers.dev/?url={url}
   ```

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
| `--sort` | 仓库排序：`stars`（星标降序）或 `added`（添加顺序） | `stars` |
| `--list-sort` | 总览图谱清单排序：`stars`、`repos`、`name`、`github` | `stars` |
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
│   ├── app.js                # 状态管理、双语切换与 PNG/ZIP/HTML/JSON 导出
│   ├── github-client.js      # URL 解析、GraphQL、公共代理 HTML 解析与 REST 降级
│   ├── card-renderer.js      # 总览图谱与专题卡片模板、内置离线二维码生成
│   ├── styles.css            # 控制台浅色/深色样式
│   ├── demo-data.json        # 轻量公开示例数据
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
