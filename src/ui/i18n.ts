import type { DrawableType } from '../shared/types.js';

export type UiLang = 'zh' | 'en';

export interface UiStrings {
  pageTitle: string;
  pickFile: string;
  pickFileTitle: string;
  workspace: string;
  workspaceTitle: string;
  batchBtn: string;
  batchBtnCount: (count: number) => string;
  batchBtnTitle: string;
  batchHeader: (selected: number, total: number, totalMarks: number) => string;
  batchAddCurrent: string;
  batchAddFiles: string;
  batchClear: string;
  batchEmptyHint: string;
  batchCardMarks: (count: number) => string;
  batchRemoveTitle: string;
  wsAddBatchTitle: string;
  wsInBatchTitle: string;
  summaryPlaceholderBatch: string;
  btnDownloadBatch: (n: number) => string;
  btnAttachBatch: (n: number) => string;
  btnAttachedBatch: (n: number) => string;
  btnSendBatch: (n: number) => string;
  exportingBatchItem: (cur: number, total: number, name: string) => string;
  toastBatchQueued: (n: number) => string;
  toastBatchAdded: (name: string) => string;
  toastBatchAttached: (n: number) => string;
  toastBatchSent: (n: number) => string;
  toastBatchExportCopied: (n: number) => string;
  toastBatchExportDir: (dir: string) => string;
  toastBatchCleared: string;
  toolSelect: string;
  toolPen: string;
  toolRect: string;
  toolEllipse: string;
  toolArrow: string;
  toolPin: string;
  toolText: string;
  toolMask: string;
  colorRed: string;
  colorAmber: string;
  colorBlue: string;
  colorGreen: string;
  sizeThin: string;
  sizeMedium: string;
  sizeThick: string;
  badgesBtn: string;
  badgesTitle: string;
  undoTitle: string;
  redoTitle: string;
  clearBtn: string;
  clearTitle: string;
  langTitle: string;
  pdfPrevTitle: string;
  pdfNextTitle: string;
  pdfPagePrefix: string;
  pdfPageSuffix: string;
  pdfHdBtn: string;
  pdfHdTitle: string;
  pdfHdOnToast: string;
  pdfHdOffToast: string;
  drawerTitle: string;
  drawerCloseTitle: string;
  drawerDirPlaceholder: string;
  drawerRefreshTitle: string;
  drawerFilterPlaceholder: string;
  tabAll: string;
  tabImages: string;
  tabPdf: string;
  drawerHintInitial: string;
  drawerScanning: string;
  drawerEmpty: string;
  drawerItemTip: string;
  dzTitleHtml: string;
  dzSub: string;
  dzPickBtn: string;
  dzWorkspaceBtn: string;
  dzResumePrefix: string;
  dzDraftFallback: string;
  zoomOutTitle: string;
  zoomFitBtn: string;
  zoomFitTitle: string;
  zoom100Title: string;
  zoomInTitle: string;
  notePlaceholderText: string;
  notePlaceholderMark: (num: number) => string;
  noteOkTitle: string;
  noteDelTitle: string;
  dragOverlayText: string;
  annTip: string;
  annCountImage: (count: number) => string;
  annCountPdf: (page: number, count: number) => string;
  summaryPlaceholder: string;
  btnDownload: string;
  btnDownloadTitle: string;
  btnAttach: string;
  btnAttached: string;
  btnAttachTitle: string;
  btnClearAttachTitle: string;
  btnSend: string;
  btnSendTitle: string;
  typeShort: Record<DrawableType, string>;
  loadingFile: string;
  loadingPdfParse: (name: string) => string;
  loadingPdfPage: (page: number, total: number) => string;
  loadingChunk: (name: string, cur: number, total: number) => string;
  toastLoaded: (name: string) => string;
  toastLoadedPdf: (name: string, total: number) => string;
  toastRestoredDraft: (count: number) => string;
  toastAttached: string;
  toastClearedAttach: string;
  toastSent: string;
  toastExportCopied: string;
  toastExportPath: (p: string) => string;
  toastDownloaded: string;
  toastUnsupported: string;
  toastNoServer: string;
  toastLoadFailed: (msg: string) => string;
  toastAttachFailed: (msg: string) => string;
  toastSendFailed: (msg: string) => string;
  toastExportFailed: (msg: string) => string;
  toastDropFailed: (msg: string) => string;
  toastDropUnknown: (types: string) => string;
  jumpMarkedTitle: (page: number, count: number) => string;
  delChipTitle: string;
}

const ZH: UiStrings = {
  pageTitle: '图片 / PDF 标注 - Image Annotator',
  pickFile: '选文件',
  pickFileTitle: '选择本地图片或 PDF',
  workspace: '工作区',
  workspaceTitle: '展开/收起工作区缩略图栏',
  batchBtn: '打包',
  batchBtnCount: (count) => `打包 (${count})`,
  batchBtnTitle: '展开/收起多图打包批量标注清单',
  batchHeader: (selected, total, totalMarks) =>
    `📦 多图打包清单 · 已选 ${selected} / ${total} 项（共 ${totalMarks} 处标注）`,
  batchAddCurrent: '+ 加入当前图',
  batchAddFiles: '+ 选多图',
  batchClear: '清空清单',
  batchEmptyHint: '在任意图片或 PDF 页上圈点标注，或点击左侧工作区「+」即可自动加入批量清单',
  batchCardMarks: (count) => `${count} 处`,
  batchRemoveTitle: '移出打包清单',
  wsAddBatchTitle: '加入多图打包清单',
  wsInBatchTitle: '已在打包清单中（点击移出）',
  summaryPlaceholderBatch: '补充整体批量修改要求（可选，例如：统一调暖色调，按每张图红圈分别修改）...',
  btnDownloadBatch: (n) => `💾 打包导出 (${n})`,
  btnAttachBatch: (n) => `📎 打包附到输入框 (${n})`,
  btnAttachedBatch: (n) => `✓ 已附批量标注 (${n})`,
  btnSendBatch: (n) => `🚀 打包发送 (${n})`,
  exportingBatchItem: (cur, total, name) => `正在打包导出第 ${cur} / ${total} 项：${name}...`,
  toastBatchQueued: (n) => `📦 已批量加入 ${n} 项到打包清单，逐张圈点后可一键打包发送！`,
  toastBatchAdded: (name) => `📦 已加入打包清单：${name}`,
  toastBatchAttached: (n) => `✅ 已将 ${n} 项批量标注附到输入框！补充文字后即可发送`,
  toastBatchSent: (n) => `🚀 已将 ${n} 项多图批量标注包发送给 AI！`,
  toastBatchExportCopied: (n) => `💾 已打包导出 ${n} 项并复制批量清单到剪贴板`,
  toastBatchExportDir: (dir) => `💾 批量标注包已导出到：${dir}`,
  toastBatchCleared: '已清空多图打包清单',
  toolSelect: '选择 / 拖动标注 (V)',
  toolPen: '画笔圈选 (P)',
  toolRect: '矩形框 (R)',
  toolEllipse: '椭圆圈选 (O)',
  toolArrow: '箭头指向 (A)',
  toolPin: '编号图钉 ①②③ (N)',
  toolText: '文字批注 (T)',
  toolMask: '涂抹重绘蒙版 Mask (M)',
  colorRed: '红色',
  colorAmber: '琥珀黄',
  colorBlue: '蓝色',
  colorGreen: '绿色',
  sizeThin: '细',
  sizeMedium: '中',
  sizeThick: '粗',
  badgesBtn: '#编号',
  badgesTitle: '自动显示 ①②③ 编号',
  undoTitle: '撤销 (Ctrl+Z)',
  redoTitle: '重做 (Ctrl+Y)',
  clearBtn: '清空',
  clearTitle: '清空当前页标注',
  langTitle: '切换中英文界面 (Switch Language)',
  pdfPrevTitle: '上一页 ([ / PageUp)',
  pdfNextTitle: '下一页 (] / PageDown)',
  pdfPagePrefix: '第',
  pdfPageSuffix: '页',
  pdfHdBtn: '高清',
  pdfHdTitle: '切换更高渲染清晰度（适合查看 CAD 细小尺寸字）',
  pdfHdOnToast: '已切换到高清渲染模式',
  pdfHdOffToast: '已切换到标准渲染模式',
  drawerTitle: '工作区文件',
  drawerCloseTitle: '收起',
  drawerDirPlaceholder: '输入目录路径后回车...',
  drawerRefreshTitle: '刷新列表',
  drawerFilterPlaceholder: '筛选文件名或文件夹...',
  tabAll: '全部',
  tabImages: '🖼️ 图片',
  tabPdf: '📕 PDF',
  drawerHintInitial: '点击刷新加载目录中的图片与 PDF',
  drawerScanning: '正在扫描目录中的图片与 PDF...',
  drawerEmpty: '未找到匹配的图片或 PDF，可在上方输入目录路径后回车刷新',
  drawerItemTip: '按住左键拖到右侧画布，或单击直接打开',
  dzTitleHtml: '拖入图片或 PDF 到这里，或按 <kbd>Ctrl</kbd>+<kbd>V</kbd> 粘贴截图 / 路径',
  dzSub: '支持 PNG / JPG / WebP / GIF / BMP / 多页 PDF · 可从左侧工作区栏或系统文件夹直接拖入',
  dzPickBtn: '📂 选择本地图片 / PDF',
  dzWorkspaceBtn: '🗂️ 工作区文件栏',
  dzResumePrefix: '⏱️ 恢复上次标注',
  dzDraftFallback: '草稿',
  zoomOutTitle: '缩小',
  zoomFitBtn: '适应',
  zoomFitTitle: '适应窗口 (0)',
  zoom100Title: '1:1 原尺寸 (1)',
  zoomInTitle: '放大',
  notePlaceholderText: '输入文字批注内容（回车确认）...',
  notePlaceholderMark: (num) => `为标注 #${num} 添加简短说明（可选，回车确认）...`,
  noteOkTitle: '确认',
  noteDelTitle: '删除此标注',
  dragOverlayText: '松开鼠标即可载入图片或 PDF 进行标注',
  annTip: '点击标签选中/编辑说明 · 按住空格拖动画布 · 滚轮缩放',
  annCountImage: (count) => `已标注 ${count} 处`,
  annCountPdf: (page, count) => `第 ${page} 页已标注 ${count} 处`,
  summaryPlaceholder: '补充整体修改要求（可选，例如：保持光影不变，只改红圈部分）...',
  btnDownload: '💾 导出',
  btnDownloadTitle: '保存并下载标注图 PNG',
  btnAttach: '📎 附到输入框',
  btnAttached: '✓ 已附到输入框',
  btnAttachTitle: '附到反重力聊天输入框上方作为上下文胶囊',
  btnClearAttachTitle: '清除已附加到输入框的标注',
  btnSend: '🚀 直接发送',
  btnSendTitle: '导出并立即发送给当前对话的 AI',
  typeShort: {
    pen: '圈选',
    rect: '方框',
    ellipse: '椭圆',
    arrow: '箭头',
    pin: '标记',
    text: '文字',
    mask: '蒙版',
  },
  loadingFile: '正在读取本地文件...',
  loadingPdfParse: (name) => `正在解析 PDF: ${name}...`,
  loadingPdfPage: (page, total) => `正在渲染 PDF 第 ${page} / ${total} 页...`,
  loadingChunk: (name, cur, total) => `正在读取 ${name} (${cur}/${total})...`,
  toastLoaded: (name) => `已载入：${name}`,
  toastLoadedPdf: (name, total) => `已打开 PDF：${name}（共 ${total} 页）`,
  toastRestoredDraft: (count) => `已恢复上次的 ${count} 处标注`,
  toastAttached: '✅ 已附到输入框！现在可以在聊天框补充说明后发送',
  toastClearedAttach: '已清除附加到输入框的标注',
  toastSent: '🚀 已发送标注图与坐标清单给 AI！',
  toastExportCopied: '💾 已保存标注包并复制路径说明到剪贴板',
  toastExportPath: (p) => `💾 已导出到：${p}`,
  toastDownloaded: '💾 已下载标注图 PNG',
  toastUnsupported: '仅支持图片 (PNG/JPG/WebP/GIF/BMP) 或 PDF 文件',
  toastNoServer: '当前环境未连接本地文件服务，请直接拖入文件或点击「选文件」',
  toastLoadFailed: (msg) => `载入失败：${msg}`,
  toastAttachFailed: (msg) => `附加失败：${msg}`,
  toastSendFailed: (msg) => `发送失败：${msg}`,
  toastExportFailed: (msg) => `导出失败：${msg}`,
  toastDropFailed: (msg) => `拖入载入失败：${msg}`,
  toastDropUnknown: (types) => `未识别到拖入文件路径（收到类型: ${types || '无'}）。可从左侧工作区栏拖入或单击打开`,
  jumpMarkedTitle: (page, count) => `跳转到第 ${page} 页（已标 ${count} 处）`,
  delChipTitle: '删除',
};

const EN: UiStrings = {
  pageTitle: 'Image / PDF Annotator',
  pickFile: 'Open',
  pickFileTitle: 'Open local image or PDF',
  workspace: 'Files',
  workspaceTitle: 'Toggle workspace thumbnails sidebar',
  batchBtn: 'Batch',
  batchBtnCount: (count) => `Batch (${count})`,
  batchBtnTitle: 'Toggle multi-image / multi-page batch packaging queue',
  batchHeader: (selected, total, totalMarks) =>
    `📦 Batch Queue · ${selected} / ${total} selected (${totalMarks} marks)`,
  batchAddCurrent: '+ Add Current',
  batchAddFiles: '+ Add Files',
  batchClear: 'Clear Batch',
  batchEmptyHint: 'Annotate any image/PDF page or click "+" in Files to build a multi-image batch package',
  batchCardMarks: (count) => `${count} mark${count === 1 ? '' : 's'}`,
  batchRemoveTitle: 'Remove from batch queue',
  wsAddBatchTitle: 'Add to batch queue',
  wsInBatchTitle: 'In batch queue (click to remove)',
  summaryPlaceholderBatch: 'Optional overall batch instruction (e.g. keep consistent lighting, apply circled fixes on each image)...',
  btnDownloadBatch: (n) => `💾 Export Batch (${n})`,
  btnAttachBatch: (n) => `📎 Attach Batch (${n})`,
  btnAttachedBatch: (n) => `✓ Batch Attached (${n})`,
  btnSendBatch: (n) => `🚀 Send Batch (${n})`,
  exportingBatchItem: (cur, total, name) => `Exporting batch ${cur} / ${total}: ${name}...`,
  toastBatchQueued: (n) => `📦 Added ${n} items to Batch Queue — annotate each and send together!`,
  toastBatchAdded: (name) => `📦 Added to Batch Queue: ${name}`,
  toastBatchAttached: (n) => `✅ Attached ${n}-item batch annotation package to chat!`,
  toastBatchSent: (n) => `🚀 Sent ${n}-item batch annotation package to AI!`,
  toastBatchExportCopied: (n) => `💾 Exported ${n}-item batch package & copied summary to clipboard`,
  toastBatchExportDir: (dir) => `💾 Batch package exported to: ${dir}`,
  toastBatchCleared: 'Cleared batch queue',
  toolSelect: 'Select / Move (V)',
  toolPen: 'Freehand Pen (P)',
  toolRect: 'Rectangle (R)',
  toolEllipse: 'Ellipse (O)',
  toolArrow: 'Arrow (A)',
  toolPin: 'Numbered Pin (N)',
  toolText: 'Text Label (T)',
  toolMask: 'Inpaint Mask Brush (M)',
  colorRed: 'Red',
  colorAmber: 'Amber',
  colorBlue: 'Blue',
  colorGreen: 'Green',
  sizeThin: 'S',
  sizeMedium: 'M',
  sizeThick: 'L',
  badgesBtn: '#Num',
  badgesTitle: 'Show numbered badges ①②③',
  undoTitle: 'Undo (Ctrl+Z)',
  redoTitle: 'Redo (Ctrl+Y)',
  clearBtn: 'Clear',
  clearTitle: 'Clear annotations on current page',
  langTitle: 'Switch Language (中/EN)',
  pdfPrevTitle: 'Previous page ([ / PageUp)',
  pdfNextTitle: 'Next page (] / PageDown)',
  pdfPagePrefix: 'Page',
  pdfPageSuffix: '',
  pdfHdBtn: 'HD',
  pdfHdTitle: 'Toggle high-DPI rendering (great for fine CAD text)',
  pdfHdOnToast: 'Switched to HD render mode',
  pdfHdOffToast: 'Switched to standard render mode',
  drawerTitle: 'Workspace Files',
  drawerCloseTitle: 'Close',
  drawerDirPlaceholder: 'Enter folder path & press Enter...',
  drawerRefreshTitle: 'Refresh list',
  drawerFilterPlaceholder: 'Filter by filename or folder...',
  tabAll: 'All',
  tabImages: '🖼️ Images',
  tabPdf: '📕 PDF',
  drawerHintInitial: 'Click refresh to scan images & PDFs',
  drawerScanning: 'Scanning images & PDFs...',
  drawerEmpty: 'No matching images or PDFs found. Enter a folder path above to refresh.',
  drawerItemTip: 'Drag onto the right canvas, or click to open',
  dzTitleHtml: 'Drop an image or PDF here, or press <kbd>Ctrl</kbd>+<kbd>V</kbd> to paste',
  dzSub: 'Supports PNG / JPG / WebP / GIF / BMP / multi-page PDF · Drag from the left Files bar or OS Explorer',
  dzPickBtn: '📂 Open Image / PDF',
  dzWorkspaceBtn: '🗂️ Workspace Files',
  dzResumePrefix: '⏱️ Resume Last',
  dzDraftFallback: 'Draft',
  zoomOutTitle: 'Zoom out',
  zoomFitBtn: 'Fit',
  zoomFitTitle: 'Fit to window (0)',
  zoom100Title: '100% actual size (1)',
  zoomInTitle: 'Zoom in',
  notePlaceholderText: 'Type text annotation (Enter to confirm)...',
  notePlaceholderMark: (num) => `Add a short note for #${num} (optional, Enter to confirm)...`,
  noteOkTitle: 'Confirm',
  noteDelTitle: 'Delete annotation',
  dragOverlayText: 'Release to open image or PDF for annotation',
  annTip: 'Click chip to edit note · Hold Space to pan · Wheel to zoom',
  annCountImage: (count) => `${count} annotation${count === 1 ? '' : 's'}`,
  annCountPdf: (page, count) => `Page ${page} · ${count} annotation${count === 1 ? '' : 's'}`,
  summaryPlaceholder: 'Optional overall instruction (e.g. keep lighting, only fix circled areas)...',
  btnDownload: '💾 Export',
  btnDownloadTitle: 'Save and download annotated PNG',
  btnAttach: '📎 Attach to Chat',
  btnAttached: '✓ Attached',
  btnAttachTitle: 'Attach annotation package as a context pill on the chat input',
  btnClearAttachTitle: 'Clear attached annotation context',
  btnSend: '🚀 Send to AI',
  btnSendTitle: 'Export and send directly to the active chat',
  typeShort: {
    pen: 'Pen',
    rect: 'Box',
    ellipse: 'Ellipse',
    arrow: 'Arrow',
    pin: 'Pin',
    text: 'Text',
    mask: 'Mask',
  },
  loadingFile: 'Loading local file...',
  loadingPdfParse: (name) => `Parsing PDF: ${name}...`,
  loadingPdfPage: (page, total) => `Rendering PDF page ${page} / ${total}...`,
  loadingChunk: (name, cur, total) => `Loading ${name} (${cur}/${total})...`,
  toastLoaded: (name) => `Loaded: ${name}`,
  toastLoadedPdf: (name, total) => `Opened PDF: ${name} (${total} pages)`,
  toastRestoredDraft: (count) => `Restored ${count} saved annotation(s)`,
  toastAttached: '✅ Attached to chat input! Add a note and press Enter to send.',
  toastClearedAttach: 'Cleared attached annotation context',
  toastSent: '🚀 Sent annotated image & coordinates to AI!',
  toastExportCopied: '💾 Exported & copied annotation summary to clipboard',
  toastExportPath: (p) => `💾 Exported to: ${p}`,
  toastDownloaded: '💾 Downloaded annotated PNG',
  toastUnsupported: 'Only images (PNG/JPG/WebP/GIF/BMP) and PDF files are supported',
  toastNoServer: 'Local file server unavailable — drop a file or click Open',
  toastLoadFailed: (msg) => `Load failed: ${msg}`,
  toastAttachFailed: (msg) => `Attach failed: ${msg}`,
  toastSendFailed: (msg) => `Send failed: ${msg}`,
  toastExportFailed: (msg) => `Export failed: ${msg}`,
  toastDropFailed: (msg) => `Drop failed: ${msg}`,
  toastDropUnknown: (types) => `Could not read dropped path (types: ${types || 'none'}). Drag from Files bar or click to open.`,
  jumpMarkedTitle: (page, count) => `Jump to page ${page} (${count} marks)`,
  delChipTitle: 'Delete',
};

export const STRINGS: Record<UiLang, UiStrings> = { zh: ZH, en: EN };

export function detectLang(locale?: string | null): UiLang {
  const raw = (locale || navigator.language || 'zh').toLowerCase();
  return raw.startsWith('zh') ? 'zh' : 'en';
}
