<div align="center">
  <img src="assets/logo.svg" alt="Antigravity Image Annotator" width="88" height="88" />
  <h1>Antigravity Image Annotator（反重力图片 / PDF 标注插件）</h1>
  <p><strong>专为 Google Antigravity 打造的交互式图片、多页 PDF 与多图批量打包标注 MCP App 插件</strong></p>
  <p>
    <a href="./README.md">English</a> | <strong>简体中文</strong>
  </p>
  <br />
  <img src="assets/screenshots/demo-batch-zh.png" alt="Antigravity Image Annotator — 多图打包批量标注主界面" width="960" />
</div>

---

做设计、建筑/室内渲染、展板排版、UI 走查或 AI 生图迭代时，用文字描述“左边第二根柱子后面那块木格栅颜色太暗”既费时又容易说偏。**Antigravity Image Annotator** 把类似 Codex 的直观圈点体验带入 **Google Antigravity** 的右侧辅助面板与全屏视图，支持单图精修、多页 PDF 批注以及**多图一键打包批量改图**。

## 📸 效果图演示

### 1. 多图 / 多页一键打包批量标注（`v0.4.0` 新增）
一次审阅多张效果图或 PDF 多页图纸时，只需逐张圈点标注（或直接多选文件、多图拖入、点左侧工作区 **`+`** 加入队列），画板底部自动展开 **多图打包清单**。随时点缩略图切换回修、勾选要发送的项，写一句整体修改要求，点击 **「📎 打包附到输入框 (N)」** 或 **「🚀 打包发送 (N)」** 即可让 AI 按图逐条批量修改！

<p align="center">
  <img src="assets/screenshots/demo-batch-zh.png" alt="多图打包批量标注 — 简体中文浅色界面" width="900" />
</p>

### 2. 离线多页 PDF / CAD 图纸批注 + 深色主题自动适配
全离线解析多页建筑图纸与展板 PDF，支持每页独立保存矢量草稿、顶部已标页码快捷跳转（`P1(2)`、`P2(3)`）、**「高清」渲染切换**（清晰看清 CAD 细小字号）、深浅色主题自动同步，以及跨页 PDF 直接打包发送。

<p align="center">
  <img src="assets/screenshots/demo-pdf-dark.png" alt="离线多页 PDF 图纸标注 — 深色主题" width="900" />
</p>

### 3. UI / 平面设计稿精准走查与行内批注
使用方框、箭头、编号图钉（`①②③`）和涂抹重绘蒙版直接圈出界面问题，底部浮窗随时编辑修改说明，绝不污染原图底图。

<p align="center">
  <img src="assets/screenshots/demo-ui-review.png" alt="UI 设计稿精准走查与行内批注编辑" width="900" />
</p>

### 4. 中英文双语界面一键切换
自动跟随反重力客户端语言，记住个人偏好，工具栏右侧随时点击 **`EN` / `中文`** 秒切。

<p align="center">
  <img src="assets/screenshots/demo-batch-en.png" alt="英文双语界面与多图批量打包" width="900" />
</p>

---

## ✨ 核心特性

- **基于反重力官方 `MCP App` 架构（零运行时依赖）**：采用 `@modelcontextprotocol/sdk` + `@modelcontextprotocol/ext-apps`，内置预编译单文件服务端（`dist/server.mjs`）与离线单文件画板（`dist/app.html`），**无需 `npm install`、不依赖 `sidecar_sdk`、无需开启任何调试端口**，完美支持 Windows 中文路径与深浅色主题自动同步。
- **📦 多图 / 多页打包批量标注（批量改图神器）**：
  - 支持一次多选/多拖入本地图片，或在左侧工作区缩略图栏点 **`+`** 快捷加入队列，也支持自由切换不同图片或 PDF 不同页码——**只要画了标注就会自动加入「多图打包清单」**。
  - 支持勾选/取消勾选、点击任意卡片无缝切回二次修改、图片与 PDF 混合打包（例如 2 张室内渲染图 + 2 页施工平面图一起打包）。
  - 导出时采用逐张流式渲染 + 自动分片传输，高清 4K 大图也能稳定打包，生成独立的批量目录（含每张图的无损三件套、`batch.json` 与按 `图 1 / 图 2 / ...` 分组的结构化 `batch.md`），AI 收到后直接按图逐条改图。
- **同时支持图片与离线多页 PDF**：
  - 支持 `PNG / JPG / WebP / GIF / BMP` 与**多页 `PDF`**（离线内置 `pdfjs-dist` 兼容构建与完整中文 `cmaps` / 标准字体，零外网 `fetch`，100% 满足 `default-src 'none'` 严格 CSP）。
  - 超过 5 MB 自动分片传输，20~100 MB 的 A1 展板正图与几十页 CAD 图纸合集均可稳定载入。
  - 顶部 PDF 翻页栏支持 `◀`/`▶`、输入页码跳转、快捷键 `[`/`]` 或 `PageUp`/`PageDown`、**「高清」模式切换**、**每页独立保存草稿**以及已标页码快捷跳转标签（如 `P1(2)`）。
- **省心秒开与多种导图方式**：
  - **`/mark` 超短斜杠命令**：在对话框里敲 `/mark` 回车，自动弹出右侧标注画板并直接载入刚刚生成或提到的单张或多张图片/PDF。
  - **出图自动推送联动**：内置 `rules/AGENTS.md`，在视觉设计/生图迭代过程中，AI 出完新图（单张或多张方案）可直接推到右侧画板就绪，免去手动找图。
  - **内置缩略图工作区侧栏**：画板左侧自带按最新修改时间排序的真实缩略图文件栏，**左键按住任意条目往右边画布一拖即画**（单击秒开，点 `+` 加入批量清单），完全不受跨源 iframe 拦截。
  - **系统文件夹直接拖入 + 智能 `Ctrl+V`**：支持从桌面 / Windows 资源管理器 / macOS Finder 直接拖入单张或多张图片/PDF，也支持 `Ctrl+V` 直接粘贴截图、PDF 或复制的文件路径。
- **顺手的矢量标注工具集**：
  - `V` 选择并拖动已有标注 · `P` 自由画笔圈选 · `R` 矩形框 · `O` 椭圆圈选 · `A` 箭头指向 · `N` 自动递增编号图钉（`①②③` + 快捷批注）· `T` 文字批注 · `M` 涂抹重绘蒙版（自动同步导出黑白 `mask.png`）。
  - 双层高对比度描边（暗部夜景渲染与白底 CAD 图纸均清晰醒目）、滚轮以鼠标为中心缩放、`Space` 拖动画布、`Ctrl+Z`/`Ctrl+Y` 撤销重做。
- **专为 AI 改图优化的“无损三件套”输出**：
  - 绝不覆盖原图，导出时自动为每张图生成 **干净原图路径 / 该页干净 PNG**（防止红圈被误画进重绘结果）+ **高清标注合成图** + **结构化 ①②③ 归一化坐标清单**（及可选 **黑白 Mask**）。
  - **📎 附到输入框 / 打包附到输入框（`updateModelContext`）**：在聊天框上方挂出标注胶囊（Pill），继续补充文字后一并发送。
  - **🚀 直接发送 / 打包发送（`sendMessage`）**：直接把单图或多图批量标注包发进当前对话，触发 AI 立即按图按编号响应。

---

## 📦 快速安装（开箱即用，无需 `npm install`）

仓库中已内置预编译产物（`dist/server.mjs`、`dist/app.html`、`dist/pdf-assets/`），直接克隆到反重力插件目录即可生效：

### Windows (PowerShell)
```powershell
git clone https://github.com/cokecell/antigravity-image-annotator.git "$env:USERPROFILE\.gemini\config\plugins\image-annotator"
```

### macOS / Linux
```bash
git clone https://github.com/cokecell/antigravity-image-annotator.git ~/.gemini/config/plugins/image-annotator
```

启用后即可使用：
- 在对话输入框输入 **`/mark`** 回车快速唤起；
- 或在反重力右侧辅助面板点 **`+` → 图片标注**；
- 或在左侧主导航栏点击 **图片标注**（全屏大图模式）。

> **关于拖拽的说明**：由于反重力客户端将所有 `MCP App` 隔离在跨源安全沙箱 `<iframe>` 内，浏览器底座会阻止直接从反重力自带左侧栏/聊天链接向插件跨框拖拽（出现 `🚫` 图标）。推荐直接从 **桌面 / Windows 文件夹**拖入（支持一次拖多张）、从插件内置的 **左侧缩略图「工作区」栏**拖到右侧画布、使用 **`Ctrl+V`** 粘贴，或在对话中直接输入 **`/mark`** 一键载入。

---

## ⌨️ 快捷键一览

| 快捷键 | 功能 |
| :--- | :--- |
| `V` / `P` / `R` / `O` / `A` / `N` / `T` / `M` | 选择 / 画笔 / 方框 / 椭圆 / 箭头 / 编号图钉 / 文字 / 涂抹蒙版 |
| `Ctrl+V` | 粘贴剪贴板截图、PDF 或复制的文件路径 |
| `滚轮` | 以鼠标指针为中心缩放画布 |
| `按住 Space + 拖动` / `中键拖动` | 平移画布 |
| `0` / `1` | 适应窗口 / 100% 原图比例 |
| `[` `]` 或 `PageUp` `PageDown` | PDF 上一页 / 下一页 |
| `Ctrl+Z` / `Ctrl+Y`（`Ctrl+Shift+Z`） | 撤销 / 重做 |
| `Delete` / `Backspace` | 删除当前选中的标注 |

---

## 🛠️ 本地开发与测试

```bash
npm install
npm run typecheck
npm run build
npm test
```

Windows 本地开发可使用脚本通过 NTFS 目录联接（Junction）挂载到本机反重力插件目录：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install-local.ps1
```

## 📄 开源协议

[MIT](./LICENSE)
