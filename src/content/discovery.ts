/**
 * Canva ships obfuscated CSS-module class names (LlCHmw, wjS_DQ, ...) that change between builds.
 * Discovery therefore relies only on semantic structure:
 *   - the editor <footer> with its zoom range input
 *   - [role="application"] canvas roots
 *   - the page-controls [role="group"] that precedes each canvas root
 *   - the nearest scroll container and the ancestor chain between pages and scroller
 *
 * Discovered nodes get extension-owned attributes; shipped CSS never references Canva's classes.
 */

export const LAYOUT_ATTR = 'data-canva-sbs';
export const PART_ATTR = 'data-canva-sbs-part';
export const BTN_ATTR = 'data-canva-sbs-btn';

export const TOKEN_PAGE = 'page';
export const TOKEN_PAGES = 'pages';
export const TOKEN_STRETCH = 'stretch';
export const TOKEN_PADDED = 'padded';

export interface PageRef {
  wrapper: HTMLElement;
  index: number;
  app: HTMLElement | null;
  header: HTMLElement | null;
  /** Page-sized visual frame inside the stage (carries Canva's page drop shadow). */
  frame: HTMLElement | null;
  toolbar: HTMLElement | null;
  title: HTMLElement | null;
  labelGroup: HTMLElement | null;
  label: HTMLElement | null;
  spacer: HTMLElement | null;
  buttonWrappers: HTMLElement[];
}

export interface EditorRefs {
  scrollRoot: HTMLElement;
  footer: HTMLElement;
  zoomRange: HTMLInputElement;
  pagesContainer: HTMLElement;
  pageWrappers: HTMLElement[];
  pages: PageRef[];
  stretchChain: HTMLElement[];
  padded: HTMLElement | null;
}

export interface FooterRefs {
  footer: HTMLElement;
  zoomRange: HTMLInputElement;
}

function isElement(node: Element | null | undefined): node is HTMLElement {
  return !!node && node instanceof HTMLElement;
}

function isVisible(rect: DOMRect): boolean {
  return rect.width > 0 && rect.height > 0;
}

export function findFooterZoom(): FooterRefs | null {
  const footers = Array.from(document.querySelectorAll('footer'));
  for (const footer of footers) {
    const range = footer.querySelector<HTMLInputElement>('input[type="range"]');
    if (!range) continue;
    if (!isVisible(footer.getBoundingClientRect())) continue;
    return { footer, zoomRange: range };
  }
  return null;
}

/**
 * The page toolbar is the [role="group"] immediately preceding a page's canvas branch inside
 * the same page wrapper. It always carries several page actions and (on editable pages) a title input.
 */
function isPageToolbar(group: HTMLElement): boolean {
  return group.querySelectorAll('button').length >= 2;
}

function headerFor(wrapper: HTMLElement, toolbar: HTMLElement): HTMLElement | null {
  let header: HTMLElement | null = toolbar;
  let guard = 0;
  while (header && header.parentElement && header.parentElement !== wrapper && guard++ < 8) {
    header = header.parentElement;
  }
  return header && header.parentElement === wrapper ? header : null;
}

interface PageContext {
  wrapper: HTMLElement;
  app: HTMLElement;
  toolbar: HTMLElement;
  header: HTMLElement | null;
  /** Direct child of the page wrapper that holds the canvas stage (header's sibling). */
  stage: HTMLElement | null;
}

function findPageContext(app: HTMLElement): PageContext | null {
  let cur: HTMLElement | null = app;
  let guard = 0;
  while (cur && cur !== document.body && guard++ < 30) {
    const prev = cur.previousElementSibling;
    if (isElement(prev)) {
      const group = prev.matches('[role="group"]')
        ? prev
        : prev.querySelector<HTMLElement>('[role="group"]');
      if (group && isPageToolbar(group)) {
        const wrapper = cur.parentElement;
        if (wrapper && wrapper !== document.body) {
          return { wrapper, app, toolbar: group, header: headerFor(wrapper, group), stage: cur };
        }
      }
    }
    cur = cur.parentElement;
  }
  return null;
}

function isRealPageApp(element: HTMLElement): boolean {
  if (element.matches('input, textarea, select, option')) return false;
  if (element.closest(`[${'data-canva-sbs-ui'}]`)) return false;
  return true;
}

function findToolbarInWrapper(wrapper: HTMLElement): { toolbar: HTMLElement; header: HTMLElement | null } | null {
  // The first role="group" in DOM order inside a page wrapper is the page-controls group,
  // which precedes the stage. Placeholder (virtualized, unmounted) pages have none.
  const groups = wrapper.querySelectorAll<HTMLElement>('[role="group"]');
  for (const group of groups) {
    if (!isPageToolbar(group)) continue;
    const header = headerFor(wrapper, group);
    if (!header) continue;
    // A content group lives inside the stage below the app; the page toolbar is never inside one.
    if (group.closest('[role="application"]')) continue;
    return { toolbar: group, header };
  }
  return null;
}

function findScrollRoot(pagesContainer: HTMLElement): HTMLElement | null {
  let cur: HTMLElement | null = pagesContainer.parentElement;
  let guard = 0;
  while (cur && cur !== document.body && cur !== document.documentElement && guard++ < 40) {
    const cs = getComputedStyle(cur);
    if (/(auto|scroll)/.test(cs.overflowY) && cur.clientHeight > 0) return cur;
    cur = cur.parentElement;
  }
  return null;
}

function buildStretchChain(pagesContainer: HTMLElement, scrollRoot: HTMLElement): HTMLElement[] {
  const chain: HTMLElement[] = [pagesContainer];
  let cur: HTMLElement = pagesContainer;
  let guard = 0;
  while (cur !== scrollRoot && guard++ < 30) {
    const cs = getComputedStyle(cur);
    // The page-list portal is the first absolutely positioned ancestor; it sizes the scroll content.
    if (cur !== pagesContainer && cs.position === 'absolute') break;
    const parent = cur.parentElement;
    if (!parent || parent === scrollRoot) break;
    chain.push(parent);
    cur = parent;
  }
  return chain;
}

function horizontalPadding(el: HTMLElement): number {
  // Prefer Canva's inline padding. Our own stylesheet overrides horizontal padding while a grid is
  // active (especially Seamless, where it becomes 0), so re-discovery must not rely on computed
  // padding alone or the "padded" tag would disappear on the next mutation.
  const inlineLeft = parseFloat(el.style.paddingLeft);
  const inlineRight = parseFloat(el.style.paddingRight);
  if (Number.isFinite(inlineLeft) || Number.isFinite(inlineRight)) {
    const left = Number.isFinite(inlineLeft) ? inlineLeft : (inlineRight as number);
    const right = Number.isFinite(inlineRight) ? inlineRight : (inlineLeft as number);
    return Math.min(left, right);
  }
  const cs = getComputedStyle(el);
  return Math.min(parseFloat(cs.paddingLeft) || 0, parseFloat(cs.paddingRight) || 0);
}

function findPadded(chain: HTMLElement[]): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestScore = 0;
  for (const el of chain) {
    const score = horizontalPadding(el);
    if (score >= 8 && score > bestScore) {
      best = el;
      bestScore = score;
    }
  }
  return best;
}

// Reuse the frame found in stacked layout, even after Seamless has removed its box-shadow.
const frameCache = new WeakMap<HTMLElement, HTMLElement>();

function findStage(
  wrapper: HTMLElement,
  header: HTMLElement | null,
  context: PageContext | null,
): HTMLElement | null {
  if (context?.stage && context.stage.parentElement === wrapper) return context.stage;
  for (const child of Array.from(wrapper.children)) {
    if (!isElement(child) || child === header) continue;
    if (child.matches('[role="application"]') || child.querySelector('[role="application"]')) {
      return child;
    }
  }
  if (header) {
    const sibling = Array.from(wrapper.children).find(
      (child): child is HTMLElement => isElement(child) && child !== header,
    );
    if (sibling) return sibling;
  }
  return null;
}

function findPageFrame(wrapper: HTMLElement, stage: HTMLElement | null): HTMLElement | null {
  if (!stage) return null;
  const cached = frameCache.get(wrapper);
  if (cached && stage.contains(cached)) return cached;

  // Canva's page frame is the first visual wrapper inside the stage and carries the artboard
  // box-shadow. Probe a few nested first-children in case that wrapper changes.
  let el: HTMLElement | null = isElement(stage.firstElementChild) ? stage.firstElementChild : null;
  const fallback = el;
  const stageRect = stage.getBoundingClientRect();
  let guard = 0;
  while (el && guard++ < 4) {
    const cs = getComputedStyle(el);
    if (cs.boxShadow && cs.boxShadow !== 'none') {
      const rect = el.getBoundingClientRect();
      if (
        rect.width >= Math.max(40, stageRect.width * 0.7) &&
        rect.height >= Math.max(40, stageRect.height * 0.7)
      ) {
        frameCache.set(wrapper, el);
        return el;
      }
    }
    el = isElement(el.firstElementChild) ? el.firstElementChild : null;
  }
  if (fallback) {
    frameCache.set(wrapper, fallback);
    return fallback;
  }
  return null;
}

function buildPageRef(wrapper: HTMLElement, index: number, context: PageContext | null): PageRef {
  const located = context
    ? { toolbar: context.toolbar, header: context.header ?? headerFor(wrapper, context.toolbar) }
    : findToolbarInWrapper(wrapper);
  const toolbar = located?.toolbar ?? null;
  const header = located?.header ?? null;
  const stage = findStage(wrapper, header, context);
  const frame = findPageFrame(wrapper, stage);

  if (!toolbar) {
    return {
      wrapper,
      index,
      app: context?.app ?? null,
      header: header ?? null,
      frame,
      toolbar: null,
      title: null,
      labelGroup: null,
      label: null,
      spacer: null,
      buttonWrappers: [],
    };
  }

  const titleInput = toolbar.querySelector<HTMLInputElement>('input');
  let title: HTMLElement | null = titleInput?.parentElement ?? null;
  if (title && title.closest('[data-canva-sbs-ui]')) title = null;

  const labelGroup = isElement(toolbar.firstElementChild) ? toolbar.firstElementChild : null;
  const label = isElement(labelGroup?.firstElementChild) ? labelGroup.firstElementChild : null;

  const directChildren = Array.from(toolbar.children).filter(isElement);
  const rest = directChildren.slice(1);
  let spacer: HTMLElement | null = null;
  const buttonWrappers: HTMLElement[] = [];
  for (const child of rest) {
    const hasButton = child.matches('button') || !!child.querySelector('button');
    if (hasButton) {
      buttonWrappers.push(child);
    } else if (!spacer && child !== labelGroup && !child.contains(titleInput)) {
      spacer = child;
    }
  }

  return {
    wrapper,
    index,
    app: context?.app ?? null,
    header,
    frame,
    toolbar,
    title,
    labelGroup,
    label,
    spacer,
    buttonWrappers,
  };
}

export function discoverEditor(): EditorRefs | null {
  const footerRefs = findFooterZoom();
  if (!footerRefs) return null;

  const apps = Array.from(document.querySelectorAll<HTMLElement>('[role="application"]')).filter(isRealPageApp);
  if (!apps.length) return null;

  const contexts: PageContext[] = [];
  for (const app of apps) {
    const ctx = findPageContext(app);
    if (ctx) contexts.push(ctx);
  }
  if (!contexts.length) return null;

  // Page wrappers share the same parent (the page-list container). Pick the most frequent parent.
  const parentCounts = new Map<HTMLElement, number>();
  for (const ctx of contexts) {
    const parent = ctx.wrapper.parentElement;
    if (!parent) continue;
    parentCounts.set(parent, (parentCounts.get(parent) ?? 0) + 1);
  }
  let pagesContainer: HTMLElement | null = null;
  let bestCount = 0;
  for (const [parent, count] of parentCounts) {
    if (count > bestCount) {
      bestCount = count;
      pagesContainer = parent;
    }
  }
  if (!pagesContainer) return null;
  if (pagesContainer === document.body || pagesContainer === document.documentElement) return null;

  const contextByWrapper = new Map<HTMLElement, PageContext>();
  for (const ctx of contexts) {
    if (ctx.wrapper.parentElement === pagesContainer && !contextByWrapper.has(ctx.wrapper)) {
      contextByWrapper.set(ctx.wrapper, ctx);
    }
  }

  // Virtualized pages keep empty wrapper placeholders in the list; include them so grid cells,
  // page counts, and Auto column caps stay correct while only visible pages are mounted.
  const pageWrappers = Array.from(pagesContainer.children).filter(
    (child): child is HTMLElement =>
      isElement(child) && !['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE'].includes(child.tagName),
  );
  if (!pageWrappers.some((wrapper) => contextByWrapper.has(wrapper))) return null;

  const scrollRoot = findScrollRoot(pagesContainer);
  if (!scrollRoot) return null;

  const stretchChain = buildStretchChain(pagesContainer, scrollRoot);
  const padded = findPadded(stretchChain);
  const pages = pageWrappers.map((wrapper, index) =>
    buildPageRef(wrapper, index, contextByWrapper.get(wrapper) ?? null),
  );

  return {
    scrollRoot,
    footer: footerRefs.footer,
    zoomRange: footerRefs.zoomRange,
    pagesContainer,
    pageWrappers,
    pages,
    stretchChain,
    padded,
  };
}

export class DomTagger {
  private elements = new Set<HTMLElement>();

  clear(): void {
    for (const el of this.elements) {
      el.removeAttribute(LAYOUT_ATTR);
      el.removeAttribute(PART_ATTR);
      el.removeAttribute(BTN_ATTR);
    }
    this.elements.clear();
  }

  private addToken(el: HTMLElement, token: string): void {
    this.elements.add(el);
    const current = el.getAttribute(LAYOUT_ATTR);
    const tokens = current ? current.split(/\s+/).filter(Boolean) : [];
    if (!tokens.includes(token)) tokens.push(token);
    el.setAttribute(LAYOUT_ATTR, tokens.join(' '));
  }

  private setPart(el: HTMLElement, part: string): void {
    this.elements.add(el);
    el.setAttribute(PART_ATTR, part);
  }

  tag(refs: EditorRefs): void {
    this.clear();
    for (const el of refs.stretchChain) this.addToken(el, TOKEN_STRETCH);
    this.addToken(refs.pagesContainer, TOKEN_PAGES);
    if (refs.padded) this.addToken(refs.padded, TOKEN_PADDED);

    for (const page of refs.pages) {
      this.addToken(page.wrapper, TOKEN_PAGE);
      if (page.header) this.setPart(page.header, 'page-header');
      if (page.frame) this.setPart(page.frame, 'page-frame');
      if (page.toolbar) this.setPart(page.toolbar, 'page-toolbar');
      if (page.title) this.setPart(page.title, 'page-title');
      if (page.labelGroup) this.setPart(page.labelGroup, 'page-label-group');
      if (page.label) this.setPart(page.label, 'page-label');
      if (page.spacer) this.setPart(page.spacer, 'toolbar-spacer');
      page.buttonWrappers.forEach((wrapper, i) => {
        this.setPart(wrapper, 'toolbar-button');
        this.elements.add(wrapper);
        wrapper.setAttribute(BTN_ATTR, String(i));
      });
    }
  }
}
