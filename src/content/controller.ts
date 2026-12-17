import {
  DomTagger,
  discoverEditor,
  type EditorRefs,
} from './discovery';
import {
  computePlan,
  planSignature,
  type ColumnMode,
  type GridMode,
  type LayoutPlan,
} from './layout';
import {
  createSettingsBackend,
  DEFAULT_SETTINGS,
  normalizeSettings,
  settingsEqual,
  type Settings,
  type SettingsBackend,
} from './settings';
import { FooterControl } from './ui';
import { computeUiAnchor } from './uiAnchor';

const ROOT_MODE_ATTR = 'data-canva-sbs-mode';
const ROOT_SEAMLESS_ATTR = 'data-canva-sbs-seamless';
const ROOT_ALIGN_ATTR = 'data-canva-sbs-align';
const ROOT_DENSITY_ATTR = 'data-canva-sbs-density';
const ROOT_OFFSET_ATTR = 'data-canva-sbs-offset';
const CSS_VAR_COLS = '--canva-sbs-cols';
const CSS_VAR_GAP = '--canva-sbs-col-gap';
const CSS_VAR_PAD_X = '--canva-sbs-pad-x';
const CSS_VAR_PAGE_W = '--canva-sbs-page-w';
const CSS_VAR_FIRST_COL = '--canva-sbs-first-col';

const ZOOM_EPSILON = 0.0006;
const PIVOT_LIFETIME_MS = 850;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

type GridChangeReason = 'mode' | 'seamless' | 'resize' | 'zoom' | 'reconcile' | 'lock' | 'offset';

export class SideBySideController {
  private readonly backend: SettingsBackend;
  private readonly ui: FooterControl;
  private readonly tagger = new DomTagger();

  private settings: Settings = { ...DEFAULT_SETTINGS };
  private settingsLoaded = false;
  private destroyed = false;

  private refs: EditorRefs | null = null;
  private gridActive = false;
  private appliedSignature = '';
  private lastPlan: LayoutPlan | null = null;

  /** The user's intended zoom. Auto-fit never exceeds this; manual zoom updates it. */
  private desiredZoom: number | null = null;
  /** True while fixed-column fit may adjust zoom; manual zoom suspends it until the next mode/seamless change. */
  private autoFitActive = false;

  private lastSliderValue: number | null = null;
  private programmaticZoom = 0;
  private listenerRange: HTMLInputElement | null = null;

  private pendingPivot: { index: number; expires: number } | null = null;
  /** Last page the user was looking at; survives viewport/sidebar resizes before a reflow. */
  private lastAnchorIndex: number | null = null;
  private pivotToken = 0;
  private pivotTimers: ReturnType<typeof setTimeout>[] = [];
  private settleTimers: ReturnType<typeof setTimeout>[] = [];
  private anchorTimers: ReturnType<typeof setTimeout>[] = [];
  private scrollListenerRoot: HTMLElement | null = null;
  private scrollSyncTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly frames = new Set<number>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private mutationObserver: MutationObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private observedTargets: Element[] = [];

  private reconcileTimer: ReturnType<typeof setTimeout> | null = null;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;
  private zoomSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTicks = 0;
  private unsubscribeSettings: (() => void) | null = null;

  private readonly onWindowResize = (): void => {
    this.scheduleResizeSync();
  };

  private readonly onRangeEvent = (): void => {
    if (this.programmaticZoom > 0) return;
    this.scheduleZoomSync(25);
  };

  private readonly onScrollEvent = (): void => {
    if (this.destroyed || !this.gridActive) return;
    if (this.scrollSyncTimer != null) return;
    this.scrollSyncTimer = setTimeout(() => {
      this.scrollSyncTimer = null;
      if (this.destroyed || !this.gridActive || !this.refs) return;
      // While a pivot restore is in flight, scroll events are our own; keep the intended anchor.
      if (this.getActivePendingPivotIndex() != null) return;
      this.lastAnchorIndex = this.capturePivotIndex(this.refs);
    }, 90);
  };

  constructor(backend: SettingsBackend = createSettingsBackend()) {
    this.backend = backend;
    this.ui = new FooterControl({
      onMode: (mode) => this.setMode(mode),
      onSeamless: (next) => this.setSeamless(next),
      onLock: (next) => this.setLocked(next),
      onOffset: () => this.cycleOffset(),
    });
  }

  async start(): Promise<void> {
    const loaded = await this.backend.load();
    if (this.destroyed) return;
    this.settings = normalizeSettings(loaded);
    this.settingsLoaded = true;

    this.unsubscribeSettings = this.backend.subscribe((incoming) => {
      this.handleExternalSettings(incoming);
    });

    this.installObservers();
    this.reconcile();
  }

  // ---------------------------------------------------------------------------
  // Public commands (also used by the footer control and development tests)
  // ---------------------------------------------------------------------------

  setMode(nextMode: ColumnMode): void {
    if (this.destroyed || !this.settingsLoaded) return;
    const prev = this.settings;
    if (nextMode === prev.mode) return;

    if (nextMode === 'single') {
      this.settings = normalizeSettings({ mode: 'single', seamless: false });
      this.leaveGrid(this.refs, this.refs ? this.capturePivotIndex(this.refs) : undefined, true);
      return;
    }

    const refs = this.refs;
    if (!refs) {
      this.settings = normalizeSettings({
        mode: nextMode,
        seamless: prev.mode === 'single' ? false : prev.seamless,
      });
      void this.backend.save(this.settings);
      this.updateUi();
      return;
    }

    const pivot = this.capturePivotIndex(refs);
    const wasSingle = prev.mode === 'single';
    if (wasSingle) this.desiredZoom = this.getZoom(refs);
    this.autoFitActive = nextMode === 'two';

    this.settings = normalizeSettings({
      mode: nextMode,
      seamless: wasSingle ? false : prev.seamless,
    });
    void this.backend.save(this.settings);
    this.applyGridChange('mode', pivot, true);
    this.syncUiAnchor();
  }

  setSeamless(nextOn: boolean): void {
    if (this.destroyed || !this.settingsLoaded) return;
    if (this.settings.mode === 'single') return;

    // Seamless changes spacing only; Auto's column lock and the offset survive it.
    const next = normalizeSettings({ ...this.settings, seamless: nextOn });
    if (next.seamless === this.settings.seamless) return;

    const refs = this.refs;
    const pivot = refs ? this.capturePivotIndex(refs) : undefined;
    this.settings = next;
    // Changing carousel spacing is an explicit layout choice, so fixed 2-column fit is re-armed.
    this.autoFitActive = next.mode === 'two';
    void this.backend.save(this.settings);

    if (refs) {
      this.applyGridChange('seamless', pivot);
      this.syncUiAnchor();
    } else {
      this.updateUi();
    }
  }

  /** Auto-only: freeze the current column count so zoom / sidebar changes scroll instead of reflowing. */
  setLocked(nextOn: boolean): void {
    if (this.destroyed || !this.settingsLoaded) return;
    if (this.settings.mode !== 'auto') return;
    if (nextOn === this.settings.lockColumns) return;

    const refs = this.refs;
    if (nextOn) {
      // Freeze exactly the Auto count currently on screen.
      let count = this.lastPlan?.columns;
      if (refs) {
        const plan = this.buildPlan(refs);
        if (plan) count = plan.columns;
      }
      const lockedColumns = Math.max(1, Math.floor(count ?? 1));
      this.settings = normalizeSettings({
        ...this.settings,
        lockColumns: true,
        lockedColumns,
        offsetColumns: 0,
      });
      void this.backend.save(this.settings);
      if (refs && this.gridActive) this.applyGridChange('lock');
      this.updateUi();
      this.syncUiAnchor();
      return;
    }

    // Unlocking re-evaluates Auto columns for the current zoom and canvas width.
    const pivot = refs ? this.capturePivotIndex(refs) : undefined;
    this.settings = normalizeSettings({
      ...this.settings,
      lockColumns: false,
      lockedColumns: null,
      offsetColumns: 0,
    });
    void this.backend.save(this.settings);
    if (refs && this.gridActive) this.applyGridChange('lock', pivot);
    this.updateUi();
    this.syncUiAnchor();
  }

  /** Cycles page 1's leading empty cells through 0..N-1 in 2-column mode or locked Auto. */
  cycleOffset(): void {
    if (this.destroyed || !this.settingsLoaded) return;
    const mode = this.settings.mode;
    const allowed = mode === 'two' || (mode === 'auto' && this.settings.lockColumns);
    if (!allowed) return;
    const refs = this.refs;
    if (!refs) return;

    const plan = this.buildPlan(refs);
    if (!plan) return;
    const total = Math.max(1, plan.columns);
    const maxOffset = total - 1;
    const current = Math.min(Math.max(0, this.settings.offsetColumns), maxOffset) % total;
    const next = total <= 1 ? 0 : current >= maxOffset ? 0 : current + 1;

    const pivot = this.capturePivotIndex(refs);
    this.settings = normalizeSettings({ ...this.settings, offsetColumns: next });
    void this.backend.save(this.settings);
    this.applyGridChange('offset', pivot);
    this.updateUi();
    this.syncUiAnchor();
  }

  refresh(): void {
    this.scheduleReconcile(0);
  }

  destroy(): void {
    if (this.destroyed) return;

    // If a test re-injection or extension reload tears us down mid-grid, hand the user's zoom back.
    const refs = this.refs;
    if (refs && this.gridActive && this.desiredZoom != null) {
      try {
        const bounds = this.getZoomBounds(refs);
        const target = clamp(this.desiredZoom, bounds.min, bounds.max);
        if (Math.abs(target - this.getZoom(refs)) > ZOOM_EPSILON) {
          this.setZoomProgrammatic(target);
        }
      } catch {
        // best effort only
      }
    }

    this.destroyed = true;
    this.pivotToken += 1;
    this.clearPivotTimers();
    this.clearSettleTimers();
    this.clearAnchorTimers();
    for (const id of this.frames) cancelAnimationFrame(id);
    this.frames.clear();
    if (this.pollTimer != null) clearInterval(this.pollTimer);
    if (this.reconcileTimer != null) clearTimeout(this.reconcileTimer);
    if (this.resizeTimer != null) clearTimeout(this.resizeTimer);
    if (this.zoomSyncTimer != null) clearTimeout(this.zoomSyncTimer);
    if (this.scrollSyncTimer != null) clearTimeout(this.scrollSyncTimer);
    this.pollTimer = null;
    this.reconcileTimer = null;
    this.resizeTimer = null;
    this.zoomSyncTimer = null;
    this.scrollSyncTimer = null;

    this.mutationObserver?.disconnect();
    this.resizeObserver?.disconnect();
    this.mutationObserver = null;
    this.resizeObserver = null;
    window.removeEventListener('resize', this.onWindowResize);
    if (this.refs) {
      this.detachRange(this.refs.zoomRange);
      this.detachScrollRoot(this.refs.scrollRoot);
    }
    this.unsubscribeSettings?.();
    this.unsubscribeSettings = null;

    this.clearRootState();
    this.gridActive = false;
    this.appliedSignature = '';
    this.lastPlan = null;
    this.pendingPivot = null;
    this.tagger.clear();
    this.ui.destroy();
    this.refs = null;
  }

  // ---------------------------------------------------------------------------
  // Discovery / lifecycle
  // ---------------------------------------------------------------------------

  private installObservers(): void {
    this.mutationObserver = new MutationObserver(() => this.scheduleReconcile(50));
    this.mutationObserver.observe(document.body ?? document.documentElement, {
      childList: true,
      subtree: true,
    });
    this.resizeObserver = new ResizeObserver(() => this.scheduleResizeSync(25));
    window.addEventListener('resize', this.onWindowResize, { passive: true });
    this.pollTimer = setInterval(() => this.pollZoom(), 100);
  }

  private scheduleReconcile(delay = 50): void {
    if (this.destroyed) return;
    if (this.reconcileTimer != null) return;
    this.reconcileTimer = setTimeout(() => {
      this.reconcileTimer = null;
      this.reconcile();
    }, delay);
  }

  private scheduleResizeSync(delay = 25): void {
    if (this.destroyed) return;
    if (this.resizeTimer != null) return;
    this.resizeTimer = setTimeout(() => {
      this.resizeTimer = null;
      this.handleResize();
    }, delay);
  }

  private scheduleZoomSync(delay = 25): void {
    if (this.destroyed) return;
    if (this.zoomSyncTimer != null) return;
    this.zoomSyncTimer = setTimeout(() => {
      this.zoomSyncTimer = null;
      this.syncUserZoom();
    }, delay);
  }

  private nextFrame(fn: () => void): number {
    const id = requestAnimationFrame(() => {
      this.frames.delete(id);
      if (!this.destroyed) fn();
    });
    this.frames.add(id);
    return id;
  }

  private attachRange(range: HTMLInputElement): void {
    if (this.listenerRange === range) return;
    if (this.listenerRange) this.detachRange(this.listenerRange);
    range.addEventListener('input', this.onRangeEvent);
    range.addEventListener('change', this.onRangeEvent);
    this.listenerRange = range;
  }

  private detachRange(range: HTMLInputElement): void {
    range.removeEventListener('input', this.onRangeEvent);
    range.removeEventListener('change', this.onRangeEvent);
    if (this.listenerRange === range) this.listenerRange = null;
  }

  private attachScrollRoot(scrollRoot: HTMLElement): void {
    if (this.scrollListenerRoot === scrollRoot) return;
    if (this.scrollListenerRoot) this.detachScrollRoot(this.scrollListenerRoot);
    scrollRoot.addEventListener('scroll', this.onScrollEvent, { passive: true });
    this.scrollListenerRoot = scrollRoot;
  }

  private detachScrollRoot(scrollRoot: HTMLElement): void {
    scrollRoot.removeEventListener('scroll', this.onScrollEvent);
    if (this.scrollListenerRoot === scrollRoot) this.scrollListenerRoot = null;
  }

  private updateResizeTargets(refs: EditorRefs | null): void {
    if (!this.resizeObserver) return;
    if (!refs) {
      if (this.observedTargets.length) {
        this.resizeObserver.disconnect();
        this.observedTargets = [];
      }
      return;
    }
    const targets: Element[] = [refs.scrollRoot, refs.footer, refs.zoomRange, refs.pagesContainer];
    const same =
      targets.length === this.observedTargets.length &&
      targets.every((target, i) => target === this.observedTargets[i]);
    if (same) return;
    this.resizeObserver.disconnect();
    for (const target of targets) this.resizeObserver.observe(target);
    this.observedTargets = targets;
  }

  private reconcile(): void {
    if (this.destroyed || !this.settingsLoaded) return;

    const newRefs = discoverEditor();
    if (!newRefs) {
      if (this.refs) {
        this.deactivateGrid();
        this.detachRange(this.refs.zoomRange);
        this.detachScrollRoot(this.refs.scrollRoot);
        this.tagger.clear();
        this.updateResizeTargets(null);
        this.refs = null;
        this.lastSliderValue = null;
      }
      this.ui.hide();
      return;
    }

    const prev = this.refs;
    const editorChanged =
      !prev ||
      prev.scrollRoot !== newRefs.scrollRoot ||
      prev.zoomRange !== newRefs.zoomRange ||
      prev.footer !== newRefs.footer;
    const containerChanged = !prev || prev.pagesContainer !== newRefs.pagesContainer;

    if (editorChanged) {
      if (prev) {
        this.detachRange(prev.zoomRange);
        this.detachScrollRoot(prev.scrollRoot);
      }
      this.attachRange(newRefs.zoomRange);
      this.attachScrollRoot(newRefs.scrollRoot);
      const raw = Number(newRefs.zoomRange.value);
      this.lastSliderValue = Number.isFinite(raw) ? raw : null;
    }
    this.refs = newRefs;
    this.tagger.tag(newRefs);
    if (editorChanged || containerChanged) this.updateResizeTargets(newRefs);

    if (this.settings.mode === 'single') {
      if (this.gridActive) this.deactivateGrid();
      this.updateUi();
      this.syncUiAnchor();
      return;
    }

    if (!this.gridActive) {
      // Entering grid for the first time, after a reload with grid mode saved, or in a fresh editor.
      if (editorChanged || this.desiredZoom == null) {
        this.desiredZoom = this.getZoom(newRefs);
        this.autoFitActive = true;
      }
      const pivot = this.capturePivotIndex(newRefs);
      this.applyGridChange('mode', pivot, true);
    } else if (editorChanged) {
      // Footer/zoom slider was re-rendered while grid mode stayed on: re-assert root state.
      this.applyGridChange('mode', undefined, true);
    } else {
      // Pages mounted/unmounted or titles changed: geometry may have changed, especially in Auto.
      this.applyGridChange('reconcile');
    }

    this.updateUi();
    this.syncUiAnchor();
    this.scheduleUiAnchorSync();
  }

  private handleResize(): void {
    if (this.destroyed) return;
    if (!this.refs) {
      this.scheduleReconcile(20);
      return;
    }
    if (!this.settingsLoaded) return;

    if (this.settings.mode === 'single') {
      this.syncUiAnchor();
      this.scheduleUiAnchorSync();
      return;
    }
    if (!this.gridActive) {
      this.reconcile();
      return;
    }

    // Sidebar open/close, window resize, and page width settling after zoom all land here.
    this.applyGridChange('resize');
    this.syncUiAnchor();
    // Canva reflows its footer (and can briefly restructure its groups) across responsive breakpoints.
    // Re-measure once the transition has settled, even when the page plan itself did not change.
    this.scheduleUiAnchorSync();
  }

  // ---------------------------------------------------------------------------
  // Zoom handling
  // ---------------------------------------------------------------------------

  private getZoomBounds(refs: EditorRefs): { min: number; max: number } {
    const range = refs.zoomRange;
    const minAttr = Number(range.min);
    const maxAttr = Number(range.max);
    const min = Number.isFinite(minAttr) ? Math.exp(minAttr) : 0.1;
    const max = Number.isFinite(maxAttr) ? Math.exp(maxAttr) : 5;
    if (!(min > 0) || !(max > min)) return { min: 0.1, max: 5 };
    return { min, max };
  }

  private getZoom(refs: EditorRefs): number {
    const raw = Number(refs.zoomRange.value);
    if (!Number.isFinite(raw)) return 1;
    const zoom = Math.exp(raw);
    return Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  }

  private pollZoom(): void {
    if (this.destroyed) return;
    const refs = this.refs;
    if (!refs) {
      // While on a view-only or non-editor page, look for the editor about twice a second.
      this.idleTicks += 1;
      if (this.idleTicks % 5 === 0) this.scheduleReconcile(20);
      return;
    }
    if (
      !refs.zoomRange.isConnected ||
      !refs.pagesContainer.isConnected ||
      !refs.footer.isConnected
    ) {
      this.scheduleReconcile(20);
      return;
    }
    this.idleTicks = 0;

    const raw = Number(refs.zoomRange.value);
    if (!Number.isFinite(raw)) return;
    if (this.lastSliderValue == null) {
      this.lastSliderValue = raw;
      return;
    }
    if (Math.abs(raw - this.lastSliderValue) <= ZOOM_EPSILON) return;

    this.lastSliderValue = raw;
    if (this.programmaticZoom === 0 && this.settings.mode !== 'single') {
      this.handleManualZoom();
    }
  }

  private syncUserZoom(): void {
    if (this.destroyed) return;
    const refs = this.refs;
    if (!refs) return;
    const raw = Number(refs.zoomRange.value);
    if (!Number.isFinite(raw)) return;
    if (this.lastSliderValue == null) {
      this.lastSliderValue = raw;
      return;
    }
    if (Math.abs(raw - this.lastSliderValue) <= ZOOM_EPSILON) return;

    this.lastSliderValue = raw;
    if (this.programmaticZoom === 0 && this.settings.mode !== 'single') {
      this.handleManualZoom();
    }
  }

  private handleManualZoom(): void {
    const refs = this.refs;
    if (!refs || this.settings.mode === 'single') return;
    const bounds = this.getZoomBounds(refs);
    this.desiredZoom = clamp(this.getZoom(refs), bounds.min, bounds.max);
    // Manual zoom is authoritative: fixed 2-column auto-fit stops enforcing fit until the next
    // explicit mode/seamless change. Auto never changes zoom, so this only affects later switches.
    this.autoFitActive = false;
    this.applyGridChange('zoom');
    this.scheduleZoomSettle();
  }

  private setZoomProgrammatic(targetZoom: number): void {
    const refs = this.refs;
    if (!refs) return;
    const range = refs.zoomRange;
    const bounds = this.getZoomBounds(refs);
    const zoom = clamp(targetZoom, bounds.min, bounds.max);
    const rawTarget = Math.log(zoom);
    const minAttr = Number(range.min);
    const maxAttr = Number(range.max);
    const value = clamp(
      rawTarget,
      Number.isFinite(minAttr) ? minAttr : -Infinity,
      Number.isFinite(maxAttr) ? maxAttr : Infinity,
    );

    this.programmaticZoom += 1;
    try {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(range, String(value));
      else range.value = String(value);
      range.dispatchEvent(new Event('input', { bubbles: true }));
      range.dispatchEvent(new Event('change', { bubbles: true }));
    } finally {
      this.programmaticZoom -= 1;
    }
    const actual = Number(range.value);
    this.lastSliderValue = Number.isFinite(actual) ? actual : value;
  }

  private clearSettleTimers(): void {
    for (const id of this.settleTimers) clearTimeout(id);
    this.settleTimers = [];
  }

  /** Canva re-renders page canvases shortly after the zoom slider changes; re-check a few times. */
  private scheduleZoomSettle(): void {
    this.clearSettleTimers();
    for (const delay of [60, 180, 380]) {
      const id = setTimeout(() => {
        this.settleTimers = this.settleTimers.filter((timer) => timer !== id);
        if (!this.destroyed) this.applyGridChange('zoom');
      }, delay);
      this.settleTimers.push(id);
    }
  }

  // ---------------------------------------------------------------------------
  // Layout planning and application
  // ---------------------------------------------------------------------------

  private getNaturalPageWidth(refs: EditorRefs): number {
    // Canva writes the natural, zoom-scaled page width as an inline style on each page header
    // wrapper. It stays available even when Seamless hides the header, and unlike the grid item
    // it is not constrained by our grid track width.
    for (const page of refs.pages) {
      if (!page.header) continue;
      const width = parseFloat(page.header.style.width);
      if (Number.isFinite(width) && width > 0) return width;
    }
    for (const page of refs.pages) {
      if (!page.header) continue;
      const rect = page.header.getBoundingClientRect();
      if (rect.width > 0) return rect.width;
    }
    for (const page of refs.pages) {
      const rect = page.wrapper.getBoundingClientRect();
      if (rect.width > 0) return rect.width;
    }
    return 0;
  }

  private buildPlan(refs: EditorRefs): LayoutPlan | null {
    const zoom = this.getZoom(refs);
    const bounds = this.getZoomBounds(refs);
    const naturalPageWidth = this.getNaturalPageWidth(refs);
    return computePlan({
      mode: this.settings.mode as GridMode,
      seamless: this.settings.seamless,
      canvasWidth: refs.scrollRoot.clientWidth,
      naturalPageWidth,
      zoom,
      pageCount: refs.pageWrappers.length,
      desiredZoom: this.desiredZoom ?? zoom,
      autoFitActive: this.autoFitActive,
      minZoom: bounds.min,
      maxZoom: bounds.max,
      lockColumns: this.settings.lockColumns,
      lockedColumns: this.settings.lockedColumns,
      offsetColumns: this.settings.offsetColumns,
    });
  }

  private applyGridChange(reason: GridChangeReason, pivotIndex?: number, force = false): void {
    if (this.destroyed || !this.settingsLoaded) return;
    const refs = this.refs;
    if (!refs || this.settings.mode === 'single') return;

    const plan = this.buildPlan(refs);
    if (!plan) return;

    const signature = planSignature(plan);
    const currentZoom = this.getZoom(refs);
    const targetZoom = plan.mode === 'two' ? plan.targetZoom : null;
    const zoomChange = targetZoom != null && Math.abs(targetZoom - currentZoom) > ZOOM_EPSILON;
    const rootHasGrid = document.documentElement.hasAttribute(ROOT_MODE_ATTR);

    if (!force && !zoomChange && signature === this.appliedSignature && rootHasGrid) {
      this.gridActive = true;
      this.lastPlan = plan;
      return;
    }

    // Reuse the pivot from an in-flight transition (e.g. resize observer firing after zoom), then
    // the last page the user was looking at. Capturing from the viewport is only the final fallback:
    // by the time a resize observer fires, the viewport width change may already have shifted which
    // column sits under the viewport center.
    const pivot = pivotIndex ?? this.resolveAnchorIndex(refs);

    this.writeRootState(plan);
    this.gridActive = true;
    this.appliedSignature = signature;
    this.lastPlan = plan;

    if (zoomChange && targetZoom != null) {
      this.setZoomProgrammatic(targetZoom);
      this.scheduleZoomSettle();
    }

    this.setPendingPivot(pivot);
    this.updateUi();
    this.syncUiAnchor();
    void reason;
  }

  private writeRootState(plan: LayoutPlan): void {
    const root = document.documentElement;
    root.setAttribute(ROOT_MODE_ATTR, plan.mode);
    root.setAttribute(ROOT_SEAMLESS_ATTR, plan.seamless ? 'true' : 'false');
    root.setAttribute(ROOT_ALIGN_ATTR, plan.align);
    root.setAttribute(ROOT_DENSITY_ATTR, plan.density);
    root.setAttribute(ROOT_OFFSET_ATTR, String(plan.offsetColumns));
    root.style.setProperty(CSS_VAR_COLS, String(plan.columns));
    root.style.setProperty(CSS_VAR_GAP, `${plan.gap}px`);
    root.style.setProperty(CSS_VAR_PAD_X, `${plan.paddingX}px`);
    root.style.setProperty(CSS_VAR_PAGE_W, `${plan.effectivePageWidth.toFixed(3)}px`);
    root.style.setProperty(CSS_VAR_FIRST_COL, String(plan.offsetColumns + 1));
  }

  private clearRootState(): void {
    const root = document.documentElement;
    root.removeAttribute(ROOT_MODE_ATTR);
    root.removeAttribute(ROOT_SEAMLESS_ATTR);
    root.removeAttribute(ROOT_ALIGN_ATTR);
    root.removeAttribute(ROOT_DENSITY_ATTR);
    root.removeAttribute(ROOT_OFFSET_ATTR);
    root.style.removeProperty(CSS_VAR_COLS);
    root.style.removeProperty(CSS_VAR_GAP);
    root.style.removeProperty(CSS_VAR_PAD_X);
    root.style.removeProperty(CSS_VAR_PAGE_W);
    root.style.removeProperty(CSS_VAR_FIRST_COL);
  }

  private deactivateGrid(): void {
    this.clearRootState();
    this.gridActive = false;
    this.appliedSignature = '';
    this.lastPlan = null;
    this.pivotToken += 1;
    this.clearPivotTimers();
    this.clearSettleTimers();
    this.pendingPivot = null;
    this.lastAnchorIndex = null;
    if (this.scrollSyncTimer != null) {
      clearTimeout(this.scrollSyncTimer);
      this.scrollSyncTimer = null;
    }
  }

  private leaveGrid(refs: EditorRefs | null, pivotIndex: number | undefined, persist: boolean): void {
    const target = this.desiredZoom ?? (refs ? this.getZoom(refs) : null);
    this.autoFitActive = false;
    this.deactivateGrid();

    if (refs) {
      if (target != null) {
        const bounds = this.getZoomBounds(refs);
        const clamped = clamp(target, bounds.min, bounds.max);
        if (Math.abs(clamped - this.getZoom(refs)) > ZOOM_EPSILON) {
          this.setZoomProgrammatic(clamped);
        }
      }
      if (pivotIndex != null) this.setPendingPivot(pivotIndex);
    }

    if (persist) void this.backend.save(this.settings);
    this.updateUi();
    this.syncUiAnchor();
  }

  private handleExternalSettings(raw: unknown): void {
    if (this.destroyed || !this.settingsLoaded) return;
    const next = normalizeSettings(raw);
    if (settingsEqual(next, this.settings)) return;

    const prev = this.settings;
    const refs = this.refs;
    const pivot = refs ? this.capturePivotIndex(refs) : undefined;

    if (next.mode === 'single') {
      this.settings = next;
      this.leaveGrid(refs, pivot, false);
      return;
    }

    if (!refs) {
      this.settings = next;
      this.updateUi();
      return;
    }

    const wasSingle = prev.mode === 'single';
    if (wasSingle) this.desiredZoom = this.getZoom(refs);
    this.settings = next;
    this.autoFitActive = next.mode === 'two';
    this.applyGridChange('mode', pivot, true);
    this.syncUiAnchor();
  }

  // ---------------------------------------------------------------------------
  // Scroll anchoring
  // ---------------------------------------------------------------------------

  private capturePivotIndex(refs: EditorRefs): number {
    const wrappers = refs.pageWrappers;
    if (!wrappers.length) return 0;
    const rect = refs.scrollRoot.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let best = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < wrappers.length; i += 1) {
      const wrapper = wrappers[i];
      if (!wrapper) continue;
      const r = wrapper.getBoundingClientRect();
      if (r.width <= 0 && r.height <= 0) continue;
      const overlapX = Math.max(0, Math.min(r.right, rect.right) - Math.max(r.left, rect.left));
      const overlapY = Math.max(0, Math.min(r.bottom, rect.bottom) - Math.max(r.top, rect.top));
      let score = overlapX * overlapY;
      if (cx >= r.left && cx <= r.right) score += 1e7;
      if (cy >= r.top && cy <= r.bottom) score += 5e6;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best;
  }

  private clearPivotTimers(): void {
    for (const id of this.pivotTimers) clearTimeout(id);
    this.pivotTimers = [];
  }

  private getActivePendingPivotIndex(): number | null {
    if (!this.pendingPivot) return null;
    if (performance.now() > this.pendingPivot.expires) return null;
    return this.pendingPivot.index;
  }

  private resolveAnchorIndex(refs: EditorRefs): number {
    const pending = this.getActivePendingPivotIndex();
    if (pending != null) return pending;
    const maxIndex = Math.max(0, refs.pageWrappers.length - 1);
    if (this.lastAnchorIndex != null) return Math.min(this.lastAnchorIndex, maxIndex);
    return this.capturePivotIndex(refs);
  }

  private setPendingPivot(index: number): void {
    this.clearPivotTimers();
    const token = ++this.pivotToken;
    const maxIndex = Math.max(0, (this.refs?.pageWrappers.length ?? 1) - 1);
    const clampedIndex = Math.min(Math.max(0, index), maxIndex);
    this.lastAnchorIndex = clampedIndex;
    this.pendingPivot = { index: clampedIndex, expires: performance.now() + PIVOT_LIFETIME_MS };
    const run = (): void => {
      if (this.destroyed || token !== this.pivotToken) return;
      this.tryRestorePivot();
    };
    this.nextFrame(run);
    for (const delay of [40, 120, 260, 460, 720]) {
      const id = setTimeout(() => {
        this.pivotTimers = this.pivotTimers.filter((timer) => timer !== id);
        run();
      }, delay);
      this.pivotTimers.push(id);
    }
    const expiry = setTimeout(() => {
      this.pivotTimers = this.pivotTimers.filter((timer) => timer !== expiry);
      if (token === this.pivotToken) {
        this.pendingPivot = null;
        // After the restore window, follow whatever the user is actually looking at.
        const refs = this.refs;
        if (this.gridActive && refs && refs.scrollRoot.isConnected) {
          this.lastAnchorIndex = this.capturePivotIndex(refs);
        }
      }
    }, PIVOT_LIFETIME_MS + 40);
    this.pivotTimers.push(expiry);
  }

  private tryRestorePivot(): void {
    const pending = this.pendingPivot;
    const refs = this.refs;
    if (!pending || !refs) return;
    const page = refs.pageWrappers[pending.index];
    if (!page || !page.isConnected) return;

    const scroller = refs.scrollRoot;
    const scrollerRect = scroller.getBoundingClientRect();
    const pageRect = page.getBoundingClientRect();
    if (pageRect.width <= 0 || pageRect.height <= 0) return;

    const targetTop =
      scroller.scrollTop + (pageRect.top + pageRect.height / 2 - (scrollerRect.top + scroller.clientHeight / 2));
    const targetLeft =
      scroller.scrollLeft + (pageRect.left + pageRect.width / 2 - (scrollerRect.left + scroller.clientWidth / 2));
    const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const maxLeft = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    const top = clamp(targetTop, 0, maxTop);
    const left = clamp(targetLeft, 0, maxLeft);

    if (Math.abs(top - scroller.scrollTop) <= 1.5 && Math.abs(left - scroller.scrollLeft) <= 1.5) {
      return;
    }
    try {
      scroller.scrollTo({ top, left, behavior: 'auto' });
    } catch {
      scroller.scrollTop = top;
      scroller.scrollLeft = left;
    }
  }

  // ---------------------------------------------------------------------------
  // Footer overlay
  // ---------------------------------------------------------------------------

  private updateUi(): void {
    const refs = this.refs;
    if (!this.settingsLoaded || !refs || !refs.footer.isConnected) {
      this.ui.hide();
      return;
    }
    const mode = this.settings.mode;
    const locked = mode === 'auto' && this.settings.lockColumns;
    const canOffset = mode === 'two' || locked;
    const plan = this.lastPlan;
    this.ui.update({
      mode,
      seamless: this.settings.seamless,
      columns: plan?.columns,
      locked,
      offset: canOffset ? (plan?.offsetColumns ?? this.settings.offsetColumns) : 0,
      canOffset,
    });
  }

  private syncUiAnchor(): void {
    const refs = this.refs;
    if (!this.settingsLoaded || !refs || !refs.footer.isConnected || !refs.zoomRange.isConnected) {
      this.ui.hide();
      return;
    }
    const anchor = computeUiAnchor(refs.footer, refs.zoomRange, window.innerWidth, window.innerHeight);
    this.ui.setAnchor(anchor);
  }

  private clearAnchorTimers(): void {
    for (const id of this.anchorTimers) clearTimeout(id);
    this.anchorTimers = [];
  }

  private scheduleUiAnchorSync(): void {
    this.clearAnchorTimers();
    for (const delay of [90, 260, 520]) {
      const id = setTimeout(() => {
        this.anchorTimers = this.anchorTimers.filter((timer) => timer !== id);
        if (!this.destroyed) this.syncUiAnchor();
      }, delay);
      this.anchorTimers.push(id);
    }
  }

  // Small debug surface used by development tests; harmless in production.
  getDebugState(): Record<string, unknown> {
    const refs = this.refs;
    return {
      settings: { ...this.settings },
      gridActive: this.gridActive,
      appliedSignature: this.appliedSignature,
      desiredZoom: this.desiredZoom,
      autoFitActive: this.autoFitActive,
      plan: this.lastPlan,
      pageCount: refs?.pageWrappers.length ?? 0,
      currentZoom: refs ? this.getZoom(refs) : null,
      canvasWidth: refs?.scrollRoot.clientWidth ?? null,
      scroll: refs
        ? {
            top: refs.scrollRoot.scrollTop,
            left: refs.scrollRoot.scrollLeft,
            width: refs.scrollRoot.scrollWidth,
            height: refs.scrollRoot.scrollHeight,
            clientWidth: refs.scrollRoot.clientWidth,
            clientHeight: refs.scrollRoot.clientHeight,
          }
        : null,
    };
  }
}
