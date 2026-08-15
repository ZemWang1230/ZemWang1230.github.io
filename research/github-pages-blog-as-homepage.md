# 能否把 GitHub 博客变成个人首页？

调研日期：2026-08-12  
问题语境：本地 Next.js 项目 `my-website` + 远程博客仓库 [ZemWang1230/ZemWang1230.github.io](https://github.com/ZemWang1230/ZemWang1230.github.io)

## 结论（能不能、以什么方式）

需要先分清两件事：

| 概念 | 含义 | 现状 |
| --- | --- | --- |
| **个人首页 URL**（对外入口域名） | 别人访问你的「主站」时打开的地址 | 博客仓库已是 GitHub Pages **user site**，默认地址为 `https://zemwang1230.github.io/`（已发布、可访问） |
| **Next.js 首页 UI**（`app/page.tsx` 那一屏） | `my-website` 应用根路由的视觉与交互 | 当前是身份页（头像粒子场 + 「Zem Wang / Developer」），**不是** Hugo 博客列表 |

**直接回答：**

1. **可以把 `ZemWang1230.github.io` 当作个人主页 URL 吗？**  
   **可以，而且已经是。** 仓库名符合 user site 规则，Pages 状态为 `built`，公开 URL 为 `https://zemwang1230.github.io/`。这与「把博客内容塞进 Next.js 的 `app/page.tsx`」是不同问题。

2. **可以把该博客变成 `my-website` 的首页 UI 吗？**  
   **不能「自动变成」**；需要你主动选型：链接、迁内容、或改部署目标。Hugo 站点与 Next.js 应用是两套构建/部署体系，GitHub Pages 不会把远程 Hugo 站「合并」进本地 Next 根路由。

3. **若目标是「对外只认一个主站」**，可行路径只有几类（见下文方案对比）：保留 github.io 当主站、把 Next 部署到 user site（会覆盖现有 Hugo 根站）、两站并存并用链接/自定义域名分工、或把文章内容迁入 Next 的某条路由（通常不宜直接替换当前身份首页）。

---

## 当前博客仓库情况

依据 GitHub REST API 与仓库源文件（一手数据，非二手解读）。

### 仓库与 Pages 状态

| 项 | 事实 | 来源 |
| --- | --- | --- |
| 仓库名 | `ZemWang1230.github.io` | [GitHub API: repo](https://api.github.com/repos/ZemWang1230/ZemWang1230.github.io) |
| 可见性 | public | 同上 |
| `has_pages` | `true` | 同上 |
| Pages `status` | `built` | [GitHub API: pages](https://api.github.com/repos/ZemWang1230/ZemWang1230.github.io/pages) |
| 发布 URL | `https://zemwang1230.github.io/` | 同上（`html_url`） |
| 自定义域名 `cname` | `null`（未配置） | 同上 |
| 构建方式 `build_type` | `workflow`（GitHub Actions） | 同上 |
| 源分支/路径 | `main` / `/` | 同上 |
| HTTPS | `https_enforced: true` | 同上 |
| 默认分支 | `main` | repo API |
| 主语言统计 | HTML | repo API / languages |

按官方定义：源文件存放在名为 `<owner>.github.io` 的仓库中，即属于 **user site**；默认位置为 `http(s)://<owner>.github.io`。见 [What is GitHub Pages? — Types of GitHub Pages sites](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#types-of-github-pages-sites)。

### 技术栈（不是默认 Jekyll）

仓库根目录可见：`hugo.yaml`、`content/`、`layouts/`、`themes/PaperMod`（git submodule）、`.github/workflows/hugo.yaml`。

- **静态站生成器**：Hugo（配置文件 `hugo.yaml`；Actions 中安装 Hugo Extended `0.147.6` 并执行 `hugo --minify`）。
- **主题**：PaperMod（`.gitmodules` → `https://github.com/adityatelange/hugo-PaperMod.git`）。
- **内容**：`content/posts/*` 多篇 Markdown 文章（主题含 ERC-3643、EVM、zk-SNARK、期权/稳定敞口等）。
- **站点标题 / baseURL**（`hugo.yaml`）：`title: Zem's Home`，`baseURL: "https://zemwang1230.github.io/"`，`DefaultContentLanguage: "zh"`。
- **发布流程**：自定义 Actions 构建 `./public`，再用 `actions/upload-pages-artifact` + `actions/deploy-pages` 部署——与官方「用 GitHub Actions 发布、非 Jekyll 生成器」推荐一致，见 [Configuring a publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site#publishing-with-a-custom-github-actions-workflow)。
- **README**：仅一行 `Zem's github pages.`（[raw README](https://raw.githubusercontent.com/ZemWang1230/ZemWang1230.github.io/main/README.md)）。
- **线上首页**：访问 [zemwang1230.github.io](https://zemwang1230.github.io/) 可见欢迎语与文章列表（与 `homeInfoParams` 一致）。

**结论性事实**：这已经是一个在用的 **GitHub Pages user site（Hugo + PaperMod + Actions）**，不是空仓库，也不是未启用的 Pages 项目。

### 本地 `my-website`（对照）

- Next.js `^15.5.2`，根路由在 `app/page.tsx`：身份展示（`AvatarField`、`SiteDrawer`、`SocialLinks`），标题 metadata 为「Zem Wang」。
- `SiteDrawer` 规划了 `/articles` 等站内路径，外链目前多为占位 `https://xxx/`，**尚未**指向 `https://zemwang1230.github.io/`。
- 本地脚本将 dev/start 绑定 `127.0.0.1:4173`；与 GitHub Pages 上的 Hugo 站是**独立应用**。

---

## GitHub Pages 规则（官方）

### User site vs Project site

摘自 [What is GitHub Pages?](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#types-of-github-pages-sites)：

| 属性 | User / Organization sites | Project sites |
| --- | --- | --- |
| 源文件位置 | 必须存放在名为 `<owner>.github.io` 的仓库 | 存放在项目仓库内某文件夹 |
| 数量限制 | **每个账号最多一个** Pages user/org site | 每个仓库最多一个 Pages site |
| 默认 URL | `http(s)://<owner>.github.io` | `http(s)://<owner>.github.io/<repositoryname>` |

创建仓库时的命名约束见 [Creating a GitHub Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)：若创建 user/organization site，仓库名必须是 `<account>.github.io`；账号名含大写字母时文档要求对字母使用小写形式。实际访问 URL 使用小写主机名（本例为 `zemwang1230.github.io`）。

### 自定义域名

- 可将站点从默认 `*.github.io` 改到自有域名（apex、`www`、或其他子域如 `blog.example.com`）。见 [About custom domains and GitHub Pages](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/about-custom-domains-and-github-pages)。
- **User site 上配置的自定义域名，默认会作用于同一账号下未单独配置域名的 project sites**（例如 user site 用 `www.example.com` 时，project site 可能落在 `www.example.com/<repo>`）。可在单个仓库覆盖。同上文档「Using a custom domain across multiple repositories」。
- 仓库内 `CNAME` 文件**不会**自动增删 Pages 自定义域名；须在仓库 Settings / API 配置。见 [Configuring a publishing source — note on CNAME](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site#creating-a-custom-github-actions-workflow-to-publish-your-site)。
- 当前博客仓库 Pages API 中 `cname` 为 `null`，即仍走默认 `*.github.io`。

### 静态托管边界

- GitHub Pages 托管从仓库发布的静态站点（HTML/CSS/JS，可选构建流程）。见 [What is GitHub Pages?](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)。
- **不支持** PHP、Ruby、Python 等服务端语言。见 [Creating a GitHub Pages site — Static site generators](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site#static-site-generators)。
- 因此：完整 Next.js（需要 Node 服务的功能）不能原样跑在 Pages 上；若部署到 Pages，须使用静态导出等「纯静态产物」路径。Next.js 官方说明：`output: 'export'` 后可部署到任意能提供静态资源的主机，并指向 GitHub Pages 模板。见 [Next.js — Static Exports](https://nextjs.org/docs/app/guides/static-exports)。

### 入口文件

从分支/文件夹发布时，Pages 会查找 `index.html` / `index.md` / `README.md` 作为站点入口。见 [Creating a GitHub Pages site — Creating your site](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site#creating-your-site)。本仓库用 Actions 上传的是 Hugo 的 `public/` 构建产物，由工作流负责生成入口 HTML。

---

## 可行方案对比

以下区分「替换 / 链接 / 嵌入 / 反向部署」，且不声称官方未文档化的能力。

### A. 把 `github.io` 当作个人首页 URL（已成立）

- **做法**：对外把 `https://zemwang1230.github.io/`（或以后绑的自定义域名）当作主站入口；本地 `my-website` 可另部署或暂不对外。
- **效果**：满足「个人主页 URL」；当前根路径 UI 是 Hugo/PaperMod 博客首页，不是 Next 身份页。
- **代价**：与正在做的 Next 视觉品牌是两套站；不会自动同步。

### B. 把博客内容/站点变成 `my-website` 的首页 UI

- **做法（内容迁入）**：将 `content/posts` 等 Markdown 迁到 Next（例如 `app/articles` 或 MDX），在 Next 里渲染；**若把列表做成 `app/page.tsx`，会替换掉当前身份首页**。
- **做法（嵌入）**：用 iframe 嵌 `zemwang1230.github.io`——浏览器技术上可能，但跨站、滚动/SEO/品牌一体性差；**GitHub Pages 官方并无「嵌入为另一应用首页」的特性**，不宜当作推荐集成方式。
- **不做自动合并**：没有官方机制让 Hugo user site「成为」另一仓库 Next 应用的 `/` 路由。

### C. 首页链接到博客（并存）

- **做法**：保持 Hugo 在 user site；在 `my-website` 的 `SocialLinks` / `SiteDrawer`（已有 Publications/外链位）加上指向 `https://zemwang1230.github.io/` 的链接；Next 部署到别处（或以后作为 project site）。
- **效果**：身份首页与博客内容解耦；改动最小。
- **URL 关系**：两个入口，除非再用自定义域名做主站/子域分工（如 `www` vs `blog`）。官方支持为不同站点配置不同自定义域名类型，见 [About custom domains](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/about-custom-domains-and-github-pages)。

### D. 反向：把 `my-website` 部署到 `username.github.io`

- **含义**：让 Next（静态导出后的）产物成为 **user site 根路径**。
- **规则约束**：每个账号只有一个 user site；该仓库/URL 当前已由 Hugo 工作流占用。部署 Next 到同一 user site **会替换**现有博客根站内容（除非把博客改成 project site 子路径，或迁到子域）。
- **技术前提**：按 [Next.js Static Exports](https://nextjs.org/docs/app/guides/static-exports) 使用 `output: 'export'`，并避免文档列出的不兼容特性（默认 `next/image` loader、需服务端的 redirects/rewrites、Server Actions 等）；官方提到可参考 [nextjs/deploy-github-pages](https://github.com/nextjs/deploy-github-pages) 模板。
- **博客安置选项（概念层）**：
  1. 博客改挂 **project site**（另一仓库 → `https://zemwang1230.github.io/<repo>`）；
  2. 博客绑 **子域**自定义域名（如 `blog.example.com`）；
  3. 文章迁入 Next，不再单独跑 Hugo。

### E. 自定义域名统领（可选增强，非必须）

- 在 user site 上配置 apex/`www` 后，可用自有域名作为「唯一首页 URL」，仍指向同一套 Pages 内容。
- 若 user site 绑了域名，同账号未单独配置的 project sites 默认落在该域名下的子路径——规划多站时要读官方「跨仓库自定义域名」行为，避免意外改写 project site URL。

---

## 替换 vs 链接 vs 嵌入（对照表）

| 方式 | 个人首页 URL | Next `app/page.tsx` | 博客文章 | 主要风险/成本 |
| --- | --- | --- | --- | --- |
| 仅用现有 github.io | 已是博客站 | 不变（本地/另站） | 留在 Hugo | 两套品牌；Next 未占用主 URL |
| Next 首页外链博客 | 取决于 Next 部署在哪 | 保持身份页 | 仍在 Hugo | 双入口，需自己统一对外话术 |
| iframe 嵌入博客 | 取决于外层站 | 「看起来像」嵌了博客 | 仍在 Hugo | 非官方集成路径；体验/SEO 差 |
| 文章迁入 Next 的 `/` | 取决于 Next 部署 | **被博客列表替换** | 需迁移 | 丢失当前身份首页构图；工作量大 |
| 文章迁入 Next 的 `/articles` 等 | 同上 | 保持身份页 | 在 Next 内 | 与 drawer 规划一致；Hugo 可退役或只作备份 |
| Next 静态部署到 user site | 变为 Next | 成为根路径 UI | 须另迁或改子站 | **覆盖**现有 Hugo 根站；静态导出限制 |

---

## 推荐路径（基于事实，简短）

1. **若问题只是「有没有个人主页 URL」**：已经有——`https://zemwang1230.github.io/`。无需再「变成」user site。
2. **若问题是「想用现在做的 Next 身份页当对外第一印象，博客仍要在」**：优先 **链接并存**（Next 部署到独立主机或 project site；drawer/社交链到现有 Hugo user site）。成本最低，也不违反 Pages「一账号一个 user site」限制。
3. **若问题是「对外只能有一个根站，且根站必须是 Next」**：走 **静态导出 + 部署到 `ZemWang1230.github.io`（替换当前 Hugo 发布）**，同时把博客改为 project site、子域，或迁入 Next 的 `/articles`（与现有 `SiteDrawer` 规划对齐）。不要默认把整站博客塞进 `app/page.tsx` 替换身份英雄区。
4. **不推荐**把远程 Hugo 站 iframe 嵌进 Next 当「首页方案」——官方未提供该集成模型，也解决不了双栈维护问题。

---

## 来源列表

### GitHub 官方文档

- [What is GitHub Pages?](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)（含 user/project 类型、默认 URL、每账号一个 user site）
- [Creating a GitHub Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)（仓库命名、入口文件、静态生成器、无服务端语言）
- [Configuring a publishing source for your GitHub Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)（分支发布 vs Actions；CNAME 不会自动改域名设置）
- [About custom domains and GitHub Pages](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/about-custom-domains-and-github-pages)（域名类型；user site 域名对 project sites 的默认影响）

### 第一方仓库 / API / 线上站

- 仓库：https://github.com/ZemWang1230/ZemWang1230.github.io
- REST：https://api.github.com/repos/ZemWang1230/ZemWang1230.github.io
- Pages REST：https://api.github.com/repos/ZemWang1230/ZemWang1230.github.io/pages
- 配置与工作流源文件：`hugo.yaml`、`.github/workflows/hugo.yaml`、`.gitmodules`（经 Contents API 读取）
- 线上站点：https://zemwang1230.github.io/

### Next.js 官方文档

- [Static Exports](https://nextjs.org/docs/app/guides/static-exports)（`output: 'export'`、可部署到静态主机/GitHub Pages、不支持特性列表）
- 官方 Pages 部署模板（文档内链）：https://github.com/nextjs/deploy-github-pages

### 本地项目（对照，非 GitHub 声明）

- `/Users/wangzheming/Desktop/ZEM/my-website/app/page.tsx`
- `/Users/wangzheming/Desktop/ZEM/my-website/app/layout.tsx`
- `/Users/wangzheming/Desktop/ZEM/my-website/components/SiteDrawer.tsx`
- `/Users/wangzheming/Desktop/ZEM/my-website/package.json`
