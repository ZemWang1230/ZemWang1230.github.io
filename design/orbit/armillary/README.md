# LuxRWA 黄铜浑仪

横版展厅和手机竖版采用同一个可转动的仪器模型。黄铜子午圈、地平圈、斜环与内框各自在一个平面内整周车削，环带有宽度、倒角和刻度。相邻环在两平面的交线处有一对同轴销。铜地球是球体，南北轴穿过球心。支座落在原展厅的底盘上。两张母图中的仪器均以等比缩放安装。[横屏全景和浑仪细节的前后对照](roundness-review.webp)

球面刻纹使用 Natural Earth 的 1:110m 陆地数据。黄铜借用实拍 HDR 全景中的窗光、工作灯与暗部反射，展厅顶部另有一组冷色面光。光照素材只在建模时使用。[Natural Earth 陆地数据](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/) · [公共领域说明](https://www.naturalearthdata.com/about/terms-of-use/) · [Workshop HDRI，Dimitrios Savva 摄影、Jarod Guest 处理](https://polyhaven.com/a/workshop) · [CC0 许可](https://polyhaven.com/license)

两幅原展厅来自提交 `4fdfab911afe2db8db6964493bdec5dd119aa0d4`。ImageGen 为原仪器遮挡的展墙补了两块局部底片，按各自的原图坐标合成。横版取样框为 `(464, 262, 320, 320)`，竖版为 `(29, 735, 352, 352)`。人物、台座、相邻展品和视角均来自原母图。模型由 Mitsuba 在 2048 × 2048、每像素 96 次采样下离线渲染。[模型和合成代码](build.py)

在仓库根目录依次运行以下命令，脚本会生成横竖母版、网页 WebP、JPEG 后备图和对应的校验记录。两组图分别进入 `public/orbit` 和 `public/opening`。

```sh
uv run design/orbit/armillary/build.py --view wide
uv run design/orbit/armillary/build.py --view phone
```
