import { PROTOCOL_VERSION } from '../config';

export type InputProfile = 'aim' | 'tilt' | 'flick' | 'twist';

export interface ControllerHelloMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'hello';
  screenAngle: number;
}

export interface ControllerInputMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'input';
  seq: number;
  alpha: number;
  beta: number;
  gamma: number;
  roll: number;
  pitch: number;
  primary: boolean;
  secondary: boolean;
  screenAngle: number;
}

export interface ControllerPingMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'ping';
  t: number;
  latencyMs?: number;
}

export interface ControllerRecalibrateMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'recalibrate';
}

export type ControllerToHostMessage =
  | ControllerHelloMessage
  | ControllerInputMessage
  | ControllerPingMessage
  | ControllerRecalibrateMessage;

export interface HostPongMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'pong';
  t: number;
}

export interface HostHapticMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'haptic';
  pattern: number[];
}

export interface HostUiMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'ui';
  profile: InputProfile;
  gameTitle: string | null;
  sensitivity: number;
}

export interface HostPauseMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'pause';
  paused: boolean;
  reason?: string;
}

export interface HostByeMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'bye';
  reason?: string;
}

export type HostToControllerMessage =
  | HostPongMessage
  | HostHapticMessage
  | HostUiMessage
  | HostPauseMessage
  | HostByeMessage;

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isFiniteInRange(val: unknown, min: number, max: number): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max;
}

function isValidProfile(val: unknown): val is InputProfile {
  return val === 'aim' || val === 'tilt' || val === 'flick' || val === 'twist';
}

function isValidScreenAngle(val: unknown): val is number {
  return isFiniteInRange(val, -360, 360);
}

export function parseControllerMessage(raw: unknown): ControllerToHostMessage | null {
  if (!isRecord(raw) || raw.v !== PROTOCOL_VERSION || typeof raw.type !== 'string') {
    return null;
  }

  switch (raw.type) {
    case 'hello': {
      const screenAngle = raw.screenAngle === undefined ? 0 : raw.screenAngle;
      if (!isValidScreenAngle(screenAngle)) return null;
      return {
        v: PROTOCOL_VERSION,
        type: 'hello',
        screenAngle,
      };
    }

    case 'input': {
      if (
        !isFiniteInRange(raw.seq, 0, Number.MAX_SAFE_INTEGER) ||
        !isFiniteInRange(raw.alpha, -360, 360) ||
        !isFiniteInRange(raw.beta, -180, 180) ||
        !isFiniteInRange(raw.gamma, -180, 180) ||
        !isFiniteInRange(raw.roll, -1, 1) ||
        !isFiniteInRange(raw.pitch, -1, 1) ||
        typeof raw.primary !== 'boolean' ||
        typeof raw.secondary !== 'boolean' ||
        !isValidScreenAngle(raw.screenAngle)
      ) {
        return null;
      }
      return {
        v: PROTOCOL_VERSION,
        type: 'input',
        seq: Math.floor(raw.seq),
        alpha: raw.alpha,
        beta: raw.beta,
        gamma: raw.gamma,
        roll: raw.roll,
        pitch: raw.pitch,
        primary: raw.primary,
        secondary: raw.secondary,
        screenAngle: raw.screenAngle,
      };
    }

    case 'ping': {
      if (!isFiniteInRange(raw.t, 0, Number.MAX_SAFE_INTEGER)) return null;
      if (raw.latencyMs !== undefined && !isFiniteInRange(raw.latencyMs, 0, 10000)) {
        return null;
      }
      return {
        v: PROTOCOL_VERSION,
        type: 'ping',
        t: raw.t,
        latencyMs: raw.latencyMs,
      };
    }

    case 'recalibrate': {
      return {
        v: PROTOCOL_VERSION,
        type: 'recalibrate',
      };
    }

    default:
      return null;
  }
}

export function parseHostMessage(raw: unknown): HostToControllerMessage | null {
  if (!isRecord(raw) || raw.v !== PROTOCOL_VERSION || typeof raw.type !== 'string') {
    return null;
  }

  switch (raw.type) {
    case 'pong': {
      if (!isFiniteInRange(raw.t, 0, Number.MAX_SAFE_INTEGER)) return null;
      return {
        v: PROTOCOL_VERSION,
        type: 'pong',
        t: raw.t,
      };
    }

    case 'haptic': {
      if (!Array.isArray(raw.pattern) || raw.pattern.length === 0 || raw.pattern.length > 16) {
        return null;
      }
      const cleanPattern: number[] = [];
      for (const item of raw.pattern) {
        if (!isFiniteInRange(item, 0, 5000)) return null;
        cleanPattern.push(Math.round(item));
      }
      return {
        v: PROTOCOL_VERSION,
        type: 'haptic',
        pattern: cleanPattern,
      };
    }

    case 'ui': {
      if (!isValidProfile(raw.profile)) return null;
      if (raw.gameTitle !== null && (typeof raw.gameTitle !== 'string' || raw.gameTitle.length > 80)) {
        return null;
      }
      if (!isFiniteInRange(raw.sensitivity, 0.25, 3)) return null;
      return {
        v: PROTOCOL_VERSION,
        type: 'ui',
        profile: raw.profile,
        gameTitle: raw.gameTitle,
        sensitivity: raw.sensitivity,
      };
    }

    case 'pause': {
      if (typeof raw.paused !== 'boolean') return null;
      if (raw.reason !== undefined && (typeof raw.reason !== 'string' || raw.reason.length > 120)) {
        return null;
      }
      return {
        v: PROTOCOL_VERSION,
        type: 'pause',
        paused: raw.paused,
        reason: raw.reason,
      };
    }

    case 'bye': {
      if (raw.reason !== undefined && (typeof raw.reason !== 'string' || raw.reason.length > 120)) {
        return null;
      }
      return {
        v: PROTOCOL_VERSION,
        type: 'bye',
        reason: raw.reason,
      };
    }

    default:
      return null;
  }
}
