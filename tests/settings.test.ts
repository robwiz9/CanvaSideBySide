import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  createSettingsBackend,
  normalizeSettings,
  settingsEqual,
  type Settings,
} from '../src/content/settings';

const make = (overrides: Partial<Settings> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  ...overrides,
});

describe('normalizeSettings', () => {
  it('falls back to single/off for missing or invalid input', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ mode: 'nope', seamless: true })).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ mode: 'single', seamless: true, lockColumns: true, lockedColumns: 3, offsetColumns: 2 })).toEqual(
      DEFAULT_SETTINGS,
    );
  });

  it('keeps seamless only for grid modes', () => {
    expect(normalizeSettings({ mode: 'auto', seamless: true })).toEqual(
      make({ mode: 'auto', seamless: true }),
    );
    expect(normalizeSettings({ mode: 'two', seamless: true })).toEqual(
      make({ mode: 'two', seamless: true }),
    );
    expect(normalizeSettings({ mode: 'single', seamless: true })).toEqual(
      make({ mode: 'single', seamless: false }),
    );
    expect(normalizeSettings({ mode: 'two', seamless: 'yes' })).toEqual(
      make({ mode: 'two', seamless: false }),
    );
  });

  it('keeps the column lock only in Auto and only with a valid positive column count', () => {
    expect(
      normalizeSettings({ mode: 'auto', seamless: true, lockColumns: true, lockedColumns: 4 }),
    ).toEqual(make({ mode: 'auto', seamless: true, lockColumns: true, lockedColumns: 4 }));

    // The lock is meaningless outside Auto.
    expect(normalizeSettings({ mode: 'two', lockColumns: true, lockedColumns: 4 })).toEqual(
      make({ mode: 'two' }),
    );
    expect(normalizeSettings({ mode: 'single', lockColumns: true, lockedColumns: 4 })).toEqual(
      make({ mode: 'single' }),
    );

    // Missing/corrupt counts disable the lock instead of inventing N.
    expect(normalizeSettings({ mode: 'auto', lockColumns: true })).toEqual(
      make({ mode: 'auto', lockColumns: false, lockedColumns: null }),
    );
    expect(normalizeSettings({ mode: 'auto', lockColumns: true, lockedColumns: 0 })).toEqual(
      make({ mode: 'auto', lockColumns: false, lockedColumns: null }),
    );
    expect(normalizeSettings({ mode: 'auto', lockColumns: true, lockedColumns: '3' })).toEqual(
      make({ mode: 'auto', lockColumns: false, lockedColumns: null }),
    );
    expect(normalizeSettings({ mode: 'auto', lockColumns: true, lockedColumns: 3.9 })).toEqual(
      make({ mode: 'auto', lockColumns: true, lockedColumns: 3 }),
    );
  });

  it('allows offsets only in 2-column mode or locked Auto and clamps them to 0..N-1', () => {
    expect(normalizeSettings({ mode: 'two', offsetColumns: 1 })).toEqual(
      make({ mode: 'two', offsetColumns: 1 }),
    );
    expect(normalizeSettings({ mode: 'two', offsetColumns: 5 })).toEqual(
      make({ mode: 'two', offsetColumns: 1 }),
    );
    expect(normalizeSettings({ mode: 'auto', offsetColumns: 2 })).toEqual(
      make({ mode: 'auto', offsetColumns: 0 }),
    );
    expect(
      normalizeSettings({ mode: 'auto', lockColumns: true, lockedColumns: 4, offsetColumns: 3 }),
    ).toEqual(make({ mode: 'auto', lockColumns: true, lockedColumns: 4, offsetColumns: 3 }));
    expect(
      normalizeSettings({ mode: 'auto', lockColumns: true, lockedColumns: 4, offsetColumns: 9 }),
    ).toEqual(make({ mode: 'auto', lockColumns: true, lockedColumns: 4, offsetColumns: 3 }));
    expect(
      normalizeSettings({ mode: 'auto', lockColumns: true, lockedColumns: 1, offsetColumns: 2 }),
    ).toEqual(make({ mode: 'auto', lockColumns: true, lockedColumns: 1, offsetColumns: 0 }));
  });
});

describe('settingsEqual', () => {
  it('compares every setting field', () => {
    const base = make({ mode: 'auto', seamless: true, lockColumns: true, lockedColumns: 3, offsetColumns: 1 });
    expect(settingsEqual(base, { ...base })).toBe(true);
    expect(settingsEqual(base, { ...base, seamless: false })).toBe(false);
    expect(settingsEqual(base, { ...base, mode: 'two' })).toBe(false);
    expect(settingsEqual(base, { ...base, lockColumns: false })).toBe(false);
    expect(settingsEqual(base, { ...base, lockedColumns: 4 })).toBe(false);
    expect(settingsEqual(base, { ...base, offsetColumns: 2 })).toBe(false);
  });
});

describe('memory fallback backend', () => {
  it('loads defaults and round-trips saved settings when extension storage is absent', async () => {
    const backend = createSettingsBackend();
    expect(await backend.load()).toEqual(DEFAULT_SETTINGS);
    const saved = make({ mode: 'auto', seamless: true, lockColumns: true, lockedColumns: 4, offsetColumns: 2 });
    await backend.save(saved);
    expect(await backend.load()).toEqual(saved);
    const unsubscribe = backend.subscribe(() => {});
    unsubscribe();
  });
});
