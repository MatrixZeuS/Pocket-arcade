export interface CanvasSize {
  width: number;
  height: number;
  dpr: number;
}

export interface LoopCallbacks {
  onUpdate: (dt: number) => void;
  onRender: (ctx2d: CanvasRenderingContext2D, alpha: number, size: CanvasSize) => void;
  onResize?: (size: CanvasSize) => void;
  onVisibilityPause?: (hidden: boolean) => void;
}

export class GameLoop {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx2d: CanvasRenderingContext2D;
  private readonly callbacks: LoopCallbacks;
  private readonly fixedDt = 1 / 60;
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private accumulator = 0;
  private running = false;
  private paused = false;
  private size: CanvasSize = { width: 1, height: 1, dpr: 1 };
  private resizeObserver: ResizeObserver | null = null;
  private visibilityHandler: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement, callbacks: LoopCallbacks) {
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D canvas context');
    }
    this.canvas = canvas;
    this.ctx2d = context;
    this.callbacks = callbacks;

    this.measureAndResize();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.measureAndResize();
      });
      this.resizeObserver.observe(this.canvas);
    } else {
      window.addEventListener('resize', this.handleWindowResize);
    }

    this.visibilityHandler = () => {
      if (document.hidden) {
        this.setPaused(true);
        this.callbacks.onVisibilityPause?.(true);
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  private handleWindowResize = (): void => {
    this.measureAndResize();
  };

  public getSize(): CanvasSize {
    return { ...this.size };
  }

  public measureAndResize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || window.innerWidth));
    const height = Math.max(1, Math.round(rect.height || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    this.size = { width, height, dpr };
    this.callbacks.onResize?.(this.getSize());
    if (this.running && this.paused) {
      this.renderOnce(1);
    }
  }

  private renderOnce(alpha: number): void {
    this.ctx2d.save();
    this.ctx2d.setTransform(this.size.dpr, 0, 0, this.size.dpr, 0, 0);
    this.callbacks.onRender(this.ctx2d, alpha, this.size);
    this.ctx2d.restore();
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTimestamp = performance.now();
    this.accumulator = 0;
    if (!this.paused) {
      this.rafId = requestAnimationFrame(this.tick);
    } else {
      this.renderOnce(1);
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.running) {
        this.renderOnce(1);
      }
    } else {
      this.lastTimestamp = performance.now();
      this.accumulator = 0;
      if (this.running && this.rafId === null) {
        this.rafId = requestAnimationFrame(this.tick);
      }
    }
  }

  public isPaused(): boolean {
    return this.paused;
  }

  private tick = (now: number): void => {
    if (!this.running || this.paused) {
      this.rafId = null;
      return;
    }
    this.rafId = requestAnimationFrame(this.tick);

    const rawDt = Math.max(0, (now - this.lastTimestamp) / 1000);
    this.lastTimestamp = now;
    const clampedDt = Math.min(rawDt, 0.05);

    this.accumulator += clampedDt;
    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < 5) {
      this.callbacks.onUpdate(this.fixedDt);
      this.accumulator -= this.fixedDt;
      steps++;
    }

    const alpha = this.accumulator / this.fixedDt;
    this.renderOnce(alpha);
  };

  public destroy(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.handleWindowResize);
    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
    }
  }
}
