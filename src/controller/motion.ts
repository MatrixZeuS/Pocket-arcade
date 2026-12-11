import { getScreenAngle } from '../core/net';
import { OrientationMapper, type OrientationReading } from '../core/orientation';

/**
 * HOSTING NOTES:
 * - iOS 13+ requires DeviceOrientationEvent.requestPermission() inside a direct
 *   user gesture (tap/click) and only works over HTTPS (or localhost).
 * - Screen Wake Lock prevents the phone screen from dimming mid-round.
 */

export type MotionPermissionState = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unsupported';

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export function getInitialMotionPermissionState(): MotionPermissionState {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
    return 'unsupported';
  }
  const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
  if (typeof ctor.requestPermission === 'function') {
    return 'prompt';
  }
  return 'unknown';
}

export async function requestMotionPermission(): Promise<MotionPermissionState> {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
    return 'unsupported';
  }
  const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
  if (typeof ctor.requestPermission === 'function') {
    try {
      const result = await ctor.requestPermission();
      return result === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }
  return 'granted';
}

export class PhoneMotionTracker {
  private mapper = new OrientationMapper();
  private latestReading: OrientationReading = {
    alpha: 0,
    beta: 35,
    gamma: 0,
    screenAngle: 0,
  };
  private hasSensorData = false;
  private listening = false;
  private onReadingCallback?: (reading: OrientationReading) => void;

  public start(onReading?: (reading: OrientationReading) => void): void {
    this.onReadingCallback = onReading;
    if (this.listening || typeof window === 'undefined') return;
    this.listening = true;
    window.addEventListener('deviceorientation', this.handleOrientation);
  }

  private handleOrientation = (e: DeviceOrientationEvent): void => {
    if (e.alpha === null && e.beta === null && e.gamma === null) return;
    this.hasSensorData = true;
    this.latestReading = {
      alpha: typeof e.alpha === 'number' && Number.isFinite(e.alpha) ? e.alpha : 0,
      beta: typeof e.beta === 'number' && Number.isFinite(e.beta) ? e.beta : 0,
      gamma: typeof e.gamma === 'number' && Number.isFinite(e.gamma) ? e.gamma : 0,
      screenAngle: getScreenAngle(),
    };
    this.onReadingCallback?.(this.latestReading);
  };

  public calibrate(): void {
    this.latestReading.screenAngle = getScreenAngle();
    this.mapper.calibrate(this.latestReading);
  }

  public getCurrentValues(sensitivity = 1) {
    const mapped = this.mapper.update(this.latestReading, sensitivity);
    return {
      reading: this.latestReading,
      hasSensorData: this.hasSensorData,
      isCalibrated: this.mapper.isCalibrated(),
      ...mapped,
    };
  }

  public stop(): void {
    if (!this.listening || typeof window === 'undefined') return;
    this.listening = false;
    window.removeEventListener('deviceorientation', this.handleOrientation);
  }
}

export function triggerVibration(pattern: number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Silently ignore unsupported vibration environments
  }
}
