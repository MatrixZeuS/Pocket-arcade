const STORAGE_PREFIX = 'pocket_arcade_v1:';

export interface PlatformSettings {
  muted: boolean;
  sensitivity: number;
}

const DEFAULT_SETTINGS: PlatformSettings = {
  muted: false,
  sensitivity: 1.0,
};

function safeGetItem(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(STORAGE_PREFIX + key);
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_PREFIX + key, value);
  } catch {
    // Ignore storage quota or private-browsing errors cleanly
  }
}

export function getHighScore(gameId: string): number {
  const raw = safeGetItem(`score:${gameId}`);
  if (!raw) return 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

export function saveHighScore(gameId: string, score: number): { best: number; isNewBest: boolean } {
  const cleanScore = Number.isFinite(score) && score > 0 ? Math.floor(score) : 0;
  const currentBest = getHighScore(gameId);
  if (cleanScore > currentBest) {
    safeSetItem(`score:${gameId}`, String(cleanScore));
    return { best: cleanScore, isNewBest: true };
  }
  return { best: currentBest, isNewBest: false };
}

export function getSettings(): PlatformSettings {
  const raw = safeGetItem('settings');
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<PlatformSettings>;
    return {
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
      sensitivity:
        typeof parsed.sensitivity === 'number' &&
        Number.isFinite(parsed.sensitivity) &&
        parsed.sensitivity >= 0.4 &&
        parsed.sensitivity <= 2.5
          ? parsed.sensitivity
          : DEFAULT_SETTINGS.sensitivity,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(partial: Partial<PlatformSettings>): PlatformSettings {
  const next = { ...getSettings(), ...partial };
  safeSetItem('settings', JSON.stringify(next));
  return next;
}
