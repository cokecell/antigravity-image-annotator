import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps/app-with-deps';
import {
  detectKindFromName,
  extractPathsFromDropPayloads,
  normalizeDroppedPath,
  summarizeAnnotations,
  type AnnotationItem,
  type BatchExportResultPayload,
  type BatchItemExportSummary,
  type DraftState,
  type DrawableType,
  type ExportResultPayload,
  type SupportedFileKind,
  type ToolType,
  type WorkspaceFileEntry,
} from '../shared/types.js';
import { detectLang, STRINGS, type UiLang, type UiStrings } from './i18n.js';
import {
  base64ToUint8Array,
  openPdfDocument,
  renderPdfPageToDataUrl,
  uint8ArrayToBase64,
  type PdfDocumentHandle,
} from './pdf-loader.js';
import {
  drawAnnotations,
  hitTestAnnotation,
  renderExportPng,
  renderMaskPng,
  translateAnnotation,
} from './renderer.js';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

// ---------------------------------------------------------------------------
// Application State
// ---------------------------------------------------------------------------
interface PdfPageMemory {
  annotations: AnnotationItem[];
  summaryNote: string;
}

interface BatchEntry {
  key: string;
  kind: 'image' | 'pdf-page';
  imageName: string;
  originalPath: string;
  sourcePdfPath: string;
  pdfPage?: number;
  pdfTotalPages?: number;
  pdfHighDpi?: boolean;
  width: number;
  height: number;
  annotations: AnnotationItem[];
  itemNote: string;
  thumbDataUrl: string;
  checked: boolean;
  memoryDataUrl?: string;
}

interface AppState {
  connected: boolean;
  canServerTools: boolean;
  canMessage: boolean;
  canUpdateContext: boolean;
  lang: UiLang;
  langPinnedByUser: boolean;

  tool: ToolType;
  color: string;
  strokeWidth: number;
  showBadges: boolean;

  // Current rendered canvas image (either image file or current PDF page)
  img: HTMLImageElement | null;
  imageName: string;
  imageKey: string;
  originalPath: string;
  originalDataUrl: string;

  // PDF multi-page state
  pdfDoc: PdfDocumentHandle | null;
  pdfSourcePath: string;
  pdfBaseKey: string;
  pdfPage: number;
  pdfTotalPages: number;
  pdfHighDpi: boolean;
  pdfPageMemory: Map<number, PdfPageMemory>;

  // Multi-image / multi-page batch packaging state
  batchItems: BatchEntry[];
  batchOpen: boolean;
  batchSummaryNote: string;

  annotations: AnnotationItem[];
  selectedId: string | null;
  undoStack: AnnotationItem[][];
  redoStack: AnnotationItem[][];
  summaryNote: string;

  zoom: number;
  panX: number;
  panY: number;
  fitMode: boolean;

  workspaceDir: string;
  workspaceFiles: WorkspaceFileEntry[];
  workspaceFilterKind: 'all' | SupportedFileKind;
  lastSession: {
    originalPath?: string;
    imageName?: string;
    imageKey?: string;
    pdfPage?: number;
  } | null;

  contextAttached: boolean;
  busy: boolean;
}

const state: AppState = {
  connected: false,
  canServerTools: false,
  canMessage: false,
  canUpdateContext: false,
  lang: detectLang(),
  langPinnedByUser: false,

  tool: 'pen',
  color: '#ef4444',
  strokeWidth: 4,
  showBadges: true,

  img: null,
  imageName: '',
  imageKey: '',
  originalPath: '',
  originalDataUrl: '',

  pdfDoc: null,
  pdfSourcePath: '',
  pdfBaseKey: '',
  pdfPage: 1,
  pdfTotalPages: 0,
  pdfHighDpi: false,
  pdfPageMemory: new Map(),

  batchItems: [],
  batchOpen: false,
  batchSummaryNote: '',

  annotations: [],
  selectedId: null,
  undoStack: [],
  redoStack: [],
  summaryNote: '',

  zoom: 1,
  panX: 0,
  panY: 0,
  fitMode: true,

  workspaceDir: '',
  workspaceFiles: [],
  workspaceFilterKind: 'all',
  lastSession: null,

  contextAttached: false,
  busy: false,
};

// ---------------------------------------------------------------------------
// DOM References
// ---------------------------------------------------------------------------
const fileInput = $<HTMLInputElement>('file-input');
const btnPickFile = $<HTMLButtonElement>('btn-pick-file');
const btnToggleWorkspace = $<HTMLButtonElement>('btn-toggle-workspace');
const btnBatch = $<HTMLButtonElement>('btn-batch');
const btnBatchLbl = $<HTMLElement>('btn-batch-lbl');
const btnToggleBadges = $<HTMLButtonElement>('btn-toggle-badges');
const btnUndo = $<HTMLButtonElement>('btn-undo');
const btnRedo = $<HTMLButtonElement>('btn-redo');
const btnClear = $<HTMLButtonElement>('btn-clear');
const btnLang = $<HTMLButtonElement>('btn-lang');

const pdfBar = $<HTMLElement>('pdf-bar');
const btnPdfPrev = $<HTMLButtonElement>('btn-pdf-prev');
const btnPdfNext = $<HTMLButtonElement>('btn-pdf-next');
const pdfPagePrefixEl = $<HTMLElement>('pdf-page-prefix');
const pdfPageSuffixEl = $<HTMLElement>('pdf-page-suffix');
const pdfPageInput = $<HTMLInputElement>('pdf-page-input');
const pdfTotalPagesEl = $<HTMLElement>('pdf-total-pages');
const pdfMarkedPagesEl = $<HTMLElement>('pdf-marked-pages');
const btnPdfHd = $<HTMLButtonElement>('btn-pdf-hd');

const workspaceDrawer = $<HTMLElement>('workspace-drawer');
const btnCloseDrawer = $<HTMLButtonElement>('btn-close-drawer');
const workspaceDirInput = $<HTMLInputElement>('workspace-dir-input');
const workspaceFilterInput = $<HTMLInputElement>('workspace-filter-input');
const btnRefreshWorkspace = $<HTMLButtonElement>('btn-refresh-workspace');
const workspaceList = $<HTMLElement>('workspace-list');

const dropzone = $<HTMLElement>('dropzone');
const stageEl = $<HTMLElement>('stage');
const btnDzPick = $<HTMLButtonElement>('btn-dz-pick');
const btnDzWorkspace = $<HTMLButtonElement>('btn-dz-workspace');
const btnDzResume = $<HTMLButtonElement>('btn-dz-resume');
const dragOverlay = $<HTMLElement>('drag-overlay');
const loadingOverlay = $<HTMLElement>('loading-overlay');
const loadingText = $<HTMLElement>('loading-text');

const canvasWrap = $<HTMLElement>('canvas-wrap');
const canvas = $<HTMLCanvasElement>('canvas');
const ctx = canvas.getContext('2d')!;
const imageMeta = $<HTMLElement>('image-meta');

const btnZoomOut = $<HTMLButtonElement>('btn-zoom-out');
const btnZoomFit = $<HTMLButtonElement>('btn-zoom-fit');
const btnZoom100 = $<HTMLButtonElement>('btn-zoom-100');
const btnZoomIn = $<HTMLButtonElement>('btn-zoom-in');

const notePopover = $<HTMLElement>('note-popover');
const noteBadge = $<HTMLElement>('note-badge');
const noteInput = $<HTMLInputElement>('note-input');
const btnNoteOk = $<HTMLButtonElement>('btn-note-ok');
const btnNoteDel = $<HTMLButtonElement>('btn-note-del');

const batchBar = $<HTMLElement>('batch-bar');
const batchCountLabel = $<HTMLElement>('batch-count-label');
const btnBatchAddCurrent = $<HTMLButtonElement>('btn-batch-add-current');
const btnBatchAddFiles = $<HTMLButtonElement>('btn-batch-add-files');
const btnBatchClear = $<HTMLButtonElement>('btn-batch-clear');
const batchList = $<HTMLElement>('batch-list');

const annStrip = $<HTMLElement>('ann-strip');
const annCountLabel = $<HTMLElement>('ann-count-label');
const annList = $<HTMLElement>('ann-list');

const summaryInput = $<HTMLInputElement>('summary-note');
const btnDownload = $<HTMLButtonElement>('btn-download');
const btnAttach = $<HTMLButtonElement>('btn-attach');
const btnClearAttach = $<HTMLButtonElement>('btn-clear-attach');
const btnSend = $<HTMLButtonElement>('btn-send');
const toastEl = $<HTMLElement>('toast');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
let toastTimer: number | undefined;
function showToast(msg: string, duration = 2800): void {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.hidden = true;
  }, duration);
}

function setLoading(message: string | null): void {
  if (message) {
    loadingText.textContent = message;
    loadingOverlay.hidden = false;
  } else {
    loadingOverlay.hidden = true;
  }
}

function uid(): string {
  return `ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function cloneAnnotations(list: AnnotationItem[]): AnnotationItem[] {
  return list.map((item) => ({
    ...item,
    points: item.points ? item.points.map((p) => ({ ...p })) : undefined,
  }));
}

function renumberAnnotations(): void {
  state.annotations.forEach((item, idx) => {
    item.num = idx + 1;
  });
}

function pushUndoSnapshot(): void {
  state.undoStack.push(cloneAnnotations(state.annotations));
  if (state.undoStack.length > 50) state.undoStack.shift();
  state.redoStack = [];
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function t(): UiStrings {
  return STRINGS[state.lang];
}

function applyUiLanguage(lang: UiLang): void {
  state.lang = lang;
  const s = STRINGS[lang];
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.title = s.pageTitle;

  const setText = (sel: string, text: string) => {
    const el = document.querySelector(sel);
    if (el) el.textContent = text;
  };

  btnPickFile.title = s.pickFileTitle;
  const pickLbl = btnPickFile.querySelector('.lbl');
  if (pickLbl) pickLbl.textContent = s.pickFile;
  btnToggleWorkspace.title = s.workspaceTitle;
  const wsLbl = btnToggleWorkspace.querySelector('.lbl');
  if (wsLbl) wsLbl.textContent = s.workspace;
  btnBatch.title = s.batchBtnTitle;
  btnBatchAddCurrent.textContent = s.batchAddCurrent;
  btnBatchAddFiles.textContent = s.batchAddFiles;
  btnBatchClear.textContent = s.batchClear;

  const toolTitles: Record<ToolType, string> = {
    select: s.toolSelect,
    pen: s.toolPen,
    rect: s.toolRect,
    ellipse: s.toolEllipse,
    arrow: s.toolArrow,
    pin: s.toolPin,
    text: s.toolText,
    mask: s.toolMask,
  };
  document.querySelectorAll<HTMLButtonElement>('.tool-btn').forEach((btn) => {
    const k = btn.dataset.tool as ToolType | undefined;
    if (k && toolTitles[k]) btn.title = toolTitles[k];
  });

  const colorTitles: Record<string, string> = {
    '#ef4444': s.colorRed,
    '#f59e0b': s.colorAmber,
    '#3b82f6': s.colorBlue,
    '#22c55e': s.colorGreen,
  };
  document.querySelectorAll<HTMLButtonElement>('.color-dot').forEach((dot) => {
    const c = dot.dataset.color;
    if (c && colorTitles[c]) dot.title = colorTitles[c];
  });

  const sizeLabels: Record<string, string> = {
    '2': s.sizeThin,
    '4': s.sizeMedium,
    '8': s.sizeThick,
  };
  document.querySelectorAll<HTMLButtonElement>('.size-btn').forEach((btn) => {
    const w = btn.dataset.width;
    if (w && sizeLabels[w]) {
      btn.textContent = sizeLabels[w];
      btn.title = sizeLabels[w];
    }
  });

  btnToggleBadges.textContent = s.badgesBtn;
  btnToggleBadges.title = s.badgesTitle;
  btnUndo.title = s.undoTitle;
  btnRedo.title = s.redoTitle;
  btnClear.textContent = s.clearBtn;
  btnClear.title = s.clearTitle;
  btnLang.textContent = lang === 'zh' ? 'EN' : '中文';
  btnLang.title = s.langTitle;

  btnPdfPrev.title = s.pdfPrevTitle;
  btnPdfNext.title = s.pdfNextTitle;
  pdfPagePrefixEl.textContent = s.pdfPagePrefix;
  pdfPageSuffixEl.textContent = s.pdfPageSuffix;
  btnPdfHd.textContent = s.pdfHdBtn;
  btnPdfHd.title = s.pdfHdTitle;

  setText('.drawer-title', s.drawerTitle);
  btnCloseDrawer.title = s.drawerCloseTitle;
  workspaceDirInput.placeholder = s.drawerDirPlaceholder;
  btnRefreshWorkspace.title = s.drawerRefreshTitle;
  workspaceFilterInput.placeholder = s.drawerFilterPlaceholder;
  setText('.ws-tab[data-kind="all"]', s.tabAll);
  setText('.ws-tab[data-kind="image"]', s.tabImages);
  setText('.ws-tab[data-kind="pdf"]', s.tabPdf);

  const dzTitle = document.querySelector('.dz-title');
  if (dzTitle) dzTitle.innerHTML = s.dzTitleHtml;
  setText('.dz-sub', s.dzSub);
  btnDzPick.textContent = s.dzPickBtn;
  btnDzWorkspace.textContent = s.dzWorkspaceBtn;
  if (state.lastSession?.originalPath) {
    const pageHint = state.lastSession.pdfPage ? ` P${state.lastSession.pdfPage}` : '';
    btnDzResume.textContent = `${s.dzResumePrefix} (${state.lastSession.imageName || s.dzDraftFallback}${pageHint})`;
  }

  btnZoomOut.title = s.zoomOutTitle;
  btnZoomFit.textContent = s.zoomFitBtn;
  btnZoomFit.title = s.zoomFitTitle;
  btnZoom100.title = s.zoom100Title;
  btnZoomIn.title = s.zoomInTitle;

  btnNoteOk.title = s.noteOkTitle;
  btnNoteDel.title = s.noteDelTitle;
  setText('.drag-overlay-box', s.dragOverlayText);
  setText('.ann-tip', s.annTip);

  summaryInput.placeholder = isBatchMode() ? s.summaryPlaceholderBatch : s.summaryPlaceholder;
  btnDownload.title = s.btnDownloadTitle;
  btnAttach.title = s.btnAttachTitle;
  btnClearAttach.title = s.btnClearAttachTitle;
  btnSend.title = s.btnSendTitle;

  renderBatchBar();
  syncCapabilityButtons();
  renderAnnotationStrip();
  renderPdfBar();
  if (state.workspaceFiles.length > 0) renderWorkspaceList();
}

// ---------------------------------------------------------------------------
// MCP App SDK Bridge
// ---------------------------------------------------------------------------
const app = new App({ name: 'image-annotator', version: '0.4.0' }, {});

async function callServer<T = Record<string, unknown>>(
  name: string,
  args: Record<string, unknown>,
): Promise<T | null> {
  if (!state.connected || !state.canServerTools) return null;
  const result = await app.callServerTool({ name, arguments: args });
  if (result.isError) {
    const first = result.content?.[0];
    const msg = first && 'text' in first ? first.text : 'Server tool error';
    throw new Error(msg);
  }
  return (result.structuredContent as T) ?? null;
}

const UPLOAD_CHUNK_CHARS = 1_500_000; // ~1.5 MB per RPC chunk (well below stdio/IPC limits)
const INLINE_PAYLOAD_MAX_CHARS = 2_000_000; // Stage payloads exceeding ~2 MB total
const SINGLE_BLOB_STAGE_THRESHOLD = 512_000;

async function stageBlobToServer(data: string): Promise<string> {
  const blobId = `b_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const totalChunks = Math.max(1, Math.ceil(data.length / UPLOAD_CHUNK_CHARS));
  for (let i = 0; i < totalChunks; i++) {
    const chunk = data.slice(i * UPLOAD_CHUNK_CHARS, (i + 1) * UPLOAD_CHUNK_CHARS);
    const res = await callServer<{ ok: boolean; error?: string }>('app_stage_blob_chunk', {
      blobId,
      chunkIndex: i,
      data: chunk,
    });
    if (!res?.ok) {
      throw new Error(res?.error || `Chunked upload failed (${i + 1}/${totalChunks})`);
    }
  }
  return blobId;
}

async function fetchPdfAssetFromServer(
  kind: 'cMapUrl' | 'standardFontDataUrl',
  filename: string,
): Promise<Uint8Array> {
  const res = await callServer<{ ok: boolean; base64: string }>('app_read_pdf_asset', {
    kind,
    filename,
  });
  if (!res?.ok || !res.base64) {
    throw new Error(`Missing PDF asset: ${kind}/${filename}`);
  }
  return base64ToUint8Array(res.base64);
}

let draftSaveTimer: number | undefined;
function scheduleDraftSave(): void {
  if (!state.img || !state.imageKey) return;
  if (state.pdfDoc) {
    state.pdfPageMemory.set(state.pdfPage, {
      annotations: cloneAnnotations(state.annotations),
      summaryNote: state.summaryNote,
    });
    renderPdfBar();
  }
  syncCurrentItemToBatch();
  if (!state.canServerTools) return;
  window.clearTimeout(draftSaveTimer);
  draftSaveTimer = window.setTimeout(async () => {
    if (!state.img || !state.imageKey) return;
    try {
      await callServer('app_save_draft', {
        imageKey: state.imageKey,
        imageName: state.imageName,
        originalPath: (state.pdfDoc ? state.pdfSourcePath : state.originalPath) || undefined,
        pdfPage: state.pdfDoc ? state.pdfPage : undefined,
        pdfTotalPages: state.pdfDoc ? state.pdfTotalPages : undefined,
        width: state.img.naturalWidth,
        height: state.img.naturalHeight,
        annotations: state.annotations,
        summaryNote: state.summaryNote,
      });
    } catch (err) {
      console.warn('[image-annotator] draft save failed:', err);
    }
  }, 400);
}

// Register host handlers BEFORE connect()
app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.locale && !state.langPinnedByUser) {
    applyUiLanguage(detectLang(ctx.locale));
  }
  renderCanvas();
};

app.ontoolinput = ({ arguments: args }) => {
  const prompt = typeof args?.prompt === 'string' ? args.prompt : '';
  if (prompt) {
    state.summaryNote = prompt;
    summaryInput.value = prompt;
  }
};

app.ontoolresult = async (result) => {
  const sc = result.structuredContent as
    | {
        initialImagePath?: string;
        initialImagePaths?: string[];
        workspaceDir?: string;
        prompt?: string;
        savedLang?: UiLang;
        lastSession?: {
          originalPath?: string;
          imageName?: string;
          imageKey?: string;
          pdfPage?: number;
        } | null;
      }
    | undefined;
  if (!sc) return;

  if (sc.savedLang && !state.langPinnedByUser) {
    state.langPinnedByUser = true;
    applyUiLanguage(sc.savedLang);
  }
  if (sc.prompt) {
    state.summaryNote = sc.prompt;
    state.batchSummaryNote = sc.prompt;
    summaryInput.value = sc.prompt;
  }
  if (sc.workspaceDir) {
    state.workspaceDir = sc.workspaceDir;
    workspaceDirInput.value = sc.workspaceDir;
  }
  if (sc.lastSession?.originalPath) {
    state.lastSession = sc.lastSession;
    btnDzResume.hidden = false;
    const pageHint = sc.lastSession.pdfPage ? ` P${sc.lastSession.pdfPage}` : '';
    btnDzResume.textContent = `${t().dzResumePrefix} (${sc.lastSession.imageName || t().dzDraftFallback}${pageHint})`;
  }
  if (sc.initialImagePaths && sc.initialImagePaths.length > 1) {
    await loadMultipleLocalPaths(sc.initialImagePaths);
  } else if (sc.initialImagePath) {
    await loadLocalFileFromServer(sc.initialImagePath);
  } else if (sc.workspaceDir && window.innerWidth >= 620 && workspaceDrawer.hidden) {
    toggleWorkspaceDrawer(true);
  }
};

function syncCapabilityButtons(): void {
  const checkedBatch = getCheckedBatchItems();
  const batchMode = checkedBatch.length >= 2;
  const hasExportable = Boolean(state.img) || checkedBatch.length > 0;
  btnDownload.disabled = !hasExportable || state.busy;
  btnDownload.textContent = batchMode ? t().btnDownloadBatch(checkedBatch.length) : t().btnDownload;

  if (state.connected) {
    btnAttach.hidden = !state.canUpdateContext;
    btnSend.hidden = !state.canMessage;
    btnAttach.disabled = !hasExportable || state.busy || !state.canUpdateContext;
    btnSend.disabled = !hasExportable || state.busy || !state.canMessage;
    btnToggleWorkspace.hidden = !state.canServerTools;
    btnDzWorkspace.hidden = !state.canServerTools;
  } else {
    btnAttach.hidden = true;
    btnSend.hidden = true;
    btnToggleWorkspace.hidden = true;
    btnDzWorkspace.hidden = true;
  }

  btnAttach.classList.toggle('attached', state.contextAttached);
  btnAttach.textContent = batchMode
    ? state.contextAttached
      ? t().btnAttachedBatch(checkedBatch.length)
      : t().btnAttachBatch(checkedBatch.length)
    : state.contextAttached
      ? t().btnAttached
      : t().btnAttach;
  btnSend.textContent = batchMode ? t().btnSendBatch(checkedBatch.length) : t().btnSend;
  btnClearAttach.hidden = !state.contextAttached;
  summaryInput.placeholder = batchMode ? t().summaryPlaceholderBatch : t().summaryPlaceholder;
}

async function initMcpBridge(): Promise<void> {
  if (window.parent === window) {
    syncCapabilityButtons();
    return;
  }
  try {
    await app.connect();
    state.connected = true;

    const hostCtx = app.getHostContext();
    if (hostCtx?.theme) applyDocumentTheme(hostCtx.theme);
    if (hostCtx?.styles?.variables) applyHostStyleVariables(hostCtx.styles.variables);
    if (hostCtx?.locale && !state.langPinnedByUser) {
      applyUiLanguage(detectLang(hostCtx.locale));
    }

    const caps = app.getHostCapabilities();
    state.canServerTools = Boolean(caps?.serverTools);
    state.canMessage = Boolean(caps?.message);
    state.canUpdateContext = Boolean(caps?.updateModelContext);
    syncCapabilityButtons();

    if (state.canServerTools && !state.workspaceDir) {
      const session = await callServer<{
        lastSession?: {
          originalPath?: string;
          imageName?: string;
          imageKey?: string;
          pdfPage?: number;
        } | null;
        defaultWorkspaceDir?: string;
        savedLang?: UiLang;
      }>('app_get_last_session', {});
      if (session?.savedLang && !state.langPinnedByUser) {
        state.langPinnedByUser = true;
        applyUiLanguage(session.savedLang);
      }
      if (session?.defaultWorkspaceDir && !state.workspaceDir) {
        state.workspaceDir = session.defaultWorkspaceDir;
        workspaceDirInput.value = session.defaultWorkspaceDir;
      }
      if (session?.lastSession?.originalPath && !state.lastSession) {
        state.lastSession = session.lastSession;
        btnDzResume.hidden = false;
        const pageHint = session.lastSession.pdfPage ? ` P${session.lastSession.pdfPage}` : '';
        btnDzResume.textContent = `${t().dzResumePrefix} (${session.lastSession.imageName || t().dzDraftFallback}${pageHint})`;
      }
      if (state.workspaceDir && !state.img && window.innerWidth >= 620 && workspaceDrawer.hidden) {
        toggleWorkspaceDrawer(true);
      }
    }
  } catch (err) {
    console.warn('[image-annotator] MCP connect skipped/failed:', err);
    syncCapabilityButtons();
  }
}

// ---------------------------------------------------------------------------
// Multi-Image / Multi-Page Batch Packaging Queue
// ---------------------------------------------------------------------------
function getCheckedBatchItems(): BatchEntry[] {
  return state.batchItems.filter((item) => item.checked);
}

function isBatchMode(): boolean {
  return getCheckedBatchItems().length >= 2;
}

function findMatchingBatchEntry(params: {
  key?: string;
  originalPath?: string;
  sourcePdfPath?: string;
  pdfPage?: number;
}): BatchEntry | undefined {
  if (params.key) {
    const byKey = state.batchItems.find((b) => b.key === params.key);
    if (byKey) return byKey;
  }
  const normPdf = params.sourcePdfPath?.toLowerCase();
  if (normPdf && params.pdfPage) {
    const byPdf = state.batchItems.find(
      (b) =>
        b.kind === 'pdf-page' &&
        b.sourcePdfPath.toLowerCase() === normPdf &&
        (b.pdfPage || 1) === params.pdfPage,
    );
    if (byPdf) return byPdf;
  }
  const normOrig = params.originalPath?.toLowerCase();
  if (normOrig && !normPdf) {
    return state.batchItems.find(
      (b) => b.kind === 'image' && b.originalPath.toLowerCase() === normOrig,
    );
  }
  return undefined;
}

function syncCurrentItemToBatch(options?: { forceAdd?: boolean; silent?: boolean }): BatchEntry | null {
  if (!state.img || !state.imageKey) return null;
  const isPdf = Boolean(state.pdfDoc);
  const existing = findMatchingBatchEntry({
    key: state.imageKey,
    originalPath: isPdf ? undefined : state.originalPath || undefined,
    sourcePdfPath: isPdf ? state.pdfSourcePath || undefined : undefined,
    pdfPage: isPdf ? state.pdfPage : undefined,
  });

  const shouldInclude = Boolean(existing) || Boolean(options?.forceAdd) || state.annotations.length > 0;
  if (!shouldInclude) return null;

  const prevCount = state.batchItems.length;
  let entry = existing;
  if (!entry) {
    const thumb = downscaleToThumb(state.img);
    entry = {
      key: state.imageKey,
      kind: isPdf ? 'pdf-page' : 'image',
      imageName: state.imageName,
      originalPath: isPdf ? '' : state.originalPath,
      sourcePdfPath: isPdf ? state.pdfSourcePath : '',
      pdfPage: isPdf ? state.pdfPage : undefined,
      pdfTotalPages: isPdf ? state.pdfTotalPages : undefined,
      pdfHighDpi: isPdf ? state.pdfHighDpi : undefined,
      width: state.img.naturalWidth,
      height: state.img.naturalHeight,
      annotations: cloneAnnotations(state.annotations),
      itemNote: state.summaryNote,
      thumbDataUrl: thumb,
      checked: true,
      memoryDataUrl: !state.originalPath && !state.pdfSourcePath ? state.originalDataUrl : undefined,
    };
    state.batchItems.push(entry);
  } else {
    entry.key = state.imageKey;
    entry.imageName = state.imageName;
    if (!isPdf && state.originalPath) entry.originalPath = state.originalPath;
    if (isPdf && state.pdfSourcePath) entry.sourcePdfPath = state.pdfSourcePath;
    if (isPdf) {
      entry.pdfPage = state.pdfPage;
      entry.pdfTotalPages = state.pdfTotalPages;
      entry.pdfHighDpi = state.pdfHighDpi;
    }
    entry.width = state.img.naturalWidth;
    entry.height = state.img.naturalHeight;
    entry.annotations = cloneAnnotations(state.annotations);
    if (!isBatchMode()) {
      entry.itemNote = state.summaryNote;
    }
    if (!entry.thumbDataUrl) {
      entry.thumbDataUrl = downscaleToThumb(state.img);
    }
    if (!entry.originalPath && !entry.sourcePdfPath) {
      entry.memoryDataUrl = state.originalDataUrl;
    }
  }

  // Carry any typed single-image prompt into global batch prompt when entering >=2 items
  if (prevCount < 2 && state.batchItems.length >= 2) {
    if (!state.batchSummaryNote && state.summaryNote.trim()) {
      state.batchSummaryNote = state.summaryNote.trim();
    }
    state.batchOpen = true;
  }

  if (!options?.silent) {
    renderBatchBar();
    updateWorkspaceBatchBadges();
    syncCapabilityButtons();
  }
  return entry;
}

function removeBatchEntry(key: string): void {
  const idx = state.batchItems.findIndex((b) => b.key === key);
  if (idx === -1) return;
  state.batchItems.splice(idx, 1);
  if (state.batchItems.length === 0) {
    state.batchOpen = false;
  }
  renderBatchBar();
  updateWorkspaceBatchBadges();
  syncCapabilityButtons();
}

function clearBatchQueue(): void {
  state.batchItems = [];
  state.batchOpen = false;
  renderBatchBar();
  updateWorkspaceBatchBadges();
  syncCapabilityButtons();
  showToast(t().toastBatchCleared);
}

async function switchToBatchEntry(entry: BatchEntry): Promise<void> {
  if (state.busy) return;
  if (entry.key === state.imageKey && state.img) return;
  syncCurrentItemToBatch({ silent: true });

  if (entry.kind === 'pdf-page') {
    const isSameOpenPdf =
      Boolean(state.pdfDoc) &&
      ((Boolean(entry.sourcePdfPath) &&
        entry.sourcePdfPath.toLowerCase() === state.pdfSourcePath.toLowerCase()) ||
        (!entry.sourcePdfPath &&
          Boolean(state.pdfBaseKey) &&
          entry.key.startsWith(`${state.pdfBaseKey}_p`)));
    if (isSameOpenPdf) {
      await goToPdfPage(entry.pdfPage || 1);
      return;
    }
    if (entry.sourcePdfPath && state.canServerTools) {
      await loadLocalFileFromServer(entry.sourcePdfPath, entry.pdfPage || 1);
      return;
    }
    if (entry.memoryDataUrl) {
      await applyCanvasBitmap({
        dataUrl: entry.memoryDataUrl,
        name: entry.imageName,
        originalPath: entry.originalPath,
        imageKey: entry.key,
      });
      return;
    }
  }

  if (entry.originalPath && state.canServerTools) {
    await loadLocalFileFromServer(entry.originalPath);
  } else if (entry.memoryDataUrl) {
    await applyCanvasBitmap({
      dataUrl: entry.memoryDataUrl,
      name: entry.imageName,
      originalPath: entry.originalPath,
      imageKey: entry.key,
    });
  }
}

async function toggleWorkspaceEntryInBatch(wsEntry: WorkspaceFileEntry): Promise<void> {
  const norm = wsEntry.path.toLowerCase();
  const existingIdx = state.batchItems.findIndex(
    (b) =>
      (b.kind === 'image' && b.originalPath.toLowerCase() === norm) ||
      (b.kind === 'pdf-page' && b.sourcePdfPath.toLowerCase() === norm && (b.pdfPage || 1) === 1),
  );
  if (existingIdx !== -1) {
    state.batchItems.splice(existingIdx, 1);
    if (state.batchItems.length === 0) state.batchOpen = false;
    renderBatchBar();
    updateWorkspaceBatchBadges();
    syncCapabilityButtons();
    return;
  }

  // If currently open on canvas, sync directly
  const currentPath = (state.pdfDoc ? state.pdfSourcePath : state.originalPath).toLowerCase();
  if (state.img && currentPath === norm && (!state.pdfDoc || state.pdfPage === 1)) {
    syncCurrentItemToBatch({ forceAdd: true });
    state.batchOpen = true;
    renderBatchBar();
    updateWorkspaceBatchBadges();
    syncCapabilityButtons();
    showToast(t().toastBatchAdded(wsEntry.name));
    return;
  }

  let draft: DraftState | null = null;
  let imageKey = `ws_${norm}`;
  if (state.canServerTools) {
    try {
      const res = await callServer<{ ok: boolean; imageKey: string; draft: DraftState | null }>(
        'app_load_draft',
        wsEntry.kind === 'pdf'
          ? { sourcePath: wsEntry.path, pdfPage: 1 }
          : { sourcePath: wsEntry.path },
      );
      if (res?.imageKey) imageKey = res.imageKey;
      if (res?.draft) draft = res.draft;
    } catch {
      // ignore
    }
  }

  const prevCount = state.batchItems.length;
  state.batchItems.push({
    key: imageKey,
    kind: wsEntry.kind === 'pdf' ? 'pdf-page' : 'image',
    imageName: wsEntry.name,
    originalPath: wsEntry.kind === 'pdf' ? '' : wsEntry.path,
    sourcePdfPath: wsEntry.kind === 'pdf' ? wsEntry.path : '',
    pdfPage: wsEntry.kind === 'pdf' ? 1 : undefined,
    pdfTotalPages: draft?.pdfTotalPages,
    width: draft?.width || 0,
    height: draft?.height || 0,
    annotations: draft?.annotations ? cloneAnnotations(draft.annotations) : [],
    itemNote: draft?.summaryNote || '',
    thumbDataUrl: thumbCache.get(norm) || '',
    checked: true,
  });

  if (prevCount < 2 && state.batchItems.length >= 2 && !state.batchSummaryNote && state.summaryNote.trim()) {
    state.batchSummaryNote = state.summaryNote.trim();
  }
  state.batchOpen = true;
  renderBatchBar();
  updateWorkspaceBatchBadges();
  syncCapabilityButtons();
  showToast(t().toastBatchAdded(wsEntry.name));
}

async function loadMultipleLocalPaths(paths: string[]): Promise<void> {
  const valid = paths.filter((p) => Boolean(p.trim()));
  if (valid.length === 0) return;
  if (valid.length === 1) {
    await loadLocalFileFromServer(valid[0]);
    return;
  }

  syncCurrentItemToBatch({ silent: true });
  await loadLocalFileFromServer(valid[0]);
  syncCurrentItemToBatch({ forceAdd: true, silent: true });

  for (let i = 1; i < valid.length; i++) {
    const p = valid[i];
    const kind = detectKindFromName(p) || 'image';
    const name = p.split(/[\\/]/).pop() || `file_${i + 1}`;
    const already = findMatchingBatchEntry({
      originalPath: kind === 'image' ? p : undefined,
      sourcePdfPath: kind === 'pdf' ? p : undefined,
      pdfPage: kind === 'pdf' ? 1 : undefined,
    });
    if (already) continue;

    let draft: DraftState | null = null;
    let imageKey = `queued_${Date.now()}_${i}`;
    if (state.canServerTools) {
      try {
        const res = await callServer<{ ok: boolean; imageKey: string; draft: DraftState | null }>(
          'app_load_draft',
          kind === 'pdf' ? { sourcePath: p, pdfPage: 1 } : { sourcePath: p },
        );
        if (res?.imageKey) imageKey = res.imageKey;
        if (res?.draft) draft = res.draft;
      } catch {
        // ignore
      }
    }

    state.batchItems.push({
      key: imageKey,
      kind: kind === 'pdf' ? 'pdf-page' : 'image',
      imageName: name,
      originalPath: kind === 'pdf' ? '' : p,
      sourcePdfPath: kind === 'pdf' ? p : '',
      pdfPage: kind === 'pdf' ? 1 : undefined,
      pdfTotalPages: draft?.pdfTotalPages,
      width: draft?.width || 0,
      height: draft?.height || 0,
      annotations: draft?.annotations ? cloneAnnotations(draft.annotations) : [],
      itemNote: draft?.summaryNote || '',
      thumbDataUrl: thumbCache.get(p.toLowerCase()) || '',
      checked: true,
    });
  }

  state.batchOpen = true;
  renderBatchBar();
  updateWorkspaceBatchBadges();
  syncCapabilityButtons();
  showToast(t().toastBatchQueued(valid.length), 3600);
}

async function loadMultipleBrowserFiles(files: File[]): Promise<void> {
  const supported = files.filter((f) => {
    const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
    const isImg = f.type.startsWith('image/') || detectKindFromName(f.name) === 'image';
    return isPdf || isImg;
  });
  if (supported.length === 0) {
    showToast(t().toastUnsupported, 3500);
    return;
  }
  if (supported.length === 1) {
    await loadBrowserFile(supported[0]);
    return;
  }

  syncCurrentItemToBatch({ silent: true });
  await loadBrowserFile(supported[0]);
  syncCurrentItemToBatch({ forceAdd: true, silent: true });

  for (let i = 1; i < supported.length; i++) {
    const file = supported[i];
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (isPdf) {
        let sourcePath = '';
        let baseKey = `upload_pdf_${Date.now()}_${i}`;
        if (state.canServerTools && bytes.byteLength <= 120 * 1024 * 1024) {
          const base64Pdf = uint8ArrayToBase64(bytes);
          const uploadArgs: Record<string, unknown> = {
            imageName: file.name || `document_${i + 1}.pdf`,
            mimeHint: 'application/pdf',
          };
          if (base64Pdf.length > INLINE_PAYLOAD_MAX_CHARS) {
            uploadArgs.blobId = await stageBlobToServer(base64Pdf);
          } else {
            uploadArgs.dataUrl = base64Pdf;
          }
          const saved = await callServer<{ ok: boolean; originalPath: string; imageKey: string }>(
            'app_save_upload',
            uploadArgs,
          );
          if (saved?.ok) {
            sourcePath = saved.originalPath;
            baseKey = saved.imageKey;
          }
        }
        state.batchItems.push({
          key: `${baseKey}_p1`,
          kind: 'pdf-page',
          imageName: file.name || `document_${i + 1}.pdf`,
          originalPath: '',
          sourcePdfPath: sourcePath,
          pdfPage: 1,
          width: 0,
          height: 0,
          annotations: [],
          itemNote: '',
          thumbDataUrl: '',
          checked: true,
        });
      } else {
        const extMatch = /\.([a-z0-9]+)$/i.exec(file.name || '');
        const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '';
        const mimeMap: Record<string, string> = {
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
          '.gif': 'image/gif',
          '.bmp': 'image/bmp',
        };
        const mime =
          file.type && file.type.startsWith('image/')
            ? file.type
            : mimeMap[ext] || 'image/png';
        const dataUrl = `data:${mime};base64,${uint8ArrayToBase64(bytes)}`;
        const fileName = file.name || `image_${i + 1}.png`;
        let originalPath = '';
        let imageKey = `upload_${Date.now()}_${i}`;
        if (state.canServerTools) {
          const uploadArgs: Record<string, unknown> = { imageName: fileName };
          if (dataUrl.length > INLINE_PAYLOAD_MAX_CHARS) {
            uploadArgs.blobId = await stageBlobToServer(dataUrl);
          } else {
            uploadArgs.dataUrl = dataUrl;
          }
          const saved = await callServer<{ ok: boolean; originalPath: string; imageKey: string }>(
            'app_save_upload',
            uploadArgs,
          );
          if (saved?.ok) {
            originalPath = saved.originalPath;
            imageKey = saved.imageKey;
          }
        }
        let thumbDataUrl = '';
        let width = 0;
        let height = 0;
        try {
          const im = await decodeDataUrlToImage(dataUrl);
          width = im.naturalWidth;
          height = im.naturalHeight;
          thumbDataUrl = downscaleToThumb(im);
        } catch {
          // ignore thumb decode error
        }
        state.batchItems.push({
          key: imageKey,
          kind: 'image',
          imageName: fileName,
          originalPath,
          sourcePdfPath: '',
          width,
          height,
          annotations: [],
          itemNote: '',
          thumbDataUrl,
          checked: true,
          memoryDataUrl: originalPath ? undefined : dataUrl,
        });
      }
    } catch (err) {
      console.warn('[image-annotator] batch file enqueue failed:', file.name, err);
    }
  }

  state.batchOpen = true;
  renderBatchBar();
  updateWorkspaceBatchBadges();
  syncCapabilityButtons();
  showToast(t().toastBatchQueued(supported.length), 3600);
}

function renderBatchBar(): void {
  const total = state.batchItems.length;
  const checked = getCheckedBatchItems();
  const totalMarks = checked.reduce((sum, item) => sum + item.annotations.length, 0);

  btnBatchLbl.textContent = total > 0 ? t().batchBtnCount(total) : t().batchBtn;
  btnBatch.classList.toggle('active', state.batchOpen || total >= 2);

  batchBar.hidden = !state.batchOpen;
  if (batchBar.hidden) return;

  batchCountLabel.textContent = t().batchHeader(checked.length, total, totalMarks);

  const currentInBatch =
    Boolean(state.img) &&
    Boolean(
      findMatchingBatchEntry({
        key: state.imageKey,
        originalPath: state.pdfDoc ? undefined : state.originalPath || undefined,
        sourcePdfPath: state.pdfDoc ? state.pdfSourcePath || undefined : undefined,
        pdfPage: state.pdfDoc ? state.pdfPage : undefined,
      }),
    );
  btnBatchAddCurrent.hidden = !state.img || currentInBatch;
  btnBatchClear.disabled = total === 0;

  batchList.innerHTML = '';
  if (total === 0) {
    const hint = document.createElement('div');
    hint.className = 'empty-hint';
    hint.style.padding = '6px 4px';
    hint.textContent = t().batchEmptyHint;
    batchList.appendChild(hint);
    return;
  }

  for (const item of state.batchItems) {
    const card = document.createElement('div');
    card.className = 'batch-card';
    if (item.key === state.imageKey) card.classList.add('active');
    if (!item.checked) card.classList.add('unchecked');
    card.title = `${item.imageName}${item.pdfPage ? ` (P${item.pdfPage})` : ''}`;

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'batch-card-check';
    cb.checked = item.checked;
    cb.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', () => {
      item.checked = cb.checked;
      renderBatchBar();
      syncCapabilityButtons();
    });

    const thumb = document.createElement('div');
    thumb.className = item.kind === 'pdf-page' && !item.thumbDataUrl ? 'batch-card-thumb is-pdf' : 'batch-card-thumb';
    const cachedThumb =
      item.thumbDataUrl ||
      (item.originalPath ? thumbCache.get(item.originalPath.toLowerCase()) : '') ||
      '';
    if (cachedThumb) {
      const imgEl = document.createElement('img');
      imgEl.src = cachedThumb;
      imgEl.alt = '';
      thumb.appendChild(imgEl);
    } else if (item.kind === 'pdf-page') {
      thumb.textContent = `P${item.pdfPage || 1}`;
    } else {
      thumb.textContent = '🖼️';
    }

    const info = document.createElement('div');
    info.className = 'batch-card-info';

    const nameEl = document.createElement('div');
    nameEl.className = 'batch-card-name';
    nameEl.textContent = item.imageName;

    const subEl = document.createElement('div');
    subEl.className = 'batch-card-sub';
    if (item.kind === 'pdf-page' && item.pdfPage) {
      const pageTag = document.createElement('span');
      pageTag.textContent = `P${item.pdfPage}`;
      subEl.appendChild(pageTag);
    }
    const badge = document.createElement('span');
    badge.className =
      item.annotations.length > 0 ? 'batch-card-badge' : 'batch-card-badge empty';
    badge.textContent = t().batchCardMarks(item.annotations.length);
    subEl.appendChild(badge);

    info.appendChild(nameEl);
    info.appendChild(subEl);

    const rmBtn = document.createElement('button');
    rmBtn.className = 'batch-card-rm';
    rmBtn.title = t().batchRemoveTitle;
    rmBtn.textContent = '×';
    rmBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeBatchEntry(item.key);
    });

    card.appendChild(cb);
    card.appendChild(thumb);
    card.appendChild(info);
    card.appendChild(rmBtn);

    card.addEventListener('click', () => {
      void switchToBatchEntry(item);
    });

    batchList.appendChild(card);
  }
}

function updateWorkspaceBatchBadges(): void {
  const byPath = new Map<string, { inBatch: boolean; marks: number }>();
  for (const item of state.batchItems) {
    const p = (item.kind === 'pdf-page' ? item.sourcePdfPath : item.originalPath).toLowerCase();
    if (!p) continue;
    const prev = byPath.get(p) || { inBatch: true, marks: 0 };
    prev.marks += item.annotations.length;
    byPath.set(p, prev);
  }

  workspaceList.querySelectorAll<HTMLElement>('.ws-item[data-ws-key]').forEach((row) => {
    const key = row.dataset.wsKey || '';
    const info = byPath.get(key);
    const badge = row.querySelector<HTMLElement>('.ws-mark-badge');
    const btn = row.querySelector<HTMLButtonElement>('.ws-batch-btn');
    if (badge) {
      if (info && info.marks > 0) {
        badge.hidden = false;
        badge.textContent = String(info.marks);
      } else {
        badge.hidden = true;
      }
    }
    if (btn) {
      btn.classList.toggle('in-batch', Boolean(info));
      btn.textContent = info ? '✓' : '+';
      btn.title = info ? t().wsInBatchTitle : t().wsAddBatchTitle;
    }
  });
}

function decodeDataUrlToImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法解码图片'));
    img.src = dataUrl;
  });
}

// ---------------------------------------------------------------------------
// Image & Multi-Page PDF Loading
// ---------------------------------------------------------------------------
async function releaseActivePdf(): Promise<void> {
  if (state.pdfDoc) {
    try {
      await state.pdfDoc.destroy();
    } catch {
      // ignore
    }
    state.pdfDoc = null;
  }
  state.pdfSourcePath = '';
  state.pdfBaseKey = '';
  state.pdfPage = 1;
  state.pdfTotalPages = 0;
  state.pdfPageMemory.clear();
  renderPdfBar();
}

async function applyCanvasBitmap(params: {
  dataUrl: string;
  name: string;
  originalPath?: string;
  imageKey: string;
  draft?: DraftState | null;
  keepPdfState?: boolean;
  pdfPage?: number;
  preserveSummary?: boolean;
}): Promise<void> {
  // Sync outgoing item into batch queue BEFORE switching state.pdfPage / state.imageKey
  syncCurrentItemToBatch({ silent: true });

  if (!params.keepPdfState) {
    await releaseActivePdf();
  } else if (params.pdfPage != null) {
    state.pdfPage = params.pdfPage;
  }

  const img = await decodeDataUrlToImage(params.dataUrl);

  const isPdf = Boolean(state.pdfDoc);
  const existingBatch = findMatchingBatchEntry({
    key: params.imageKey,
    originalPath: isPdf ? undefined : params.originalPath || undefined,
    sourcePdfPath: isPdf ? state.pdfSourcePath || undefined : undefined,
    pdfPage: isPdf ? state.pdfPage : undefined,
  });

  state.img = img;
  state.imageName = params.name || 'image.png';
  state.originalPath = params.originalPath || '';
  state.originalDataUrl = params.dataUrl;
  state.imageKey = params.imageKey;
  if (existingBatch) {
    existingBatch.key = params.imageKey;
    existingBatch.width = img.naturalWidth;
    existingBatch.height = img.naturalHeight;
    if (!existingBatch.thumbDataUrl) {
      existingBatch.thumbDataUrl = downscaleToThumb(img);
    }
    state.annotations = cloneAnnotations(existingBatch.annotations);
  } else {
    state.annotations = params.draft?.annotations ? cloneAnnotations(params.draft.annotations) : [];
  }
  renumberAnnotations();
  state.selectedId = null;
  state.undoStack = [];
  state.redoStack = [];

  if (!params.preserveSummary) {
    state.summaryNote = existingBatch?.itemNote || params.draft?.summaryNote || '';
    summaryInput.value = isBatchMode() ? state.batchSummaryNote : state.summaryNote;
  }

  dropzone.hidden = true;
  canvasWrap.hidden = false;
  notePopover.hidden = true;

  const pageLabel = state.pdfDoc ? ` · P${state.pdfPage}/${state.pdfTotalPages}` : '';
  imageMeta.textContent = `${state.imageName}${pageLabel} (${img.naturalWidth}×${img.naturalHeight})`;
  imageMeta.title = (state.pdfDoc ? state.pdfSourcePath : state.originalPath) || state.imageName;

  state.fitMode = true;
  resizeCanvasToWrap();
  fitImageToViewport();
  syncCurrentItemToBatch({ silent: true });
  renderBatchBar();
  updateWorkspaceBatchBadges();
  syncUi();
  renderPdfBar();
  renderCanvas();

  // Capture crisp small thumbnail for workspace sidebar cache
  const cacheTarget = state.pdfDoc
    ? state.pdfPage === 1
      ? state.pdfSourcePath
      : ''
    : state.originalPath;
  if (cacheTarget) {
    captureThumbFromImage(cacheTarget, img);
  }
}

function renderPdfBar(): void {
  if (!state.pdfDoc) {
    pdfBar.hidden = true;
    return;
  }
  pdfBar.hidden = false;
  pdfPageInput.value = String(state.pdfPage);
  pdfPageInput.max = String(state.pdfTotalPages);
  pdfTotalPagesEl.textContent = String(state.pdfTotalPages);
  btnPdfPrev.disabled = state.pdfPage <= 1 || state.busy;
  btnPdfNext.disabled = state.pdfPage >= state.pdfTotalPages || state.busy;
  btnPdfHd.classList.toggle('active', state.pdfHighDpi);

  pdfMarkedPagesEl.innerHTML = '';
  const markedPages = Array.from(state.pdfPageMemory.entries())
    .filter(([, mem]) => mem.annotations.length > 0)
    .sort((a, b) => a[0] - b[0]);

  for (const [pageNum, mem] of markedPages) {
    const pill = document.createElement('button');
    pill.className = 'pdf-marked-pill';
    if (pageNum === state.pdfPage) pill.classList.add('current');
    pill.textContent = `P${pageNum}(${mem.annotations.length})`;
    pill.title = t().jumpMarkedTitle(pageNum, mem.annotations.length);
    pill.addEventListener('click', () => void goToPdfPage(pageNum));
    pdfMarkedPagesEl.appendChild(pill);
  }
}

async function renderCurrentPdfPage(pageNum: number, initialDraft?: DraftState | null): Promise<void> {
  if (!state.pdfDoc) return;
  const target = Math.max(1, Math.min(state.pdfTotalPages, Math.floor(pageNum)));
  state.busy = true;
  syncCapabilityButtons();
  setLoading(t().loadingPdfPage(target, state.pdfTotalPages));

  try {
    const rendered = await renderPdfPageToDataUrl(state.pdfDoc, target, state.pdfHighDpi);

    const pageKey = `${state.pdfBaseKey}_p${target}`;
    let draftToUse: DraftState | null = initialDraft ?? null;

    const inMem = state.pdfPageMemory.get(target);
    if (inMem) {
      draftToUse = {
        version: 1,
        imageKey: pageKey,
        imageName: state.imageName,
        originalPath: state.pdfSourcePath || undefined,
        pdfPage: target,
        pdfTotalPages: state.pdfTotalPages,
        width: rendered.width,
        height: rendered.height,
        annotations: inMem.annotations,
        summaryNote: inMem.summaryNote,
        updatedAt: '',
      };
    } else if (!draftToUse && state.canServerTools) {
      try {
        const res = await callServer<{ ok: boolean; imageKey: string; draft: DraftState | null }>(
          'app_load_draft',
          state.pdfSourcePath
            ? { sourcePath: state.pdfSourcePath, pdfPage: target }
            : { imageKey: pageKey },
        );
        if (res?.draft) {
          draftToUse = res.draft;
        }
      } catch {
        // ignore missing draft
      }
    }

    await applyCanvasBitmap({
      dataUrl: rendered.dataUrl,
      name: state.imageName,
      originalPath: state.pdfSourcePath,
      imageKey: pageKey,
      draft: draftToUse,
      keepPdfState: true,
      pdfPage: target,
    });

    if (state.annotations.length > 0) {
      state.pdfPageMemory.set(target, {
        annotations: cloneAnnotations(state.annotations),
        summaryNote: state.summaryNote,
      });
      renderPdfBar();
    }
  } finally {
    state.busy = false;
    setLoading(null);
    syncCapabilityButtons();
    renderPdfBar();
  }
}

async function goToPdfPage(pageNum: number): Promise<void> {
  if (!state.pdfDoc || state.busy) return;
  const target = Math.max(1, Math.min(state.pdfTotalPages, Math.floor(pageNum)));
  if (target === state.pdfPage) {
    pdfPageInput.value = String(state.pdfPage);
    return;
  }

  state.pdfPageMemory.set(state.pdfPage, {
    annotations: cloneAnnotations(state.annotations),
    summaryNote: state.summaryNote,
  });
  scheduleDraftSave();

  await renderCurrentPdfPage(target);
}

async function loadPdfFromBytes(params: {
  bytes: Uint8Array;
  name: string;
  sourcePath: string;
  baseKey: string;
  initialPage?: number;
  initialDraft?: DraftState | null;
}): Promise<void> {
  await releaseActivePdf();
  setLoading(t().loadingPdfParse(params.name));
  state.busy = true;
  syncCapabilityButtons();

  try {
    const pdfDoc = await openPdfDocument(
      params.bytes,
      state.canServerTools ? fetchPdfAssetFromServer : null,
    );
    state.pdfDoc = pdfDoc;
    state.pdfSourcePath = params.sourcePath;
    state.pdfBaseKey = params.baseKey;
    state.pdfTotalPages = pdfDoc.numPages;
    state.imageName = params.name;
    state.pdfPageMemory.clear();

    const startPage = Math.max(1, Math.min(pdfDoc.numPages, params.initialPage || 1));
    state.busy = false;
    await renderCurrentPdfPage(startPage, startPage === 1 ? params.initialDraft : null);
    renderWorkspaceList();
    showToast(t().toastLoadedPdf(params.name, pdfDoc.numPages));
  } catch (err) {
    state.busy = false;
    setLoading(null);
    syncCapabilityButtons();
    throw err;
  }
}

async function readChunkedBytesFromServer(
  filePath: string,
  totalChunks: number,
  chunkSize: number,
  fileName: string,
): Promise<Uint8Array> {
  const parts: Uint8Array[] = new Array(totalChunks);
  let totalLen = 0;
  const batchSize = 4;

  for (let start = 0; start < totalChunks; start += batchSize) {
    const end = Math.min(totalChunks, start + batchSize);
    setLoading(t().loadingChunk(fileName, end, totalChunks));
    const batchPromises: Promise<void>[] = [];
    for (let idx = start; idx < end; idx++) {
      batchPromises.push(
        callServer<{ ok: boolean; chunkIndex: number; base64: string }>('app_read_file_chunk', {
          filePath,
          chunkIndex: idx,
          chunkSize,
        }).then((res) => {
          if (!res?.ok || !res.base64) {
            throw new Error(`读取分片 #${idx} 失败`);
          }
          const arr = base64ToUint8Array(res.base64);
          parts[idx] = arr;
          totalLen += arr.length;
        }),
      );
    }
    await Promise.all(batchPromises);
  }

  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.length;
  }
  return merged;
}

async function loadLocalFileFromServer(rawPath: string, initialPdfPage?: number): Promise<void> {
  if (!state.canServerTools) {
    showToast(t().toastNoServer, 3500);
    return;
  }
  try {
    setLoading(t().loadingFile);
    const res = await callServer<{
      ok: boolean;
      kind: SupportedFileKind;
      path: string;
      name: string;
      mime: string;
      size: number;
      imageKey: string;
      chunked: boolean;
      dataUrl?: string;
      base64?: string;
      chunkSize?: number;
      totalChunks?: number;
      draft: DraftState | null;
    }>('app_load_file', {
      filePath: rawPath,
      workspaceDir: state.workspaceDir || undefined,
    });
    if (!res?.ok) {
      setLoading(null);
      return;
    }

    if (res.kind === 'pdf') {
      let bytes: Uint8Array;
      if (res.chunked && res.totalChunks && res.chunkSize) {
        bytes = await readChunkedBytesFromServer(res.path, res.totalChunks, res.chunkSize, res.name);
      } else if (res.base64) {
        bytes = base64ToUint8Array(res.base64);
      } else {
        throw new Error('PDF 内容为空');
      }
      await loadPdfFromBytes({
        bytes,
        name: res.name,
        sourcePath: res.path,
        baseKey: res.imageKey,
        initialPage: initialPdfPage,
        initialDraft: res.draft,
      });
      return;
    }

    let dataUrl = res.dataUrl || '';
    if (res.chunked && res.totalChunks && res.chunkSize) {
      const bytes = await readChunkedBytesFromServer(res.path, res.totalChunks, res.chunkSize, res.name);
      dataUrl = `data:${res.mime};base64,${uint8ArrayToBase64(bytes)}`;
    }
    setLoading(null);
    await applyCanvasBitmap({
      dataUrl,
      name: res.name,
      originalPath: res.path,
      imageKey: res.imageKey,
      draft: res.draft,
    });
    renderWorkspaceList();
    if (res.draft && res.draft.annotations.length > 0) {
      showToast(t().toastRestoredDraft(res.draft.annotations.length));
    }
  } catch (err) {
    setLoading(null);
    showToast(t().toastLoadFailed(err instanceof Error ? err.message : String(err)), 4200);
  }
}

async function loadBrowserFile(file: File): Promise<void> {
  const isPdf =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const isImage = file.type.startsWith('image/') || detectKindFromName(file.name) === 'image';

  if (!isPdf && !isImage) {
    showToast(t().toastUnsupported, 3500);
    return;
  }

  if (isPdf) {
    setLoading(t().loadingPdfParse(file.name));
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let sourcePath = '';
      let baseKey = `upload_pdf_${Date.now()}`;

      if (state.canServerTools && bytes.byteLength <= 120 * 1024 * 1024) {
        try {
          const base64Pdf = uint8ArrayToBase64(bytes);
          const uploadArgs: Record<string, unknown> = {
            imageName: file.name || 'document.pdf',
            mimeHint: 'application/pdf',
          };
          if (base64Pdf.length > INLINE_PAYLOAD_MAX_CHARS) {
            uploadArgs.blobId = await stageBlobToServer(base64Pdf);
          } else {
            uploadArgs.dataUrl = base64Pdf;
          }
          const saved = await callServer<{
            ok: boolean;
            originalPath: string;
            imageKey: string;
          }>('app_save_upload', uploadArgs);
          if (saved?.ok) {
            sourcePath = saved.originalPath;
            baseKey = saved.imageKey;
          }
        } catch (err) {
          console.warn('[image-annotator] save uploaded PDF warning:', err);
        }
      }

      await loadPdfFromBytes({
        bytes,
        name: file.name || 'document.pdf',
        sourcePath,
        baseKey,
      });
    } catch (err) {
      setLoading(null);
      showToast(`打开 PDF 失败：${err instanceof Error ? err.message : String(err)}`, 4200);
    }
    return;
  }

  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const extMatch = /\.([a-z0-9]+)$/i.exec(file.name || '');
  const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '';
  const fallbackMimeMap: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
  };
  const mime =
    file.type && file.type.startsWith('image/')
      ? file.type
      : fallbackMimeMap[ext] || 'image/png';
  const dataUrl = `data:${mime};base64,${uint8ArrayToBase64(bytes)}`;

  const fileName =
    file.name && file.name !== 'image.png'
      ? file.name
      : `截图_${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.png`;

  let originalPath = '';
  let imageKey = `upload_${Date.now()}`;
  if (state.canServerTools) {
    try {
      const uploadArgs: Record<string, unknown> = { imageName: fileName };
      if (dataUrl.length > INLINE_PAYLOAD_MAX_CHARS) {
        uploadArgs.blobId = await stageBlobToServer(dataUrl);
      } else {
        uploadArgs.dataUrl = dataUrl;
      }
      const saved = await callServer<{
        ok: boolean;
        originalPath: string;
        imageKey: string;
      }>('app_save_upload', uploadArgs);
      if (saved?.ok) {
        originalPath = saved.originalPath;
        imageKey = saved.imageKey;
      }
    } catch (err) {
      console.warn('[image-annotator] save upload warning:', err);
    }
  }

  await applyCanvasBitmap({
    dataUrl,
    name: fileName,
    originalPath,
    imageKey,
  });
  scheduleDraftSave();
  showToast(t().toastLoaded(fileName));
}

// ---------------------------------------------------------------------------
// Workspace Drawer (Real Lazy Thumbnails + Pointer Drag + Click!)
// ---------------------------------------------------------------------------
const thumbCache = new Map<string, string>();
const thumbQueue: Array<{ path: string; host: HTMLElement }> = [];
const thumbRequested = new Set<string>();
let thumbInFlight = 0;
let thumbObserver: IntersectionObserver | null = null;
const THUMB_MAX_AUTO_BYTES = 4 * 1024 * 1024; // Auto-thumb images <= 4MB; huge A1 PNGs cache on open

function downscaleToThumb(img: HTMLImageElement): string {
  const tw = 120;
  const th = 90;
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const cctx = c.getContext('2d');
  if (!cctx) return '';
  const scale = Math.max(tw / Math.max(1, img.naturalWidth), th / Math.max(1, img.naturalHeight));
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  cctx.fillStyle = '#ffffff';
  cctx.fillRect(0, 0, tw, th);
  cctx.drawImage(img, (tw - dw) / 2, (th - dh) / 2, dw, dh);
  return c.toDataURL('image/jpeg', 0.72);
}

function captureThumbFromImage(filePath: string, img: HTMLImageElement): void {
  const key = filePath.toLowerCase();
  if (thumbCache.has(key)) return;
  try {
    const thumb = downscaleToThumb(img);
    if (!thumb) return;
    thumbCache.set(key, thumb);
    // Live-patch any matching visible thumb box in the workspace list
    const el = workspaceList.querySelector<HTMLElement>(
      `.ws-thumb[data-thumb-key="${CSS.escape(key)}"]`,
    );
    if (el) {
      el.classList.remove('is-pdf');
      el.innerHTML = '';
      const imgEl = document.createElement('img');
      imgEl.src = thumb;
      imgEl.alt = '';
      el.appendChild(imgEl);
    }
    let batchUpdated = false;
    for (const item of state.batchItems) {
      const p = (item.kind === 'pdf-page' ? item.sourcePdfPath : item.originalPath).toLowerCase();
      if (p === key && !item.thumbDataUrl) {
        item.thumbDataUrl = thumb;
        batchUpdated = true;
      }
    }
    if (batchUpdated) renderBatchBar();
  } catch {
    // ignore
  }
}

function pumpThumbQueue(): void {
  while (thumbInFlight < 2 && thumbQueue.length > 0) {
    const job = thumbQueue.shift()!;
    const key = job.path.toLowerCase();
    if (thumbCache.has(key) || !job.host.isConnected) continue;
    thumbInFlight++;
    void (async () => {
      try {
        const res = await callServer<{ ok: boolean; chunked: boolean; dataUrl?: string }>(
          'app_load_file',
          { filePath: job.path, workspaceDir: state.workspaceDir || undefined },
        );
        if (res?.ok && !res.chunked && res.dataUrl) {
          const im = new Image();
          await new Promise<void>((resolve, reject) => {
            im.onload = () => resolve();
            im.onerror = () => reject(new Error('thumb decode failed'));
            im.src = res.dataUrl!;
          });
          captureThumbFromImage(job.path, im);
        }
      } catch {
        // leave icon placeholder
      } finally {
        thumbInFlight--;
        pumpThumbQueue();
      }
    })();
  }
}

function ensureThumbObserver(): IntersectionObserver {
  if (!thumbObserver) {
    thumbObserver = new IntersectionObserver(
      (entries) => {
        for (const ent of entries) {
          if (!ent.isIntersecting) continue;
          const el = ent.target as HTMLElement;
          thumbObserver?.unobserve(el);
          const filePath = el.dataset.thumbPath;
          const key = el.dataset.thumbKey;
          if (!filePath || !key || thumbCache.has(key) || thumbRequested.has(key)) continue;
          thumbRequested.add(key);
          thumbQueue.push({ path: filePath, host: el });
          pumpThumbQueue();
        }
      },
      { root: workspaceList, rootMargin: '120px' },
    );
  }
  return thumbObserver;
}

async function refreshWorkspaceFiles(): Promise<void> {
  if (!state.canServerTools) return;
  const dir = workspaceDirInput.value.trim() || state.workspaceDir;
  workspaceList.innerHTML = `<div class="empty-hint">${t().drawerScanning}</div>`;
  try {
    const res = await callServer<{ rootDir: string; files: WorkspaceFileEntry[] }>(
      'app_list_workspace_files',
      { dir: dir || undefined, maxDepth: 4 },
    );
    if (!res) return;
    state.workspaceDir = res.rootDir;
    if (res.rootDir) workspaceDirInput.value = res.rootDir;
    state.workspaceFiles = res.files || [];
    renderWorkspaceList();
  } catch (err) {
    workspaceList.innerHTML = `<div class="empty-hint">${t().toastLoadFailed(err instanceof Error ? err.message : String(err))}</div>`;
  }
}

function renderWorkspaceList(): void {
  const q = workspaceFilterInput.value.trim().toLowerCase();
  const filtered = state.workspaceFiles.filter((item) => {
    if (state.workspaceFilterKind !== 'all' && item.kind !== state.workspaceFilterKind) {
      return false;
    }
    if (!q) return true;
    return item.name.toLowerCase().includes(q) || item.folder.toLowerCase().includes(q);
  });

  thumbObserver?.disconnect();
  workspaceList.innerHTML = '';
  if (filtered.length === 0) {
    workspaceList.innerHTML = `<div class="empty-hint">${t().drawerEmpty}</div>`;
    return;
  }

  const activePath = (state.pdfDoc ? state.pdfSourcePath : state.originalPath).toLowerCase();
  const obs = ensureThumbObserver();

  for (const entry of filtered) {
    const itemEl = document.createElement('div');
    itemEl.className = 'ws-item';
    itemEl.setAttribute('role', 'button');
    itemEl.draggable = false;
    itemEl.tabIndex = 0;
    const key = entry.path.toLowerCase();
    itemEl.dataset.wsKey = key;
    if (activePath && activePath === key) {
      itemEl.classList.add('active');
    }
    itemEl.title = `${entry.path}\n(${t().drawerItemTip})`;

    itemEl.addEventListener('dragstart', (ev) => ev.preventDefault());

    const thumbEl = document.createElement('div');
    thumbEl.className = entry.kind === 'pdf' ? 'ws-thumb is-pdf' : 'ws-thumb';
    thumbEl.dataset.thumbKey = key;
    const cachedThumb = thumbCache.get(key);
    if (cachedThumb) {
      thumbEl.classList.remove('is-pdf');
      const imgEl = document.createElement('img');
      imgEl.src = cachedThumb;
      imgEl.alt = '';
      thumbEl.appendChild(imgEl);
    } else if (entry.kind === 'pdf') {
      thumbEl.textContent = 'PDF';
    } else {
      thumbEl.textContent = '🖼️';
      if (state.canServerTools && entry.size <= THUMB_MAX_AUTO_BYTES) {
        thumbEl.dataset.thumbPath = entry.path;
        obs.observe(thumbEl);
      }
    }

    const metaEl = document.createElement('div');
    metaEl.className = 'ws-meta';

    const nameEl = document.createElement('div');
    nameEl.className = 'ws-name';
    nameEl.textContent = entry.name;

    const subEl = document.createElement('div');
    subEl.className = 'ws-folder';
    subEl.textContent = `${entry.folder ? `${entry.folder} · ` : ''}${formatBytes(entry.size)}`;

    metaEl.appendChild(nameEl);
    metaEl.appendChild(subEl);

    const actionsEl = document.createElement('div');
    actionsEl.className = 'ws-actions';

    const markBadge = document.createElement('span');
    markBadge.className = 'ws-mark-badge';
    markBadge.hidden = true;

    const batchBtn = document.createElement('button');
    batchBtn.type = 'button';
    batchBtn.className = 'ws-batch-btn';
    batchBtn.textContent = '+';
    batchBtn.title = t().wsAddBatchTitle;
    batchBtn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    batchBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      void toggleWorkspaceEntryInBatch(entry);
    });

    actionsEl.appendChild(markBadge);
    actionsEl.appendChild(batchBtn);

    itemEl.appendChild(thumbEl);
    itemEl.appendChild(metaEl);
    itemEl.appendChild(actionsEl);

    // Custom pointer-event drag from workspace drawer -> right annotation stage
    // (100% reliable in Electron/Chromium without HTML5 drag quirks)
    itemEl.addEventListener('pointerdown', (downEvt) => {
      if (downEvt.button !== 0) return;
      downEvt.preventDefault();
      try {
        itemEl.setPointerCapture(downEvt.pointerId);
      } catch {
        // ignore if unsupported
      }

      const startX = downEvt.clientX;
      const startY = downEvt.clientY;
      let dragging = false;
      let ghost: HTMLDivElement | null = null;

      const isOverStage = (cx: number, cy: number): boolean => {
        const r = stageEl.getBoundingClientRect();
        return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
      };

      const onMove = (moveEvt: PointerEvent) => {
        const dist = Math.hypot(moveEvt.clientX - startX, moveEvt.clientY - startY);
        if (!dragging && dist >= 6) {
          dragging = true;
          itemEl.classList.add('dragging-source');
          ghost = document.createElement('div');
          ghost.className = 'drag-ghost';
          ghost.textContent = `${entry.kind === 'pdf' ? '📕' : '🖼️'} ${entry.name}`;
          document.body.appendChild(ghost);
        }
        if (dragging && ghost) {
          ghost.style.left = `${moveEvt.clientX + 12}px`;
          ghost.style.top = `${moveEvt.clientY + 12}px`;
          dragOverlay.hidden = !isOverStage(moveEvt.clientX, moveEvt.clientY);
        }
      };

      const cleanup = () => {
        try {
          if (itemEl.hasPointerCapture(downEvt.pointerId)) {
            itemEl.releasePointerCapture(downEvt.pointerId);
          }
        } catch {
          // ignore
        }
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onCancel, true);
        itemEl.classList.remove('dragging-source');
        if (ghost) {
          ghost.remove();
          ghost = null;
        }
        dragOverlay.hidden = true;
      };

      const onUp = (upEvt: PointerEvent) => {
        const droppedOnStage = dragging && isOverStage(upEvt.clientX, upEvt.clientY);
        const wasClick = !dragging;
        cleanup();
        if (droppedOnStage || wasClick) {
          void loadLocalFileFromServer(entry.path);
          if (wasClick && window.innerWidth < 680) {
            workspaceDrawer.hidden = true;
          }
        }
      };

      const onCancel = () => {
        cleanup();
      };

      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onCancel, true);
    });

    itemEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        void loadLocalFileFromServer(entry.path);
      }
    });
    workspaceList.appendChild(itemEl);
  }
  updateWorkspaceBatchBadges();
}

// ---------------------------------------------------------------------------
// Canvas Geometry, Zoom, Pan & Rendering
// ---------------------------------------------------------------------------
function resizeCanvasToWrap(): void {
  const rect = canvasWrap.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
}

function fitImageToViewport(): void {
  if (!state.img) return;
  const rect = canvasWrap.getBoundingClientRect();
  const pad = 24;
  const availW = Math.max(40, rect.width - pad * 2);
  const availH = Math.max(40, rect.height - pad * 2);
  const scale = Math.min(availW / state.img.naturalWidth, availH / state.img.naturalHeight);
  state.zoom = Math.max(0.05, Math.min(4, scale));
  state.panX = (rect.width - state.img.naturalWidth * state.zoom) / 2;
  state.panY = (rect.height - state.img.naturalHeight * state.zoom) / 2;
  state.fitMode = true;
  updateZoomHud();
}

function setZoomCentered(nextZoom: number, pivotX?: number, pivotY?: number): void {
  if (!state.img) return;
  const rect = canvasWrap.getBoundingClientRect();
  const cx = pivotX ?? rect.width / 2;
  const cy = pivotY ?? rect.height / 2;
  const clamped = Math.max(0.05, Math.min(8, nextZoom));
  const imgX = (cx - state.panX) / state.zoom;
  const imgY = (cy - state.panY) / state.zoom;
  state.zoom = clamped;
  state.panX = cx - imgX * state.zoom;
  state.panY = cy - imgY * state.zoom;
  state.fitMode = false;
  updateZoomHud();
  renderCanvas();
}

function updateZoomHud(): void {
  btnZoom100.textContent = `${Math.round(state.zoom * 100)}%`;
}

function screenToImage(clientX: number, clientY: number): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  const sx = clientX - rect.left;
  const sy = clientY - rect.top;
  return {
    x: (sx - state.panX) / state.zoom,
    y: (sy - state.panY) / state.zoom,
  };
}

let draftItem: AnnotationItem | null = null;

function renderCanvas(): void {
  if (!state.img) return;
  resizeCanvasToWrap();
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.width / dpr;
  const cssH = canvas.height / dpr;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  ctx.translate(state.panX, state.panY);
  ctx.scale(state.zoom, state.zoom);

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
  ctx.shadowBlur = 18 / state.zoom;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, state.img.naturalWidth, state.img.naturalHeight);
  ctx.restore();

  ctx.drawImage(state.img, 0, 0, state.img.naturalWidth, state.img.naturalHeight);

  const itemsToDraw = draftItem ? [...state.annotations, draftItem] : state.annotations;
  drawAnnotations(ctx, itemsToDraw, state.img.naturalWidth, state.img.naturalHeight, {
    selectedId: state.selectedId,
    showBadges: state.showBadges,
    isExport: false,
  });

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Pointer Interactions (Draw / Select / Drag / Pan)
// ---------------------------------------------------------------------------
let isSpaceDown = false;
let isPanning = false;
let panStartClientX = 0;
let panStartClientY = 0;
let panOriginX = 0;
let panOriginY = 0;

let isDrawing = false;
let isDraggingSelected = false;
let dragLastImgX = 0;
let dragLastImgY = 0;
let dragMoved = false;

function updateCanvasCursor(): void {
  canvas.classList.toggle('mode-select', state.tool === 'select' && !isSpaceDown);
  canvas.classList.toggle('mode-pan', isSpaceDown || isPanning);
  canvas.classList.toggle('panning', isPanning);
}

canvas.addEventListener('pointerdown', (e) => {
  if (!state.img) return;
  canvas.setPointerCapture(e.pointerId);

  if (e.button === 1 || (isSpaceDown && e.button === 0)) {
    isPanning = true;
    panStartClientX = e.clientX;
    panStartClientY = e.clientY;
    panOriginX = state.panX;
    panOriginY = state.panY;
    state.fitMode = false;
    updateCanvasCursor();
    return;
  }
  if (e.button !== 0) return;

  const pt = screenToImage(e.clientX, e.clientY);
  const clampedX = Math.max(0, Math.min(state.img.naturalWidth, pt.x));
  const clampedY = Math.max(0, Math.min(state.img.naturalHeight, pt.y));

  if (state.tool === 'select') {
    const hit = hitTestAnnotation(
      state.annotations,
      pt.x,
      pt.y,
      state.img.naturalWidth,
      state.img.naturalHeight,
    );
    state.selectedId = hit ? hit.id : null;
    if (hit) {
      isDraggingSelected = true;
      dragLastImgX = pt.x;
      dragLastImgY = pt.y;
      dragMoved = false;
      openNotePopoverFor(hit, false);
    } else {
      notePopover.hidden = true;
    }
    syncUi();
    renderCanvas();
    return;
  }

  if (state.tool === 'pin' || state.tool === 'text') {
    pushUndoSnapshot();
    const item: AnnotationItem = {
      id: uid(),
      num: state.annotations.length + 1,
      type: state.tool,
      color: state.color,
      strokeWidth: state.strokeWidth,
      px: clampedX,
      py: clampedY,
      text: '',
      showBadge: state.tool === 'pin',
    };
    state.annotations.push(item);
    renumberAnnotations();
    state.selectedId = item.id;
    syncUi();
    renderCanvas();
    openNotePopoverFor(item, true);
    scheduleDraftSave();
    return;
  }

  isDrawing = true;
  const nextNum = state.annotations.length + 1;
  const toolType = state.tool as DrawableType;

  if (toolType === 'pen' || toolType === 'mask') {
    draftItem = {
      id: uid(),
      num: nextNum,
      type: toolType,
      color: toolType === 'mask' ? '#c026d3' : state.color,
      strokeWidth: state.strokeWidth,
      points: [{ x: clampedX, y: clampedY }],
      text: '',
      showBadge: state.showBadges,
    };
  } else {
    draftItem = {
      id: uid(),
      num: nextNum,
      type: toolType,
      color: state.color,
      strokeWidth: state.strokeWidth,
      x: clampedX,
      y: clampedY,
      x2: clampedX,
      y2: clampedY,
      text: '',
      showBadge: state.showBadges,
    };
  }
  renderCanvas();
});

canvas.addEventListener('pointermove', (e) => {
  if (!state.img) return;
  if (isPanning) {
    state.panX = panOriginX + (e.clientX - panStartClientX);
    state.panY = panOriginY + (e.clientY - panStartClientY);
    renderCanvas();
    return;
  }

  const pt = screenToImage(e.clientX, e.clientY);

  if (isDraggingSelected && state.selectedId) {
    const item = state.annotations.find((a) => a.id === state.selectedId);
    if (item) {
      const dx = pt.x - dragLastImgX;
      const dy = pt.y - dragLastImgY;
      if (!dragMoved && Math.hypot(dx, dy) > 1.5) {
        pushUndoSnapshot();
        dragMoved = true;
      }
      if (dragMoved) {
        translateAnnotation(item, dx, dy);
        dragLastImgX = pt.x;
        dragLastImgY = pt.y;
        renderCanvas();
      }
    }
    return;
  }

  if (isDrawing && draftItem) {
    const cx = Math.max(0, Math.min(state.img.naturalWidth, pt.x));
    const cy = Math.max(0, Math.min(state.img.naturalHeight, pt.y));
    if ((draftItem.type === 'pen' || draftItem.type === 'mask') && draftItem.points) {
      const last = draftItem.points[draftItem.points.length - 1];
      if (Math.hypot(cx - last.x, cy - last.y) >= 2) {
        draftItem.points.push({ x: cx, y: cy });
      }
    } else {
      draftItem.x2 = cx;
      draftItem.y2 = cy;
    }
    renderCanvas();
  }
});

function finishPointer(e: PointerEvent): void {
  if (canvas.hasPointerCapture(e.pointerId)) {
    canvas.releasePointerCapture(e.pointerId);
  }
  if (isPanning) {
    isPanning = false;
    updateCanvasCursor();
    return;
  }
  if (isDraggingSelected) {
    isDraggingSelected = false;
    if (dragMoved) {
      scheduleDraftSave();
    }
    return;
  }
  if (isDrawing && draftItem) {
    isDrawing = false;
    const completed = draftItem;
    draftItem = null;

    const isTinyShape =
      (completed.type === 'rect' ||
        completed.type === 'ellipse' ||
        completed.type === 'arrow') &&
      Math.hypot((completed.x2 ?? 0) - (completed.x ?? 0), (completed.y2 ?? 0) - (completed.y ?? 0)) < 5;

    if (!isTinyShape) {
      pushUndoSnapshot();
      state.annotations.push(completed);
      renumberAnnotations();
      state.selectedId = completed.id;
      openNotePopoverFor(completed, false);
      scheduleDraftSave();
    }
    syncUi();
    renderCanvas();
  }
}

canvas.addEventListener('pointerup', finishPointer);
canvas.addEventListener('pointercancel', finishPointer);

canvas.addEventListener('dblclick', (e) => {
  if (!state.img) return;
  const pt = screenToImage(e.clientX, e.clientY);
  const hit = hitTestAnnotation(
    state.annotations,
    pt.x,
    pt.y,
    state.img.naturalWidth,
    state.img.naturalHeight,
  );
  if (hit) {
    state.selectedId = hit.id;
    openNotePopoverFor(hit, true);
    syncUi();
    renderCanvas();
  }
});

canvas.addEventListener(
  'wheel',
  (e) => {
    if (!state.img) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    setZoomCentered(state.zoom * factor, e.clientX - rect.left, e.clientY - rect.top);
  },
  { passive: false },
);

// ---------------------------------------------------------------------------
// Inline Note Popover & Annotation Chips
// ---------------------------------------------------------------------------
function openNotePopoverFor(item: AnnotationItem, focusInput: boolean): void {
  noteBadge.textContent = String(item.num);
  noteBadge.style.background = item.type === 'mask' ? '#c026d3' : item.color;
  noteInput.value = item.text || '';
  noteInput.placeholder =
    item.type === 'text'
      ? t().notePlaceholderText
      : t().notePlaceholderMark(item.num);
  notePopover.hidden = false;
  if (focusInput) {
    window.setTimeout(() => {
      noteInput.focus();
      noteInput.select();
    }, 20);
  }
}

function updateSelectedNote(value: string): void {
  if (!state.selectedId) return;
  const item = state.annotations.find((a) => a.id === state.selectedId);
  if (!item) return;
  item.text = value;
  renderAnnotationStrip();
  renderCanvas();
  scheduleDraftSave();
}

function deleteAnnotationById(id: string): void {
  const idx = state.annotations.findIndex((a) => a.id === id);
  if (idx === -1) return;
  pushUndoSnapshot();
  state.annotations.splice(idx, 1);
  renumberAnnotations();
  if (state.selectedId === id) {
    state.selectedId = null;
    notePopover.hidden = true;
  }
  syncUi();
  renderCanvas();
  scheduleDraftSave();
}

function renderAnnotationStrip(): void {
  const count = state.annotations.length;
  annStrip.hidden = !state.img || count === 0;
  annCountLabel.textContent = state.pdfDoc
    ? t().annCountPdf(state.pdfPage, count)
    : t().annCountImage(count);
  annList.innerHTML = '';

  for (const item of state.annotations) {
    const chip = document.createElement('div');
    chip.className = 'ann-chip';
    if (item.id === state.selectedId) chip.classList.add('selected');

    const numEl = document.createElement('span');
    numEl.className = 'ann-chip-num';
    numEl.style.background = item.type === 'mask' ? '#c026d3' : item.color;
    numEl.textContent = String(item.num);

    const textEl = document.createElement('span');
    textEl.className = 'ann-chip-text';
    const desc = item.text.trim() || t().typeShort[item.type];
    textEl.textContent = desc.length > 36 ? `${desc.slice(0, 35)}…` : desc;

    const delBtn = document.createElement('button');
    delBtn.className = 'ann-chip-del';
    delBtn.title = t().delChipTitle;
    delBtn.textContent = '×';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteAnnotationById(item.id);
    });

    chip.appendChild(numEl);
    chip.appendChild(textEl);
    chip.appendChild(delBtn);

    chip.addEventListener('click', () => {
      state.selectedId = item.id;
      openNotePopoverFor(item, true);
      syncUi();
      renderCanvas();
    });
    annList.appendChild(chip);
  }
}

function syncUi(): void {
  btnUndo.disabled = state.undoStack.length === 0;
  btnRedo.disabled = state.redoStack.length === 0;
  btnClear.disabled = state.annotations.length === 0;
  btnToggleBadges.classList.toggle('active', state.showBadges);

  document.querySelectorAll<HTMLButtonElement>('.tool-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === state.tool);
  });
  document.querySelectorAll<HTMLButtonElement>('.color-dot').forEach((dot) => {
    dot.classList.toggle('active', dot.dataset.color === state.color);
  });
  document.querySelectorAll<HTMLButtonElement>('.size-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.width) === state.strokeWidth);
  });

  renderAnnotationStrip();
  syncCapabilityButtons();
  updateCanvasCursor();
}

// ---------------------------------------------------------------------------
// Export / Attach to Composer / Direct Send to AI
// ---------------------------------------------------------------------------
async function performExport(): Promise<{
  annotatedDataUrl: string;
  maskDataUrl?: string;
  serverResult: ExportResultPayload | null;
}> {
  if (!state.img) throw new Error('请先载入图片或 PDF');

  const annotatedDataUrl = renderExportPng(state.img, state.annotations, state.showBadges);
  const maskDataUrl = renderMaskPng(
    state.img.naturalWidth,
    state.img.naturalHeight,
    state.annotations,
  );
  const summaries = summarizeAnnotations(
    state.annotations,
    state.img.naturalWidth,
    state.img.naturalHeight,
  );

  const isPdf = Boolean(state.pdfDoc);
  let serverResult: ExportResultPayload | null = null;
  if (state.canServerTools) {
    const rawOriginalDataUrl = isPdf || !state.originalPath ? state.originalDataUrl : undefined;
    const totalPayloadChars =
      (rawOriginalDataUrl?.length ?? 0) + annotatedDataUrl.length + (maskDataUrl?.length ?? 0);
    const shouldStage = totalPayloadChars > INLINE_PAYLOAD_MAX_CHARS;

    const exportArgs: Record<string, unknown> = {
      imageName: state.imageName,
      originalPath: isPdf ? undefined : state.originalPath || undefined,
      sourcePdfPath: isPdf ? state.pdfSourcePath || undefined : undefined,
      pdfPage: isPdf ? state.pdfPage : undefined,
      pdfTotalPages: isPdf ? state.pdfTotalPages : undefined,
      width: state.img.naturalWidth,
      height: state.img.naturalHeight,
      annotations: summaries,
      summaryNote: state.summaryNote.trim() || undefined,
    };

    if (rawOriginalDataUrl) {
      if (shouldStage && rawOriginalDataUrl.length > SINGLE_BLOB_STAGE_THRESHOLD) {
        exportArgs.originalBlobId = await stageBlobToServer(rawOriginalDataUrl);
      } else {
        exportArgs.originalDataUrl = rawOriginalDataUrl;
      }
    }

    if (shouldStage && annotatedDataUrl.length > SINGLE_BLOB_STAGE_THRESHOLD) {
      exportArgs.annotatedBlobId = await stageBlobToServer(annotatedDataUrl);
    } else {
      exportArgs.annotatedDataUrl = annotatedDataUrl;
    }

    if (maskDataUrl) {
      if (shouldStage && maskDataUrl.length > SINGLE_BLOB_STAGE_THRESHOLD) {
        exportArgs.maskBlobId = await stageBlobToServer(maskDataUrl);
      } else {
        exportArgs.maskDataUrl = maskDataUrl;
      }
    }

    serverResult = await callServer<ExportResultPayload>('app_export_annotation', exportArgs);
  }

  return { annotatedDataUrl, maskDataUrl, serverResult };
}

async function resolveBatchEntryBitmap(
  entry: BatchEntry,
  tempPdfDocs: Map<string, PdfDocumentHandle>,
): Promise<{ img: HTMLImageElement; originalDataUrl: string; width: number; height: number }> {
  // 1. Currently displayed on canvas
  if (entry.key === state.imageKey && state.img) {
    return {
      img: state.img,
      originalDataUrl: state.originalDataUrl,
      width: state.img.naturalWidth,
      height: state.img.naturalHeight,
    };
  }

  // 2. Another page of currently open PDF
  const isSameOpenPdf =
    entry.kind === 'pdf-page' &&
    Boolean(state.pdfDoc) &&
    ((Boolean(entry.sourcePdfPath) &&
      entry.sourcePdfPath.toLowerCase() === state.pdfSourcePath.toLowerCase()) ||
      (!entry.sourcePdfPath &&
        Boolean(state.pdfBaseKey) &&
        entry.key.startsWith(`${state.pdfBaseKey}_p`)));
  if (isSameOpenPdf && state.pdfDoc) {
    const rendered = await renderPdfPageToDataUrl(
      state.pdfDoc,
      entry.pdfPage || 1,
      Boolean(entry.pdfHighDpi),
    );
    const img = await decodeDataUrlToImage(rendered.dataUrl);
    return { img, originalDataUrl: rendered.dataUrl, width: rendered.width, height: rendered.height };
  }

  // 3. Page of a different local PDF (opened once per PDF path during batch export)
  if (entry.kind === 'pdf-page' && entry.sourcePdfPath && state.canServerTools) {
    const pdfKey = entry.sourcePdfPath.toLowerCase();
    let doc = tempPdfDocs.get(pdfKey);
    if (!doc) {
      const loaded = await callServer<{
        ok: boolean;
        path: string;
        name: string;
        chunked: boolean;
        base64?: string;
        chunkSize?: number;
        totalChunks?: number;
      }>('app_load_file', {
        filePath: entry.sourcePdfPath,
        workspaceDir: state.workspaceDir || undefined,
      });
      if (!loaded?.ok) throw new Error(`无法读取 PDF: ${entry.imageName}`);
      const bytes =
        loaded.chunked && loaded.totalChunks && loaded.chunkSize
          ? await readChunkedBytesFromServer(loaded.path, loaded.totalChunks, loaded.chunkSize, loaded.name)
          : base64ToUint8Array(loaded.base64 || '');
      doc = await openPdfDocument(bytes, fetchPdfAssetFromServer);
      tempPdfDocs.set(pdfKey, doc);
    }
    if (!entry.pdfTotalPages) entry.pdfTotalPages = doc.numPages;
    const rendered = await renderPdfPageToDataUrl(
      doc,
      entry.pdfPage || 1,
      Boolean(entry.pdfHighDpi),
    );
    const img = await decodeDataUrlToImage(rendered.dataUrl);
    return { img, originalDataUrl: rendered.dataUrl, width: rendered.width, height: rendered.height };
  }

  // 4. Local image file on server
  if (entry.kind === 'image' && entry.originalPath && state.canServerTools) {
    const loaded = await callServer<{
      ok: boolean;
      path: string;
      name: string;
      mime: string;
      chunked: boolean;
      dataUrl?: string;
      chunkSize?: number;
      totalChunks?: number;
    }>('app_load_file', {
      filePath: entry.originalPath,
      workspaceDir: state.workspaceDir || undefined,
    });
    if (!loaded?.ok) throw new Error(`无法读取图片: ${entry.imageName}`);
    let dataUrl = loaded.dataUrl || '';
    if (loaded.chunked && loaded.totalChunks && loaded.chunkSize) {
      const bytes = await readChunkedBytesFromServer(
        loaded.path,
        loaded.totalChunks,
        loaded.chunkSize,
        loaded.name,
      );
      dataUrl = `data:${loaded.mime};base64,${uint8ArrayToBase64(bytes)}`;
    }
    const img = await decodeDataUrlToImage(dataUrl);
    return { img, originalDataUrl: dataUrl, width: img.naturalWidth, height: img.naturalHeight };
  }

  // 5. In-memory fallback (standalone browser mode)
  if (entry.memoryDataUrl) {
    const img = await decodeDataUrlToImage(entry.memoryDataUrl);
    return {
      img,
      originalDataUrl: entry.memoryDataUrl,
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
  }

  throw new Error(`找不到源文件数据: ${entry.imageName}`);
}

async function performBatchExport(): Promise<{
  batchResult: BatchExportResultPayload | null;
  renderedDownloads: Array<{ filename: string; dataUrl: string }>;
}> {
  syncCurrentItemToBatch({ silent: true });
  const selected = getCheckedBatchItems();
  if (selected.length === 0) throw new Error('打包清单中未勾选任何图片');

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const batchId =
    `batch_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}_` +
    `${Math.random().toString(36).slice(2, 6)}`;

  const tempPdfDocs = new Map<string, PdfDocumentHandle>();
  const exportedItems: BatchItemExportSummary[] = [];
  const renderedDownloads: Array<{ filename: string; dataUrl: string }> = [];

  try {
    for (let i = 0; i < selected.length; i++) {
      const entry = selected[i];
      setLoading(t().exportingBatchItem(i + 1, selected.length, entry.imageName));

      const bmp = await resolveBatchEntryBitmap(entry, tempPdfDocs);
      const annotatedDataUrl = renderExportPng(bmp.img, entry.annotations, state.showBadges);
      const maskDataUrl = renderMaskPng(bmp.width, bmp.height, entry.annotations);
      const summaries = summarizeAnnotations(entry.annotations, bmp.width, bmp.height);

      const base = entry.imageName.replace(/\.[^.]+$/, '') || `image_${i + 1}`;
      const pageSuffix = entry.pdfPage ? `_p${entry.pdfPage}` : '';
      renderedDownloads.push({
        filename: `${String(i + 1).padStart(2, '0')}_${base}${pageSuffix}_annotated.png`,
        dataUrl: annotatedDataUrl,
      });

      if (state.canServerTools) {
        const isPdf = entry.kind === 'pdf-page';
        const rawOriginalDataUrl =
          isPdf || !entry.originalPath ? bmp.originalDataUrl : undefined;
        const totalPayloadChars =
          (rawOriginalDataUrl?.length ?? 0) +
          annotatedDataUrl.length +
          (maskDataUrl?.length ?? 0);
        const shouldStage = totalPayloadChars > INLINE_PAYLOAD_MAX_CHARS;

        const exportArgs: Record<string, unknown> = {
          imageName: entry.imageName,
          originalPath: isPdf ? undefined : entry.originalPath || undefined,
          sourcePdfPath: isPdf ? entry.sourcePdfPath || undefined : undefined,
          pdfPage: isPdf ? entry.pdfPage || 1 : undefined,
          pdfTotalPages: isPdf ? entry.pdfTotalPages : undefined,
          width: bmp.width,
          height: bmp.height,
          annotations: summaries,
          summaryNote: entry.itemNote.trim() || undefined,
          batchId,
          batchIndex: i + 1,
        };

        if (rawOriginalDataUrl) {
          if (shouldStage && rawOriginalDataUrl.length > SINGLE_BLOB_STAGE_THRESHOLD) {
            exportArgs.originalBlobId = await stageBlobToServer(rawOriginalDataUrl);
          } else {
            exportArgs.originalDataUrl = rawOriginalDataUrl;
          }
        }
        if (shouldStage && annotatedDataUrl.length > SINGLE_BLOB_STAGE_THRESHOLD) {
          exportArgs.annotatedBlobId = await stageBlobToServer(annotatedDataUrl);
        } else {
          exportArgs.annotatedDataUrl = annotatedDataUrl;
        }
        if (maskDataUrl) {
          if (shouldStage && maskDataUrl.length > SINGLE_BLOB_STAGE_THRESHOLD) {
            exportArgs.maskBlobId = await stageBlobToServer(maskDataUrl);
          } else {
            exportArgs.maskDataUrl = maskDataUrl;
          }
        }

        const itemRes = await callServer<ExportResultPayload>('app_export_annotation', exportArgs);
        if (!itemRes) throw new Error(`导出第 ${i + 1} 项失败`);

        exportedItems.push({
          index: i + 1,
          imageName: entry.imageName,
          width: bmp.width,
          height: bmp.height,
          originalPath: itemRes.originalPath,
          sourcePdfPath: itemRes.sourcePdfPath,
          pdfPage: itemRes.pdfPage,
          pdfTotalPages: itemRes.pdfTotalPages,
          annotatedPath: itemRes.annotatedPath,
          maskPath: itemRes.maskPath,
          itemNote: entry.itemNote.trim() || undefined,
          annotations: summaries,
        });
      }
    }

    let batchResult: BatchExportResultPayload | null = null;
    if (state.canServerTools && exportedItems.length > 0) {
      const globalNote = (state.batchSummaryNote || summaryInput.value).trim();
      batchResult = await callServer<BatchExportResultPayload>('app_finalize_batch', {
        batchId,
        globalSummaryNote: globalNote || undefined,
        items: exportedItems,
      });
    }

    return { batchResult, renderedDownloads };
  } finally {
    setLoading(null);
    for (const doc of tempPdfDocs.values()) {
      try {
        await doc.destroy();
      } catch {
        // ignore
      }
    }
  }
}

btnAttach.addEventListener('click', async () => {
  if (!state.canUpdateContext || state.busy) return;
  const batchMode = isBatchMode();
  if (!batchMode && !state.img) return;
  state.busy = true;
  syncCapabilityButtons();
  try {
    if (batchMode) {
      const { batchResult } = await performBatchExport();
      if (!batchResult) throw new Error('服务端批量导出失败');

      const descPreview = batchResult.items
        .slice(0, 3)
        .map((it) => `${it.imageName}${it.pdfPage ? ` P${it.pdfPage}` : ''}(${it.annotations.length})`)
        .join(' · ');

      await app.updateModelContext({
        content: [
          {
            type: 'text',
            text: batchResult.markdownSummary,
            _meta: {
              'com.google.antigravity/ui': {
                label: batchResult.label,
                description: descPreview,
              },
            },
          } as { type: 'text'; text: string },
        ],
      });

      state.contextAttached = true;
      showToast(t().toastBatchAttached(batchResult.itemCount), 3800);
      return;
    }

    const { serverResult } = await performExport();
    if (!serverResult) throw new Error('服务端导出失败');

    const descPreview =
      state.annotations.length > 0
        ? state.annotations
            .slice(0, 3)
            .map((a) => `#${a.num} ${a.text.trim() || t().typeShort[a.type]}`)
            .join(' · ')
        : state.summaryNote.trim() || serverResult.label;

    await app.updateModelContext({
      content: [
        {
          type: 'text',
          text: serverResult.markdownSummary,
          _meta: {
            'com.google.antigravity/ui': {
              label: serverResult.label,
              description: descPreview,
            },
          },
        } as { type: 'text'; text: string },
      ],
    });

    state.contextAttached = true;
    showToast(t().toastAttached, 3500);
  } catch (err) {
    showToast(t().toastAttachFailed(err instanceof Error ? err.message : String(err)), 4000);
  } finally {
    state.busy = false;
    syncCapabilityButtons();
  }
});

btnClearAttach.addEventListener('click', async () => {
  if (!state.canUpdateContext) return;
  try {
    await app.updateModelContext({ content: [] });
    state.contextAttached = false;
    syncCapabilityButtons();
    showToast(t().toastClearedAttach);
  } catch (err) {
    showToast(t().toastAttachFailed(err instanceof Error ? err.message : String(err)));
  }
});

btnSend.addEventListener('click', async () => {
  if (!state.canMessage || state.busy) return;
  const batchMode = isBatchMode();
  if (!batchMode && !state.img) return;
  state.busy = true;
  syncCapabilityButtons();
  try {
    let markdownSummary = '';
    let sentBatchCount = 0;

    if (batchMode) {
      const { batchResult } = await performBatchExport();
      if (!batchResult) throw new Error('Server batch export failed');
      markdownSummary = batchResult.markdownSummary;
      sentBatchCount = batchResult.itemCount;
    } else {
      const { serverResult } = await performExport();
      if (!serverResult) throw new Error('Server export failed');
      markdownSummary = serverResult.markdownSummary;
    }

    if (state.contextAttached && state.canUpdateContext) {
      await app.updateModelContext({ content: [] });
      state.contextAttached = false;
    }

    const sendRes = await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: markdownSummary }],
    });
    if (sendRes?.isError) {
      throw new Error('Host rejected message');
    }
    showToast(sentBatchCount > 1 ? t().toastBatchSent(sentBatchCount) : t().toastSent, 3200);
  } catch (err) {
    showToast(t().toastSendFailed(err instanceof Error ? err.message : String(err)), 4000);
  } finally {
    state.busy = false;
    syncCapabilityButtons();
  }
});

btnDownload.addEventListener('click', async () => {
  if (state.busy) return;
  const batchMode = isBatchMode();
  if (!batchMode && !state.img) return;
  state.busy = true;
  syncCapabilityButtons();
  try {
    if (batchMode) {
      const { batchResult, renderedDownloads } = await performBatchExport();
      if (batchResult?.batchDir) {
        try {
          await navigator.clipboard.writeText(batchResult.markdownSummary);
          showToast(t().toastBatchExportCopied(batchResult.itemCount), 3800);
        } catch {
          showToast(t().toastBatchExportDir(batchResult.batchDir), 3800);
        }
      } else {
        for (const dl of renderedDownloads) {
          const a = document.createElement('a');
          a.href = dl.dataUrl;
          a.download = dl.filename;
          a.click();
        }
        showToast(t().toastDownloaded);
      }
      return;
    }

    const { annotatedDataUrl, serverResult } = await performExport();
    const a = document.createElement('a');
    a.href = annotatedDataUrl;
    const base = state.imageName.replace(/\.[^.]+$/, '') || 'image';
    const pageSuffix = state.pdfDoc ? `_p${state.pdfPage}` : '';
    a.download = `${base}${pageSuffix}_annotated.png`;
    a.click();

    if (serverResult?.annotatedPath) {
      try {
        await navigator.clipboard.writeText(serverResult.markdownSummary);
        showToast(t().toastExportCopied, 3500);
      } catch {
        showToast(t().toastExportPath(serverResult.annotatedPath), 3500);
      }
    } else {
      showToast(t().toastDownloaded);
    }
  } catch (err) {
    showToast(t().toastExportFailed(err instanceof Error ? err.message : String(err)), 4000);
  } finally {
    state.busy = false;
    syncCapabilityButtons();
  }
});

// ---------------------------------------------------------------------------
// Toolbar, PDF Bar, Workspace Drawer, Universal Drag & Drop, Smart Paste
// ---------------------------------------------------------------------------
btnPickFile.addEventListener('click', () => fileInput.click());
btnDzPick.addEventListener('click', () => fileInput.click());

btnBatch.addEventListener('click', () => {
  if (state.batchItems.length === 0 && state.img) {
    syncCurrentItemToBatch({ forceAdd: true, silent: true });
    state.batchOpen = true;
    renderBatchBar();
    updateWorkspaceBatchBadges();
    syncCapabilityButtons();
    showToast(t().toastBatchAdded(state.imageName));
  } else {
    state.batchOpen = !state.batchOpen;
    renderBatchBar();
  }
  window.setTimeout(() => {
    if (state.fitMode) fitImageToViewport();
    renderCanvas();
  }, 30);
});

btnBatchAddCurrent.addEventListener('click', () => {
  if (!state.img) return;
  syncCurrentItemToBatch({ forceAdd: true });
  showToast(t().toastBatchAdded(state.imageName));
});

btnBatchAddFiles.addEventListener('click', () => fileInput.click());
btnBatchClear.addEventListener('click', clearBatchQueue);

fileInput.addEventListener('change', () => {
  const files = Array.from(fileInput.files || []);
  if (files.length > 1) {
    void loadMultipleBrowserFiles(files);
  } else if (files[0]) {
    void loadBrowserFile(files[0]);
  }
  fileInput.value = '';
});

btnPdfPrev.addEventListener('click', () => void goToPdfPage(state.pdfPage - 1));
btnPdfNext.addEventListener('click', () => void goToPdfPage(state.pdfPage + 1));
pdfPageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const val = parseInt(pdfPageInput.value, 10);
    if (!Number.isNaN(val)) void goToPdfPage(val);
    pdfPageInput.blur();
  }
});
pdfPageInput.addEventListener('change', () => {
  const val = parseInt(pdfPageInput.value, 10);
  if (!Number.isNaN(val)) void goToPdfPage(val);
});
btnPdfHd.addEventListener('click', async () => {
  if (!state.pdfDoc || state.busy) return;
  state.pdfHighDpi = !state.pdfHighDpi;
  state.pdfPageMemory.set(state.pdfPage, {
    annotations: cloneAnnotations(state.annotations),
    summaryNote: state.summaryNote,
  });
  await renderCurrentPdfPage(state.pdfPage);
  showToast(state.pdfHighDpi ? t().pdfHdOnToast : t().pdfHdOffToast);
});

btnLang.addEventListener('click', () => {
  state.langPinnedByUser = true;
  const nextLang: UiLang = state.lang === 'zh' ? 'en' : 'zh';
  applyUiLanguage(nextLang);
  if (state.canServerTools) {
    void callServer('app_save_settings', { lang: nextLang }).catch(() => {});
  }
});

function toggleWorkspaceDrawer(forceOpen?: boolean): void {
  const open = forceOpen ?? workspaceDrawer.hidden;
  workspaceDrawer.hidden = !open;
  if (open) {
    void refreshWorkspaceFiles();
  }
  window.setTimeout(() => {
    if (state.fitMode) fitImageToViewport();
    renderCanvas();
  }, 30);
}

btnToggleWorkspace.addEventListener('click', () => toggleWorkspaceDrawer());
btnDzWorkspace.addEventListener('click', () => toggleWorkspaceDrawer(true));
btnCloseDrawer.addEventListener('click', () => toggleWorkspaceDrawer(false));
btnRefreshWorkspace.addEventListener('click', () => void refreshWorkspaceFiles());
workspaceDirInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void refreshWorkspaceFiles();
});
workspaceFilterInput.addEventListener('input', () => renderWorkspaceList());

document.querySelectorAll<HTMLButtonElement>('.ws-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll<HTMLButtonElement>('.ws-tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    state.workspaceFilterKind = (tab.dataset.kind as 'all' | SupportedFileKind) || 'all';
    renderWorkspaceList();
  });
});

btnDzResume.addEventListener('click', () => {
  if (state.lastSession?.originalPath) {
    void loadLocalFileFromServer(state.lastSession.originalPath, state.lastSession.pdfPage);
  }
});

document.querySelectorAll<HTMLButtonElement>('.tool-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.tool = btn.dataset.tool as ToolType;
    syncUi();
  });
});

document.querySelectorAll<HTMLButtonElement>('.color-dot').forEach((dot) => {
  dot.addEventListener('click', () => {
    state.color = dot.dataset.color || '#ef4444';
    if (state.selectedId) {
      const sel = state.annotations.find((a) => a.id === state.selectedId);
      if (sel && sel.type !== 'mask') {
        pushUndoSnapshot();
        sel.color = state.color;
        noteBadge.style.background = state.color;
        renderCanvas();
        scheduleDraftSave();
      }
    }
    syncUi();
  });
});

document.querySelectorAll<HTMLButtonElement>('.size-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.strokeWidth = Number(btn.dataset.width) || 4;
    syncUi();
  });
});

btnToggleBadges.addEventListener('click', () => {
  state.showBadges = !state.showBadges;
  syncUi();
  renderCanvas();
});

function doUndo(): void {
  if (state.undoStack.length === 0) return;
  state.redoStack.push(cloneAnnotations(state.annotations));
  state.annotations = state.undoStack.pop()!;
  renumberAnnotations();
  if (state.selectedId && !state.annotations.some((a) => a.id === state.selectedId)) {
    state.selectedId = null;
    notePopover.hidden = true;
  }
  syncUi();
  renderCanvas();
  scheduleDraftSave();
}

function doRedo(): void {
  if (state.redoStack.length === 0) return;
  state.undoStack.push(cloneAnnotations(state.annotations));
  state.annotations = state.redoStack.pop()!;
  renumberAnnotations();
  syncUi();
  renderCanvas();
  scheduleDraftSave();
}

btnUndo.addEventListener('click', doUndo);
btnRedo.addEventListener('click', doRedo);
btnClear.addEventListener('click', () => {
  if (state.annotations.length === 0) return;
  pushUndoSnapshot();
  state.annotations = [];
  state.selectedId = null;
  notePopover.hidden = true;
  syncUi();
  renderCanvas();
  scheduleDraftSave();
});

btnZoomIn.addEventListener('click', () => setZoomCentered(state.zoom * 1.25));
btnZoomOut.addEventListener('click', () => setZoomCentered(state.zoom / 1.25));
btnZoomFit.addEventListener('click', () => {
  fitImageToViewport();
  renderCanvas();
});
btnZoom100.addEventListener('click', () => setZoomCentered(1));

noteInput.addEventListener('input', () => updateSelectedNote(noteInput.value));
noteInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === 'Escape') {
    e.preventDefault();
    notePopover.hidden = true;
    noteInput.blur();
  }
});
btnNoteOk.addEventListener('click', () => {
  notePopover.hidden = true;
});
btnNoteDel.addEventListener('click', () => {
  if (state.selectedId) deleteAnnotationById(state.selectedId);
});

summaryInput.addEventListener('input', () => {
  if (isBatchMode()) {
    state.batchSummaryNote = summaryInput.value;
  } else {
    state.summaryNote = summaryInput.value;
    scheduleDraftSave();
  }
});

// ---------------------------------------------------------------------------
// Universal Drag & Drop (Workspace panel, Explorer, Chat images, Drawer items)
// ---------------------------------------------------------------------------
function safeGetData(dt: DataTransfer, mime: string): string {
  try {
    return dt.getData(mime) || '';
  } catch {
    return '';
  }
}

let dragDepth = 0;
let dragHideTimer: number | undefined;

document.addEventListener(
  'dragenter',
  (e) => {
    if (!e.dataTransfer) return;
    e.preventDefault();
    dragDepth++;
    dragOverlay.hidden = false;
    window.clearTimeout(dragHideTimer);
  },
  true,
);

document.addEventListener(
  'dragover',
  (e) => {
    if (!e.dataTransfer) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    dragOverlay.hidden = false;
    window.clearTimeout(dragHideTimer);
    dragHideTimer = window.setTimeout(() => {
      dragDepth = 0;
      dragOverlay.hidden = true;
    }, 350);
  },
  true,
);

document.addEventListener(
  'dragleave',
  () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dragOverlay.hidden = true;
  },
  true,
);

window.addEventListener('dragend', () => {
  dragDepth = 0;
  dragOverlay.hidden = true;
});

window.addEventListener('blur', () => {
  dragDepth = 0;
  dragOverlay.hidden = true;
});

document.addEventListener(
  'drop',
  async (e) => {
    dragDepth = 0;
    window.clearTimeout(dragHideTimer);
    dragOverlay.hidden = true;
    if (!e.dataTransfer) return;
    e.preventDefault();

    try {
      // 1. Internal path payload
      const internalPath = safeGetData(e.dataTransfer, 'application/x-annotator-path');
      if (internalPath) {
        await loadLocalFileFromServer(internalPath);
        return;
      }

      // 2. Native OS / Explorer file drop (supports single OR multi-file drop!)
      const droppedFiles: File[] = Array.from(e.dataTransfer.files || []);
      if (droppedFiles.length === 0 && e.dataTransfer.items) {
        for (const item of Array.from(e.dataTransfer.items)) {
          if (item.kind === 'file') {
            const f = item.getAsFile();
            if (f) droppedFiles.push(f);
          }
        }
      }
      if (droppedFiles.length > 1) {
        await loadMultipleBrowserFiles(droppedFiles);
        return;
      }
      if (droppedFiles.length === 1) {
        await loadBrowserFile(droppedFiles[0]);
        return;
      }

      // 3. Synchronously collect all string MIME payloads before yielding to microtasks
      const uriList = safeGetData(e.dataTransfer, 'text/uri-list');
      const vscodeUriList = safeGetData(e.dataTransfer, 'application/vnd.code.uri-list');
      const resourceUrls =
        safeGetData(e.dataTransfer, 'ResourceURLs') ||
        safeGetData(e.dataTransfer, 'resourceurls');
      const codeEditors = safeGetData(e.dataTransfer, 'CodeEditors');
      const plainText = safeGetData(e.dataTransfer, 'text/plain');
      const html = safeGetData(e.dataTransfer, 'text/html');

      const extraEntries: Record<string, string> = {};
      const types = Array.from(e.dataTransfer.types || []);
      for (const type of types) {
        if (
          type !== 'Files' &&
          type !== 'text/uri-list' &&
          type !== 'application/vnd.code.uri-list' &&
          type !== 'ResourceURLs' &&
          type !== 'resourceurls' &&
          type !== 'CodeEditors' &&
          type !== 'text/plain' &&
          type !== 'text/html'
        ) {
          const val = safeGetData(e.dataTransfer, type);
          if (val) extraEntries[type] = val;
        }
      }

      // Also collect async DataTransferItem strings (some Chromium builds expose data only here)
      if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
        const stringItems = Array.from(e.dataTransfer.items).filter((it) => it.kind === 'string');
        await Promise.all(
          stringItems.map(
            (it) =>
              new Promise<void>((resolve) => {
                try {
                  it.getAsString((val) => {
                    if (val && !extraEntries[`item:${it.type}`]) {
                      extraEntries[`item:${it.type}`] = val;
                    }
                    resolve();
                  });
                } catch {
                  resolve();
                }
              }),
          ),
        );
      }

      const extractedList = extractPathsFromDropPayloads({
        uriList,
        vscodeUriList,
        resourceUrls,
        codeEditors,
        plainText,
        html,
        extraEntries,
      });

      if (extractedList.length > 0) {
        const pathEntries = extractedList.filter((x) => x.kind === 'path').map((x) => x.value);
        if (pathEntries.length > 1) {
          await loadMultipleLocalPaths(pathEntries);
          return;
        }
        const extracted = extractedList[0];
        if (extracted.kind === 'dataUrl') {
          if (extracted.value.startsWith('data:application/pdf')) {
            const b64 = extracted.value.replace(/^data:[^;]+;base64,/, '');
            await loadPdfFromBytes({
              bytes: base64ToUint8Array(b64),
              name: `dropped_${Date.now()}.pdf`,
              sourcePath: '',
              baseKey: `drop_pdf_${Date.now()}`,
            });
          } else {
            await applyCanvasBitmap({
              dataUrl: extracted.value,
              name: `dropped_${Date.now()}.png`,
              imageKey: `drop_img_${Date.now()}`,
            });
          }
          return;
        }
        await loadLocalFileFromServer(extracted.value);
        return;
      }

      showToast(t().toastDropUnknown(types.join(', ')), 4500);
    } catch (err) {
      setLoading(null);
      showToast(t().toastDropFailed(err instanceof Error ? err.message : String(err)), 4500);
    }
  },
  true,
);

// ---------------------------------------------------------------------------
// Smart Ctrl+V Paste (Clipboard Image, PDF File, OR Copied File Path / URI)
// ---------------------------------------------------------------------------
window.addEventListener('paste', (e) => {
  const target = e.target as HTMLElement | null;
  const typing =
    target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

  const items = e.clipboardData?.items;
  if (items) {
    for (const item of items) {
      if (item.type.startsWith('image/') || item.type === 'application/pdf') {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void loadBrowserFile(file);
          return;
        }
      }
    }
  }

  if (typing) return;
  const pastedText = e.clipboardData?.getData('text/plain')?.trim();
  if (pastedText) {
    const firstLine = pastedText.split(/\r?\n/)[0].trim();
    const norm = normalizeDroppedPath(firstLine);
    if (norm && detectKindFromName(norm)) {
      e.preventDefault();
      void loadLocalFileFromServer(norm);
    }
  }
});

// ---------------------------------------------------------------------------
// Keyboard Shortcuts
// ---------------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement | null;
  const typing =
    target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    if (typing) return;
    e.preventDefault();
    if (e.shiftKey) doRedo();
    else doUndo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    if (typing) return;
    e.preventDefault();
    doRedo();
    return;
  }

  if (typing) return;

  if (e.code === 'Space' && !isSpaceDown) {
    e.preventDefault();
    isSpaceDown = true;
    updateCanvasCursor();
    return;
  }

  if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedId) {
    e.preventDefault();
    deleteAnnotationById(state.selectedId);
    return;
  }

  if (state.pdfDoc) {
    if (e.key === 'PageUp' || e.key === '[') {
      e.preventDefault();
      void goToPdfPage(state.pdfPage - 1);
      return;
    }
    if (e.key === 'PageDown' || e.key === ']') {
      e.preventDefault();
      void goToPdfPage(state.pdfPage + 1);
      return;
    }
  }

  const key = e.key.toLowerCase();
  const toolKeyMap: Record<string, ToolType> = {
    v: 'select',
    p: 'pen',
    r: 'rect',
    o: 'ellipse',
    a: 'arrow',
    n: 'pin',
    t: 'text',
    m: 'mask',
  };
  if (toolKeyMap[key]) {
    state.tool = toolKeyMap[key];
    syncUi();
  } else if (key === '0' && state.img) {
    fitImageToViewport();
    renderCanvas();
  } else if (key === '1' && state.img) {
    setZoomCentered(1);
  } else if (e.key === 'Escape') {
    state.selectedId = null;
    notePopover.hidden = true;
    syncUi();
    renderCanvas();
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') {
    isSpaceDown = false;
    updateCanvasCursor();
  }
});

// Auto-refit / redraw on viewport resize
const ro = new ResizeObserver(() => {
  if (!state.img) return;
  resizeCanvasToWrap();
  if (state.fitMode) fitImageToViewport();
  renderCanvas();
});
ro.observe(canvasWrap);

applyUiLanguage(state.lang);
syncUi();
void initMcpBridge();
