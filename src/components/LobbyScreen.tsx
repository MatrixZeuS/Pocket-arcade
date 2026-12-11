import { useState } from 'react';
import { Volume2, VolumeX, Smartphone, Copy, Check } from 'lucide-react';
import { APP_NAME } from '../config';
import type { HostNetSnapshot } from '../core/net';
import { getHighScore } from '../core/storage';
import { COMING_SOON_GAMES, GAMES_REGISTRY } from '../games/registry';
import type { GameDescriptor } from '../games/types';
import { QrCodeBox } from './QrCodeBox';

interface LobbyScreenProps {
  net: HostNetSnapshot;
  isDevMode: boolean;
  muted: boolean;
  sensitivity: number;
  onToggleMute: () => void;
  onSensitivityChange: (value: number) => void;
  onDisconnectPhone: () => void;
  onSelectGame: (game: GameDescriptor) => void;
}

function formatProfileLabel(profile: string): string {
  switch (profile) {
    case 'aim':
      return 'Aim';
    case 'tilt':
      return 'Tilt';
    case 'flick':
      return 'Flick';
    case 'twist':
      return 'Twist';
    default:
      return profile;
  }
}

export function LobbyScreen({
  net,
  isDevMode,
  muted,
  sensitivity,
  onToggleMute,
  onSensitivityChange,
  onDisconnectPhone,
  onSelectGame,
}: LobbyScreenProps) {
  const [copied, setCopied] = useState(false);

  const visibleGames = GAMES_REGISTRY.filter((g) => !g.devOnly || isDevMode);

  const joinUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?join=${net.code}`
      : `?join=${net.code}`;

  const showPhonePanel = net.peerAvailable && net.status !== 'unavailable';

  const statusLabel =
    net.status === 'connected'
      ? net.latencyMs !== null
        ? `Phone connected · ${net.latencyMs} ms`
        : 'Phone connected'
      : net.status === 'reconnecting'
        ? 'Phone reconnecting...'
        : net.status === 'waiting'
          ? 'Waiting for phone...'
          : net.status === 'initializing'
            ? 'Starting room...'
            : 'Using mouse and keyboard';

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div className="min-h-dvh bg-[#0C0D10] text-[#F4F4F5] flex flex-col">
      {/* Header */}
      <header className="w-full max-w-6xl mx-auto px-5 sm:px-8 pt-6 pb-4 flex items-center justify-between gap-4 border-b border-white/[0.08]">
        <div className="flex items-center gap-3">
          <svg
            width="32"
            height="32"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect
              x="2"
              y="2"
              width="28"
              height="28"
              rx="7"
              fill="#15171C"
              stroke="rgba(255,255,255,0.14)"
              strokeWidth="1.5"
            />
            <circle cx="16" cy="16" r="6.5" stroke="#F59E0B" strokeWidth="2" />
            <circle cx="16" cy="16" r="2.2" fill="#F4F4F5" />
          </svg>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F4F5] whitespace-nowrap">
            {APP_NAME}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          {!showPhonePanel && (
            <span className="text-xs sm:text-sm text-[#A1A1AA] hidden sm:inline">
              Using mouse and keyboard
            </span>
          )}
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-lg bg-[#15171C] hover:bg-[#1E2128] border border-white/10 text-sm font-medium text-[#F4F4F5] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            {muted ? <VolumeX className="w-4 h-4 text-[#A1A1AA]" /> : <Volume2 className="w-4 h-4 text-[#F59E0B]" />}
            <span>{muted ? 'Muted' : 'Sound on'}</span>
          </button>
        </div>
      </header>

      <main className="w-full max-w-6xl mx-auto px-5 sm:px-8 py-8 flex-1 space-y-10">
        {/* Connect Phone Panel (hidden automatically if PeerJS fails to load) */}
        {showPhonePanel && (
          <section
            aria-labelledby="connect-phone-heading"
            className="rounded-2xl bg-[#15171C] border border-white/10 p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-6"
          >
            <div className="space-y-3 max-w-xl">
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-5 h-5 text-[#F59E0B] shrink-0" aria-hidden="true" />
                <h2
                  id="connect-phone-heading"
                  className="font-display text-xl sm:text-2xl font-bold text-[#F4F4F5]"
                >
                  Connect phone
                </h2>
              </div>

              <p className="text-sm sm:text-base text-[#A1A1AA] leading-relaxed">
                Scan the code with your phone camera to use it as a motion controller, or play right away with mouse, keyboard, or touch.
              </p>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
                <div className="flex items-center gap-2 text-sm text-[#F4F4F5]">
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      net.status === 'connected'
                        ? 'bg-emerald-400'
                        : net.status === 'reconnecting'
                          ? 'bg-[#F59E0B]'
                          : 'bg-[#A1A1AA]'
                    }`}
                    aria-hidden="true"
                  />
                  <span data-testid="connection-status" className="tabular-nums font-medium">
                    {statusLabel}
                  </span>
                </div>

                {net.status === 'connected' && (
                  <button
                    type="button"
                    onClick={onDisconnectPhone}
                    className="min-h-[44px] px-3 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] border border-white/15 rounded-lg transition-colors"
                  >
                    Disconnect phone
                  </button>
                )}
              </div>

              {/* Aim/Tilt sensitivity control */}
              <div className="pt-2 flex flex-wrap items-center gap-4">
                <label
                  htmlFor="sensitivity-slider"
                  className="text-xs font-medium text-[#A1A1AA] whitespace-nowrap"
                >
                  Motion sensitivity
                </label>
                <input
                  id="sensitivity-slider"
                  type="range"
                  min={0.6}
                  max={1.8}
                  step={0.1}
                  value={sensitivity}
                  onChange={(e) => onSensitivityChange(Number(e.target.value))}
                  className="w-36 accent-[#F59E0B] cursor-pointer"
                />
                <span className="text-xs font-mono tabular-nums text-[#F4F4F5]">
                  {sensitivity.toFixed(1)}x
                </span>
              </div>
            </div>

            <div className="flex items-center gap-5 self-start md:self-center">
              <QrCodeBox url={joinUrl} />

              <div className="space-y-2.5">
                <p className="text-xs text-[#A1A1AA]">Join code</p>
                <p
                  data-testid="join-code"
                  className="font-mono text-3xl sm:text-4xl font-bold tracking-[0.2em] text-[#F59E0B] tabular-nums"
                >
                  {net.code}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="min-h-[44px] px-3 py-2 rounded-lg bg-[#20232B] hover:bg-[#2A2E38] border border-white/10 text-xs font-medium text-[#F4F4F5] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-[#A1A1AA]" />}
                    <span>{copied ? 'Copied' : 'Copy link'}</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Playable Games Grid */}
        <section aria-labelledby="games-heading" className="space-y-5">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="games-heading" className="font-display text-xl font-bold text-[#F4F4F5]">
              Games
            </h2>
            <p className="text-xs sm:text-sm text-[#A1A1AA]">
              {net.status === 'connected'
                ? 'Controlled by paired phone'
                : 'Using mouse and keyboard'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {visibleGames.map((game, idx) => {
              const best = getHighScore(game.id);
              return (
                <article
                  key={game.id}
                  className="rounded-2xl bg-[#15171C] border border-white/10 p-6 flex flex-col justify-between gap-6 transition-transform duration-150 hover:-translate-y-0.5 hover:border-white/25"
                >
                  <div className="space-y-2.5">
                    <h3 className="font-display text-xl font-bold text-[#F4F4F5]">
                      {game.title}
                    </h3>
                    <div className="flex items-center gap-2 text-xs text-[#A1A1AA] tabular-nums">
                      <span>{formatProfileLabel(game.inputProfile)}</span>
                      <span aria-hidden="true">·</span>
                      <span>Best {best.toLocaleString()}</span>
                      {game.devOnly && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#F59E0B]">Dev</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-[#A1A1AA] leading-relaxed pt-1">
                      {game.blurb}
                    </p>
                  </div>

                  <button
                    type="button"
                    data-start={idx === 0 ? 'true' : undefined}
                    onClick={() => onSelectGame(game)}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0C0D10] font-semibold text-sm transition-colors whitespace-nowrap"
                  >
                    Play {game.title}
                  </button>
                </article>
              );
            })}

            {/* Disabled Coming Soon Cards */}
            {COMING_SOON_GAMES.map((item) => (
              <article
                key={item.id}
                aria-disabled="true"
                className="rounded-2xl bg-[#111318] border border-white/[0.06] p-6 flex flex-col justify-between gap-6 opacity-65"
              >
                <div className="space-y-2.5">
                  <h3 className="font-display text-xl font-bold text-[#F4F4F5]">
                    {item.title}
                  </h3>
                  <div className="flex items-center gap-2 text-xs text-[#A1A1AA]">
                    <span>{formatProfileLabel(item.inputProfile)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Coming soon</span>
                  </div>
                  <p className="text-sm text-[#A1A1AA] leading-relaxed pt-1">
                    {item.blurb}
                  </p>
                </div>

                <button
                  type="button"
                  disabled
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#1A1D24] text-[#71717A] border border-white/[0.06] font-medium text-sm cursor-not-allowed whitespace-nowrap"
                >
                  Coming soon
                </button>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
