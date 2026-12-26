# Antigravity Image Annotator（反重力图片标注插件）

一款专为 **Google Antigravity** 设计的交互式图片圈点标注 `MCP App` 插件。面向 AI 生图、设计渲染、UI 评审和日常截图反馈场景——在反重力侧边栏或全屏画板中直接拖入、粘贴或打开图片，圈一笔、标个 ①②③，一键附到对话框或发给 AI，省去大段描述位置的打字时间。

## ✨ 核心特性（v0.2）

- **基于官方 `MCP App` 标准**：纯 Node.js + 单文件 HTML5 Canvas + 离线内置 PDF.js（含中文 CMap 字体支持），**零运行时依赖**、不依赖 `sidecar_sdk`、完美支持 Windows 中文路径与深浅色主题自适应。
- **同时支持图片与多页 PDF**：
  - 支持 `PNG / JPG / WebP / GIF / BMP` 及**多页 `PDF`**（图纸/展板/方案合集自动适配高清渲染，支持翻页、跳页、高清模式切换、每页独立保存标注草稿与已标页码快捷跳转）。
- **多种快速导图方式**：
  - 直接从**反重力工作区 / 资源管理器 / 聊天图 / 内置工作区抽屉**拖拽图片或 PDF 到画板；
  - **`Ctrl + V`** 直接粘贴剪贴板截图、PDF 文件或复制的文件路径；
  - 点击 **「选文件」** 选择本地图片或 PDF；
  - 侧边 **「工作区」文件抽屉** 浏览与筛选（全部 / 图片 / PDF），支持单击或拖到画布；
  - 对话中让 AI 调用 `open_annotator` 自动打开指定图片或 PDF。
- **高效矢量标注工具**：
  - `V` 选择 / 拖动已有标注（支持单独改色、改说明、`Delete` 删除）
  - `P` 自由画笔圈选 · `R` 矩形框 · `O` 椭圆圈选 · `A` 箭头指向
  - `N` 自动递增编号图钉（①②③ + 快捷备注）· `T` 文字批注
  - `M` 涂抹重绘蒙版（自动同步导出黑白 `mask.png`）
  - 高对比度双层描边（暗部/亮部底图都清晰）、滚轮缩放、`Space` 拖动画布、`Ctrl+Z`/`Ctrl+Y` 撤销重做。
- **专为 AI 改图优化的「三件套」输出**：
  - 绝不覆盖原图，导出时自动保留 **干净原图路径** + **高清标注合成图** + **结构化 ①②③ 归一化坐标清单**（及可选 **黑白 Mask**），配合内置 `rules/AGENTS.md` 让 AI 精准定位且不把红圈画进新图。
- **两种回传模式**：
  - **📎 附到输入框**（`updateModelContext`）：在原生聊天框上方挂出上下文胶囊，继续打字后一并发送；
  - **🚀 直接发送**（`sendMessage`）：直接发进当前对话，触发 AI 立即读图响应。
- **草稿自动持久化**：每次编辑静默保存到 `${PLUGIN_DATA}`，关闭或重载侧边栏不丢稿。

## 📦 安装方法（开箱即用，无需 `npm install`）

仓库中已内置预编译的 `dist/server.mjs` 和 `dist/app.html`，直接克隆到反重力插件目录即可：

### Windows (PowerShell)
```powershell
git clone https://github.com/<your-username>/antigravity-image-annotator.git "$env:USERPROFILE\.gemini\config\plugins\image-annotator"
```

### macOS / Linux
```bash
git clone https://github.com/<your-username>/antigravity-image-annotator.git ~/.gemini/config/plugins/image-annotator
```

启用后在反重力侧边栏点 **`+` → 图片标注**，或直接对 AI 说 **“打开图片标注画板”** 即可使用。

## 🛠️ 本地开发与构建

```bash
npm install
npm run typecheck
npm run build
npm test
```

Windows 本地开发可使用附带脚本将仓库通过目录联接（Junction）挂载到本机反重力插件目录：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install-local.ps1
```

## 📄 License

MIT
