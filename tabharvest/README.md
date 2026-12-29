# TabHarvest 标签收割机 v1.9.0

把一堆标签页一键收割成 Markdown 清单 / 本地会话，顺手关掉重复页。面向学生、研究者与囤标签党，适用于 Edge / Chrome（Manifest V3）。

## 功能

- 打开 popup 即列出标签页，顶部显示标签总数、重复数、窗口数，支持「当前窗口 / 全部窗口」切换。
- 「标签统计」面板（纯 CSS 图表）：重复率（重复标签 ÷ 当前范围标签数，进度条显示，有重复时高亮）、域名排行前 5 与会话标签数前 5 横条图（域名口径与「按域名分组」一致——www 剥离、`chrome://` 等内部协议单独计数、无法解析或空 URL 归入「其他」；会话按标签数从多到少），随范围切换、会话增删与语言切换实时刷新。
- 搜索框按标题或 URL 实时过滤；点击任意行激活并聚焦该标签页。
- 键盘操作：全局快捷键 `Alt+Shift+T`（macOS `Ctrl+Shift+T`）打开弹窗；弹窗内 `/` 聚焦搜索、`↑`/`↓` 在标签行间移动焦点、`Home`/`End` 跳到首尾行、`Enter` 激活所选标签、`Esc` 清空搜索或取消两步确认。
- 无障碍：全部控件带 aria-label（中英随语言切换）、切换类按钮带 `aria-pressed` 状态、统计与提示走 `role="status"` / `aria-live` 播报、焦点轮廓清晰可见；支持系统「高对比度」偏好（`prefers-contrast: more`）与 Windows 强制颜色模式（`forced-colors`）。
- 「按域名分组」开关：开启后标签清单按域名分组显示（内部协议如 `chrome://` 单独成组，无法解析的归入「其他」，域名按字母序排列），分组结果同时作用于界面与导出；开关状态持久保存。
- URL 规范化去重：移除 hash、移除 `utm_*` / `fbclid` / `gclid` 等追踪参数、统一尾斜杠、host 小写，保留其它 query 参数。重复行有醒目标记。
- 「关闭重复页」：保留每组第一个，两步确认后关闭其余重复页；绝不关闭 pinned 标签页，固定重复页会保留并在界面与结果 toast 中说明计数。
- 「复制 Markdown」：复制为 `- [标题](URL)` 清单，标题中的 `[]` 正确转义。
- 「导出文件」：三种格式可选——Markdown `tabharvest-YYYYMMDD-HHmm.md`（含标题、导出时间、分组清单）、JSON `tabharvest-*.json`（含 app/导出时间/范围/计数/分组的结构化数据）、纯文本 `tabharvest-*.txt`（`标题 (URL)` 行 + `[分组]` 标头）。
- 「设置」区：三个导出偏好（默认导出格式 md / json / txt，作用于「导出文件」与会话导出；「复制 Markdown」始终为 Markdown、是否在复制与导出中包含固定标签页、导出去重策略（保留全部 / 按网址去重，口径与重复检测一致）；三项均持久保存，后两项统一作用于「复制 Markdown」「导出文件」与会话导出，默认值与旧行为一致（含固定页、不去重），外加「界面主题」选项（见下）。
- 「保存会话」：保存到 `chrome.storage.local` 的 `sessions` 数组（含 `id` / 名称 / 时间 / `tabs[{title,url}]`），上限 50 个；会话区支持按名称或网址实时搜索过滤、在新窗口恢复（自动过滤 `chrome://` / `edge://` / `about:` 等不可恢复 URL 并提示跳过数）、按所选格式导出该会话、两步确认删除。
- 「导入会话」：粘贴 Markdown 链接清单（`- [标题](网址)`，兼容 `*` / 数字列表与裸 URL 行）或 TabHarvest 导出的 JSON（导出信封 / 会话数组 / 单个会话 / 纯标签数组四种形状）导入为本地会话；解析结果逐条清洗校验，空内容与无法识别的格式给出专门错误提示，超出 50 个上限自动截断并提示保留数量。
- 性能与健壮性：500+ 大批量标签秒级处理（1200 标签查重约 7ms，测试验证）；搜索输入按 `requestAnimationFrame` 合帧渲染，连续输入不重复刷列表；批量关闭重复页失败时自动逐个重试并汇报真实数量；恢复会话在整窗创建失败时回退为「先开窗 + 分批（每批 50）建标签」，逐个统计成功数；从 storage 读入的会话数据经 `validateSessions` 清洗，损坏条目自动丢弃；存储配额超限（`QUOTA_BYTES` / 写入次数超限）给出专门提示。
- 中 / 英切换，默认中文，语言偏好存 storage；所有可见文案统一走 `extension/i18n.js` 字典。
- 演示模式：直接用浏览器打开 `extension/popup.html` 即可预览（无 `chrome.*` API 时自动启用），内置示例标签与会话，复制 / 导出 / 会话保存删除可用，关闭标签与恢复会话仅 toast 提示。
- 界面宽度 380px、最大高度 600px 内部滚动；界面主题三选：「跟随系统」（默认，跟随 `prefers-color-scheme` 实时切换）、「浅色」、「深色」，手动选择写入 storage 持久保存，下次打开直接生效；主色为沉稳绿色；无远程字体 / CDN / 图片，图标为内联 SVG 或本地 PNG。

## 目录结构

```
extension/
  manifest.json      # MV3 清单，仅 tabs + storage 权限
  popup.html         # 结构与内联 SVG
  popup.css          # 380x600 自适应深浅色样式
  popup.js           # 交互控制器
  lib.js             # UMD 核心逻辑（浏览器与 Node 共用）
  i18n.js            # 中英文案字典
  icons/             # 16/32/48/128 PNG 图标
tests/
  lib.test.js        # 核心逻辑单元测试（零依赖）
  demo-smoke.test.js # 演示模式 DOM 冒烟测试（零依赖）
  a11y.test.js       # 无障碍静态校验：ARIA、快捷键、高对比 CSS、i18n 键完整性（零依赖）
  stress.test.js     # 压力测试：大批量标签性能、数据清洗、配额识别（零依赖）
tabharvest-1.9.0.zip # 上架包，zip 根部即 manifest.json
screenshots/         # 截图占位目录，见下文「截图」一节
```

## 安装指南

### 方式一：加载已解压目录（推荐，便于开发调试）

1. Edge / Chrome 打开 `edge://extensions` 或 `chrome://extensions`，开启「开发者模式」。
2. 选择「加载已解压的扩展程序」，选中 `extension/` 目录。
3. 点击工具栏图标（或按 `Alt+Shift+T`）打开 popup。

### 方式二：安装上架 zip 包

1. 下载 `tabharvest-1.9.0.zip`，解压到一个**固定不移**的目录（勿解压后删 zip 即走，浏览器会引用该目录）。
2. 同方式一开启「开发者模式」→「加载已解压的扩展程序」→ 选中解压出的文件夹（根部即 `manifest.json`）。

### 方式三：审查界面（无需浏览器扩展环境）

直接双击 `extension/popup.html` 即可进入演示模式预览全部界面与交互；演示模式使用内置示例数据，复制 / 导出 / 会话保存删除可用，关闭标签与恢复会话仅 toast 提示。

## 截图

上架与宣传用截图存放在 `screenshots/`（占位目录，实际截图尚未生成，状态见 `TEST-REPORT.md`）。拍摄方式：开发者模式加载 `extension/`，或直接打开 `extension/popup.html` 进入演示模式，把窗口调到 380×600 后截图。

| 占位文件 | 内容 | 语言 / 主题 |
| --- | --- | --- |
| `screenshots/popup-demo.png` | 演示模式主界面：顶部统计（6 / 3 / 1）、标签清单、重复与固定标记、操作按钮、会话区 | 中文 / 浅色 |
| `screenshots/popup-demo-en.png` | 切换英文后的同一界面 | English / Light |
| `screenshots/popup-demo-dark.png` | 深色模式下的 popup（系统主题设为 Dark，或在设置中手动切换「深色」） | 中文 / Dark |
| `screenshots/popup-all-windows.png` | 「全部窗口」分组清单与搜索过滤效果 | 中文 / 浅色 |

截图清单与画面要求详见 `STORE-LISTING.md` 第 8 节。

## 自测

```sh
node tests/lib.test.js
node tests/demo-smoke.test.js
node tests/a11y.test.js
node tests/stress.test.js
python3 -m json.tool extension/manifest.json > /dev/null
unzip -l tabharvest-1.9.0.zip
```

## 权限说明

仅申请 `tabs` 与 `storage`：
- `tabs`：读取当前/全部窗口标签的标题与 URL、激活标签、关闭重复标签。
- `storage`：保存语言偏好、导出偏好设置与本地会话列表。

文件下载通过 Blob + `URL.createObjectURL`，复制通过 `navigator.clipboard`（含 `execCommand` 回退），均不需要额外权限。无 `host_permissions`、无 `content_scripts`、无 `background`、无网络请求。

## 出处

结构思路参考 `llagerlof/fresh-chrome-extension`（MIT，<https://github.com/llagerlof/fresh-chrome-extension>）的极简 MV3 popup 结构；本产品全部代码原创重写，未复制其源码，不使用 React 或任何构建链。详见 `CREDITS.md`。
