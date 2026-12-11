import type { InputState } from '../../core/input';
import type { GameContext, GameInstance } from '../types';

type EnemyKind = 'swarmer' | 'flanker' | 'charger';

interface Enemy {
  kind: EnemyKind;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  speed: number;
  phase: number;
  state: 'approach' | 'telegraph' | 'lunge';
  stateTimer: number;
  flashTimer: number;
  koTimer: number;
}

interface Bolt {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  life: number;
}

export function createStarlightDefenderGame(): GameInstance {
  let ctx: GameContext;
  let score = 0;
  let hp = 3;
  let wave = 1;
  let kills = 0;
  let elapsed = 0;
  let fireCooldown = 0;
  let pulseCooldown = 0;
  let pulseRingRadius = 0;
  let pulseRingAlpha = 0;
  let hitstopTimer = 0;
  let coreFlashTimer = 0;
  let spawnTimer = 0.6;
  let pointerX = 0.5;
  let pointerY = 0.3;
  let turretAngle = -Math.PI / 2;
  let prevSecondary = false;
  let paused = false;
  let ended = false;
  let lastHudKey = '';

  const enemies: Enemy[] = [];
  const bolts: Bolt[] = [];

  function syncHud(force = false): void {
    const pulsePct = pulseCooldown <= 0 ? 'Ready' : `${pulseCooldown.toFixed(1)}s`;
    const key = `${score}|${hp}|${wave}|${pulsePct}`;
    if (!force && key === lastHudKey) return;
    lastHudKey = key;

    ctx.setHud({
      score,
      metrics: [
        { label: 'Shields', value: `${hp}/3` },
        { label: 'Wave', value: String(wave) },
        { label: 'Pulse', value: pulsePct },
      ],
      hint: 'Aim Turret · Hold Primary Fire · Secondary Nova Pulse',
    });
  }

  function spawnEnemy(): void {
    const { width, height } = ctx.getSize();
    const cx = width * 0.5;
    const cy = height * 0.5;
    const angle = Math.random() * Math.PI * 2;
    const spawnDist = Math.hypot(cx, cy) + 40;
    const x = cx + Math.cos(angle) * spawnDist;
    const y = cy + Math.sin(angle) * spawnDist;

    const r = Math.random();
    let kind: EnemyKind = 'swarmer';
    if (wave >= 2 && r > 0.72) {
      kind = 'charger';
    } else if (r > 0.42) {
      kind = 'flanker';
    }

    const ramp = 1 + (wave - 1) * 0.14;
    const speed =
      kind === 'swarmer'
        ? 105 * ramp
        : kind === 'flanker'
          ? 85 * ramp
          : 78 * ramp;

    enemies.push({
      kind,
      x,
      y,
      prevX: x,
      prevY: y,
      vx: 0,
      vy: 0,
      radius: kind === 'charger' ? 20 : kind === 'flanker' ? 16 : 14,
      hp: kind === 'charger' ? 2 : 1,
      speed,
      phase: Math.random() * Math.PI * 2,
      state: 'approach',
      stateTimer: 0,
      flashTimer: 0,
      koTimer: 0,
    });
  }

  function fireBolt(cx: number, cy: number): void {
    fireCooldown = 0.16;
    const speed = 780;
    const bx = cx + Math.cos(turretAngle) * 28;
    const by = cy + Math.sin(turretAngle) * 28;
    bolts.push({
      x: bx,
      y: by,
      prevX: bx,
      prevY: by,
      vx: Math.cos(turretAngle) * speed,
      vy: Math.sin(turretAngle) * speed,
      life: 1.6,
    });
    ctx.audio.tone({
      freq: 640,
      freqEnd: 280,
      duration: 0.07,
      type: 'triangle',
      gain: 0.12,
      pitchJitter: 0.08,
    });
    ctx.haptic(8);
  }

  function triggerPulse(cx: number, cy: number): void {
    pulseCooldown = 5.5;
    pulseRingRadius = 24;
    pulseRingAlpha = 1;
    const maxRange = 220;

    ctx.fx.addTrauma(0.32);
    ctx.fx.burst({ x: cx, y: cy, count: 24, color: '#38BDF8', speedMax: 300, gravity: 0 });
    ctx.audio.tone({ freq: 220, freqEnd: 660, duration: 0.25, type: 'sine', gain: 0.24, reverb: 0.35 });
    ctx.haptic([25, 25, 45]);

    for (const e of enemies) {
      if (e.koTimer > 0) continue;
      const dx = e.x - cx;
      const dy = e.y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist <= maxRange && dist > 0.001) {
        e.hp -= 2;
        e.flashTimer = 0.1;
        if (e.hp <= 0) {
          e.koTimer = 0.22;
          kills++;
          score += e.kind === 'charger' ? 160 : 90;
        } else {
          e.x += (dx / dist) * 75;
          e.y += (dy / dist) * 75;
        }
      }
    }
    syncHud(true);
  }

  return {
    init(context: GameContext) {
      ctx = context;
      score = 0;
      hp = 3;
      wave = 1;
      kills = 0;
      elapsed = 0;
      fireCooldown = 0;
      pulseCooldown = 0;
      pulseRingRadius = 0;
      pulseRingAlpha = 0;
      hitstopTimer = 0;
      coreFlashTimer = 0;
      spawnTimer = 0.5;
      pointerX = 0.5;
      pointerY = 0.25;
      turretAngle = -Math.PI / 2;
      prevSecondary = false;
      paused = false;
      ended = false;
      enemies.length = 0;
      bolts.length = 0;
      spawnEnemy();
      syncHud(true);
    },

    update(dt: number, input: InputState) {
      if (paused || ended) return;

      const { width, height } = ctx.getSize();
      const cx = width * 0.5;
      const cy = height * 0.5;

      pointerX = input.pointer.x;
      pointerY = input.pointer.y;
      turretAngle = Math.atan2(pointerY * height - cy, pointerX * width - cx);

      if (fireCooldown > 0) fireCooldown = Math.max(0, fireCooldown - dt);
      if (pulseCooldown > 0) pulseCooldown = Math.max(0, pulseCooldown - dt);
      if (coreFlashTimer > 0) coreFlashTimer = Math.max(0, coreFlashTimer - dt);

      if (pulseRingAlpha > 0) {
        pulseRingRadius += 620 * dt;
        pulseRingAlpha = Math.max(0, pulseRingAlpha - dt * 2.4);
      }

      const justSecondary = input.buttons.secondary && !prevSecondary;
      prevSecondary = input.buttons.secondary;

      if (justSecondary && pulseCooldown <= 0) {
        triggerPulse(cx, cy);
      }

      if (input.buttons.primary && fireCooldown <= 0) {
        fireBolt(cx, cy);
      }

      if (hitstopTimer > 0) {
        hitstopTimer = Math.max(0, hitstopTimer - dt);
        ctx.fx.update(dt);
        return;
      }

      elapsed += dt;
      wave = 1 + Math.floor(elapsed / 14);

      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnEnemy();
        spawnTimer = Math.max(0.45, 1.35 - (wave - 1) * 0.14);
      }

      // Bolts
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i];
        b.prevX = b.x;
        b.prevY = b.y;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.life -= dt;
        if (b.life <= 0 || b.x < -30 || b.x > width + 30 || b.y < -30 || b.y > height + 30) {
          bolts.splice(i, 1);
          continue;
        }

        let hit = false;
        for (const e of enemies) {
          if (e.koTimer > 0) continue;
          const dx = b.x - e.x;
          const dy = b.y - e.y;
          const r = e.radius + 7;
          if (dx * dx + dy * dy <= r * r) {
            hit = true;
            e.hp -= 1;
            e.flashTimer = 0.08;
            if (e.hp <= 0) {
              e.koTimer = 0.24;
              kills++;
              score += e.kind === 'charger' ? 180 : e.kind === 'flanker' ? 120 : 80;
              hitstopTimer = 0.035;
              ctx.fx.addTrauma(0.16);
              ctx.fx.burst({
                x: e.x,
                y: e.y,
                count: 14,
                color: e.kind === 'charger' ? '#EF4444' : e.kind === 'flanker' ? '#38BDF8' : '#F59E0B',
                speedMax: 240,
                gravity: 0,
              });
              ctx.audio.tone({ freq: 380, freqEnd: 140, duration: 0.12, type: 'triangle', gain: 0.18 });
              ctx.haptic(18);
            } else {
              ctx.fx.burst({ x: b.x, y: b.y, count: 6, color: '#F4F4F5', speedMax: 160, gravity: 0 });
              ctx.audio.tone({ freq: 520, duration: 0.06, gain: 0.1 });
            }
            break;
          }
        }
        if (hit) {
          bolts.splice(i, 1);
        }
      }

      // Enemies with 3 distinct behavior policies
      const coreRadius = 26;
      for (let i = enemies.length - 1; i >= 0; i--) {
        const e = enemies[i];
        e.prevX = e.x;
        e.prevY = e.y;

        if (e.flashTimer > 0) e.flashTimer = Math.max(0, e.flashTimer - dt);
        if (e.koTimer > 0) {
          e.koTimer -= dt;
          if (e.koTimer <= 0) enemies.splice(i, 1);
          continue;
        }

        const dx = cx - e.x;
        const dy = cy - e.y;
        const dist = Math.max(0.001, Math.hypot(dx, dy));
        const nx = dx / dist;
        const ny = dy / dist;

        if (e.kind === 'swarmer') {
          e.vx = nx * e.speed;
          e.vy = ny * e.speed;
        } else if (e.kind === 'flanker') {
          e.phase += dt * 3.2;
          const tx = -ny;
          const ty = nx;
          const strafe = Math.sin(e.phase) * 0.85;
          e.vx = (nx * 0.78 + tx * strafe) * e.speed;
          e.vy = (ny * 0.78 + ty * strafe) * e.speed;
        } else {
          // Charger: stops at ~190px, telegraphs for 0.65s, then lunges fast
          if (e.state === 'approach') {
            e.vx = nx * e.speed;
            e.vy = ny * e.speed;
            if (dist <= 200) {
              e.state = 'telegraph';
              e.stateTimer = 0.65;
              e.vx = 0;
              e.vy = 0;
              ctx.audio.tone({ freq: 310, freqEnd: 590, duration: 0.25, type: 'sine', gain: 0.11 });
            }
          } else if (e.state === 'telegraph') {
            e.stateTimer -= dt;
            if (e.stateTimer <= 0) {
              e.state = 'lunge';
              e.vx = nx * (e.speed * 3.3);
              e.vy = ny * (e.speed * 3.3);
            }
          }
        }

        e.x += e.vx * dt;
        e.y += e.vy * dt;

        // Core impact check
        if (Math.hypot(cx - e.x, cy - e.y) <= coreRadius + e.radius) {
          hp -= 1;
          coreFlashTimer = 0.22;
          enemies.splice(i, 1);
          ctx.fx.addTrauma(0.5);
          ctx.fx.burst({ x: cx, y: cy, count: 20, color: '#EF4444', speedMax: 280, gravity: 0 });
          ctx.audio.tone({ freq: 180, freqEnd: 70, duration: 0.28, type: 'sawtooth', gain: 0.24 });
          ctx.haptic([50, 35, 50]);

          if (hp <= 0 && !ended) {
            ended = true;
            ctx.end({
              score,
              outcome: 'gameover',
              stats: [
                { label: 'Score', value: String(score) },
                { label: 'Wave Reached', value: String(wave) },
                { label: 'Eliminations', value: String(kills) },
              ],
            });
            return;
          }
        }
      }

      ctx.fx.update(dt);
      syncHud();
    },

    render(ctx2d: CanvasRenderingContext2D, alpha: number) {
      const { width, height } = ctx.getSize();
      const cx = width * 0.5;
      const cy = height * 0.5;

      ctx2d.save();
      ctx2d.fillStyle = '#0C0D10';
      ctx2d.fillRect(0, 0, width, height);

      ctx.fx.applyShake(ctx2d, width, height);

      // Subtle orbital rings
      ctx2d.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx2d.lineWidth = 1;
      for (const r of [110, 220, 340]) {
        ctx2d.beginPath();
        ctx2d.arc(cx, cy, r, 0, Math.PI * 2);
        ctx2d.stroke();
      }

      // Nova pulse wave
      if (pulseRingAlpha > 0) {
        ctx2d.strokeStyle = `rgba(56, 189, 248, ${pulseRingAlpha})`;
        ctx2d.lineWidth = 4;
        ctx2d.beginPath();
        ctx2d.arc(cx, cy, pulseRingRadius, 0, Math.PI * 2);
        ctx2d.stroke();
      }

      // Central Core & Turret
      ctx2d.save();
      ctx2d.translate(cx, cy);
      ctx2d.fillStyle = coreFlashTimer > 0 ? '#EF4444' : '#181A20';
      ctx2d.beginPath();
      ctx2d.arc(0, 0, 26, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.strokeStyle = coreFlashTimer > 0 ? '#FFFFFF' : '#F59E0B';
      ctx2d.lineWidth = 3;
      ctx2d.stroke();

      ctx2d.rotate(turretAngle);
      ctx2d.fillStyle = '#F4F4F5';
      ctx2d.fillRect(14, -4, 20, 8);
      ctx2d.restore();

      // Bolts
      ctx2d.fillStyle = '#FDE047';
      for (const b of bolts) {
        const bx = b.prevX + (b.x - b.prevX) * alpha;
        const by = b.prevY + (b.y - b.prevY) * alpha;
        ctx2d.beginPath();
        ctx2d.arc(bx, by, 4.5, 0, Math.PI * 2);
        ctx2d.fill();
      }

      // Enemies
      for (const e of enemies) {
        const ex = e.prevX + (e.x - e.prevX) * alpha;
        const ey = e.prevY + (e.y - e.prevY) * alpha;

        // Charger telegraph sightline
        if (e.kind === 'charger' && e.state === 'telegraph') {
          ctx2d.strokeStyle = 'rgba(239, 68, 68, 0.5)';
          ctx2d.lineWidth = 2;
          ctx2d.setLineDash([6, 6]);
          ctx2d.beginPath();
          ctx2d.moveTo(ex, ey);
          ctx2d.lineTo(cx, cy);
          ctx2d.stroke();
          ctx2d.setLineDash([]);
        }

        ctx2d.save();
        ctx2d.translate(ex, ey);
        if (e.koTimer > 0) {
          const t = Math.max(0, e.koTimer / 0.24);
          ctx2d.globalAlpha = t;
          ctx2d.scale(1 + (1 - t) * 0.5, 1 + (1 - t) * 0.5);
        }

        const angle = Math.atan2(cy - ey, cx - ex);
        ctx2d.rotate(angle);

        const color =
          e.flashTimer > 0
            ? '#FFFFFF'
            : e.kind === 'charger'
              ? '#EF4444'
              : e.kind === 'flanker'
                ? '#38BDF8'
                : '#F59E0B';

        ctx2d.fillStyle = '#181A20';
        ctx2d.strokeStyle = color;
        ctx2d.lineWidth = 2.5;

        ctx2d.beginPath();
        if (e.kind === 'swarmer') {
          ctx2d.moveTo(e.radius, 0);
          ctx2d.lineTo(-e.radius, -e.radius * 0.8);
          ctx2d.lineTo(-e.radius * 0.5, 0);
          ctx2d.lineTo(-e.radius, e.radius * 0.8);
        } else if (e.kind === 'flanker') {
          ctx2d.moveTo(e.radius, 0);
          ctx2d.lineTo(0, -e.radius * 0.9);
          ctx2d.lineTo(-e.radius, 0);
          ctx2d.lineTo(0, e.radius * 0.9);
        } else {
          ctx2d.rect(-e.radius * 0.9, -e.radius * 0.9, e.radius * 1.8, e.radius * 1.8);
        }
        ctx2d.closePath();
        ctx2d.fill();
        ctx2d.stroke();
        ctx2d.restore();
      }

      ctx.fx.render(ctx2d);

      // Aim reticle
      const rx = pointerX * width;
      const ry = pointerY * height;
      ctx2d.strokeStyle = '#F59E0B';
      ctx2d.lineWidth = 2;
      ctx2d.beginPath();
      ctx2d.arc(rx, ry, 11, 0, Math.PI * 2);
      ctx2d.stroke();
      ctx2d.fillStyle = '#F4F4F5';
      ctx2d.beginPath();
      ctx2d.arc(rx, ry, 2, 0, Math.PI * 2);
      ctx2d.fill();

      ctx2d.restore();
    },

    pause() {
      paused = true;
    },

    resume() {
      paused = false;
      prevSecondary = false;
    },

    destroy() {
      enemies.length = 0;
      bolts.length = 0;
      ctx.fx.clear();
    },
  };
}
