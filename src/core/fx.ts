export interface ParticleBurstOptions {
  x: number;
  y: number;
  count?: number;
  color?: string;
  speedMin?: number;
  speedMax?: number;
  sizeMin?: number;
  sizeMax?: number;
  lifeMin?: number;
  lifeMax?: number;
  gravity?: number;
  spreadAngle?: number;
  baseAngle?: number;
}

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  gravity: number;
  color: string;
}

const MAX_PARTICLES = 360;

export class FxSystem {
  private readonly pool: ParticleSlot[];
  private cursor = 0;
  private trauma = 0;
  private shakeOffsetX = 0;
  private shakeOffsetY = 0;
  private shakeAngle = 0;
  private reducedMotion = false;
  private hapticSender: ((pattern: number[]) => void) | null = null;
  private mql: MediaQueryList | null = null;
  private mqlHandler: ((e: MediaQueryListEvent) => void) | null = null;

  constructor(hapticSender?: (pattern: number[]) => void) {
    this.hapticSender = hapticSender ?? null;
    this.pool = new Array<ParticleSlot>(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool[i] = {
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 3,
        life: 0,
        maxLife: 1,
        gravity: 0,
        color: '#F59E0B',
      };
    }

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.mql = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = this.mql.matches;
      this.mqlHandler = (e: MediaQueryListEvent) => {
        this.reducedMotion = e.matches;
      };
      this.mql.addEventListener?.('change', this.mqlHandler);
    }
  }

  public setHapticSender(sender: ((pattern: number[]) => void) | null): void {
    this.hapticSender = sender;
  }

  public haptic(pattern: number | number[]): void {
    const normalized = Array.isArray(pattern) ? pattern : [pattern];
    if (this.hapticSender) {
      this.hapticSender(normalized);
    }
  }

  public addTrauma(amount: number): void {
    if (this.reducedMotion) return;
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
  }

  public burst(opts: ParticleBurstOptions): void {
    const count = this.reducedMotion ? Math.min(3, opts.count ?? 8) : (opts.count ?? 12);
    const speedMin = opts.speedMin ?? 60;
    const speedMax = opts.speedMax ?? 240;
    const sizeMin = opts.sizeMin ?? 2;
    const sizeMax = opts.sizeMax ?? 5;
    const lifeMin = opts.lifeMin ?? 0.25;
    const lifeMax = opts.lifeMax ?? 0.6;
    const gravity = opts.gravity ?? 260;
    const color = opts.color ?? '#F59E0B';
    const baseAngle = opts.baseAngle ?? 0;
    const spread = opts.spreadAngle ?? Math.PI * 2;

    for (let i = 0; i < count; i++) {
      const slot = this.pool[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;

      const angle = baseAngle + (Math.random() - 0.5) * spread;
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      const maxLife = lifeMin + Math.random() * (lifeMax - lifeMin);

      slot.active = true;
      slot.x = opts.x;
      slot.y = opts.y;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = Math.sin(angle) * speed;
      slot.size = sizeMin + Math.random() * (sizeMax - sizeMin);
      slot.life = maxLife;
      slot.maxLife = maxLife;
      slot.gravity = gravity;
      slot.color = color;
    }
  }

  public update(dt: number): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    if (this.reducedMotion || this.trauma <= 0) {
      this.trauma = 0;
      this.shakeOffsetX = 0;
      this.shakeOffsetY = 0;
      this.shakeAngle = 0;
      return;
    }

    const shake = this.trauma * this.trauma;
    this.shakeOffsetX = (Math.random() * 2 - 1) * 14 * shake;
    this.shakeOffsetY = (Math.random() * 2 - 1) * 14 * shake;
    this.shakeAngle = (Math.random() * 2 - 1) * 0.015 * shake;
    this.trauma = Math.max(0, this.trauma - dt * 2.1);
  }

  public applyShake(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    if (this.reducedMotion || (this.shakeOffsetX === 0 && this.shakeOffsetY === 0)) return;
    ctx.translate(width * 0.5 + this.shakeOffsetX, height * 0.5 + this.shakeOffsetY);
    ctx.rotate(this.shakeAngle);
    ctx.translate(-width * 0.5, -height * 0.5);
  }

  public render(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      const r = p.size * (0.4 + 0.6 * alpha);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  public clear(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool[i].active = false;
    }
    this.trauma = 0;
    this.shakeOffsetX = 0;
    this.shakeOffsetY = 0;
    this.shakeAngle = 0;
  }

  public destroy(): void {
    if (this.mql && this.mqlHandler) {
      this.mql.removeEventListener?.('change', this.mqlHandler);
    }
  }
}
