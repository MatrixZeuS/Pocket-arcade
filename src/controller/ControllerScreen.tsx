import { useEffect, useRef, useState } from 'react';
import { APP_NAME } from '../config';
import { ControllerClient, getScreenAngle, type ControllerConnectionStatus } from '../core/net';
import type { InputProfile } from '../core/protocol';
import {
  PhoneMotionTracker,
  getInitialMotionPermissionState,
  requestMotionPermission,
  triggerVibration,
  type MotionPermissionState,
} from './motion';

interface ControllerScreenProps {
  joinCode: string;
  onExitToLobby: () => void;
}

export function ControllerScreen({ joinCode, onExitToLobby }: ControllerScreenProps) {
  const [status, setStatus] = useState<ControllerConnectionStatus>('connecting');
  const [statusDetail, setStatusDetail] = useState<string | null>(null);
  const [permission, setPermission] = useState<MotionPermissionState>(() =>
    getInitialMotionPermissionState(),
  );
  const [profile, setProfile] = useState<InputProfile>('aim');
  const [gameTitle, setGameTitle] = useState<string | null>(null);
  const [sensitivity, setSensitivity] = useState<number>(1.0);
  const [pausedByHost, setPausedByHost] = useState<boolean>(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [calibrated, setCalibrated] = useState<boolean>(false);
  const [liveAngles, setLiveAngles] = useState({
    roll: 0,
    pitch: 0,
    yawDeg: 0,
    pitchDeg: 0,
    hasSensor: false,
  });

  const primaryHeldRef = useRef(false);
  const secondaryHeldRef = useRef(false);
  const [primaryActive, setPrimaryActive] = useState(false);
  const [secondaryActive, setSecondaryActive] = useState(false);

  const clientRef = useRef<ControllerClient | null>(null);
  const trackerRef = useRef<PhoneMotionTracker | null>(null);
  const sensitivityRef = useRef(sensitivity);
  sensitivityRef.current = sensitivity;

  // Screen Wake Lock management
  useEffect(() => {
    let wakeLock: { release?: () => Promise<void> } | null = null;
    const requestLock = async () => {
      try {
        const nav = navigator as unknown as {
          wakeLock?: { request(type: 'screen'): Promise<{ release?: () => Promise<void> }> };
        };
        if (nav.wakeLock && document.visibilityState === 'visible') {
          wakeLock = await nav.wakeLock.request('screen');
        }
      } catch {
        // Ignore wake lock rejection
      }
    };
    void requestLock();
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void requestLock();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void wakeLock?.release?.().catch(() => {});
    };
  }, []);

  // Prevent double-tap zoom on controller screen
  useEffect(() => {
    let lastTouchEnd = 0;
    const onTouchEnd = (e: TouchEvent) => {
      const now = Date.now();
      if (now - lastTouchEnd <= 300) {
        e.preventDefault();
      }
      lastTouchEnd = now;
    };
    document.addEventListener('touchend', onTouchEnd, { passive: false });
    return () => {
      document.removeEventListener('touchend', onTouchEnd);
    };
  }, []);

  // Connect PeerJS client and stream ~30Hz input
  useEffect(() => {
    document.body.dataset.state = 'controller';

    const tracker = new PhoneMotionTracker();
    trackerRef.current = tracker;
    if (getInitialMotionPermissionState() !== 'prompt') {
      tracker.start();
    }

    const client = new ControllerClient(joinCode, {
      onStatusChange: (nextStatus, detail) => {
        setStatus(nextStatus);
        setStatusDetail(detail ?? null);
      },
      onUiUpdate: (nextProfile, nextGameTitle, nextSensitivity) => {
        setProfile(nextProfile);
        setGameTitle(nextGameTitle);
        setSensitivity(nextSensitivity);
      },
      onPauseUpdate: (paused) => {
        setPausedByHost(paused);
      },
      onHaptic: (pattern) => {
        triggerVibration(pattern);
      },
      onLatency: (ms) => {
        setLatencyMs(ms);
      },
    });
    clientRef.current = client;
    void client.connect();

    let seq = 0;
    let frameCount = 0;
    const intervalId = window.setInterval(() => {
      const current = tracker.getCurrentValues(sensitivityRef.current);
      seq += 1;
      frameCount += 1;

      if (frameCount % 3 === 0) {
        setLiveAngles({
          roll: current.tilt.roll,
          pitch: current.tilt.pitch,
          yawDeg: Math.round(current.deltaYawDeg),
          pitchDeg: Math.round(current.deltaPitchDeg),
          hasSensor: current.hasSensorData,
        });
      }

      client.sendInput({
        seq,
        alpha: current.reading.alpha,
        beta: current.reading.beta,
        gamma: current.reading.gamma,
        roll: current.tilt.roll,
        pitch: current.tilt.pitch,
        primary: primaryHeldRef.current,
        secondary: secondaryHeldRef.current,
        screenAngle: getScreenAngle(),
      });
    }, 33);

    return () => {
      window.clearInterval(intervalId);
      tracker.stop();
      client.destroy();
    };
  }, [joinCode]);

  const handleEnableMotion = async () => {
    const result = await requestMotionPermission();
    setPermission(result);
    if (result === 'granted' || result === 'unknown') {
      trackerRef.current?.start();
      trackerRef.current?.calibrate();
      setCalibrated(true);
      clientRef.current?.sendRecalibrate();
      triggerVibration([15]);
    }
  };

  const handleCalibrate = () => {
    trackerRef.current?.start();
    trackerRef.current?.calibrate();
    setCalibrated(true);
    clientRef.current?.sendRecalibrate();
    triggerVibration([20]);
  };

  const handleDisconnect = () => {
    clientRef.current?.disconnect();
    onExitToLobby();
  };

  const setPrimary = (held: boolean) => {
    primaryHeldRef.current = held;
    setPrimaryActive(held);
    if (held) triggerVibration([10]);
  };

  const setSecondary = (held: boolean) => {
    secondaryHeldRef.current = held;
    setSecondaryActive(held);
    if (held) triggerVibration([10]);
  };

  const statusText =
    status === 'connected'
      ? pausedByHost
        ? 'Connected · Game paused'
        : latencyMs !== null
          ? `Connected · ${latencyMs} ms`
          : 'Connected'
      : status === 'reconnecting'
        ? 'Connection lost. Reconnecting...'
        : status === 'timed-out'
          ? 'Timed out'
          : status === 'unavailable'
            ? 'PeerJS unavailable'
            : status === 'disconnected'
              ? statusDetail ?? 'Disconnected'
              : `Connecting to ${joinCode}...`;

  return (
    <main
      className="min-h-dvh w-full bg-[#0C0D10] text-[#F4F4F5] flex flex-col justify-between p-4 sm:p-6 select-none overscroll-none"
      style={{ touchAction: 'none' }}
    >
      {/* Top Bar: Room & Status */}
      <header className="flex items-start justify-between gap-4 border-b border-white/10 pb-3">
        <div>
          <p className="text-xs font-medium text-[#A1A1AA]">{APP_NAME} Controller</p>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#F4F4F5] mt-0.5">
            {gameTitle ? gameTitle : `Room ${joinCode}`}
          </h1>
          <div className="flex items-center gap-2 mt-1 text-xs text-[#A1A1AA]">
            <span
              className={`inline-block w-2 h-2 rounded-full ${
                status === 'connected'
                  ? 'bg-emerald-400'
                  : status === 'connecting' || status === 'reconnecting'
                    ? 'bg-[#F59E0B]'
                    : 'bg-red-400'
              }`}
              aria-hidden="true"
            />
            <span className="tabular-nums">{statusText}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{profile}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDisconnect}
          className="min-h-[44px] px-3 py-2 text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] border border-white/15 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          Disconnect
        </button>
      </header>

      {/* Connection Timeout / Network Block Fallback */}
      {(status === 'timed-out' || status === 'unavailable') && (
        <section
          role="alert"
          className="my-3 p-4 rounded-xl bg-[#15171C] border border-[#F59E0B]/40 space-y-3"
        >
          <p className="text-sm text-[#F4F4F5] leading-relaxed">
            Couldn&apos;t connect. Some networks block this. Play with mouse and keyboard instead.
          </p>
          <button
            type="button"
            onClick={onExitToLobby}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#F59E0B] text-[#0C0D10] font-semibold text-sm hover:bg-[#FBBF24] transition-colors"
          >
            Play on this device instead
          </button>
        </section>
      )}

      {/* Middle Zone: Motion Enable, Calibration & Live Angle Indicator */}
      <section className="my-auto py-2 space-y-3">
        {permission === 'prompt' && status !== 'timed-out' && status !== 'unavailable' && (
          <div className="p-3.5 rounded-xl bg-[#15171C] border border-[#F59E0B]/50 space-y-2.5">
            <p className="text-xs text-[#A1A1AA]">
              Allow motion access so your phone&apos;s tilt and aim sensors can steer games.
            </p>
            <button
              type="button"
              onClick={handleEnableMotion}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-[#20232B] hover:bg-[#282C36] border border-[#F59E0B]/60 text-[#F59E0B] font-semibold text-sm transition-colors"
            >
              Tap to enable motion
            </button>
          </div>
        )}

        {permission === 'denied' && (
          <div className="p-3 rounded-xl bg-[#15171C] border border-red-400/40 text-xs text-red-300">
            Motion permission was denied. Enable Motion &amp; Orientation access in browser settings and reload.
          </div>
        )}

        {/* Live Angle Indicator + Calibration */}
        <div className="p-4 rounded-xl bg-[#15171C] border border-white/10 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs text-[#A1A1AA] leading-snug">
              {calibrated
                ? 'Aim drifting? Point at the screen center and tap Re-center.'
                : 'Point at the center of the screen, then tap Calibrate.'}
            </p>
            <div className="shrink-0 w-14 h-14 rounded-full border border-white/15 bg-[#0C0D10] relative flex items-center justify-center">
              <div className="w-px h-full bg-white/10 absolute" />
              <div className="h-px w-full bg-white/10 absolute" />
              <div
                className="w-3 h-3 rounded-full bg-[#F59E0B] transition-transform duration-75"
                style={{
                  transform: `translate(${Math.round(liveAngles.roll * 18)}px, ${Math.round(
                    liveAngles.pitch * 18,
                  )}px)`,
                }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#A1A1AA]">
            <span>Yaw {liveAngles.yawDeg}&deg;</span>
            <span>Pitch {liveAngles.pitchDeg}&deg;</span>
            <span>Roll {(liveAngles.roll * 100).toFixed(0)}%</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleCalibrate}
              className="min-h-[48px] px-3 py-2.5 rounded-lg bg-[#20232B] hover:bg-[#282C36] border border-white/15 text-sm font-semibold text-[#F4F4F5] transition-colors"
            >
              Calibrate
            </button>
            <button
              type="button"
              onClick={handleCalibrate}
              className="min-h-[48px] px-3 py-2.5 rounded-lg bg-[#20232B] hover:bg-[#282C36] border border-[#F59E0B]/40 text-sm font-semibold text-[#F59E0B] transition-colors"
            >
              Re-center
            </button>
          </div>
        </div>
      </section>

      {/* Bottom Ergonomic Action Deck */}
      <footer className="space-y-3 pt-2 pb-1">
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            setPrimary(true);
          }}
          onPointerUp={() => setPrimary(false)}
          onPointerCancel={() => setPrimary(false)}
          onPointerLeave={() => setPrimary(false)}
          className={`w-full min-h-[124px] rounded-2xl font-display text-2xl font-bold tracking-tight border transition-transform duration-75 ${
            primaryActive
              ? 'bg-[#FBBF24] text-[#0C0D10] border-[#FDE047] scale-[0.98]'
              : 'bg-[#F59E0B] text-[#0C0D10] border-[#F59E0B]'
          }`}
        >
          Primary Action
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            setSecondary(true);
          }}
          onPointerUp={() => setSecondary(false)}
          onPointerCancel={() => setSecondary(false)}
          onPointerLeave={() => setSecondary(false)}
          className={`w-full min-h-[58px] rounded-xl text-sm font-semibold border transition-transform duration-75 ${
            secondaryActive
              ? 'bg-[#282C36] text-[#F4F4F5] border-white/30 scale-[0.99]'
              : 'bg-[#15171C] text-[#F4F4F5] border-white/15'
          }`}
        >
          Secondary Action
        </button>
      </footer>
    </main>
  );
}
