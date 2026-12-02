# Zem Wang · Orbital Ring

个人博客和项目经历，使用 Next.js 静态导出到 GitHub Pages。首页随滚动揭示轨道环，独立星图允许自由选站，文章和代码跟随系统明暗。

## 本地运行

安装 Docker、Docker Compose 和 Make。运行 `make up` 后打开 [本地站点](http://127.0.0.1:4173/)。默认端口可直接使用，需要改端口时将 `.env.example` 复制为 `.env` 并设置 `BLOG_PORT`。

| 命令 | 用途 |
| --- | --- |
| `make up` | 构建并启动开发容器，在后台运行，等待 healthcheck 通过。 |
| `make preview` | 构建、检查并在同一端口提供实际的 `out/` 静态站点。 |
| `make check` | 在独立构建层运行项目检查、生产构建与导出校验。 |
| `make logs` | 查看容器日志。 |
| `make down` | 停止项目并删除容器和网络，保留构建缓存卷。 |
| `make delete` | 删除本项目容器、网络与命名卷。 |
| `make content <slug>` | 用现有文章模板创建 Markdown 文章。 |

## 内容与场景

文章保存在 `content/articles/<slug>/index.md`，图片放在同级 `images/` 下。容器默认按 `Asia/Shanghai` 写入文章时间，可通过 `BLOG_TZ` 调整。开发和生产构建都会同步文章图片并生成搜索索引。正文链接、中文小节锚点、归档、系列和标签均可直接访问。

职位、项目名、说明和实际项目链接统一维护在 `lib/experience.ts`。首页 `/#project-luxrwa` 定位港站，`/experience/#luxrwa` 直接打开项目内景。星图内换站会更新当前链接。从首页出发再返回，会恢复原站的滚动位置。

首页的舷窗、港站、全环来自同一套离线三维梁体和配准舱体。桌面母版为 2880 × 1801，手机首尾母版为 1344 × 2912。浏览器按屏幕密度选图，近景细节、远弧与行星各自等比移动。开场入口先抵达全环，再进入职位。四个舱室为手机另备 1344 × 1679 的取景。

地球使用 Apollo 17 的 AS17-148-22727 实拍，经过镜头滚转与定向曝光处理。原始扫描、摄影机、离线制造源和许可记录都在仓库中。[NASA 原照](https://science.nasa.gov/resource/the-blue-marble/) · [摄影来源](design/opening/photography/source.json) · [环梁制作](design/opening/fabricated-ring/README.md) · [站体配准](design/opening/registered/provenance.json) · [舱内源图](design/opening/mobile-rooms/sources.json)

调整镜头停点和四个站标使用 `config.yaml`。更新制作母版后，`npm run art:opening` 生成浏览器实际使用的照相底、细节图、遮罩和 AVIF、WebP、JPEG。普通开发和 Pages 构建直接读取已提交的静态资产。

## 发布与验证

GitHub Actions 在面向 `main` 的 PR 上使用 Node 22 运行 `npm ci`、`npm run check`、`npm run build`、`npm run check:export` 及 Chromium 交互回归。推送到 `main` 或手动触发时，检查通过后上传并部署 `out/`。见 [Pages 工作流](.github/workflows/nextjs.yml)。

可在本地静态构建完成后执行 `npx playwright install chromium` 和 `npm run test:orbit`。脚本自行启动回环地址的静态服务器。要复测已运行的静态预览，可设置 `ORBIT_TEST_URL`，例如 `http://127.0.0.1:4173`。安装 Playwright WebKit 后，设置 `ORBIT_BROWSER=webkit` 可以复测另一种浏览器引擎。回归覆盖滚动拉远、直接进站、换站、错误与重试、浏览器返回、中文锚点、系统主题与搜索。

查看[两轮交互复查](design/interaction-review.md)可核对来源像素、慢加载、换站、列表返回、搜索和章节定位的验收方法。
