import type { ColumnMode } from './layout';

export const UI_HOST_ID = 'canva-side-by-side-ui';
export type UiLayout = 'full' | 'compact';

export interface UiState {
  mode: ColumnMode;
  seamless: boolean;
  /** Effective grid column count (Auto count, or locked Auto count, or 2). */
  columns?: number;
  /** True when Auto's column count is locked. */
  locked: boolean;
  /** Effective leading empty columns before page 1. */
  offset: number;
  /** Offset is enabled in 2-column mode or when Auto's column count is locked. */
  canOffset: boolean;
}

export interface UiHandlers {
  onMode(mode: ColumnMode): void;
  onSeamless(next: boolean): void;
  onLock(next: boolean): void;
  onOffset(): void;
}

export interface UiAnchor {
  top: number;
  right: number;
  layout: UiLayout;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

interface IconSpec {
  rects: Array<[x: number, y: number, width: number, height: number, radius: number]>;
  strokeWidth: number;
  /** Draws the shared vertical line at x=12 for the Seamless icon. */
  middleLine?: boolean;
}

// 24px line icons matching the weight and geometry of Canva's own footer icons.
const ICON_SPECS: Record<'single' | 'two' | 'auto' | 'seamless' | 'offset', IconSpec> = {
  single: {
    rects: [[6.5, 3.5, 11, 17, 2]],
    strokeWidth: 1.7,
  },
  two: {
    rects: [
      [3.5, 3.5, 7, 17, 1.6],
      [13.5, 3.5, 7, 17, 1.6],
    ],
    strokeWidth: 1.65,
  },
  auto: {
    rects: [
      [2.5, 3.5, 5, 17, 1.4],
      [9.5, 3.5, 5, 17, 1.4],
      [16.5, 3.5, 5, 17, 1.4],
    ],
    strokeWidth: 1.6,
  },
  seamless: {
    rects: [[3.5, 3.5, 17, 17, 2.2]],
    strokeWidth: 1.65,
    middleLine: true,
  },
  // A lone page above a left+right pair: one leading column followed by spreads.
  offset: {
    rects: [
      [9.5, 3.5, 11, 7, 1.6],
      [3.5, 13.5, 7.5, 7, 1.6],
      [13, 13.5, 7.5, 7, 1.6],
    ],
    strokeWidth: 1.65,
  },
};

function makeSvgBase(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '24');
  svg.setAttribute('height', '24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  return svg;
}

function makeIcon(name: keyof typeof ICON_SPECS): SVGSVGElement {
  const spec = ICON_SPECS[name];
  const svg = makeSvgBase();
  for (const [x, y, width, height, radius] of spec.rects) {
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(y));
    rect.setAttribute('width', String(width));
    rect.setAttribute('height', String(height));
    rect.setAttribute('rx', String(radius));
    rect.setAttribute('fill', 'none');
    rect.setAttribute('stroke', 'currentColor');
    rect.setAttribute('stroke-width', String(spec.strokeWidth));
    svg.appendChild(rect);
  }
  if (spec.middleLine) {
    const line = document.createElementNS(SVG_NS, 'path');
    line.setAttribute('d', 'M12 4v16');
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', 'currentColor');
    line.setAttribute('stroke-width', String(spec.strokeWidth));
    svg.appendChild(line);
  }
  return svg;
}

function makeLockIcon(open: boolean): SVGSVGElement {
  const svg = makeSvgBase();
  const shackle = document.createElementNS(SVG_NS, 'path');
  shackle.setAttribute(
    'd',
    open ? 'M8 10.5V7.5a4 4 0 0 1 7.4-2.1' : 'M8 10.5V7.5a4 4 0 0 1 8 0v3',
  );
  shackle.setAttribute('fill', 'none');
  shackle.setAttribute('stroke', 'currentColor');
  shackle.setAttribute('stroke-width', '1.7');
  shackle.setAttribute('stroke-linecap', 'round');
  shackle.setAttribute('stroke-linejoin', 'round');
  const body = document.createElementNS(SVG_NS, 'rect');
  body.setAttribute('x', '5');
  body.setAttribute('y', '10.5');
  body.setAttribute('width', '14');
  body.setAttribute('height', '10');
  body.setAttribute('rx', '2.2');
  body.setAttribute('fill', 'none');
  body.setAttribute('stroke', 'currentColor');
  body.setAttribute('stroke-width', '1.7');
  svg.append(shackle, body);
  return svg;
}

function makeSpan(className: string, text: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = text;
  return span;
}

/*
 * Visual language copied from Canva's own footer controls (measured in the live editor):
 * transparent 32px items, 14px/22px semibold Canva Sans, rgba(16,18,25,.698) text and 24px line
 * icons, 10px radius, and rgba(57,70,96,.14) for toggled buttons such as "Stránky".
 */
const SHADOW_CSS = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
.bar {
  height: 32px;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0;
  margin: 0;
  background: transparent;
  color: rgba(16, 18, 25, 0.698);
  font-family: "Canva Sans", "IBM Plex Sans Arabic", "Noto Sans Variable", "Noto Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
  font-size: 14px;
  font-weight: 600;
  line-height: 22px;
  letter-spacing: normal;
  white-space: nowrap;
  user-select: none;
  -webkit-user-select: none;
  pointer-events: auto;
  -webkit-font-smoothing: antialiased;
}
.title {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding: 0 6px 0 4px;
  margin: 0 2px 0 0;
  font: inherit;
  color: inherit;
  line-height: 22px;
}
.bar[data-layout="compact"] .title { display: none; }
.segments {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 32px;
  margin: 0;
  padding: 0;
  background: transparent;
}
.seg,
.seamless-btn,
.lock-btn,
.offset-btn {
  appearance: none;
  -webkit-appearance: none;
  border: 0;
  margin: 0;
  padding: 0 8px;
  font: inherit;
  color: inherit;
  background: transparent;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0;
  height: 32px;
  min-width: 32px;
  border-radius: 10px;
  transition: background-color 120ms ease, color 120ms ease, opacity 120ms ease;
}
.seg { width: 32px; padding: 0 4px; }
.seg.auto-btn { width: auto; padding: 0 8px; }
.seg:hover,
.seamless-btn:hover,
.lock-btn:hover,
.offset-btn:not(:disabled):hover { background: rgba(57, 70, 96, 0.08); }
.seg[aria-pressed="true"],
.seamless-btn[aria-pressed="true"],
.lock-btn[aria-pressed="true"],
.offset-btn[data-active="true"]:not(:disabled) {
  background: rgba(57, 70, 96, 0.14);
  color: rgba(16, 18, 25, 0.698);
}
.seg[aria-pressed="true"]:hover,
.seamless-btn[aria-pressed="true"]:hover,
.lock-btn[aria-pressed="true"]:hover,
.offset-btn[data-active="true"]:not(:disabled):hover { background: rgba(57, 70, 96, 0.19); }
.seamless-btn[hidden],
.lock-btn[hidden],
.offset-btn[hidden] { display: none !important; }
.seg svg,
.seamless-btn svg,
.lock-btn svg,
.offset-btn svg { display: block; flex: none; width: 24px; height: 24px; }
.bar[data-layout="compact"] .auto-text { display: none; }
.bar[data-layout="compact"] .seg.auto-btn { width: 32px; padding: 0 4px; }
.lock-btn svg.lock-open { display: block; }
.lock-btn svg.lock-closed { display: none; }
.lock-btn[aria-pressed="true"] svg.lock-open { display: none; }
.lock-btn[aria-pressed="true"] svg.lock-closed { display: block; }
.offset-btn { font-variant-numeric: tabular-nums; }
.offset-value {
  display: inline-block;
  min-width: 9px;
  margin-left: 4px;
  text-align: center;
  font: inherit;
  line-height: 22px;
}
.offset-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
  background: transparent;
}
.bar[data-layout="compact"] .seamless-btn,
.bar[data-layout="compact"] .lock-btn { width: 32px; padding: 0 4px; }
.bar[data-layout="compact"] .seamless-text,
.bar[data-layout="compact"] .lock-text,
.bar[data-layout="compact"] .offset-text { display: none; }
.bar[data-layout="compact"] .offset-btn { padding: 0 6px 0 4px; }
.bar[data-layout="compact"] .offset-value { margin-left: 2px; }
.seg:focus-visible,
.seamless-btn:focus-visible,
.lock-btn:focus-visible,
.offset-btn:focus-visible {
  outline: 2px solid #5b5bd6;
  outline-offset: 1px;
}
svg { display: block; flex: none; }
`;

export class FooterControl {
  readonly host: HTMLDivElement;
  private readonly root: ShadowRoot;
  private readonly bar: HTMLElement;
  private readonly modeButtons: HTMLButtonElement[];
  private readonly seamlessButton: HTMLButtonElement;
  private readonly lockButton: HTMLButtonElement;
  private readonly offsetButton: HTMLButtonElement;
  private readonly offsetValue: HTMLSpanElement;
  private readonly autoButton: HTMLButtonElement;
  private state: UiState = {
    mode: 'single',
    seamless: false,
    locked: false,
    offset: 0,
    canOffset: false,
  };

  constructor(private readonly handlers: UiHandlers) {
    // Remove any orphaned host from a previous content-script instance.
    document.getElementById(UI_HOST_ID)?.remove();

    this.host = document.createElement('div');
    this.host.id = UI_HOST_ID;
    this.host.setAttribute('data-canva-sbs-ui', 'host');
    this.host.style.setProperty('position', 'fixed', 'important');
    this.host.style.setProperty('z-index', '2147483000', 'important');
    this.host.style.setProperty('pointer-events', 'none', 'important');
    this.host.style.setProperty('display', 'none', 'important');
    this.host.style.setProperty('margin', '0', 'important');
    this.host.style.setProperty('padding', '0', 'important');

    this.root = this.host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = SHADOW_CSS;

    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Side by side view');
    bar.dataset.layout = 'full';

    const title = makeSpan('title', 'Side by side');

    const segments = document.createElement('div');
    segments.className = 'segments';
    segments.setAttribute('role', 'group');
    segments.setAttribute('aria-label', 'Side by side columns');

    const singleButton = this.makeModeButton('single', 'Single column (off)', 'single');
    singleButton.setAttribute('aria-pressed', 'true');
    const twoButton = this.makeModeButton('two', '2 columns', 'two');
    const autoButton = this.makeModeButton('auto', 'Auto columns — as many as fit', 'auto');
    autoButton.classList.add('auto-btn');
    autoButton.append(makeSpan('auto-text', 'Auto'));
    segments.append(singleButton, twoButton, autoButton);

    const seamlessButton = document.createElement('button');
    seamlessButton.type = 'button';
    seamlessButton.className = 'seamless-btn';
    seamlessButton.dataset.action = 'seamless';
    seamlessButton.setAttribute('aria-pressed', 'false');
    seamlessButton.setAttribute('aria-label', 'Seamless pages');
    seamlessButton.title = 'Seamless — remove gaps and hide page headers';
    seamlessButton.hidden = true;
    seamlessButton.append(makeIcon('seamless'), makeSpan('seamless-text', 'Seamless'));

    const lockButton = document.createElement('button');
    lockButton.type = 'button';
    lockButton.className = 'lock-btn';
    lockButton.dataset.action = 'lock';
    lockButton.setAttribute('aria-pressed', 'false');
    lockButton.setAttribute('aria-label', 'Lock column count');
    lockButton.title = 'Lock column count';
    lockButton.hidden = true;
    const lockOpen = makeLockIcon(true);
    lockOpen.classList.add('lock-open');
    const lockClosed = makeLockIcon(false);
    lockClosed.classList.add('lock-closed');
    lockButton.append(lockOpen, lockClosed, makeSpan('lock-text', 'Lock'));

    const offsetButton = document.createElement('button');
    offsetButton.type = 'button';
    offsetButton.className = 'offset-btn';
    offsetButton.dataset.action = 'offset';
    offsetButton.dataset.active = 'false';
    offsetButton.disabled = true;
    offsetButton.hidden = true;
    offsetButton.setAttribute('aria-label', 'Offset columns by 0');
    offsetButton.title = 'Offset columns';
    const offsetValue = makeSpan('offset-value', '0');
    offsetButton.append(
      makeIcon('offset'),
      makeSpan('offset-text', 'Offset'),
      offsetValue,
    );

    bar.append(title, segments, seamlessButton, lockButton, offsetButton);
    this.bar = bar;
    this.modeButtons = [singleButton, twoButton, autoButton];
    this.seamlessButton = seamlessButton;
    this.lockButton = lockButton;
    this.offsetButton = offsetButton;
    this.offsetValue = offsetValue;
    this.autoButton = autoButton;

    this.root.append(style, bar);
    (document.body ?? document.documentElement).appendChild(this.host);

    this.bindEvents();
  }

  private makeModeButton(
    mode: ColumnMode,
    label: string,
    icon: keyof typeof ICON_SPECS,
  ): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'seg';
    button.dataset.mode = mode;
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', label);
    button.title = label;
    button.append(makeIcon(icon));
    return button;
  }

  private bindEvents(): void {
    // Keep Canva's global editor shortcuts from firing while the control has focus.
    const swallow = (event: Event) => event.stopPropagation();
    this.host.addEventListener('pointerdown', swallow);
    this.host.addEventListener('mousedown', swallow);
    this.host.addEventListener('keyup', swallow);
    this.host.addEventListener('keydown', (event) => {
      event.stopPropagation();
      // Arrow keys cycle column modes only while a mode segment is focused.
      const inSegments = !!(event.target as Element | null)?.closest('.segments');
      if (!inSegments) return;
      const key = (event as KeyboardEvent).key;
      if (key !== 'ArrowLeft' && key !== 'ArrowRight') return;
      const index = this.modeButtons.findIndex((button) => button.dataset.mode === this.state.mode);
      if (index < 0) return;
      event.preventDefault();
      const delta = key === 'ArrowRight' ? 1 : -1;
      const next = this.modeButtons[(index + delta + this.modeButtons.length) % this.modeButtons.length];
      if (next?.dataset.mode) this.handlers.onMode(next.dataset.mode as ColumnMode);
      const focusIndex = this.modeButtons.findIndex((button) => button.dataset.mode === next?.dataset.mode);
      this.modeButtons[focusIndex]?.focus();
    });

    this.bar.addEventListener('click', (event) => {
      const target = (event.target as Element | null)?.closest<HTMLButtonElement>('button[data-mode], button[data-action]');
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      if (target.disabled) return;
      const mode = target.dataset.mode as ColumnMode | undefined;
      if (mode === 'single' || mode === 'two' || mode === 'auto') {
        this.handlers.onMode(mode);
        return;
      }
      switch (target.dataset.action) {
        case 'seamless':
          this.handlers.onSeamless(this.state.seamless !== true);
          break;
        case 'lock':
          if (this.state.mode === 'auto') this.handlers.onLock(this.state.locked !== true);
          break;
        case 'offset':
          this.handlers.onOffset();
          break;
      }
    });
  }

  update(state: UiState): void {
    this.state = { ...state };
    for (const button of this.modeButtons) {
      const selected = button.dataset.mode === state.mode;
      button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    }

    const inGrid = state.mode !== 'single';
    this.seamlessButton.hidden = !inGrid;
    this.seamlessButton.setAttribute('aria-pressed', state.seamless && inGrid ? 'true' : 'false');
    this.seamlessButton.title =
      'Seamless — remove gaps between pages and hide page headers';
    this.seamlessButton.setAttribute(
      'aria-label',
      inGrid
        ? `Seamless pages — remove gaps and hide page headers${state.seamless ? ', on' : ', off'}`
        : 'Seamless pages',
    );

    const columns = state.columns && state.columns > 0 ? state.columns : undefined;
    const columnsText = columns ? ` (currently ${columns})` : '';
    if (state.mode === 'auto' && state.locked) {
      const lockedText = columns ? ` at ${columns} columns` : '';
      this.autoButton.title = `Auto — column count locked${lockedText}`;
      this.autoButton.setAttribute('aria-label', `Auto columns — column count locked${lockedText}`);
    } else {
      this.autoButton.title = `Auto — as many columns as fit${columnsText}`;
      this.autoButton.setAttribute('aria-label', `Auto columns — as many as fit${columnsText}`);
    }

    // Column-number lock: visible only in Auto.
    const showLock = state.mode === 'auto';
    this.lockButton.hidden = !showLock;
    this.lockButton.setAttribute('aria-pressed', showLock && state.locked ? 'true' : 'false');
    if (showLock) {
      const lockTitle = state.locked
        ? `Column count locked${columns ? ` at ${columns}` : ''} — click to unlock`
        : `Lock column count${columnsText}`;
      this.lockButton.title = lockTitle;
      this.lockButton.setAttribute('aria-label', lockTitle);
    }

    // Offset: hidden in single, disabled in unlocked Auto, enabled in 2 columns or locked Auto.
    this.offsetButton.hidden = !inGrid;
    const canOffset = inGrid && state.canOffset;
    this.offsetButton.disabled = !canOffset;
    const offset = canOffset ? Math.max(0, state.offset || 0) : 0;
    this.offsetValue.textContent = String(offset);
    this.offsetButton.dataset.active = offset > 0 ? 'true' : 'false';
    this.offsetButton.dataset.offset = String(offset);
    if (inGrid) {
      let offsetTitle: string;
      if (!canOffset) {
        offsetTitle = 'Offset columns — lock the column count first';
      } else if (!columns || columns <= 1) {
        offsetTitle = `Offset columns by ${offset} — only one column fits`;
      } else {
        offsetTitle = `Offset columns by ${offset} — click to cycle 0–${columns - 1}`;
      }
      this.offsetButton.title = offsetTitle;
      this.offsetButton.setAttribute('aria-label', offsetTitle);
    }
  }

  setAnchor(anchor: UiAnchor | null): void {
    if (!anchor) {
      this.hide();
      return;
    }
    this.bar.dataset.layout = anchor.layout;
    this.host.dataset.layout = anchor.layout;
    this.host.style.setProperty('top', `${Math.round(anchor.top)}px`, 'important');
    this.host.style.setProperty('right', `${Math.round(anchor.right)}px`, 'important');
    this.host.style.setProperty('left', 'auto', 'important');
    this.host.style.setProperty('bottom', 'auto', 'important');
    this.host.style.setProperty('display', 'block', 'important');
  }

  hide(): void {
    this.host.style.setProperty('display', 'none', 'important');
  }

  getHostRect(): DOMRect {
    return this.host.getBoundingClientRect();
  }

  destroy(): void {
    this.host.remove();
  }
}
