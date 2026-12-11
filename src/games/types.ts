import type { AudioEngine } from '../core/audio';
import type { FxSystem } from '../core/fx';
import type { InputState } from '../core/input';
import type { CanvasSize } from '../core/loop';
import type { InputProfile } from '../core/protocol';

export interface GameHudMetric {
  label: string;
  value: string;
}

export interface GameHudState {
  score: number;
  metrics: GameHudMetric[];
  hint?: string;
}

export interface GameResult {
  score: number;
  outcome: 'completed' | 'victory' | 'gameover';
  stats: GameHudMetric[];
}

export interface GameStorage {
  getHighScore(): number;
  saveHighScore(score: number): { best: number; isNewBest: boolean };
}

export interface GameDiagnostics {
  sourceLabel: string;
  latencyMs: number | null;
}

export interface GameContext {
  getSize(): CanvasSize;
  audio: AudioEngine;
  fx: FxSystem;
  storage: GameStorage;
  haptic(pattern: number | number[]): void;
  setHud(hud: GameHudState): void;
  end(result: GameResult): void;
  getDiagnostics?: () => GameDiagnostics;
}

export interface GameInstance {
  init(ctx: GameContext): void;
  update(dt: number, input: InputState): void;
  render(ctx2d: CanvasRenderingContext2D, alpha: number): void;
  destroy(): void;
  pause(): void;
  resume(): void;
}

export interface GameDescriptor {
  id: string;
  title: string;
  blurb: string;
  inputProfile: InputProfile;
  devOnly?: boolean;
  load: () => Promise<GameInstance>;
}

export interface ComingSoonDescriptor {
  id: string;
  title: string;
  blurb: string;
  inputProfile: InputProfile;
}
