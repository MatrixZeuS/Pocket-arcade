import { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Volume2, VolumeX, RotateCcw } from 'lucide-react';
import { AudioEngine } from '../core/audio';
import { FxSystem } from '../core/fx';
import { InputHub, type InputSourceKind } from '../core/input';
import { GameLoop } from '../core/loop';
import type { HostNetSnapshot, HostSession } from '../core/net';
import { getHighScore, saveHighScore } from '../core/storage';
import type { ControllerInputMessage } from '../core/protocol';
import type { GameDescriptor, GameHudState, GameInstance, GameResult } from '../games/types';

interface GameScreenProps {
  gameDescriptor: GameDescriptor;
  session: HostSession;
  net: HostNetSnapshot;
  audio: AudioEngine;
  muted: boolean;
  sensitivity: number;
  onToggleMute: () => void;
  onBackToLobby: () => void;
}

export function GameScreen({
  gameDescriptor,
  session,
  net,
  audio,
  muted,
  sensitivity,
  onToggleMute,
  onBackToLobby,
}: GameScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputHubRef = useRef<InputHub | null>(null);
  const loopRef = useRef<GameLoop | null>(null);
  const gameRef = useRef<GameInstance | null>(null);
  const sensitivityRef = useRef(sensitivity);
  sensitivityRef.current = sensitivity;
  const netRef = useRef(net);
  netRef.current = net;

  const [hud, setHud] = useState<GameHudState>({ score: 0, metrics: [] });
  const [paused, setPaused] = useState(false);
  const [watchdogPaused, setWatchdogPaused] = useState(false);
  const [result, setResult] = useState<{
    data: GameResult;
    best: number;
    isNewBest: boolean;
  } | null>(null);
  const [sourceKind, setSourceKind] = useState<InputSourceKind>(() =>
    net.status === 'connected' ? 'phone' : 'mouse-keyboard',
  );
  const [lagBannerVisible, setLagBannerVisible] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [runKey, setRunKey] = useState(0);

  const pausedRef = useRef(false);
  pausedRef.current = paused || watchdogPaused || result !== null;

  // Sync phone connection status into InputHub & source label
  useEffect(() => {
    const hub = inputHubRef.current;
    if (!hub) return;
    if (net.status === 'connected') {
      hub.setPhoneConnected(true);
      setSourceKind('phone');
    } else if (net.status === 'waiting' || net.status === 'unavailable') {
      hub.setPhoneConnected(false);
      setSourceKind(hub.getActiveSourceKind());
    }
  }, [net.status]);

  // Show one-time lag banner if latency > 150ms
  useEffect(() => {
    if (net.lagWarningTriggered && net.latencyMs !== null && net.latencyMs > 150) {
      setLagBannerVisible(true);
    }
  }, [net.lagWarningTriggered, net.latencyMs]);

  const applyPause = useCallback(
    (nextPaused: boolean) => {
      setPaused(nextPaused);
      loopRef.current?.setPaused(nextPaused);
      if (nextPaused) {
        gameRef.current?.pause();
        inputHubRef.current?.clearHeld();
        document.body.dataset.state = 'paused';
      } else {
        gameRef.current?.resume();
        document.body.dataset.state = 'playing';
      }
      session.sendPause(nextPaused);
    },
    [session],
  );

  const handleRecenter = useCallback(() => {
    inputHubRef.current?.recenter();
  }, []);

  // Main isolated game lifecycle
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    document.body.dataset.state = 'playing';
    setResult(null);
    setPaused(false);
    setWatchdogPaused(false);
    setLoadError(null);

    const fx = new FxSystem((pattern) => {
      session.sendHaptic(pattern);
    });

    const inputHub = new InputHub(canvas, {
      onRecenter: () => {
        // Triggered on R key
      },
      onSourceChange: (kind) => {
        setSourceKind(kind);
      },
    });
    inputHubRef.current = inputHub;
    if (netRef.current.status === 'connected') {
      inputHub.setPhoneConnected(true);
      setSourceKind('phone');
    } else {
      setSourceKind(inputHub.getActiveSourceKind());
    }

    session.sendUi(gameDescriptor.inputProfile, gameDescriptor.title, sensitivityRef.current);

    session.setHandlers({
      onInput: (msg: ControllerInputMessage) => {
        inputHub.phoneSource.pushInput(msg, sensitivityRef.current);
      },
      onRecalibrate: () => {
        inputHub.phoneSource.recenter();
      },
      onWatchdogPause: (isPausedForReconnect: boolean) => {
        if (disposed) return;
        setWatchdogPaused(isPausedForReconnect);
        loopRef.current?.setPaused(isPausedForReconnect);
        if (isPausedForReconnect) {
          gameRef.current?.pause();
          document.body.dataset.state = 'paused';
        } else {
          gameRef.current?.resume();
          document.body.dataset.state = 'playing';
        }
      },
      onLagWarning: () => {
        setLagBannerVisible(true);
      },
    });

    const loop = new GameLoop(canvas, {
      onUpdate: (dt) => {
        const game = gameRef.current;
        if (!game) return;
        const input = inputHub.read(sensitivityRef.current);
        game.update(dt, input);
      },
      onRender: (ctx2d, alpha) => {
        const game = gameRef.current;
        if (!game) return;
        game.render(ctx2d, alpha);
      },
      onVisibilityPause: (hidden) => {
        if (hidden && !disposed && document.body.dataset.state === 'playing') {
          setPaused(true);
          gameRef.current?.pause();
          document.body.dataset.state = 'paused';
        }
      },
    });
    loopRef.current = loop;

    gameDescriptor
      .load()
      .then((instance) => {
        if (disposed) {
          instance.destroy();
          return;
        }
        gameRef.current = instance;
        instance.init({
          getSize: () => loop.getSize(),
          audio,
          fx,
          storage: {
            getHighScore: () => getHighScore(gameDescriptor.id),
            saveHighScore: (s: number) => saveHighScore(gameDescriptor.id, s),
          },
          haptic: (pattern) => fx.haptic(pattern),
          setHud: (nextHud) => {
            if (!disposed) setHud(nextHud);
          },
          end: (gameResult) => {
            if (disposed) return;
            const saved = saveHighScore(gameDescriptor.id, gameResult.score);
            loop.setPaused(true);
            document.body.dataset.state = 'gameover';
            setResult({
              data: gameResult,
              best: saved.best,
              isNewBest: saved.isNewBest,
            });
          },
          getDiagnostics: () => ({
            sourceLabel: inputHub.getActiveSourceLabel(),
            latencyMs: netRef.current.status === 'connected' ? netRef.current.latencyMs : null,
          }),
        });
        loop.start();
      })
      .catch(() => {
        if (!disposed) {
          setLoadError('Could not load game module.');
        }
      });

    return () => {
      disposed = true;
      loop.destroy();
      loopRef.current = null;
      gameRef.current?.destroy();
      gameRef.current = null;
      inputHub.destroy();
      inputHubRef.current = null;
      fx.destroy();
      session.clearReconnectState();
      session.sendUi('aim', null, sensitivityRef.current);
      session.clearGameHandlers();
    };
  }, [gameDescriptor, session, audio, runKey]);

  // Keyboard shortcuts: Escape / P to pause, M to mute
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (result || watchdogPaused) return;
        e.preventDefault();
        applyPause(!pausedRef.current);
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        onToggleMute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applyPause, onToggleMute, result, watchdogPaused]);

  const handleSwitchToLocal = () => {
    session.disconnectController();
    setWatchdogPaused(false);
    loopRef.current?.setPaused(false);
    gameRef.current?.resume();
    document.body.dataset.state = 'playing';
  };

  const handlePlayAgain = () => {
    setRunKey((k) => k + 1);
  };

  const connectionBadgeText =
    net.status === 'connected'
      ? net.latencyMs !== null
        ? `Phone · ${net.latencyMs} ms`
        : 'Phone connected'
      : sourceKind === 'touch'
        ? 'Touch'
        : 'Mouse & Keyboard';

  return (
    <div
      className="fixed inset-0 w-screen h-dvh bg-[#0C0D10] overflow-hidden select-none"
      onPointerDown={() => audio.unlock()}
    >
      {/* Isolated Full-Viewport Canvas */}
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        className="block w-full h-full cursor-crosshair"
        style={{ touchAction: 'none' }}
      />

      {/* Pointer-transparent HUD Overlay */}
      <div className="fixed inset-0 pointer-events-none flex flex-col justify-between p-4 sm:p-6">
        {/* Top Row: Game HUD + Utility Controls */}
        <div className="flex items-start justify-between gap-4">
          <div className="bg-[#0C0D10]/85 border border-white/10 rounded-xl px-4 py-2.5 flex items-center gap-5 sm:gap-7">
            <div>
              <p className="text-[11px] font-medium text-[#A1A1AA] uppercase tracking-wider">
                {gameDescriptor.title}
              </p>
              <p
                data-testid="hud-score"
                className="font-mono text-2xl sm:text-3xl font-bold text-[#F4F4F5] tabular-nums leading-tight"
              >
                {hud.score.toLocaleString()}
              </p>
            </div>

            {hud.metrics.map((m) => (
              <div key={m.label} className="border-l border-white/10 pl-4">
                <p className="text-[11px] font-medium text-[#A1A1AA] uppercase tracking-wider">
                  {m.label}
                </p>
                <p className="font-mono text-base sm:text-lg font-semibold text-[#F4F4F5] tabular-nums">
                  {m.value}
                </p>
              </div>
            ))}
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <div
              data-testid="hud-connection"
              className="hidden sm:flex items-center gap-2 px-3 min-h-[44px] rounded-xl bg-[#0C0D10]/85 border border-white/10 text-xs font-medium text-[#A1A1AA] tabular-nums"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  net.status === 'connected' ? 'bg-emerald-400' : 'bg-[#A1A1AA]'
                }`}
                aria-hidden="true"
              />
              <span>{connectionBadgeText}</span>
            </div>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#0C0D10]/85 hover:bg-[#1A1D24] border border-white/10 text-[#F4F4F5] inline-flex items-center justify-center transition-colors"
            >
              {muted ? <VolumeX className="w-4 h-4 text-[#A1A1AA]" /> : <Volume2 className="w-4 h-4 text-[#F59E0B]" />}
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                applyPause(!paused);
              }}
              aria-label="Pause game"
              className="min-h-[44px] px-3.5 rounded-xl bg-[#0C0D10]/85 hover:bg-[#1A1D24] border border-white/10 text-xs font-semibold text-[#F4F4F5] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Pause className="w-4 h-4 text-[#F59E0B]" />
              <span>Pause</span>
            </button>
          </div>
        </div>

        {/* One-time High Latency Banner */}
        {lagBannerVisible && (
          <div className="pointer-events-auto self-center bg-[#15171C] border border-[#F59E0B]/50 rounded-xl px-4 py-2.5 flex items-center gap-3 shadow-lg">
            <p className="text-xs sm:text-sm text-[#F4F4F5]">
              Laggy connection. Try both devices on the same Wi-Fi.
            </p>
            <button
              type="button"
              onClick={() => setLagBannerVisible(false)}
              className="min-h-[36px] px-2.5 text-xs font-medium text-[#F59E0B] hover:text-[#FBBF24]"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Bottom Hint + Single-Device Touch Controls */}
        <div className="flex items-end justify-between gap-4">
          <p className="text-xs text-[#A1A1AA] bg-[#0C0D10]/80 px-3 py-1.5 rounded-lg border border-white/[0.06]">
            {hud.hint ?? 'R Re-center · P Pause · M Mute'}
          </p>

          {sourceKind === 'touch' && !paused && !result && (
            <div className="pointer-events-auto flex items-center gap-3">
              <button
                type="button"
                onTouchStart={(e) => {
                  e.preventDefault();
                  inputHubRef.current?.touchSource.setSecondaryHeld(true);
                }}
                onTouchEnd={(e) => {
                  e.preventDefault();
                  inputHubRef.current?.touchSource.setSecondaryHeld(false);
                }}
                onTouchCancel={() => inputHubRef.current?.touchSource.setSecondaryHeld(false)}
                className="min-h-[56px] min-w-[76px] px-4 rounded-2xl bg-[#15171C]/90 border border-white/20 text-xs font-semibold text-[#F4F4F5]"
              >
                Alt
              </button>
              <button
                type="button"
                onTouchStart={(e) => {
                  e.preventDefault();
                  inputHubRef.current?.touchSource.setPrimaryHeld(true);
                }}
                onTouchEnd={(e) => {
                  e.preventDefault();
                  inputHubRef.current?.touchSource.setPrimaryHeld(false);
                }}
                onTouchCancel={() => inputHubRef.current?.touchSource.setPrimaryHeld(false)}
                className="min-h-[72px] min-w-[96px] px-5 rounded-2xl bg-[#F59E0B] text-[#0C0D10] font-bold text-sm"
              >
                Action
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Load Error Modal */}
      {loadError && (
        <div className="fixed inset-0 bg-[#0C0D10]/90 flex items-center justify-center p-6">
          <div className="w-full max-w-sm rounded-2xl bg-[#15171C] border border-white/10 p-6 space-y-4">
            <h2 className="font-display text-xl font-bold text-[#F4F4F5]">Unable to start game</h2>
            <p className="text-sm text-[#A1A1AA]">{loadError}</p>
            <button
              type="button"
              onClick={onBackToLobby}
              className="w-full min-h-[44px] rounded-lg bg-[#F59E0B] text-[#0C0D10] font-semibold text-sm"
            >
              Back to lobby
            </button>
          </div>
        </div>
      )}

      {/* Watchdog Disconnect Overlay */}
      {watchdogPaused && !result && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="watchdog-title"
          className="fixed inset-0 bg-[#0C0D10]/85 flex items-center justify-center p-6"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#15171C] border border-white/15 p-6 space-y-5">
            <div className="space-y-2">
              <h2 id="watchdog-title" className="font-display text-xl font-bold text-[#F4F4F5]">
                Phone disconnected. Reconnecting...
              </h2>
              <p className="text-sm text-[#A1A1AA]">
                Keep the controller page open on your phone. The game will resume automatically once it reconnects.
              </p>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleSwitchToLocal}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0C0D10] font-semibold text-sm transition-colors"
              >
                Continue with mouse and keyboard
              </button>
              <button
                type="button"
                onClick={onBackToLobby}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#20232B] hover:bg-[#2A2E38] border border-white/10 text-sm font-medium text-[#F4F4F5] transition-colors"
              >
                Back to lobby
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pause Overlay */}
      {paused && !watchdogPaused && !result && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-title"
          className="fixed inset-0 bg-[#0C0D10]/80 flex items-center justify-center p-6"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#15171C] border border-white/15 p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 id="pause-title" className="font-display text-2xl font-bold text-[#F4F4F5]">
                Paused
              </h2>
              <span className="text-xs text-[#A1A1AA]">{gameDescriptor.title}</span>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => applyPause(false)}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0C0D10] font-semibold text-sm transition-colors"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={() => {
                  handleRecenter();
                  applyPause(false);
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#20232B] hover:bg-[#2A2E38] border border-white/10 text-sm font-medium text-[#F4F4F5] inline-flex items-center justify-center gap-2 transition-colors"
              >
                <RotateCcw className="w-4 h-4 text-[#F59E0B]" />
                <span>Re-center</span>
              </button>
              <button
                type="button"
                onClick={onToggleMute}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#20232B] hover:bg-[#2A2E38] border border-white/10 text-sm font-medium text-[#F4F4F5] transition-colors"
              >
                {muted ? 'Unmute' : 'Mute'}
              </button>
              <button
                type="button"
                onClick={onBackToLobby}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-transparent hover:bg-white/5 border border-white/10 text-sm font-medium text-[#A1A1AA] hover:text-[#F4F4F5] transition-colors"
              >
                Back to lobby
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Game Over / Round Summary Modal */}
      {result && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="result-title"
          className="fixed inset-0 bg-[#0C0D10]/85 flex items-center justify-center p-6"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#15171C] border border-white/15 p-6 space-y-5">
            <div>
              <p className="text-xs text-[#A1A1AA]">{gameDescriptor.title}</p>
              <h2 id="result-title" className="font-display text-2xl font-bold text-[#F4F4F5] mt-0.5">
                {result.data.outcome === 'victory'
                  ? 'Course complete'
                  : result.data.outcome === 'completed'
                    ? 'Round complete'
                    : 'Game over'}
              </h2>
              {result.isNewBest && (
                <p className="text-xs font-semibold text-[#F59E0B] mt-1">New personal best</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              {result.data.stats.map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl bg-[#0C0D10] border border-white/[0.08] p-3"
                >
                  <p className="text-xs text-[#A1A1AA]">{stat.label}</p>
                  <p className="font-mono text-lg font-bold text-[#F4F4F5] tabular-nums mt-0.5">
                    {stat.value}
                  </p>
                </div>
              ))}
              <div className="rounded-xl bg-[#0C0D10] border border-white/[0.08] p-3">
                <p className="text-xs text-[#A1A1AA]">Best</p>
                <p className="font-mono text-lg font-bold text-[#F59E0B] tabular-nums mt-0.5">
                  {result.best.toLocaleString()}
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                data-start="true"
                onClick={handlePlayAgain}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0C0D10] font-semibold text-sm transition-colors"
              >
                Play again
              </button>
              <button
                type="button"
                onClick={onBackToLobby}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#20232B] hover:bg-[#2A2E38] border border-white/10 text-sm font-medium text-[#F4F4F5] transition-colors"
              >
                Back to lobby
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
