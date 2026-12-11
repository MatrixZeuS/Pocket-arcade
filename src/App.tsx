import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GameScreen } from './components/GameScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { ControllerScreen } from './controller/ControllerScreen';
import { AudioEngine } from './core/audio';
import { HostSession, type HostNetSnapshot } from './core/net';
import { getSettings, saveSettings } from './core/storage';
import { GAMES_REGISTRY } from './games/registry';
import type { GameDescriptor } from './games/types';

function readUrlFlags() {
  if (typeof window === 'undefined') {
    return { joinCode: null, isDev: false, autostartId: null };
  }
  const params = new URLSearchParams(window.location.search);
  const rawJoin = params.get('join')?.trim().toUpperCase();
  const joinCode = rawJoin && /^[A-Z0-9]{4}$/.test(rawJoin) ? rawJoin : null;
  const isDev = params.get('dev') === '1';
  const rawAutostart = params.get('autostart');
  const autostartId =
    rawAutostart === '1'
      ? GAMES_REGISTRY[0]?.id ?? null
      : rawAutostart
        ? rawAutostart
        : null;
  return { joinCode, isDev, autostartId };
}

export default function App() {
  const initialFlags = useMemo(() => readUrlFlags(), []);
  const [joinCode, setJoinCode] = useState<string | null>(initialFlags.joinCode);
  const isDevMode = initialFlags.isDev;

  const [settings, setSettings] = useState(() => getSettings());
  const audioRef = useRef<AudioEngine | null>(null);
  if (!audioRef.current) {
    audioRef.current = new AudioEngine(settings.muted);
  }

  const [activeGame, setActiveGame] = useState<GameDescriptor | null>(() => {
    if (initialFlags.joinCode || !initialFlags.autostartId) return null;
    return GAMES_REGISTRY.find((g) => g.id === initialFlags.autostartId) ?? null;
  });

  // Persistent host PeerJS session across games & lobby returns
  const sessionRef = useRef<HostSession | null>(null);
  if (!joinCode && !sessionRef.current) {
    sessionRef.current = new HostSession();
  }

  const [netSnapshot, setNetSnapshot] = useState<HostNetSnapshot>(() =>
    sessionRef.current
      ? sessionRef.current.getSnapshot()
      : {
          code: '----',
          status: 'initializing',
          latencyMs: null,
          peerAvailable: true,
          lagWarningTriggered: false,
        },
  );

  useEffect(() => {
    if (joinCode) return;
    const session = sessionRef.current ?? new HostSession();
    sessionRef.current = session;
    session.setHandlers({
      onStatusChange: (snap) => {
        setNetSnapshot(snap);
      },
    });
    setNetSnapshot(session.getSnapshot());
    void session.start();

    return () => {
      session.destroy();
      sessionRef.current = null;
    };
  }, [joinCode]);

  // Keep body data-state accurate when in lobby
  useEffect(() => {
    if (!joinCode && !activeGame) {
      document.body.dataset.state = 'title';
    }
  }, [joinCode, activeGame]);

  const handleToggleMute = useCallback(() => {
    setSettings((prev) => {
      const next = saveSettings({ muted: !prev.muted });
      audioRef.current?.setMuted(next.muted);
      return next;
    });
  }, []);

  const handleSensitivityChange = useCallback(
    (value: number) => {
      const next = saveSettings({ sensitivity: value });
      setSettings(next);
      sessionRef.current?.sendUi(
        activeGame?.inputProfile ?? 'aim',
        activeGame?.title ?? null,
        next.sensitivity,
      );
    },
    [activeGame],
  );

  const handleExitController = useCallback(() => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('join');
      window.history.replaceState({}, '', url.toString());
    }
    setJoinCode(null);
  }, []);

  const handleSelectGame = useCallback((game: GameDescriptor) => {
    audioRef.current?.unlock();
    setActiveGame(game);
  }, []);

  const handleBackToLobby = useCallback(() => {
    setActiveGame(null);
    document.body.dataset.state = 'title';
    sessionRef.current?.sendPause(false);
    sessionRef.current?.sendUi('aim', null, settings.sensitivity);
  }, [settings.sensitivity]);

  if (joinCode) {
    return <ControllerScreen joinCode={joinCode} onExitToLobby={handleExitController} />;
  }

  if (activeGame && sessionRef.current) {
    return (
      <GameScreen
        gameDescriptor={activeGame}
        session={sessionRef.current}
        net={netSnapshot}
        audio={audioRef.current}
        muted={settings.muted}
        sensitivity={settings.sensitivity}
        onToggleMute={handleToggleMute}
        onBackToLobby={handleBackToLobby}
      />
    );
  }

  return (
    <LobbyScreen
      net={netSnapshot}
      isDevMode={isDevMode}
      muted={settings.muted}
      sensitivity={settings.sensitivity}
      onToggleMute={handleToggleMute}
      onSensitivityChange={handleSensitivityChange}
      onDisconnectPhone={() => sessionRef.current?.disconnectController()}
      onSelectGame={handleSelectGame}
    />
  );
}
