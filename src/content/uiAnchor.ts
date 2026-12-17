import type { UiLayout } from './ui';

// Worst-case widths measured with Canva Sans loaded in the live editor:
// full 514px (Auto unlocked with Lock + Offset), compact 215px; plus ~12px breathing room.
export const UI_FULL_MIN = 526;
export const UI_COMPACT_MIN = 227;
export const UI_GAP = 8;

export interface UiAnchorResult {
  top: number;
  right: number;
  layout: UiLayout;
  available: number;
  floating: boolean;
  leftBound: number;
  anchorX: number;
}

function visibleRect(el: Element): DOMRect | null {
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? rect : null;
}

/**
 * Places the flat footer control just left of Canva's zoom group, using the free space between
 * the footer's left and right control groups. If that gap cannot fit the compact icon row, it
 * floats just above the footer's right edge instead of overlapping any Canva buttons.
 */
export function computeUiAnchor(
  footer: HTMLElement,
  zoomRange: HTMLElement,
  viewportWidth: number,
  viewportHeight: number,
): UiAnchorResult | null {
  const footerRect = footer.getBoundingClientRect();
  const rangeRect = visibleRect(zoomRange);
  if (!rangeRect || footerRect.width <= 0 || footerRect.height <= 0) return null;
  if (footerRect.bottom <= 0 || footerRect.top >= viewportHeight) return null;

  const anchorX = Math.max(footerRect.left, rangeRect.left - 2);

  // Find the footer's full-width content row and the direct child that contains the zoom slider.
  let branch: HTMLElement = zoomRange;
  let inner: HTMLElement | null = zoomRange.parentElement;
  let guard = 0;
  while (inner && inner !== footer && guard++ < 12) {
    const rect = inner.getBoundingClientRect();
    if (rect.width >= footerRect.width * 0.7) break;
    branch = inner;
    inner = inner.parentElement;
  }

  let leftBound = footerRect.left;
  if (inner && inner !== footer && inner.contains(branch)) {
    leftBound = inner.getBoundingClientRect().left;
    let sibling = branch.previousElementSibling;
    while (sibling) {
      const rect = visibleRect(sibling);
      if (rect) leftBound = Math.max(leftBound, rect.right);
      sibling = sibling.previousElementSibling;
    }
  }

  const available = anchorX - UI_GAP - leftBound - UI_GAP;
  const layout: UiLayout = available >= UI_FULL_MIN ? 'full' : 'compact';
  const floating = available < UI_COMPACT_MIN;

  if (floating) {
    return {
      top: footerRect.top - 36,
      right: Math.max(8, viewportWidth - footerRect.right + 8),
      layout: 'compact',
      available,
      floating: true,
      leftBound,
      anchorX,
    };
  }

  return {
    top: footerRect.top + (footerRect.height - 32) / 2,
    right: viewportWidth - anchorX + UI_GAP,
    layout,
    available,
    floating: false,
    leftBound,
    anchorX,
  };
}
