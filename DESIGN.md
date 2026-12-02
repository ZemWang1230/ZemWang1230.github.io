---
name: Zem Wang
description: 以行星轨道环呈现工程经历，以随系统明暗切换的单栏版面阅读技术文章。
colors:
  signal: "#eabe7e"
  space: "#0a1116"
  space-ink: "#f3f1e9"
  space-muted: "#b6c1c3"
  space-line: "#3a474c"
  paper: "#f8f7f2"
  ink: "#232b30"
  muted: "#515d64"
  line: "#c9cac4"
  code-bg: "#eeeee8"
  accent: "#804b20"
  paper-dark: "#11181d"
  ink-dark: "#eef0ea"
  muted-dark: "#b5c1c3"
  line-dark: "#3e4b51"
  code-bg-dark: "#1c282e"
typography:
  display:
    fontFamily: 'Geist, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'
    fontSize: "clamp(4.2rem, 8.6vw, 6rem)"
    fontWeight: 530
    lineHeight: 0.96
    letterSpacing: "-0.04em"
  headline:
    fontFamily: 'Geist, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'
    fontSize: "clamp(2.1rem, 4.5vw, 4.2rem)"
    fontWeight: 570
    lineHeight: 1.12
    letterSpacing: "-0.038em"
  body:
    fontFamily: 'Geist, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'
    fontSize: "clamp(1rem, 1.15vw, 1.1rem)"
    fontWeight: 400
    lineHeight: 1.83
  label:
    fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Consolas, monospace'
    fontSize: "12px"
    lineHeight: 1.5
rounded:
  orbit: "50%"
spacing:
  gutter: "clamp(20px, 5.2vw, 88px)"
components:
  menu-button: { width: "44px", height: "44px" }
  search-field: { padding: "0 18px" }
  station-entry: { textColor: "{colors.space-ink}", padding: "2px 0" }
  beacon-name: { textColor: "{colors.space-ink}", padding: "6px 12px" }
  station-switcher: { textColor: "{colors.space-muted}" }
---

# Zem Wang 个人博客设计规范

## Overview

**轨道空间站**

四个项目共用一座环绕地球的空间站。窗后的人影、码头的起重机和远处的环体交代了尺度。阅读区用单栏文字和细分隔线组织长文。

- 开场与星图共用同一根闭合环梁，由 Mitsuba 离线渲染。四站保留原有舷窗，通过带法兰的套管接入环梁。站名和操作提示由网页排版。
- 四个项目各有一幅专为手机竖屏绘制的舱内图，画幅约为 4∶5。开场按视口和屏幕密度选择 AVIF、WebP 或 JPEG。

原画、导出规格和文件对应关系见[开场制作记录](design/opening/provenance.json)及[港站素材清单](design/orbit/sources.json)。

## Colors

开场深空的底色为 `#04070a`，轨道页头、项目说明和星图标题区使用深蓝黑底（`space`）。暖白用于标题，蓝灰用于说明，琥珀色（`signal`）标出站号、方向箭头、当前选项与键盘焦点。

**阅读区跟随系统明暗。** 首页文章区、文章正文、归档、系列和标签共用阅读主题。

浅色用暖纸底与棕色链接。深色覆盖 `paper`、`ink`、`muted`、`line`、`code-bg` 五个角色，取值见上方同名的 `-dark` 项，链接及焦点的 `accent` 改用与 `signal` 相同的琥珀色。代码、引用和表格沿用阅读主题。[全局颜色](app/globals.css) · [正文样式](app/reading.css)

## Typography

本地 Geist 排作者名、项目名和正文，中文由系统无衬线字体回退。JetBrains Mono 排日期、站号与代码，两套 WOFF2 均为拉丁字形。首屏署名用 `display`，手机字号改为 `clamp(3.65rem, 15vw, 5.6rem)`。文章页标题用 `headline`，正文用 `body`，段间距为 1.05em。

## Layout

首页首屏固定在一个视口内。自然滚动沿同一根黑色窗框斜撑从舷窗拉到港站中景，再拉远到完整环体。镜头平移和对数缩放在中景两侧使用相同的切线，经过中景时速度连续，反向滚动可循原路返回。桌面额外滚动 1.35 个视口高。手机压缩为舷窗、全环两幕，额外滚动 0.9 个视口高。宽度不超过 700px，或横屏触控设备无悬停且高度不超过 500px 时，走两幕路径。[滚动与站标配置](config.yaml)

全环之后先读到 HashKey Chain 的职位，再依次经过四处外港，最后进入文章列表。外港在桌面交错排列图文，在手机上先图后文。轨道内容区最宽 1512px。文章正文最宽 76ch，手机两侧各留 18px。文章目录在 1400px 起固定于左侧，更窄时收进正文前的折叠目录。

## Elevation & Depth

开场和星图的地球取自 Apollo 17 乘组拍摄的同一张照片（NASA/JSC，AS17-148-22727）。照片经旋转配准，按画面左上方的画外光源调整曝光。开场从底到顶依次叠放静止的深空、完整远半环、带透明背景的地球照片、近侧环梁与站房。Pages 提供静态图层，浏览器随滚动合成，首尾停点显示完整静帧。[地球照片与调光参数](design/opening/photography/source.json) · [环梁结构与相机](design/opening/fabricated-ring/README.md)

首屏图像边缘加暗以托住署名。文章条目和站点用单像素分隔线，浮在内容上的搜索面板使用柔和投影。

## Shapes

**地球按单一半径等比缩放。** 有限距离的针孔透视使环梁上相同规格的构件近大远小。屋面板由同轴圆弧和径向分缝围成，窗列沿固定截面的玻璃压条排布。

页头标记是一道倾斜的椭圆和一个取当前强调色的圆点。站标沿细引线落到具体停靠口，标签、图片和搜索框用直角矩形。

## Components

**站标按画幅定位。** 独立星图从完整环体开始。宽幅为 3∶1，竖幅为 934∶1685。两幅原画各用一组百分比坐标，四条引线都落在对应站点的实体结构上。竖幅 HTP 的落点在左下方轨道梁上。

点击或用键盘激活站标后进入舱内。全景和站内共用位置固定的四站切换栏。下一张图解码完成后交接，当前站以琥珀色底线标出。方向键可选站，Esc 返回全景并恢复焦点。每站可通过 `/experience/#项目ID` 直达。[项目与舱室](lib/experience.ts)

| 站标 | 项目 ID | 舱内镜头 |
| --- | --- | --- |
| 01 HTP | `htp` | Trading hall · 交易大厅 |
| 02 TRADEGO | `tradego` | Cargo registry · 货运登记处 |
| 03 LUXRWA | `luxrwa` | Asset vault · 资产库 |
| 04 TIMELOCK | `timelock` | Execution control · 执行控制室 |

减少动态效果时，首页在一个视口内直接显示静态全环图，取消滚动镜头和进度线。星图仍可点选、切站和返回，画面直接切换。[轨道与动态样式](app/orbit.css)

## Do's and Don'ts

- 更换全景图时，分别在横幅和竖幅上核对四个站标的落点。
- 避免让滚动自动触发进舱。读者可绕过星图，从首页的进站链接直接打开项目。
