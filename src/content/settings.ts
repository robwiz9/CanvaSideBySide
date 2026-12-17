import type { ColumnMode } from './layout';

export interface Settings {
  mode: ColumnMode;
  seamless: boolean;
  /** Auto-only: fixes the grid at lockedColumns regardless of zoom or canvas width. */
  lockColumns: boolean;
  lockedColumns: number | null;
  /** Leading empty grid cells before page 1. Allowed in 2-column mode or locked Auto. */
  offsetColumns: number;
}

export const SETTINGS_KEY = 'canvaSideBySide.settings.v1';
export const DEFAULT_SETTINGS: Settings = Object.freeze({
  mode: 'single',
  seamless: false,
  lockColumns: false,
  lockedColumns: null,
  offsetColumns: 0,
});

function isColumnMode(value: unknown): value is ColumnMode {
  return value === 'single' || value === 'two' || value === 'auto';
}

export function normalizeSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  const source = raw as {
    mode?: unknown;
    seamless?: unknown;
    lockColumns?: unknown;
    lockedColumns?: unknown;
    offsetColumns?: unknown;
  };
  const mode = isColumnMode(source.mode) ? source.mode : 'single';

  let lockColumns = false;
  let lockedColumns: number | null = null;
  if (mode === 'auto' && source.lockColumns === true) {
    const count = typeof source.lockedColumns === 'number' ? Math.floor(source.lockedColumns) : NaN;
    if (Number.isFinite(count) && count >= 1) {
      lockColumns = true;
      lockedColumns = count;
    }
  }

  const totalColumns = mode === 'two' ? 2 : mode === 'auto' && lockColumns ? (lockedColumns as number) : 0;
  let offsetColumns = 0;
  if (totalColumns > 0 && typeof source.offsetColumns === 'number' && Number.isFinite(source.offsetColumns)) {
    const offset = Math.floor(source.offsetColumns);
    if (offset > 0) offsetColumns = Math.min(offset, totalColumns - 1);
  }

  return {
    mode,
    // Seamless is a sub-option of grid mode; entering "1" always resets it.
    seamless: mode !== 'single' && source.seamless === true,
    lockColumns,
    lockedColumns,
    offsetColumns,
  };
}

export function settingsEqual(a: Settings, b: Settings): boolean {
  return (
    a.mode === b.mode &&
    a.seamless === b.seamless &&
    a.lockColumns === b.lockColumns &&
    a.lockedColumns === b.lockedColumns &&
    a.offsetColumns === b.offsetColumns
  );
}

interface StorageArea {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

interface StorageChange {
  newValue?: unknown;
}

interface ExtensionApi {
  storage?: {
    sync?: StorageArea;
    local?: StorageArea;
    onChanged?: {
      addListener(listener: (changes: Record<string, StorageChange>, areaName: string) => void): void;
      removeListener(listener: (changes: Record<string, StorageChange>, areaName: string) => void): void;
    };
  };
}

export interface SettingsBackend {
  load(): Promise<Settings>;
  save(settings: Settings): Promise<void>;
  subscribe(listener: (settings: Settings) => void): () => void;
}

function getExtensionApi(): ExtensionApi | undefined {
  const scope = globalThis as unknown as { browser?: ExtensionApi; chrome?: ExtensionApi };
  return scope.browser ?? scope.chrome;
}

export function createSettingsBackend(): SettingsBackend {
  const api = getExtensionApi();
  const area = api?.storage?.sync ?? api?.storage?.local;

  // Direct-injection development builds have no extension APIs; behave predictably in memory.
  if (!area) {
    let memory: Settings = { ...DEFAULT_SETTINGS };
    return {
      async load() {
        return { ...memory };
      },
      async save(settings) {
        memory = { ...settings };
      },
      subscribe() {
        return () => {};
      },
    };
  }

  return {
    async load() {
      try {
        const stored = await area.get(SETTINGS_KEY);
        return normalizeSettings(stored?.[SETTINGS_KEY]);
      } catch {
        return { ...DEFAULT_SETTINGS };
      }
    },
    async save(settings) {
      try {
        await area.set({ [SETTINGS_KEY]: normalizeSettings(settings) });
      } catch {
        // Settings persistence is best effort; the in-page control still works for this session.
      }
    },
    subscribe(listener) {
      const onChanged = api?.storage?.onChanged;
      if (!onChanged) return () => {};
      const handler = (changes: Record<string, StorageChange>, areaName: string) => {
        if (areaName !== 'sync' && areaName !== 'local') return;
        if (!Object.prototype.hasOwnProperty.call(changes, SETTINGS_KEY)) return;
        listener(normalizeSettings(changes[SETTINGS_KEY]?.newValue));
      };
      onChanged.addListener(handler);
      return () => {
        try {
          onChanged.removeListener(handler);
        } catch {
          // ignore
        }
      };
    },
  };
}
