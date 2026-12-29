# Naiwa Stack / 奶蛙叠塔

一个单文件、零依赖的 HTML5 一键叠塔街机小游戏，适合 itch.io 网页嵌入或直接双击 `index.html` 游玩。

## 怎么玩 / How to Play

- 方块在塔顶上方左右滑动，碰到两端边界会反弹折返、无限来回，直到你点击画面、轻触屏幕或按 `Space` 放下方块；方块滑出边界本身不会结束游戏。
- 超出塔身的部分会被切掉并带重力旋转下落；只有放下方块时与塔顶完全没有重叠（零重叠）才游戏结束。
- 中心误差 ≤ 6px（随屏幕缩放）判定 **PERFECT**：自动吸附、连击计数、粒子效果；每连续 3 次 PERFECT 方块略微变宽（不超过初始宽度）。
- 分数 = 叠放的层数（高度），随高度逐渐加速，镜头平滑上移，天空随高度从晴日渐变到黄昏。
- 最高分保存在浏览器 `localStorage`。

### 操作 / Controls

| 操作 | 键盘 | 触屏 / 鼠标 |
| --- | --- | --- |
| 开始 / 放置方块 | `Space` / `Enter` | 点击或轻触画面 |
| 暂停 / 继续 | `P` / `Esc` | 右上角暂停按钮 |
| 静音 / 取消静音 | `M` | 右上角喇叭按钮 |
| 重新开始 | `R` | 右上角重开按钮 / 结算页「再来一局」 |

界面按钮不会触发方块下落；状态切换后有约 250ms 输入锁定，避免同一次点击既开始又放置。支持 `prefers-reduced-motion`（关闭震动与减少粒子）。

## 本地运行

直接双击 `index.html` 即可，无需服务器、无需联网。

## 测试

```sh
node tests/game.test.js
node tests/smoke.test.js
```

两套测试均零依赖（仅 `node:assert` / `node:vm`）：`game.test.js` 提取 `index.html` 的 `<script id="naiwa-pure">` 纯逻辑块做 16 项单元测试；`smoke.test.js` 用确定性的 DOM/canvas/WebAudio stub 提取并运行两段内联脚本，手动驱动 `requestAnimationFrame` 与 `performance.now`，完整走一遍开局、反弹、放置、暂停/继续、静音、重开、漏接结算与再开（10 项检查）。结果见 `TEST-REPORT.md`。

## 上传到 itch.io

1. 打开 itch.io → **Create a new project**，填写标题 `Naiwa Stack / 奶蛙叠塔`，直接上传 `naiwa-stack-itch.zip`（zip 根部仅 `index.html`，符合 HTML5 上传要求），或单独上传 `index.html`。
2. 在 **Project settings** 中勾选 **This is a HTML5 game**；嵌入方式选择 `Embed in page`（推荐，支持桌面与移动端自适应），也可选 `Downloadable` 允许离线下载。
3. 设置 **Viewport / Dimensions**：建议勾选「自动适配 / responsive」，或填入 `Width: 640, Height: 900` 作为默认框架尺寸；页面使用 `100% x 100%` 画布，会自适应容器。
4. 分类选 `Arcade` / `Casual`，加上 `singleplayer`、`one-button`、`arcade` 等标签；把 `STORE-LISTING.md` 的标题、简介、标签复制到 itch.io 表单（中英文可分别填在描述里）。
5. 上传封面图 `cover.png`（630×500，可用 `python3 tools/make_cover.py` 重新生成），并可将 `CREDITS.md` 中的说明作为项目描述附注。
6. 点击 **Save & View Page** 试玩，确认移动端触摸与键盘均可正常操作后发布。

> 本项目无任何外部资源请求（无 CDN、无字体、无图片、无音频文件），可安全在 itch.io 沙盒 iframe 内运行。
