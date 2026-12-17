import { describe, expect, it } from 'vitest';
import {
  COMPACT_BELOW,
  MICRO_BELOW,
  TINY_BELOW,
  computeAutoColumns,
  computeFitZoom,
  computePlan,
  densityFor,
  planSignature,
  spacingFor,
  type PlanInput,
} from '../src/content/layout';

describe('spacingFor', () => {
  it('uses 24px gaps and 24px horizontal padding in normal grid mode', () => {
    expect(spacingFor(false)).toEqual({ gap: 24, paddingX: 24 });
  });

  it('removes both gap and outer padding in seamless mode', () => {
    expect(spacingFor(true)).toEqual({ gap: 0, paddingX: 0 });
  });
});

describe('densityFor', () => {
  it('switches header density at the documented width thresholds', () => {
    expect(densityFor(COMPACT_BELOW + 1)).toBe('normal');
    expect(densityFor(COMPACT_BELOW)).toBe('normal');
    expect(densityFor(COMPACT_BELOW - 0.1)).toBe('compact');
    expect(densityFor(TINY_BELOW)).toBe('compact');
    expect(densityFor(TINY_BELOW - 0.1)).toBe('tiny');
    expect(densityFor(MICRO_BELOW)).toBe('tiny');
    expect(densityFor(MICRO_BELOW - 0.1)).toBe('micro');
  });
});

describe('computeAutoColumns', () => {
  // Measured on the live A4 flyer: page width ≈ 484.3px at 61% zoom.
  it('packs three columns at 61% on a collapsed-sidebar 1920 canvas', () => {
    const result = computeAutoColumns({
      canvasWidth: 1848,
      pageWidth: 484.301,
      gap: 24,
      paddingX: 24,
      pageCount: 5,
    });
    expect(result.columns).toBe(3);
    expect(result.gridWidth).toBeCloseTo(1500.903, 3);
    expect(result.fits).toBe(true);
  });

  it('packs only two columns at 61% when the 433px sidebar eats the canvas', () => {
    const result = computeAutoColumns({
      canvasWidth: 1487,
      pageWidth: 484.301,
      gap: 24,
      paddingX: 24,
      pageCount: 5,
    });
    expect(result.columns).toBe(2);
    expect(result.fits).toBe(true);
  });

  it('uses zero gap and padding for seamless packing', () => {
    const normal = computeAutoColumns({
      canvasWidth: 1848,
      pageWidth: 452.463,
      gap: 24,
      paddingX: 24,
      pageCount: 5,
    });
    const seamless = computeAutoColumns({
      canvasWidth: 1848,
      pageWidth: 452.463,
      gap: 0,
      paddingX: 0,
      pageCount: 5,
    });
    expect(normal.columns).toBe(3);
    expect(seamless.columns).toBe(4);
  });

  it('caps columns at the document page count', () => {
    const result = computeAutoColumns({
      canvasWidth: 1848,
      pageWidth: 277.746,
      gap: 0,
      paddingX: 0,
      pageCount: 5,
    });
    expect(result.columns).toBe(5);
  });

  it('never counts a column that would overflow by rounding pixels', () => {
    // This mirrors the earlier 1024px / 36% case: 3 × 286 + 2 × 24 = 906 > 904 usable.
    const result = computeAutoColumns({
      canvasWidth: 952,
      pageWidth: 286,
      gap: 24,
      paddingX: 24,
      pageCount: 5,
    });
    expect(result.columns).toBe(2);
    expect(result.gridWidth).toBeLessThanOrEqual(result.usableWidth);
  });

  it('handles exact and sub-pixel fits', () => {
    const exact = computeAutoColumns({
      canvasWidth: 1000,
      pageWidth: 1000 / 3,
      gap: 0,
      paddingX: 0,
      pageCount: 10,
    });
    expect(exact.columns).toBe(3);
    expect(exact.fits).toBe(true);
  });

  it('returns one column when only one page or one slot fits', () => {
    expect(
      computeAutoColumns({
        canvasWidth: 952,
        pageWidth: 690.7,
        gap: 0,
        paddingX: 0,
        pageCount: 5,
      }).columns,
    ).toBe(1);
    expect(
      computeAutoColumns({
        canvasWidth: 1848,
        pageWidth: 200,
        gap: 24,
        paddingX: 24,
        pageCount: 1,
      }).columns,
    ).toBe(1);
  });
});

describe('computeFitZoom', () => {
  const base = {
    columns: 2,
    canvasWidth: 952,
    pageWidthAtZoom: 690.7,
    zoom: 0.8702,
    desiredZoom: 0.8702,
    gap: 24,
    paddingX: 24,
    minZoom: 0.1,
    maxZoom: 5,
  };

  it('shrinks to a whole-percent zoom that fits two columns with padding and gaps', () => {
    // target page width = (904 - 2 - 24) / 2 = 439 → 439 / 793.7 ≈ 55.3% → 55%.
    expect(computeFitZoom(base)).toBe(0.55);
  });

  it('fits two edge-to-edge pages differently when seamless', () => {
    // target page width = (952 - 2) / 2 = 475 → 59.8% → 59%.
    expect(computeFitZoom({ ...base, gap: 0, paddingX: 0 })).toBe(0.59);
  });

  it('never zooms in beyond the user-chosen zoom', () => {
    expect(computeFitZoom({ ...base, desiredZoom: 0.4, zoom: 0.4, pageWidthAtZoom: 317.5 })).toBe(0.4);
  });

  it('leaves an already-fitting desired zoom untouched, including fractional values', () => {
    expect(
      computeFitZoom({ ...base, canvasWidth: 1848, desiredZoom: 0.61, zoom: 0.61, pageWidthAtZoom: 484.3 }),
    ).toBe(0.61);
  });

  it('clamps to the zoom bounds', () => {
    const verySmall = computeFitZoom({ ...base, canvasWidth: 200, minZoom: 0.25 });
    expect(verySmall).toBe(0.25);
    const desiredTooBig = computeFitZoom({ ...base, desiredZoom: 9, maxZoom: 5, canvasWidth: 100000 });
    expect(desiredTooBig).toBe(5);
  });

  it('returns desired zoom when metrics are unusable', () => {
    expect(computeFitZoom({ ...base, pageWidthAtZoom: 0, zoom: 1 })).toBe(0.8702);
  });
});

describe('computePlan', () => {
  const autoInput: PlanInput = {
    mode: 'auto',
    seamless: false,
    canvasWidth: 1848,
    naturalPageWidth: 484.301,
    zoom: 0.61,
    pageCount: 5,
    desiredZoom: 0.87,
    autoFitActive: false,
    minZoom: 0.1,
    maxZoom: 5,
  };

  it('Auto never changes zoom and derives columns from canvas width and page width', () => {
    const plan = computePlan(autoInput)!;
    expect(plan.columns).toBe(3);
    expect(plan.targetZoom).toBeNull();
    expect(plan.effectivePageWidth).toBeCloseTo(484.301, 5);
    expect(plan.align).toBe('center');
  });

  it('Auto reacts to a narrower canvas without altering zoom', () => {
    const plan = computePlan({ ...autoInput, canvasWidth: 1487 })!;
    expect(plan.columns).toBe(2);
    expect(plan.targetZoom).toBeNull();
    expect(plan.zoom).toBe(0.61);
  });

  it('Auto keeps changing column counts as zoom changes', () => {
    const fiveColumns = computePlan({
      ...autoInput,
      seamless: true,
      naturalPageWidth: 333.2,
      zoom: 0.42,
    })!;
    expect(fiveColumns.columns).toBe(5);
    expect(fiveColumns.targetZoom).toBeNull();
  });

  it('Auto falls back to one centered column at high zoom and start-aligns when a single page overflows', () => {
    const one = computePlan({
      ...autoInput,
      seamless: true,
      naturalPageWidth: 690.7,
      zoom: 0.87,
      canvasWidth: 952,
    })!;
    expect(one.columns).toBe(1);
    expect(one.align).toBe('center');

    const overflowing = computePlan({
      ...autoInput,
      seamless: false,
      naturalPageWidth: 900,
      pageCount: 1,
      canvasWidth: 600,
    })!;
    expect(overflowing.columns).toBe(1);
    expect(overflowing.align).toBe('start');
  });

  it('Two-column mode fits by reducing zoom and sizes tracks from the fitted width', () => {
    const plan = computePlan({
      mode: 'two',
      seamless: false,
      canvasWidth: 952,
      naturalPageWidth: 690.7,
      zoom: 0.8702,
      pageCount: 5,
      desiredZoom: 0.8702,
      autoFitActive: true,
      minZoom: 0.1,
      maxZoom: 5,
    })!;
    expect(plan.columns).toBe(2);
    expect(plan.targetZoom).toBe(0.55);
    expect(plan.effectivePageWidth).toBeCloseTo((690.7 / 0.8702) * 0.55, 3);
    expect(plan.align).toBe('center');
  });

  it('Two-column mode respects manual zoom when auto-fit is suspended', () => {
    const plan = computePlan({
      mode: 'two',
      seamless: true,
      canvasWidth: 952,
      naturalPageWidth: 690.7,
      zoom: 0.8702,
      pageCount: 5,
      desiredZoom: 0.8702,
      autoFitActive: false,
      minZoom: 0.1,
      maxZoom: 5,
    })!;
    expect(plan.targetZoom).toBeNull();
    expect(plan.gridWidth).toBeCloseTo(1381.4, 1);
    expect(plan.align).toBe('start');
  });

  it('Two-column mode uses one centered column for a single-page document', () => {
    const plan = computePlan({
      mode: 'two',
      seamless: false,
      canvasWidth: 1848,
      naturalPageWidth: 484.301,
      zoom: 0.61,
      pageCount: 1,
      desiredZoom: 0.61,
      autoFitActive: true,
      minZoom: 0.1,
      maxZoom: 5,
    })!;
    expect(plan.columns).toBe(1);
    expect(plan.targetZoom).toBe(0.61);
  });

  it('does not apply a manual desired zoom in Auto mode', () => {
    const plan = computePlan({ ...autoInput, desiredZoom: 0.2, autoFitActive: true })!;
    expect(plan.targetZoom).toBeNull();
    expect(plan.zoom).toBe(0.61);
  });

  it('rejects unusable geometry', () => {
    expect(computePlan({ ...autoInput, canvasWidth: 0 })).toBeNull();
    expect(computePlan({ ...autoInput, naturalPageWidth: 0 })).toBeNull();
    expect(computePlan({ ...autoInput, zoom: 0 })).toBeNull();
  });

  it('produces a stable signature for the same geometry', () => {
    const a = computePlan(autoInput)!;
    const b = computePlan({ ...autoInput })!;
    expect(planSignature(a)).toBe(planSignature(b));
    expect(planSignature(computePlan({ ...autoInput, seamless: true })!)).not.toBe(planSignature(a));
  });
});

describe('column-number lock and page offset', () => {
  const autoInput: PlanInput = {
    mode: 'auto',
    seamless: false,
    canvasWidth: 1848,
    naturalPageWidth: 484.301,
    zoom: 0.61,
    pageCount: 5,
    desiredZoom: 0.61,
    autoFitActive: true,
    minZoom: 0.1,
    maxZoom: 5,
    lockColumns: true,
    lockedColumns: 3,
    offsetColumns: 0,
  };

  it('Auto lock freezes the column count when zooming in, allowing horizontal overflow', () => {
    // 61%: 3 × 484.3 + 2 × 24 = 1500.9 ≤ 1800 usable → centered.
    const at61 = computePlan(autoInput)!;
    expect(at61.columns).toBe(3);
    expect(at61.locked).toBe(true);
    expect(at61.align).toBe('center');
    expect(at61.targetZoom).toBeNull();

    // 87%: pages widen to ≈ 690.7; 3 columns would be ≈ 2120 > 1800 → keep 3 columns, start-align/scroll.
    const at87 = computePlan({
      ...autoInput,
      naturalPageWidth: 690.7,
      zoom: 0.87,
      desiredZoom: 0.87,
    })!;
    expect(at87.columns).toBe(3);
    expect(at87.align).toBe('start');
    expect(at87.gridWidth).toBeGreaterThan(at87.usableWidth);
    expect(at87.targetZoom).toBeNull();
  });

  it('Auto lock freezes the column count when the sidebar narrows the canvas', () => {
    // 1487px canvas with 433px sidebar: 1439 usable < 1500.9 → still 3 columns, start-aligned.
    const narrow = computePlan({ ...autoInput, canvasWidth: 1487 })!;
    expect(narrow.columns).toBe(3);
    expect(narrow.align).toBe('start');

    // Unlocked Auto at the same width computes 2 columns.
    const unlocked = computePlan({ ...autoInput, canvasWidth: 1487, lockColumns: false, lockedColumns: null })!;
    expect(unlocked.columns).toBe(2);
    expect(unlocked.locked).toBe(false);
    expect(unlocked.align).toBe('center');
  });

  it('Auto lock is unaffected by zooming out and stays centered when the grid fits', () => {
    // 42%: pages shrink to ≈ 333.2; locked count remains 3 even though 5 would fit.
    const zoomedOut = computePlan({
      ...autoInput,
      naturalPageWidth: 333.2,
      zoom: 0.42,
      desiredZoom: 0.42,
      seamless: true,
    })!;
    expect(zoomedOut.columns).toBe(3);
    expect(zoomedOut.align).toBe('center');
    expect(zoomedOut.gridWidth).toBeCloseTo(999.6, 4);
  });

  it('Auto lock clamps to the page count if pages are removed', () => {
    const twoPages = computePlan({ ...autoInput, pageCount: 2, lockedColumns: 4 })!;
    expect(twoPages.columns).toBe(2);
    expect(twoPages.locked).toBe(true);
  });

  it('Auto lock ignores a missing or invalid locked count and behaves unlocked', () => {
    const missing = computePlan({ ...autoInput, lockedColumns: null })!;
    expect(missing.locked).toBe(false);
    expect(missing.columns).toBe(3);
  });

  it('offsets only in 2-column mode or locked Auto, cycling via modulo of the effective column count', () => {
    const twoOffset1 = computePlan({
      mode: 'two',
      seamless: true,
      canvasWidth: 1848,
      naturalPageWidth: 484.301,
      zoom: 0.61,
      pageCount: 5,
      desiredZoom: 0.61,
      autoFitActive: false,
      minZoom: 0.1,
      maxZoom: 5,
      offsetColumns: 1,
    })!;
    expect(twoOffset1.columns).toBe(2);
    expect(twoOffset1.offsetColumns).toBe(1);
    // Offset never changes total grid width used for centering/overflow.
    expect(twoOffset1.gridWidth).toBeCloseTo(2 * 484.301, 4);

    expect(
      computePlan({
        mode: 'two',
        seamless: false,
        canvasWidth: 1848,
        naturalPageWidth: 484.301,
        zoom: 0.61,
        pageCount: 5,
        desiredZoom: 0.61,
        autoFitActive: false,
        minZoom: 0.1,
        maxZoom: 5,
        offsetColumns: 4,
      })!.offsetColumns,
    ).toBe(0);

    const lockedOffset2 = computePlan({ ...autoInput, offsetColumns: 2 })!;
    expect(lockedOffset2.offsetColumns).toBe(2);
    expect(computePlan({ ...autoInput, offsetColumns: 3 })!.offsetColumns).toBe(0);
    expect(computePlan({ ...autoInput, offsetColumns: 5 })!.offsetColumns).toBe(2);

    // Auto unlocked and single-page/one-column grids never apply an offset.
    expect(
      computePlan({ ...autoInput, lockColumns: false, lockedColumns: null, offsetColumns: 2 })!
        .offsetColumns,
    ).toBe(0);
    expect(computePlan({ ...autoInput, pageCount: 1, offsetColumns: 2 })!.offsetColumns).toBe(0);
    expect(
      computePlan({
        mode: 'two',
        seamless: false,
        canvasWidth: 1848,
        naturalPageWidth: 484.301,
        zoom: 0.61,
        pageCount: 1,
        desiredZoom: 0.61,
        autoFitActive: false,
        minZoom: 0.1,
        maxZoom: 5,
        offsetColumns: 1,
      })!.offsetColumns,
    ).toBe(0);
  });

  it('includes the offset in the plan signature but not the lock flag when geometry is identical', () => {
    const locked = computePlan({ ...autoInput, offsetColumns: 0 })!;
    const unlocked = computePlan({ ...autoInput, lockColumns: false, lockedColumns: null })!;
    expect(planSignature(locked)).toBe(planSignature(unlocked));

    const offset = computePlan({ ...autoInput, offsetColumns: 1 })!;
    expect(planSignature(offset)).not.toBe(planSignature(locked));
  });
});
