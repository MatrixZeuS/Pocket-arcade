export interface OrientationReading {
  alpha: number;
  beta: number;
  gamma: number;
  screenAngle: number;
}

export interface AimPoint {
  x: number;
  y: number;
}

export interface TiltReading {
  roll: number;
  pitch: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function normalizeAngleDeg(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d === -180) d = 180;
  return d;
}

export function shortestAngleDeltaDeg(targetDeg: number, referenceDeg: number): number {
  return normalizeAngleDeg(targetDeg - referenceDeg);
}

type Mat3 = [
  number, number, number,
  number, number, number,
  number, number, number,
];

function mulMat3(a: Mat3, b: Mat3): Mat3 {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],

    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],

    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

function transposeMat3(m: Mat3): Mat3 {
  return [
    m[0], m[3], m[6],
    m[1], m[4], m[7],
    m[2], m[5], m[8],
  ];
}

function transformVec3(m: Mat3, x: number, y: number, z: number): [number, number, number] {
  return [
    m[0] * x + m[1] * y + m[2] * z,
    m[3] * x + m[4] * y + m[5] * z,
    m[6] * x + m[7] * y + m[8] * z,
  ];
}

/**
 * Computes the screen-aligned 3D rotation matrix R_world_from_screen
 * from W3C DeviceOrientation Euler angles (Z-X'-Y'' intrinsic: Rz(alpha) * Rx(beta) * Ry(gamma))
 * adjusted for the device's screen orientation angle (portrait/landscape).
 */
export function getScreenRotationMatrix(reading: OrientationReading): Mat3 {
  const a = reading.alpha * DEG_TO_RAD;
  const b = reading.beta * DEG_TO_RAD;
  const g = reading.gamma * DEG_TO_RAD;
  const s = -reading.screenAngle * DEG_TO_RAD;

  const cA = Math.cos(a), sA = Math.sin(a);
  const cB = Math.cos(b), sB = Math.sin(b);
  const cG = Math.cos(g), sG = Math.sin(g);
  const cS = Math.cos(s), sS = Math.sin(s);

  const rZ: Mat3 = [
    cA, -sA, 0,
    sA, cA, 0,
    0, 0, 1,
  ];
  const rX: Mat3 = [
    1, 0, 0,
    0, cB, -sB,
    0, sB, cB,
  ];
  const rY: Mat3 = [
    cG, 0, sG,
    0, 1, 0,
    -sG, 0, cG,
  ];
  const rScreen: Mat3 = [
    cS, -sS, 0,
    sS, cS, 0,
    0, 0, 1,
  ];

  return mulMat3(mulMat3(mulMat3(rZ, rX), rY), rScreen);
}

/**
 * Extracts world yaw and pitch (in degrees) for the device's aiming ray.
 * Using a 40-degree pitched forward vector in the screen's Y-Z plane avoids
 * gimbal lock across flat-in-hand and upright phone grips in both portrait and landscape.
 */
export function extractAimAnglesDeg(reading: OrientationReading): { yawDeg: number; pitchDeg: number } {
  const r = getScreenRotationMatrix(reading);
  const sin40 = Math.sin(40 * DEG_TO_RAD);
  const cos40 = Math.cos(40 * DEG_TO_RAD);
  const [px, py, pz] = transformVec3(r, 0, sin40, -cos40);

  const yawDeg = Math.atan2(px, py) * RAD_TO_DEG;
  const pitchDeg = Math.asin(clamp(pz, -1, 1)) * RAD_TO_DEG;
  return { yawDeg, pitchDeg };
}

/**
 * Extracts normalized tilt (-1..1) relative to a calibrated reference orientation.
 * Positive roll = tilted right; negative pitch = tilted top-away (up on screen).
 */
export function extractRelativeTilt(
  current: OrientationReading,
  reference: OrientationReading,
  maxTiltDeg = 32,
): TiltReading {
  const rCur = getScreenRotationMatrix(current);
  const rRef = getScreenRotationMatrix(reference);
  const rRel = mulMat3(transposeMat3(rRef), rCur);

  // rRel[6] = Z_ref · X_cur (negative when right side tilts down)
  // rRel[7] = Z_ref · Y_cur (negative when top edge tilts down/forward)
  const rollDeg = Math.asin(clamp(-rRel[6], -1, 1)) * RAD_TO_DEG;
  const pitchDeg = Math.asin(clamp(rRel[7], -1, 1)) * RAD_TO_DEG;

  return {
    roll: clamp(rollDeg / maxTiltDeg, -1, 1),
    pitch: clamp(pitchDeg / maxTiltDeg, -1, 1),
  };
}

export interface AimFilterConfig {
  halfYawDeg?: number;
  halfPitchDeg?: number;
  deadZoneDeg?: number;
  smoothing?: number;
}

export class OrientationMapper {
  private refReading: OrientationReading | null = null;
  private refYawDeg = 0;
  private refPitchDeg = 0;
  private smoothedX = 0.5;
  private smoothedY = 0.5;
  private smoothedRoll = 0;
  private smoothedPitch = 0;
  private hasAimSample = false;
  private readonly halfYawDeg: number;
  private readonly halfPitchDeg: number;
  private readonly deadZoneDeg: number;
  private readonly smoothing: number;

  constructor(config: AimFilterConfig = {}) {
    this.halfYawDeg = config.halfYawDeg ?? 25;
    this.halfPitchDeg = config.halfPitchDeg ?? 15;
    this.deadZoneDeg = config.deadZoneDeg ?? 0.65;
    this.smoothing = config.smoothing ?? 0.38;
  }

  public isCalibrated(): boolean {
    return this.refReading !== null;
  }

  public calibrate(reading: OrientationReading): void {
    this.refReading = { ...reading };
    const angles = extractAimAnglesDeg(reading);
    this.refYawDeg = angles.yawDeg;
    this.refPitchDeg = angles.pitchDeg;
    this.smoothedX = 0.5;
    this.smoothedY = 0.5;
    this.smoothedRoll = 0;
    this.smoothedPitch = 0;
    this.hasAimSample = true;
  }

  public reset(): void {
    this.refReading = null;
    this.smoothedX = 0.5;
    this.smoothedY = 0.5;
    this.smoothedRoll = 0;
    this.smoothedPitch = 0;
    this.hasAimSample = false;
  }

  public update(
    reading: OrientationReading,
    sensitivity = 1,
  ): { aim: AimPoint; tilt: TiltReading; deltaYawDeg: number; deltaPitchDeg: number } {
    if (!this.refReading) {
      this.calibrate(reading);
    }

    const { yawDeg, pitchDeg } = extractAimAnglesDeg(reading);
    const rawDeltaYaw = shortestAngleDeltaDeg(yawDeg, this.refYawDeg);
    const rawDeltaPitch = pitchDeg - this.refPitchDeg;

    const applyDeadZone = (deg: number): number => {
      if (Math.abs(deg) <= this.deadZoneDeg) return 0;
      return deg - Math.sign(deg) * this.deadZoneDeg;
    };

    const dzYaw = applyDeadZone(rawDeltaYaw);
    const dzPitch = applyDeadZone(rawDeltaPitch);

    const effHalfYaw = this.halfYawDeg / clamp(sensitivity, 0.25, 3);
    const effHalfPitch = this.halfPitchDeg / clamp(sensitivity, 0.25, 3);

    const targetX = clamp(0.5 + dzYaw / (2 * effHalfYaw), 0, 1);
    const targetY = clamp(0.5 - dzPitch / (2 * effHalfPitch), 0, 1);

    if (!this.hasAimSample) {
      this.smoothedX = targetX;
      this.smoothedY = targetY;
      this.hasAimSample = true;
    } else {
      this.smoothedX += (targetX - this.smoothedX) * this.smoothing;
      this.smoothedY += (targetY - this.smoothedY) * this.smoothing;
    }

    const rawTilt = extractRelativeTilt(reading, this.refReading!);
    const deadTilt = (v: number): number => (Math.abs(v) < 0.04 ? 0 : clamp((v - Math.sign(v) * 0.04) / 0.96, -1, 1));
    const targetRoll = clamp(deadTilt(rawTilt.roll) * clamp(sensitivity, 0.5, 2), -1, 1);
    const targetPitch = clamp(deadTilt(rawTilt.pitch) * clamp(sensitivity, 0.5, 2), -1, 1);

    this.smoothedRoll += (targetRoll - this.smoothedRoll) * 0.42;
    this.smoothedPitch += (targetPitch - this.smoothedPitch) * 0.42;

    return {
      aim: {
        x: clamp(this.smoothedX, 0, 1),
        y: clamp(this.smoothedY, 0, 1),
      },
      tilt: {
        roll: clamp(this.smoothedRoll, -1, 1),
        pitch: clamp(this.smoothedPitch, -1, 1),
      },
      deltaYawDeg: rawDeltaYaw,
      deltaPitchDeg: rawDeltaPitch,
    };
  }
}
