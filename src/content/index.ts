import { SideBySideController } from './controller';
import type { ColumnMode } from './layout';

interface SideBySideDebugApi {
  destroy(): void;
  setMode(mode: ColumnMode): void;
  setSeamless(on: boolean): void;
  setLocked(on: boolean): void;
  cycleOffset(): void;
  refresh(): void;
  state(): Record<string, unknown>;
}

declare global {
  // eslint-disable-next-line no-var
  var __canvaSideBySide: SideBySideDebugApi | undefined;
}

function boot(): void {
  const previous = globalThis.__canvaSideBySide;
  if (previous) {
    try {
      previous.destroy();
    } catch {
      // ignore stale instance from a previous injection
    }
  }

  const controller = new SideBySideController();
  globalThis.__canvaSideBySide = {
    destroy: () => controller.destroy(),
    setMode: (mode) => controller.setMode(mode),
    setSeamless: (on) => controller.setSeamless(on),
    setLocked: (on) => controller.setLocked(on),
    cycleOffset: () => controller.cycleOffset(),
    refresh: () => controller.refresh(),
    state: () => controller.getDebugState(),
  };
  void controller.start();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
