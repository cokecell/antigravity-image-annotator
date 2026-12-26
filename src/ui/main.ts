import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps/app-with-deps';
import {
  summarizeAnnotations,
  type AnnotationItem,
  type DraftState,
  type DrawableType,
  type ExportResultPayload,
  type ToolType,
  type WorkspaceImageEntry,
} from '../shared/types.js';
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
interface AppState {
  connected: boolean;
  canServerTools: boolean;
  canMessage: boolean;
  canUpdateContext: boolean;

  tool: ToolType;
  color: string;
  strokeWidth: number;
  showBadges: boolean;

  img: HTMLImageElement | null;
  imageName: string;
  imageKey: string;
  originalPath: string;
  originalDataUrl: string;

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
  workspaceImages: WorkspaceImageEntry[];
  lastSession: { originalPath?: string; imageName?: string; imageKey?: string } | null;

  contextAttached: boolean;
  busy: boolean;
}

const state: AppState = {
  connected: false,
  canServerTools: false,
  canMessage: false,
  canUpdateContext: false,

  tool: 'pen',
  color: '#ef4444',
  strokeWidth: 4,
  showBadges: true,

  img: null,
  imageName: '',
  imageKey: '',
  originalPath: '',
  originalDataUrl: '',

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
  workspaceImages: [],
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
const btnToggleBadges = $<HTMLButtonElement>('btn-toggle-badges');
const btnUndo = $<HTMLButtonElement>('btn-undo');
const btnRedo = $<HTMLButtonElement>('btn-redo');
const btnClear = $<HTMLButtonElement>('btn-clear');

const workspaceDrawer = $<HTMLElement>('workspace-drawer');
const btnCloseDrawer = $<HTMLButtonElement>('btn-close-drawer');
const workspaceDirInput = $<HTMLInputElement>('workspace-dir-input');
const workspaceFilterInput = $<HTMLInputElement>('workspace-filter-input');
const btnRefreshWorkspace = $<HTMLButtonElement>('btn-refresh-workspace');
const workspaceList = $<HTMLElement>('workspace-list');

const dropzone = $<HTMLElement>('dropzone');
const btnDzPick = $<HTMLButtonElement>('btn-dz-pick');
const btnDzWorkspace = $<HTMLButtonElement>('btn-dz-workspace');
const btnDzResume = $<HTMLButtonElement>('btn-dz-resume');
const dragOverlay = $<HTMLElement>('drag-overlay');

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

// ---------------------------------------------------------------------------
// MCP App SDK Bridge
// ---------------------------------------------------------------------------
const app = new App({ name: 'image-annotator', version: '0.1.0' }, {});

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

let draftSaveTimer: number | undefined;
function scheduleDraftSave(): void {
  if (!state.img || !state.imageKey || !state.canServerTools) return;
  window.clearTimeout(draftSaveTimer);
  draftSaveTimer = window.setTimeout(async () => {
    if (!state.img || !state.imageKey) return;
    try {
      await callServer('app_save_draft', {
        imageKey: state.imageKey,
        imageName: state.imageName,
        originalPath: state.originalPath || undefined,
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
        workspaceDir?: string;
        prompt?: string;
        lastSession?: { originalPath?: string; imageName?: string; imageKey?: string } | null;
      }
    | undefined;
  if (!sc) return;

  if (sc.prompt) {
    state.summaryNote = sc.prompt;
    summaryInput.value = sc.prompt;
  }
  if (sc.workspaceDir) {
    state.workspaceDir = sc.workspaceDir;
    workspaceDirInput.value = sc.workspaceDir;
  }
  if (sc.lastSession?.originalPath) {
    state.lastSession = sc.lastSession;
    btnDzResume.hidden = false;
    btnDzResume.textContent = `⏱️ 恢复上次标注 (${sc.lastSession.imageName || '草稿'})`;
  }
  if (sc.initialImagePath) {
    await loadLocalImageFromServer(sc.initialImagePath);
  }
};

function syncCapabilityButtons(): void {
  const hasImage = Boolean(state.img);
  btnDownload.disabled = !hasImage || state.busy;

  if (state.connected) {
    btnAttach.hidden = !state.canUpdateContext;
    btnSend.hidden = !state.canMessage;
    btnAttach.disabled = !hasImage || state.busy || !state.canUpdateContext;
    btnSend.disabled = !hasImage || state.busy || !state.canMessage;
    btnToggleWorkspace.hidden = !state.canServerTools;
    btnDzWorkspace.hidden = !state.canServerTools;
  } else {
    // Standalone browser testing fallback
    btnAttach.hidden = true;
    btnSend.hidden = true;
    btnToggleWorkspace.hidden = true;
    btnDzWorkspace.hidden = true;
  }

  btnAttach.classList.toggle('attached', state.contextAttached);
  btnAttach.textContent = state.contextAttached ? '✓ 已附到输入框' : '📎 附到输入框';
  btnClearAttach.hidden = !state.contextAttached;
}

async function initMcpBridge(): Promise<void> {
  if (window.parent === window) {
    // Standalone browser preview mode
    syncCapabilityButtons();
    return;
  }
  try {
    await app.connect();
    state.connected = true;

    const hostCtx = app.getHostContext();
    if (hostCtx?.theme) applyDocumentTheme(hostCtx.theme);
    if (hostCtx?.styles?.variables) applyHostStyleVariables(hostCtx.styles.variables);

    const caps = app.getHostCapabilities();
    state.canServerTools = Boolean(caps?.serverTools);
    state.canMessage = Boolean(caps?.message);
    state.canUpdateContext = Boolean(caps?.updateModelContext);
    syncCapabilityButtons();

    // Fetch last session & default workspace when opened via "+" or sidebar
    if (state.canServerTools && !state.workspaceDir) {
      const session = await callServer<{
        lastSession?: { originalPath?: string; imageName?: string; imageKey?: string } | null;
        defaultWorkspaceDir?: string;
      }>('app_get_last_session', {});
      if (session?.defaultWorkspaceDir && !state.workspaceDir) {
        state.workspaceDir = session.defaultWorkspaceDir;
        workspaceDirInput.value = session.defaultWorkspaceDir;
      }
      if (session?.lastSession?.originalPath && !state.lastSession) {
        state.lastSession = session.lastSession;
        btnDzResume.hidden = false;
        btnDzResume.textContent = `⏱️ 恢复上次标注 (${session.lastSession.imageName || '草稿'})`;
      }
    }
  } catch (err) {
    console.warn('[image-annotator] MCP connect skipped/failed:', err);
    syncCapabilityButtons();
  }
}

// ---------------------------------------------------------------------------
// Image Loading
// ---------------------------------------------------------------------------
async function applyLoadedImage(params: {
  dataUrl: string;
  name: string;
  originalPath?: string;
  imageKey?: string;
  draft?: DraftState | null;
}): Promise<void> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('无法解码图片'));
    img.src = params.dataUrl;
  });

  state.img = img;
  state.imageName = params.name || 'image.png';
  state.originalPath = params.originalPath || '';
  state.originalDataUrl = params.dataUrl;
  state.imageKey = params.imageKey || `local_${Date.now()}`;
  state.annotations = params.draft?.annotations ? cloneAnnotations(params.draft.annotations) : [];
  renumberAnnotations();
  state.selectedId = null;
  state.undoStack = [];
  state.redoStack = [];
  if (params.draft?.summaryNote && !state.summaryNote) {
    state.summaryNote = params.draft.summaryNote;
    summaryInput.value = state.summaryNote;
  }

  dropzone.hidden = true;
  canvasWrap.hidden = false;
  notePopover.hidden = true;

  imageMeta.textContent = `${state.imageName} (${img.naturalWidth}×${img.naturalHeight})`;
  imageMeta.title = state.originalPath || state.imageName;

  state.fitMode = true;
  resizeCanvasToWrap();
  fitImageToViewport();
  syncUi();
  renderCanvas();

  if (params.draft && params.draft.annotations.length > 0) {
    showToast(`已恢复上次的 ${params.draft.annotations.length} 处标注`);
  }
}

async function loadLocalImageFromServer(imagePath: string): Promise<void> {
  try {
    showToast('正在载入图片...', 1500);
    const res = await callServer<{
      ok: boolean;
      path: string;
      name: string;
      dataUrl: string;
      imageKey: string;
      draft: DraftState | null;
    }>('app_load_image', { imagePath });
    if (!res?.ok) return;
    await applyLoadedImage({
      dataUrl: res.dataUrl,
      name: res.name,
      originalPath: res.path,
      imageKey: res.imageKey,
      draft: res.draft,
    });
    renderWorkspaceList();
  } catch (err) {
    showToast(`载入失败：${err instanceof Error ? err.message : String(err)}`, 4000);
  }
}

async function loadImageFromFile(file: File): Promise<void> {
  if (!file.type.startsWith('image/')) {
    showToast('请拖入或选择图片文件 (PNG / JPG / WebP / GIF)');
    return;
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });

  const fileName =
    file.name && file.name !== 'image.png'
      ? file.name
      : `截图_${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.png`;

  let originalPath = '';
  let imageKey = `upload_${Date.now()}`;
  if (state.canServerTools) {
    try {
      const saved = await callServer<{
        ok: boolean;
        originalPath: string;
        imageKey: string;
      }>('app_save_upload', { imageName: fileName, dataUrl });
      if (saved?.ok) {
        originalPath = saved.originalPath;
        imageKey = saved.imageKey;
      }
    } catch (err) {
      console.warn('[image-annotator] save upload warning:', err);
    }
  }

  await applyLoadedImage({
    dataUrl,
    name: fileName,
    originalPath,
    imageKey,
  });
  scheduleDraftSave();
  showToast(`已载入：${fileName}`);
}

// ---------------------------------------------------------------------------
// Workspace Drawer
// ---------------------------------------------------------------------------
async function refreshWorkspaceImages(): Promise<void> {
  if (!state.canServerTools) return;
  const dir = workspaceDirInput.value.trim() || state.workspaceDir;
  workspaceList.innerHTML = '<div class="empty-hint">正在扫描目录...</div>';
  try {
    const res = await callServer<{ rootDir: string; images: WorkspaceImageEntry[] }>(
      'app_list_workspace_images',
      { dir: dir || undefined, maxDepth: 3 },
    );
    if (!res) return;
    state.workspaceDir = res.rootDir;
    if (res.rootDir) workspaceDirInput.value = res.rootDir;
    state.workspaceImages = res.images || [];
    renderWorkspaceList();
  } catch (err) {
    workspaceList.innerHTML = `<div class="empty-hint">读取失败: ${err instanceof Error ? err.message : String(err)}</div>`;
  }
}

function renderWorkspaceList(): void {
  const q = workspaceFilterInput.value.trim().toLowerCase();
  const filtered = q
    ? state.workspaceImages.filter(
        (item) =>
          item.name.toLowerCase().includes(q) || item.folder.toLowerCase().includes(q),
      )
    : state.workspaceImages;

  workspaceList.innerHTML = '';
  if (filtered.length === 0) {
    workspaceList.innerHTML =
      '<div class="empty-hint">未找到图片，可在上方输入文件夹路径后按回车刷新</div>';
    return;
  }

  for (const entry of filtered) {
    const btn = document.createElement('button');
    btn.className = 'ws-item';
    if (state.originalPath && state.originalPath.toLowerCase() === entry.path.toLowerCase()) {
      btn.classList.add('active');
    }
    btn.title = entry.path;

    const nameEl = document.createElement('div');
    nameEl.className = 'ws-name';
    nameEl.textContent = entry.name;

    const subEl = document.createElement('div');
    subEl.className = 'ws-folder';
    subEl.textContent = `${entry.folder ? `${entry.folder} · ` : ''}${formatBytes(entry.size)}`;

    btn.appendChild(nameEl);
    btn.appendChild(subEl);
    btn.addEventListener('click', () => {
      void loadLocalImageFromServer(entry.path);
      if (window.innerWidth < 680) {
        workspaceDrawer.hidden = true;
      }
    });
    workspaceList.appendChild(btn);
  }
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

  // Subtle drop shadow around image boundary
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
  ctx.shadowBlur = 18 / state.zoom;
  ctx.fillStyle = '#000000';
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

  // Middle mouse or Space+left mouse -> Pan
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

  // Pin & Text are single-click placement tools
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

  // Stroke / shape tools (pen, rect, ellipse, arrow, mask)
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

    // Ignore accidental tiny zero-size box/arrow clicks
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
      ? '输入文字批注内容（回车确认）...'
      : `为标注 #${item.num} 添加简短说明（可选，回车确认）...`;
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

const TYPE_SHORT_NAME: Record<DrawableType, string> = {
  pen: '圈选',
  rect: '方框',
  ellipse: '椭圆',
  arrow: '箭头',
  pin: '标记',
  text: '文字',
  mask: '蒙版',
};

function renderAnnotationStrip(): void {
  const count = state.annotations.length;
  annStrip.hidden = !state.img || count === 0;
  annCountLabel.textContent = `已标注 ${count} 处`;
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
    const desc = item.text.trim() || TYPE_SHORT_NAME[item.type];
    textEl.textContent = desc.length > 18 ? `${desc.slice(0, 17)}…` : desc;

    const delBtn = document.createElement('button');
    delBtn.className = 'ann-chip-del';
    delBtn.title = '删除';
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
  if (!state.img) throw new Error('请先载入图片');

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

  let serverResult: ExportResultPayload | null = null;
  if (state.canServerTools) {
    serverResult = await callServer<ExportResultPayload>('app_export_annotation', {
      imageName: state.imageName,
      originalPath: state.originalPath || undefined,
      originalDataUrl: state.originalPath ? undefined : state.originalDataUrl,
      annotatedDataUrl,
      maskDataUrl,
      width: state.img.naturalWidth,
      height: state.img.naturalHeight,
      annotations: summaries,
      summaryNote: state.summaryNote.trim() || undefined,
    });
  }

  return { annotatedDataUrl, maskDataUrl, serverResult };
}

btnAttach.addEventListener('click', async () => {
  if (!state.img || !state.canUpdateContext || state.busy) return;
  state.busy = true;
  syncCapabilityButtons();
  try {
    const { serverResult } = await performExport();
    if (!serverResult) throw new Error('服务端导出失败');

    const descPreview =
      state.annotations.length > 0
        ? state.annotations
            .slice(0, 3)
            .map((a) => `#${a.num} ${a.text.trim() || TYPE_SHORT_NAME[a.type]}`)
            .join(' · ')
        : state.summaryNote.trim() || '已附带标注图与原图路径';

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
    showToast('✅ 已附到输入框！现在可以在聊天框补充说明后发送', 3500);
  } catch (err) {
    showToast(`附加失败：${err instanceof Error ? err.message : String(err)}`, 4000);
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
    showToast('已清除附加到输入框的标注');
  } catch (err) {
    showToast(`清除失败：${err instanceof Error ? err.message : String(err)}`);
  }
});

btnSend.addEventListener('click', async () => {
  if (!state.img || !state.canMessage || state.busy) return;
  state.busy = true;
  syncCapabilityButtons();
  try {
    const { serverResult } = await performExport();
    if (!serverResult) throw new Error('服务端导出失败');

    if (state.contextAttached && state.canUpdateContext) {
      await app.updateModelContext({ content: [] });
      state.contextAttached = false;
    }

    const sendRes = await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: serverResult.markdownSummary }],
    });
    if (sendRes?.isError) {
      throw new Error('宿主拒绝发送消息');
    }
    showToast('🚀 已发送标注图与坐标清单给 AI！', 3000);
  } catch (err) {
    showToast(`发送失败：${err instanceof Error ? err.message : String(err)}`, 4000);
  } finally {
    state.busy = false;
    syncCapabilityButtons();
  }
});

btnDownload.addEventListener('click', async () => {
  if (!state.img || state.busy) return;
  state.busy = true;
  syncCapabilityButtons();
  try {
    const { annotatedDataUrl, serverResult } = await performExport();
    const a = document.createElement('a');
    a.href = annotatedDataUrl;
    const base = state.imageName.replace(/\.[^.]+$/, '') || 'image';
    a.download = `${base}_annotated.png`;
    a.click();

    if (serverResult?.annotatedPath) {
      try {
        await navigator.clipboard.writeText(serverResult.markdownSummary);
        showToast('💾 已保存标注包并复制路径说明到剪贴板', 3500);
      } catch {
        showToast(`💾 已导出到：${serverResult.annotatedPath}`, 3500);
      }
    } else {
      showToast('💾 已下载标注图 PNG');
    }
  } catch (err) {
    showToast(`导出失败：${err instanceof Error ? err.message : String(err)}`, 4000);
  } finally {
    state.busy = false;
    syncCapabilityButtons();
  }
});

// ---------------------------------------------------------------------------
// Toolbar, Inputs, Drag/Drop, Paste & Keyboard Shortcuts
// ---------------------------------------------------------------------------
btnPickFile.addEventListener('click', () => fileInput.click());
btnDzPick.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) void loadImageFromFile(file);
  fileInput.value = '';
});

function toggleWorkspaceDrawer(forceOpen?: boolean): void {
  const open = forceOpen ?? workspaceDrawer.hidden;
  workspaceDrawer.hidden = !open;
  if (open) {
    void refreshWorkspaceImages();
  }
  window.setTimeout(() => {
    if (state.fitMode) fitImageToViewport();
    renderCanvas();
  }, 30);
}

btnToggleWorkspace.addEventListener('click', () => toggleWorkspaceDrawer());
btnDzWorkspace.addEventListener('click', () => toggleWorkspaceDrawer(true));
btnCloseDrawer.addEventListener('click', () => toggleWorkspaceDrawer(false));
btnRefreshWorkspace.addEventListener('click', () => void refreshWorkspaceImages());
workspaceDirInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void refreshWorkspaceImages();
});
workspaceFilterInput.addEventListener('input', () => renderWorkspaceList());

btnDzResume.addEventListener('click', () => {
  if (state.lastSession?.originalPath) {
    void loadLocalImageFromServer(state.lastSession.originalPath);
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
  state.summaryNote = summaryInput.value;
  scheduleDraftSave();
});

// Global Drag & Drop anywhere on window
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (e.dataTransfer?.types.includes('Files')) {
    e.preventDefault();
    dragDepth++;
    dragOverlay.hidden = false;
  }
});
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) {
    e.preventDefault();
  }
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dragOverlay.hidden = true;
});
window.addEventListener('drop', (e) => {
  dragDepth = 0;
  dragOverlay.hidden = true;
  const file = e.dataTransfer?.files?.[0];
  if (file) {
    e.preventDefault();
    void loadImageFromFile(file);
  }
});

// Global Ctrl+V Paste image
window.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        e.preventDefault();
        void loadImageFromFile(file);
        return;
      }
    }
  }
});

// Keyboard shortcuts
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

syncUi();
void initMcpBridge();
