export type GridMode = 'two' | 'auto';
export type ColumnMode = 'single' | GridMode;
export type Density = 'normal' | 'compact' | 'tiny' | 'micro';
export type Alignment = 'center' | 'start';

export const NORMAL_GAP = 24;
export const NORMAL_PADDING_X = 24;
export const SEAMLESS_SPACING = 0;
export const ROW_GAP = 32;
/** Extra room reserved by the fixed 2-column fit so whole-percent zoom rounding cannot overflow. */
export const FIT_SAFETY = 2;

export const COMPACT_BELOW = 420;
export const TINY_BELOW = 250;
export const MICRO_BELOW = 160;

export interface Spacing {
  gap: number;
  paddingX: number;
}

export function spacingFor(seamless: boolean): Spacing {
  return seamless
    ? { gap: SEAMLESS_SPACING, paddingX: SEAMLESS_SPACING }
    : { gap: NORMAL_GAP, paddingX: NORMAL_PADDING_X };
}

export function densityFor(pageWidth: number): Density {
  if (pageWidth >= COMPACT_BELOW) return 'normal';
  if (pageWidth >= TINY_BELOW) return 'compact';
  if (pageWidth >= MICRO_BELOW) return 'tiny';
  return 'micro';
}

export interface AutoColumnsInput {
  canvasWidth: number;
  pageWidth: number;
  gap: number;
  paddingX: number;
  pageCount: number;
}

export interface AutoColumnsResult {
  columns: number;
  gap: number;
  paddingX: number;
  usableWidth: number;
  gridWidth: number;
  fits: boolean;
}

/**
 * Auto is a pure function of the current page width (zoom) and the live canvas width
 * (which already reflects the left sidebar being expanded or collapsed).
 */
export function computeAutoColumns(input: AutoColumnsInput): AutoColumnsResult {
  const pageCount = Math.max(1, Math.floor(input.pageCount || 0));
  const usableWidth = Math.max(0, input.canvasWidth - 2 * input.paddingX);
  const pageWidth = Math.max(0, input.pageWidth);
  const gap = Math.max(0, input.gap);

  let columns = 1;
  if (pageWidth > 0 && usableWidth > 0) {
    const pitch = pageWidth + gap;
    const raw = Math.floor((usableWidth + gap + 0.001) / pitch);
    columns = Math.max(1, raw);
    // Correct any sub-pixel rounding so Auto never introduces a horizontal scrollbar by accident.
    while (columns > 1 && columns * pageWidth + (columns - 1) * gap > usableWidth + 0.05) {
      columns -= 1;
    }
    columns = Math.min(columns, pageCount);
  }

  const gridWidth = columns * pageWidth + Math.max(0, columns - 1) * gap;
  return {
    columns,
    gap,
    paddingX: input.paddingX,
    usableWidth,
    gridWidth,
    fits: gridWidth <= usableWidth + 0.05,
  };
}

export interface FitZoomInput {
  columns: number;
  canvasWidth: number;
  pageWidthAtZoom: number;
  zoom: number;
  desiredZoom: number;
  gap: number;
  paddingX: number;
  minZoom: number;
  maxZoom: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Fixed-column fit: never zoom in beyond desiredZoom; zoom out only as far as needed.
 * The zoom slider is whole-percent-granular in practice, so fit is floored to 1% when shrinking.
 */
export function computeFitZoom(input: FitZoomInput): number {
  const minZoom = Math.min(input.minZoom, input.maxZoom);
  const maxZoom = Math.max(input.minZoom, input.maxZoom);
  const desired = clamp(input.desiredZoom, minZoom, maxZoom);
  const columns = Math.max(1, Math.floor(input.columns));
  const usableWidth = Math.max(0, input.canvasWidth - 2 * input.paddingX);
  const targetPageWidth = (usableWidth - FIT_SAFETY - (columns - 1) * input.gap) / columns;
  if (!(input.pageWidthAtZoom > 0) || !(input.zoom > 0) || !(targetPageWidth > 0)) {
    return desired;
  }

  const baseWidth = input.pageWidthAtZoom / input.zoom;
  const rawFit = targetPageWidth / baseWidth;
  if (desired <= rawFit + 1e-6) return Math.round(desired * 10000) / 10000;

  const flooredFit = Math.floor(rawFit * 100 + 1e-6) / 100;
  return Math.round(clamp(Math.min(desired, flooredFit), minZoom, maxZoom) * 10000) / 10000;
}

export interface PlanInput {
  mode: GridMode;
  seamless: boolean;
  canvasWidth: number;
  /** Natural rendered page width at the current zoom, independent of our grid track width. */
  naturalPageWidth: number;
  zoom: number;
  pageCount: number;
  /** The zoom the user last chose. Auto-fit never exceeds this. */
  desiredZoom: number;
  /** True while fixed-column fit is allowed to adjust zoom; false after a manual zoom. */
  autoFitActive: boolean;
  minZoom: number;
  maxZoom: number;
  /** Auto-only: when true, keep lockedColumns grid columns regardless of zoom or canvas width. */
  lockColumns?: boolean;
  lockedColumns?: number | null;
  /** Leading empty grid cells before page 1; active only in 2-column mode or locked Auto. */
  offsetColumns?: number;
}

export interface LayoutPlan {
  mode: GridMode;
  seamless: boolean;
  columns: number;
  gap: number;
  paddingX: number;
  /** Current natural page width at the current zoom. */
  naturalPageWidth: number;
  /** Page width the grid tracks should use; may be smaller than natural when a fit zoom is about to be applied. */
  effectivePageWidth: number;
  baseWidth: number;
  zoom: number;
  targetZoom: number | null;
  pageCount: number;
  usableWidth: number;
  gridWidth: number;
  align: Alignment;
  density: Density;
  /** True when an Auto grid is locked to a fixed column count. */
  locked: boolean;
  /** Effective leading empty cells, already normalized to 0..columns-1. */
  offsetColumns: number;
}

/** Maps a raw offset to the valid 0..columns-1 cycle range. */
export function normalizeOffsetColumns(offset: number | null | undefined, columns: number): number {
  const count = Math.max(1, Math.floor(columns) || 1);
  if (typeof offset !== 'number' || !Number.isFinite(offset) || offset <= 0) return 0;
  return Math.floor(offset) % count;
}

export function computePlan(input: PlanInput): LayoutPlan | null {
  if (!(input.canvasWidth > 0) || !(input.naturalPageWidth > 0) || !(input.zoom > 0)) {
    return null;
  }

  const pageCount = Math.max(1, Math.floor(input.pageCount || 0));
  const { gap, paddingX } = spacingFor(input.seamless);
  const usableWidth = Math.max(0, input.canvasWidth - 2 * paddingX);
  const baseWidth = input.naturalPageWidth / input.zoom;

  if (input.mode === 'auto') {
    const canLock =
      input.lockColumns === true &&
      typeof input.lockedColumns === 'number' &&
      Number.isFinite(input.lockedColumns) &&
      input.lockedColumns >= 1;
    const locked = canLock;
    let columns: number;
    let gridWidth: number;
    let fits: boolean;

    if (canLock) {
      // Locked Auto keeps its column count; wider pages or a narrower canvas cause horizontal scroll.
      columns = Math.min(Math.max(1, Math.floor(input.lockedColumns as number)), pageCount);
      gridWidth = columns * input.naturalPageWidth + Math.max(0, columns - 1) * gap;
      fits = gridWidth <= usableWidth + 0.05;
    } else {
      const auto = computeAutoColumns({
        canvasWidth: input.canvasWidth,
        pageWidth: input.naturalPageWidth,
        gap,
        paddingX,
        pageCount,
      });
      columns = auto.columns;
      gridWidth = auto.gridWidth;
      fits = auto.fits;
    }

    const effectivePageWidth = input.naturalPageWidth;
    return {
      mode: 'auto',
      seamless: input.seamless,
      columns,
      gap,
      paddingX,
      naturalPageWidth: input.naturalPageWidth,
      effectivePageWidth,
      baseWidth,
      zoom: input.zoom,
      targetZoom: null,
      pageCount,
      usableWidth,
      gridWidth,
      align: fits ? 'center' : 'start',
      density: densityFor(effectivePageWidth),
      locked,
      offsetColumns: locked ? normalizeOffsetColumns(input.offsetColumns, columns) : 0,
    };
  }

  const columns = Math.min(2, pageCount);
  const targetZoom = input.autoFitActive
    ? computeFitZoom({
        columns,
        canvasWidth: input.canvasWidth,
        pageWidthAtZoom: input.naturalPageWidth,
        zoom: input.zoom,
        desiredZoom: input.desiredZoom,
        gap,
        paddingX,
        minZoom: input.minZoom,
        maxZoom: input.maxZoom,
      })
    : null;
  const effectivePageWidth = targetZoom != null ? baseWidth * targetZoom : input.naturalPageWidth;
  const gridWidth = columns * effectivePageWidth + Math.max(0, columns - 1) * gap;

  return {
    mode: 'two',
    seamless: input.seamless,
    columns,
    gap,
    paddingX,
    naturalPageWidth: input.naturalPageWidth,
    effectivePageWidth,
    baseWidth,
    zoom: input.zoom,
    targetZoom,
    pageCount,
    usableWidth,
    gridWidth,
    align: gridWidth <= usableWidth + 0.05 ? 'center' : 'start',
    density: densityFor(effectivePageWidth),
    locked: false,
    offsetColumns: normalizeOffsetColumns(input.offsetColumns, columns),
  };
}

export function planSignature(plan: LayoutPlan): string {
  return [
    plan.mode,
    plan.seamless ? 'seamless' : 'gapped',
    plan.columns,
    plan.gap,
    plan.paddingX,
    plan.effectivePageWidth.toFixed(3),
    plan.align,
    plan.density,
    plan.offsetColumns,
  ].join('|');
}
