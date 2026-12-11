import { PEER_ID_PREFIX, PROTOCOL_VERSION } from '../config';
import {
  parseControllerMessage,
  parseHostMessage,
  type ControllerInputMessage,
  type ControllerToHostMessage,
  type HostToControllerMessage,
  type InputProfile,
} from './protocol';

/**
 * HOSTING NOTES (WebRTC & PeerJS):
 * - Pocket Arcade is a pure static site with no backend or gameplay database.
 * - After the initial PeerJS signaling handshake (via public 0.peerjs.com),
 *   all controller inputs and haptics travel peer-to-peer over WebRTC DataChannels.
 * - Some restrictive school or corporate networks block WebRTC UDP/STUN traffic.
 *   When PeerJS fails to load or a connection times out after 10s, the app
 *   automatically falls back to Mouse/Keyboard or Touch controls.
 */

export type HostConnectionStatus =
  | 'initializing'
  | 'waiting'
  | 'connected'
  | 'reconnecting'
  | 'unavailable';

export interface HostNetSnapshot {
  code: string;
  status: HostConnectionStatus;
  latencyMs: number | null;
  peerAvailable: boolean;
  lagWarningTriggered: boolean;
}

interface PeerDataConnectionLike {
  peer: string;
  open: boolean;
  send(data: unknown): void;
  close(): void;
  on(event: string, cb: (...args: unknown[]) => void): void;
}

interface PeerLike {
  id: string;
  open: boolean;
  destroyed: boolean;
  disconnected: boolean;
  connect(id: string, opts?: Record<string, unknown>): PeerDataConnectionLike;
  on(event: string, cb: (...args: unknown[]) => void): void;
  reconnect(): void;
  destroy(): void;
}

type PeerConstructor = new (id?: string, options?: Record<string, unknown>) => PeerLike;

declare global {
  interface Window {
    Peer?: PeerConstructor;
    __peerJsState?: 'loading' | 'ready' | 'error';
  }
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // Omits I & O to avoid visual ambiguity

export function generateSessionCode(): string {
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

export async function waitForPeerConstructor(timeoutMs = 4500): Promise<PeerConstructor | null> {
  if (typeof window === 'undefined') return null;
  if (typeof window.Peer === 'function') return window.Peer;
  if (window.__peerJsState === 'error') return null;

  const start = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      if (typeof window.Peer === 'function') {
        resolve(window.Peer);
        return;
      }
      if (window.__peerJsState === 'error' || Date.now() - start >= timeoutMs) {
        resolve(null);
        return;
      }
      setTimeout(check, 80);
    };
    check();
  });
}

export interface HostSessionHandlers {
  onStatusChange?: (snapshot: HostNetSnapshot) => void;
  onInput?: (msg: ControllerInputMessage) => void;
  onRecalibrate?: () => void;
  onWatchdogPause?: (pausedForReconnect: boolean) => void;
  onLagWarning?: () => void;
}

export class HostSession {
  private code: string;
  private peer: PeerLike | null = null;
  private activeConn: PeerDataConnectionLike | null = null;
  private status: HostConnectionStatus = 'initializing';
  private peerAvailable = true;
  private latencyMs: number | null = null;
  private lagWarningTriggered = false;
  private lastInputReceivedAt = 0;
  private awaitingReconnect = false;
  private watchdogPaused = false;
  private watchdogTimer: number | null = null;
  private handlers: HostSessionHandlers;
  private currentUiState: { profile: InputProfile; gameTitle: string | null; sensitivity: number } = {
    profile: 'aim',
    gameTitle: null,
    sensitivity: 1.0,
  };
  private destroyed = false;

  constructor(handlers: HostSessionHandlers = {}) {
    this.code = generateSessionCode();
    this.handlers = handlers;
  }

  public setHandlers(handlers: HostSessionHandlers): void {
    this.handlers = {
      ...this.handlers,
      ...handlers,
    };
  }

  public clearGameHandlers(): void {
    const { onStatusChange } = this.handlers;
    this.handlers = { onStatusChange };
  }

  public getSnapshot(): HostNetSnapshot {
    return {
      code: this.code,
      status: this.status,
      latencyMs: this.latencyMs,
      peerAvailable: this.peerAvailable,
      lagWarningTriggered: this.lagWarningTriggered,
    };
  }

  public async start(): Promise<void> {
    const PeerCtor = await waitForPeerConstructor();
    if (this.destroyed) return;

    if (!PeerCtor) {
      this.peerAvailable = false;
      this.setStatus('unavailable');
      return;
    }

    try {
      const peerId = `${PEER_ID_PREFIX}${this.code}`;
      this.peer = new PeerCtor(peerId, {
        debug: 0,
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
          ],
        },
      });

      this.peer.on('open', () => {
        if (this.destroyed) return;
        this.peerAvailable = true;
        if (!this.activeConn) {
          this.setStatus('waiting');
        }
      });

      this.peer.on('connection', (rawConn: unknown) => {
        const conn = rawConn as PeerDataConnectionLike;
        this.handleIncomingConnection(conn);
      });

      this.peer.on('error', (err: unknown) => {
        if (this.destroyed) return;
        const type = (err as { type?: string } | null)?.type;
        if (type === 'unavailable-id') {
          // Regenerate code if collision happened on public server
          this.peer?.destroy();
          this.code = generateSessionCode();
          void this.start();
          return;
        }
        if (type === 'network' || type === 'server-error' || type === 'socket-error') {
          if (!this.activeConn) {
            this.peerAvailable = false;
            this.setStatus('unavailable');
          }
        }
      });

      this.peer.on('disconnected', () => {
        if (!this.destroyed && this.peer && !this.peer.destroyed) {
          try {
            this.peer.reconnect();
          } catch {
            // Ignore reconnect errors
          }
        }
      });

      this.startWatchdog();
    } catch {
      this.peerAvailable = false;
      this.setStatus('unavailable');
    }
  }

  private handleIncomingConnection(conn: PeerDataConnectionLike): void {
    // Only allow one controller at a time.
    if (this.activeConn && this.activeConn.open && this.activeConn.peer !== conn.peer) {
      conn.on('open', () => {
        conn.send({
          v: PROTOCOL_VERSION,
          type: 'bye',
          reason: 'Another controller is already connected.',
        } satisfies HostToControllerMessage);
        setTimeout(() => conn.close(), 120);
      });
      return;
    }

    if (this.activeConn && this.activeConn !== conn) {
      try {
        this.activeConn.close();
      } catch {
        // Ignore
      }
    }

    this.activeConn = conn;

    conn.on('open', () => {
      if (this.activeConn !== conn || this.destroyed) return;
      this.lastInputReceivedAt = performance.now();
      this.awaitingReconnect = false;
      const wasWatchdogPaused = this.watchdogPaused;
      this.watchdogPaused = false;
      this.setStatus('connected');
      this.sendUi(
        this.currentUiState.profile,
        this.currentUiState.gameTitle,
        this.currentUiState.sensitivity,
      );
      if (wasWatchdogPaused) {
        this.handlers.onWatchdogPause?.(false);
      }
    });

    conn.on('data', (raw: unknown) => {
      if (this.activeConn !== conn || this.destroyed) return;
      const msg = parseControllerMessage(raw);
      if (!msg) return;
      this.handleControllerMessage(conn, msg);
    });

    conn.on('close', () => {
      if (this.activeConn !== conn) return;
      this.activeConn = null;
      this.latencyMs = null;
      if (this.currentUiState.gameTitle) {
        this.awaitingReconnect = true;
        this.setStatus('reconnecting');
      } else {
        this.setStatus('waiting');
      }
    });

    conn.on('error', () => {
      if (this.activeConn !== conn) return;
      this.activeConn = null;
      this.latencyMs = null;
      if (this.currentUiState.gameTitle) {
        this.awaitingReconnect = true;
        this.setStatus('reconnecting');
      } else {
        this.setStatus('waiting');
      }
    });
  }

  private handleControllerMessage(conn: PeerDataConnectionLike, msg: ControllerToHostMessage): void {
    switch (msg.type) {
      case 'hello': {
        this.lastInputReceivedAt = performance.now();
        this.sendUi(
          this.currentUiState.profile,
          this.currentUiState.gameTitle,
          this.currentUiState.sensitivity,
        );
        break;
      }
      case 'input': {
        this.lastInputReceivedAt = performance.now();
        if (this.watchdogPaused) {
          this.watchdogPaused = false;
          this.awaitingReconnect = false;
          this.setStatus('connected');
          this.handlers.onWatchdogPause?.(false);
        }
        this.handlers.onInput?.(msg);
        break;
      }
      case 'ping': {
        if (msg.latencyMs !== undefined) {
          this.recordMeasuredLatency(msg.latencyMs);
        }
        this.sendTo(conn, {
          v: PROTOCOL_VERSION,
          type: 'pong',
          t: msg.t,
        });
        break;
      }
      case 'recalibrate': {
        this.handlers.onRecalibrate?.();
        break;
      }
    }
  }

  public recordMeasuredLatency(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0 || ms > 10000) return;
    this.latencyMs = Math.round(ms);
    if (this.latencyMs > 150 && !this.lagWarningTriggered) {
      this.lagWarningTriggered = true;
      this.handlers.onLagWarning?.();
    }
    this.emitSnapshot();
  }

  private startWatchdog(): void {
    if (this.watchdogTimer !== null) {
      window.clearInterval(this.watchdogTimer);
    }
    this.watchdogTimer = window.setInterval(() => {
      if (this.destroyed) return;
      // Only enforce the 2s disconnect pause when actively playing a game with a phone paired
      if (!this.currentUiState.gameTitle) return;
      if (this.status !== 'connected' && this.status !== 'reconnecting') return;

      const elapsed = performance.now() - this.lastInputReceivedAt;
      if (elapsed > 2000 && !this.watchdogPaused) {
        this.watchdogPaused = true;
        this.awaitingReconnect = true;
        this.setStatus('reconnecting');
        this.handlers.onWatchdogPause?.(true);
      }
    }, 250);
  }

  public clearReconnectState(): void {
    this.awaitingReconnect = false;
    this.watchdogPaused = false;
    if (!this.activeConn && this.peerAvailable) {
      this.setStatus('waiting');
    }
  }

  public sendUi(profile: InputProfile, gameTitle: string | null, sensitivity: number): void {
    this.currentUiState = { profile, gameTitle, sensitivity };
    if (!this.activeConn || !this.activeConn.open) return;
    this.sendTo(this.activeConn, {
      v: PROTOCOL_VERSION,
      type: 'ui',
      profile,
      gameTitle,
      sensitivity,
    });
  }

  public sendPause(paused: boolean, reason?: string): void {
    if (!this.activeConn || !this.activeConn.open) return;
    this.sendTo(this.activeConn, {
      v: PROTOCOL_VERSION,
      type: 'pause',
      paused,
      reason,
    });
  }

  public sendHaptic(pattern: number[]): void {
    if (!this.activeConn || !this.activeConn.open || pattern.length === 0) return;
    this.sendTo(this.activeConn, {
      v: PROTOCOL_VERSION,
      type: 'haptic',
      pattern: pattern.slice(0, 12).map((n) => Math.max(0, Math.min(5000, Math.round(n)))),
    });
  }

  public disconnectController(): void {
    if (this.activeConn) {
      try {
        this.sendTo(this.activeConn, {
          v: PROTOCOL_VERSION,
          type: 'bye',
          reason: 'Disconnected by host.',
        });
        this.activeConn.close();
      } catch {
        // Ignore
      }
      this.activeConn = null;
    }
    this.latencyMs = null;
    this.watchdogPaused = false;
    this.awaitingReconnect = false;
    if (this.peerAvailable) {
      this.setStatus('waiting');
    }
  }

  private sendTo(conn: PeerDataConnectionLike, msg: HostToControllerMessage): void {
    try {
      if (conn.open) {
        conn.send(msg);
      }
    } catch {
      // Ignore transient send errors
    }
  }

  private setStatus(next: HostConnectionStatus): void {
    this.status = next;
    this.emitSnapshot();
  }

  private emitSnapshot(): void {
    this.handlers.onStatusChange?.(this.getSnapshot());
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.watchdogTimer !== null) {
      window.clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    this.disconnectController();
    try {
      this.peer?.destroy();
    } catch {
      // Ignore
    }
    this.peer = null;
  }
}

export type ControllerConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'timed-out'
  | 'disconnected'
  | 'unavailable';

export interface ControllerClientHandlers {
  onStatusChange?: (status: ControllerConnectionStatus, detail?: string) => void;
  onUiUpdate?: (profile: InputProfile, gameTitle: string | null, sensitivity: number) => void;
  onPauseUpdate?: (paused: boolean, reason?: string) => void;
  onHaptic?: (pattern: number[]) => void;
  onLatency?: (latencyMs: number) => void;
}

export class ControllerClient {
  private readonly code: string;
  private peer: PeerLike | null = null;
  private conn: PeerDataConnectionLike | null = null;
  private handlers: ControllerClientHandlers;
  private connectTimeoutId: number | null = null;
  private pingTimerId: number | null = null;
  private reconnectTimerId: number | null = null;
  private lastLatencyMs: number | undefined = undefined;
  private destroyed = false;
  private manuallyDisconnected = false;

  constructor(code: string, handlers: ControllerClientHandlers = {}) {
    this.code = code.toUpperCase().trim();
    this.handlers = handlers;
  }

  public async connect(): Promise<void> {
    this.manuallyDisconnected = false;
    this.handlers.onStatusChange?.('connecting');

    const PeerCtor = await waitForPeerConstructor();
    if (this.destroyed) return;

    if (!PeerCtor) {
      this.handlers.onStatusChange?.('unavailable', 'Could not load PeerJS signaling library.');
      return;
    }

    try {
      this.peer = new PeerCtor(undefined, {
        debug: 0,
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
          ],
        },
      });

      this.startTimeoutTimer();

      this.peer.on('open', () => {
        if (this.destroyed || this.manuallyDisconnected) return;
        this.openDataChannel();
      });

      this.peer.on('error', (err: unknown) => {
        if (this.destroyed || this.manuallyDisconnected) return;
        const type = (err as { type?: string } | null)?.type;
        if (type === 'peer-unavailable') {
          this.scheduleReconnect();
        }
      });
    } catch {
      this.handlers.onStatusChange?.('timed-out');
    }
  }

  private startTimeoutTimer(): void {
    this.clearTimeoutTimer();
    this.connectTimeoutId = window.setTimeout(() => {
      if (!this.conn || !this.conn.open) {
        this.handlers.onStatusChange?.('timed-out');
      }
    }, 10000);
  }

  private clearTimeoutTimer(): void {
    if (this.connectTimeoutId !== null) {
      window.clearTimeout(this.connectTimeoutId);
      this.connectTimeoutId = null;
    }
  }

  private openDataChannel(): void {
    if (!this.peer || this.destroyed || this.manuallyDisconnected) return;
    const targetId = `${PEER_ID_PREFIX}${this.code}`;
    const conn = this.peer.connect(targetId, { reliable: false });
    this.conn = conn;

    conn.on('open', () => {
      if (this.conn !== conn || this.destroyed) return;
      this.clearTimeoutTimer();
      this.handlers.onStatusChange?.('connected');
      this.sendMessage({
        v: PROTOCOL_VERSION,
        type: 'hello',
        screenAngle: getScreenAngle(),
      });
      this.startPingLoop();
    });

    conn.on('data', (raw: unknown) => {
      const msg = parseHostMessage(raw);
      if (!msg) return;
      this.handleHostMessage(msg);
    });

    conn.on('close', () => {
      if (this.conn !== conn || this.destroyed) return;
      this.stopPingLoop();
      if (!this.manuallyDisconnected) {
        this.handlers.onStatusChange?.('reconnecting');
        this.scheduleReconnect();
      }
    });

    conn.on('error', () => {
      if (this.conn !== conn || this.destroyed) return;
      this.stopPingLoop();
      if (!this.manuallyDisconnected) {
        this.handlers.onStatusChange?.('reconnecting');
        this.scheduleReconnect();
      }
    });
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.manuallyDisconnected || this.reconnectTimerId !== null) return;
    this.reconnectTimerId = window.setTimeout(() => {
      this.reconnectTimerId = null;
      if (this.destroyed || this.manuallyDisconnected) return;
      if (this.peer && !this.peer.destroyed && this.peer.open) {
        this.openDataChannel();
      }
    }, 1400);
  }

  private handleHostMessage(msg: HostToControllerMessage): void {
    switch (msg.type) {
      case 'pong': {
        const rtt = Math.max(0, performance.now() - msg.t);
        const oneWay = Math.round(rtt / 2);
        this.lastLatencyMs = oneWay;
        this.handlers.onLatency?.(oneWay);
        break;
      }
      case 'haptic': {
        this.handlers.onHaptic?.(msg.pattern);
        break;
      }
      case 'ui': {
        this.handlers.onUiUpdate?.(msg.profile, msg.gameTitle, msg.sensitivity);
        break;
      }
      case 'pause': {
        this.handlers.onPauseUpdate?.(msg.paused, msg.reason);
        break;
      }
      case 'bye': {
        this.manuallyDisconnected = true;
        this.handlers.onStatusChange?.('disconnected', msg.reason);
        this.cleanupConnection();
        break;
      }
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimerId = window.setInterval(() => {
      this.sendMessage({
        v: PROTOCOL_VERSION,
        type: 'ping',
        t: performance.now(),
        latencyMs: this.lastLatencyMs,
      });
    }, 1500);
  }

  private stopPingLoop(): void {
    if (this.pingTimerId !== null) {
      window.clearInterval(this.pingTimerId);
      this.pingTimerId = null;
    }
  }

  public sendInput(payload: Omit<ControllerInputMessage, 'v' | 'type'>): void {
    this.sendMessage({
      v: PROTOCOL_VERSION,
      type: 'input',
      ...payload,
    });
  }

  public sendRecalibrate(): void {
    this.sendMessage({
      v: PROTOCOL_VERSION,
      type: 'recalibrate',
    });
  }

  private sendMessage(msg: ControllerToHostMessage): void {
    try {
      if (this.conn && this.conn.open) {
        this.conn.send(msg);
      }
    } catch {
      // Ignore send errors on closing channel
    }
  }

  private cleanupConnection(): void {
    this.clearTimeoutTimer();
    this.stopPingLoop();
    if (this.reconnectTimerId !== null) {
      window.clearTimeout(this.reconnectTimerId);
      this.reconnectTimerId = null;
    }
    try {
      this.conn?.close();
    } catch {
      // Ignore
    }
    this.conn = null;
  }

  public disconnect(): void {
    this.manuallyDisconnected = true;
    this.cleanupConnection();
    try {
      this.peer?.destroy();
    } catch {
      // Ignore
    }
    this.peer = null;
    this.handlers.onStatusChange?.('disconnected');
  }

  public destroy(): void {
    this.destroyed = true;
    this.disconnect();
  }
}

export function getScreenAngle(): number {
  if (typeof window === 'undefined') return 0;
  const angle = window.screen?.orientation?.angle;
  if (typeof angle === 'number' && Number.isFinite(angle)) return angle;
  const legacy = (window as unknown as { orientation?: number }).orientation;
  return typeof legacy === 'number' && Number.isFinite(legacy) ? legacy : 0;
}
