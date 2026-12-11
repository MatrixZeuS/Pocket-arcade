import { OrientationMapper, clamp } from './orientation';
import type { ControllerInputMessage } from './protocol';

export interface InputState {
  pointer: {
    x: number;
    y: number;
    active: boolean;
  };
  buttons: {
    primary: boolean;
    secondary: boolean;
  };
  tilt: {
    roll: number;
    pitch: number;
  };
}

export type InputSourceKind = 'phone' | 'mouse-keyboard' | 'touch';

export interface InputSource {
  readonly kind: InputSourceKind;
  readonly label: string;
  read(sensitivity: number): InputState;
  recenter?(): void;
  destroy(): void;
}

function emptyInputState(): InputState {
  return {
    pointer: { x: 0.5, y: 0.5, active: false },
    buttons: { primary: false, secondary: false },
    tilt: { roll: 0, pitch: 0 },
  };
}

/**
 * Feeds InputState from a connected Phone controller over PeerJS.
 * Holds the last received values for up to 400ms if packets drop briefly.
 */
export class PhoneSource implements InputSource {
  public readonly kind: InputSourceKind = 'phone';
  public readonly label = 'Phone Controller';
  private mapper = new OrientationMapper();
  private lastInputMsg: ControllerInputMessage | null = null;
  private lastMessageTime = 0;
  private lastAim = { x: 0.5, y: 0.5 };
  private lastTilt = { roll: 0, pitch: 0 };
  private lastButtons = { primary: false, secondary: false };
  private hasData = false;

  public pushInput(msg: ControllerInputMessage, sensitivity: number): void {
    this.lastInputMsg = msg;
    this.lastMessageTime = performance.now();
    this.hasData = true;

    const mapped = this.mapper.update(
      {
        alpha: msg.alpha,
        beta: msg.beta,
        gamma: msg.gamma,
        screenAngle: msg.screenAngle,
      },
      sensitivity,
    );

    // Prefer calibrated 3D orientation mapping on host, blended cleanly with controller-calibrated tilt
    this.lastAim = mapped.aim;
    this.lastTilt = {
      roll: clamp(msg.roll !== 0 || msg.pitch !== 0 ? msg.roll : mapped.tilt.roll, -1, 1),
      pitch: clamp(msg.roll !== 0 || msg.pitch !== 0 ? msg.pitch : mapped.tilt.pitch, -1, 1),
    };
    this.lastButtons = {
      primary: msg.primary,
      secondary: msg.secondary,
    };
  }

  public recenter(): void {
    if (this.lastInputMsg) {
      this.mapper.calibrate({
        alpha: this.lastInputMsg.alpha,
        beta: this.lastInputMsg.beta,
        gamma: this.lastInputMsg.gamma,
        screenAngle: this.lastInputMsg.screenAngle,
      });
      this.lastAim = { x: 0.5, y: 0.5 };
    } else {
      this.mapper.reset();
    }
  }

  public getLastMessageAgeMs(): number {
    if (!this.hasData) return 0;
    return performance.now() - this.lastMessageTime;
  }

  public resetData(): void {
    this.hasData = false;
    this.lastInputMsg = null;
    this.lastButtons = { primary: false, secondary: false };
    this.mapper.reset();
  }

  public read(): InputState {
    if (!this.hasData) {
      return emptyInputState();
    }
    // Hold last value during brief packet gaps (400ms+ gaps are handled by net watchdog)
    return {
      pointer: {
        x: this.lastAim.x,
        y: this.lastAim.y,
        active: true,
      },
      buttons: { ...this.lastButtons },
      tilt: { ...this.lastTilt },
    };
  }

  public destroy(): void {
    this.resetData();
  }
}

/**
 * Feeds InputState from Mouse & Keyboard:
 * - Mouse position on canvas = pointer (0..1)
 * - Mouse left down or Space = primary
 * - Right click or Shift = secondary
 * - Arrows or WASD = tilt (-1..1)
 */
export class MouseKeyboardSource implements InputSource {
  public readonly kind: InputSourceKind = 'mouse-keyboard';
  public readonly label = 'Mouse & Keyboard';

  private targetEl: HTMLElement;
  private onActivity?: () => void;
  private onRecenter?: () => void;

  private pointerX = 0.5;
  private pointerY = 0.5;
  private pointerActive = false;
  private mousePrimary = false;
  private mouseSecondary = false;
  private keys = new Set<string>();

  constructor(
    targetEl: HTMLElement,
    opts?: { onActivity?: () => void; onRecenter?: () => void },
  ) {
    this.targetEl = targetEl;
    this.onActivity = opts?.onActivity;
    this.onRecenter = opts?.onRecenter;

    this.targetEl.addEventListener('mousemove', this.handleMouseMove);
    this.targetEl.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    this.targetEl.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  private updateCoords(clientX: number, clientY: number): void {
    const rect = this.targetEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointerX = clamp((clientX - rect.left) / rect.width, 0, 1);
    this.pointerY = clamp((clientY - rect.top) / rect.height, 0, 1);
    this.pointerActive = true;
  }

  private handleMouseMove = (e: MouseEvent): void => {
    this.updateCoords(e.clientX, e.clientY);
    this.onActivity?.();
  };

  private handleMouseDown = (e: MouseEvent): void => {
    this.updateCoords(e.clientX, e.clientY);
    if (e.button === 0) {
      this.mousePrimary = true;
    } else if (e.button === 2) {
      this.mouseSecondary = true;
    }
    this.onActivity?.();
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mousePrimary = false;
    } else if (e.button === 2) {
      this.mouseSecondary = false;
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'KeyR') {
      this.onRecenter?.();
      return;
    }
    this.keys.add(e.code);
    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'KeyW' ||
      e.code === 'KeyA' ||
      e.code === 'KeyS' ||
      e.code === 'KeyD'
    ) {
      this.onActivity?.();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.mousePrimary = false;
    this.mouseSecondary = false;
  };

  public clearHeld(): void {
    this.keys.clear();
    this.mousePrimary = false;
    this.mouseSecondary = false;
  }

  public recenter(): void {
    this.pointerX = 0.5;
    this.pointerY = 0.5;
  }

  public read(): InputState {
    const left = this.keys.has('ArrowLeft') || this.keys.has('KeyA');
    const right = this.keys.has('ArrowRight') || this.keys.has('KeyD');
    const up = this.keys.has('ArrowUp') || this.keys.has('KeyW');
    const down = this.keys.has('ArrowDown') || this.keys.has('KeyS');

    const roll = (right ? 1 : 0) - (left ? 1 : 0);
    const pitch = (down ? 1 : 0) - (up ? 1 : 0);

    const primary = this.mousePrimary || this.keys.has('Space');
    const secondary =
      this.mouseSecondary || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    return {
      pointer: {
        x: this.pointerX,
        y: this.pointerY,
        active: this.pointerActive,
      },
      buttons: {
        primary,
        secondary,
      },
      tilt: {
        roll,
        pitch,
      },
    };
  }

  public destroy(): void {
    this.targetEl.removeEventListener('mousemove', this.handleMouseMove);
    this.targetEl.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.targetEl.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
  }
}

/**
 * Single-device touch controls:
 * - Drag anywhere on the playfield to steer pointer / tilt
 * - Big on-screen action button sets primary
 */
export class TouchSource implements InputSource {
  public readonly kind: InputSourceKind = 'touch';
  public readonly label = 'Touch Controls';

  private targetEl: HTMLElement;
  private onActivity?: () => void;
  private pointerX = 0.5;
  private pointerY = 0.5;
  private pointerActive = false;
  private primaryButtonHeld = false;
  private secondaryButtonHeld = false;
  private activeTouchId: number | null = null;

  constructor(targetEl: HTMLElement, opts?: { onActivity?: () => void }) {
    this.targetEl = targetEl;
    this.onActivity = opts?.onActivity;

    this.targetEl.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    this.targetEl.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    this.targetEl.addEventListener('touchend', this.handleTouchEnd);
    this.targetEl.addEventListener('touchcancel', this.handleTouchEnd);
  }

  public setPrimaryHeld(held: boolean): void {
    this.primaryButtonHeld = held;
    if (held) this.onActivity?.();
  }

  public setSecondaryHeld(held: boolean): void {
    this.secondaryButtonHeld = held;
    if (held) this.onActivity?.();
  }

  private updateFromTouch(touch: Touch): void {
    const rect = this.targetEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointerX = clamp((touch.clientX - rect.left) / rect.width, 0, 1);
    this.pointerY = clamp((touch.clientY - rect.top) / rect.height, 0, 1);
    this.pointerActive = true;
  }

  private handleTouchStart = (e: TouchEvent): void => {
    if (e.target === this.targetEl) {
      e.preventDefault();
    }
    const touch = e.changedTouches[0];
    if (!touch) return;
    this.activeTouchId = touch.identifier;
    this.updateFromTouch(touch);
    this.onActivity?.();
  };

  private handleTouchMove = (e: TouchEvent): void => {
    if (e.target === this.targetEl) {
      e.preventDefault();
    }
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (this.activeTouchId === null || t.identifier === this.activeTouchId) {
        this.updateFromTouch(t);
        break;
      }
    }
  };

  private handleTouchEnd = (e: TouchEvent): void => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.activeTouchId) {
        this.activeTouchId = null;
        break;
      }
    }
  };

  public read(): InputState {
    return {
      pointer: {
        x: this.pointerX,
        y: this.pointerY,
        active: this.pointerActive,
      },
      buttons: {
        primary: this.primaryButtonHeld,
        secondary: this.secondaryButtonHeld,
      },
      tilt: {
        roll: this.pointerActive ? clamp((this.pointerX - 0.5) * 2.2, -1, 1) : 0,
        pitch: this.pointerActive ? clamp((this.pointerY - 0.5) * 2.2, -1, 1) : 0,
      },
    };
  }

  public destroy(): void {
    this.targetEl.removeEventListener('touchstart', this.handleTouchStart);
    this.targetEl.removeEventListener('touchmove', this.handleTouchMove);
    this.targetEl.removeEventListener('touchend', this.handleTouchEnd);
    this.targetEl.removeEventListener('touchcancel', this.handleTouchEnd);
  }
}

/**
 * Arbitrates PhoneSource, MouseKeyboardSource, and TouchSource behind one InputState interface.
 */
export class InputHub {
  public readonly phoneSource: PhoneSource;
  public readonly mouseKeyboardSource: MouseKeyboardSource;
  public readonly touchSource: TouchSource;
  private activeSource: InputSource;
  private phoneConnected = false;

  constructor(
    canvasEl: HTMLElement,
    opts?: { onRecenter?: () => void; onSourceChange?: (kind: InputSourceKind) => void },
  ) {
    this.phoneSource = new PhoneSource();
    this.mouseKeyboardSource = new MouseKeyboardSource(canvasEl, {
      onActivity: () => {
        if (!this.phoneConnected && this.activeSource !== this.mouseKeyboardSource) {
          this.activeSource = this.mouseKeyboardSource;
          opts?.onSourceChange?.('mouse-keyboard');
        }
      },
      onRecenter: () => {
        this.recenter();
        opts?.onRecenter?.();
      },
    });
    this.touchSource = new TouchSource(canvasEl, {
      onActivity: () => {
        if (!this.phoneConnected && this.activeSource !== this.touchSource) {
          this.activeSource = this.touchSource;
          opts?.onSourceChange?.('touch');
        }
      },
    });

    const prefersTouch =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0) &&
      window.innerWidth < 900;
    this.activeSource = prefersTouch ? this.touchSource : this.mouseKeyboardSource;
  }

  public setPhoneConnected(connected: boolean): void {
    this.phoneConnected = connected;
    if (connected) {
      this.activeSource = this.phoneSource;
    } else {
      this.phoneSource.resetData();
      this.activeSource = this.mouseKeyboardSource;
    }
  }

  public getActiveSourceKind(): InputSourceKind {
    return this.activeSource.kind;
  }

  public getActiveSourceLabel(): string {
    return this.activeSource.label;
  }

  public recenter(): void {
    this.activeSource.recenter?.();
    this.phoneSource.recenter();
  }

  public clearHeld(): void {
    this.mouseKeyboardSource.clearHeld();
    this.touchSource.setPrimaryHeld(false);
    this.touchSource.setSecondaryHeld(false);
  }

  public read(sensitivity = 1): InputState {
    return this.activeSource.read(sensitivity);
  }

  public destroy(): void {
    this.phoneSource.destroy();
    this.mouseKeyboardSource.destroy();
    this.touchSource.destroy();
  }
}
