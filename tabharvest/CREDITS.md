# Credits / 出处说明

## 结构思路来源

- `llagerlof/fresh-chrome-extension` — MIT License — <https://github.com/llagerlof/fresh-chrome-extension>
  - 参考点：极简 Manifest V3 popup 结构（根部 `manifest.json` + `popup.html` + 脚本文件、无构建链、无框架）。
  - **本产品全部代码（HTML、CSS、JavaScript、图标、测试与文档）均为原创重写，未复制、未改写该仓库的任何源码，也未打包其任何文件。**
  - 未使用 React、Vite、Webpack 或其它模板/构建链，不声称使用了任何未实际使用的模板。

## 本地生成内容

- `extension/icons/icon16.png`、`icon32.png`、`icon48.png`、`icon128.png`：使用本机 Python Pillow（PIL 10.2.0）通过几何绘制脚本生成，绿色圆角方底 + 白色麦穗图形，四尺寸由同一 512×512 画布等比缩放。
- 内联 SVG 图标（popup 品牌图形、标签行图标）：原创手写几何路径。

## 运行时依赖

- 无第三方运行时依赖，无远程字体、CDN、图片或脚本。
- 测试使用 Node.js 内置 `node:assert/strict`（零依赖）。
