import type { PlayerStats } from "./types";

const KEY = "neon-clash.stats.v1";
const FALLBACK: PlayerStats = { version: 1, wins: 0, losses: 0, bestCombo: 0 };

export function loadStats(): PlayerStats {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...FALLBACK };
    const value = JSON.parse(raw) as Partial<PlayerStats>;
    return {
      version: 1,
      wins: validCount(value.wins),
      losses: validCount(value.losses),
      bestCombo: Math.min(99, validCount(value.bestCombo)),
    };
  } catch {
    return { ...FALLBACK };
  }
}

export function saveStats(stats: PlayerStats): void {
  try { localStorage.setItem(KEY, JSON.stringify(stats)); } catch { /* storage is optional */ }
}

function validCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}
