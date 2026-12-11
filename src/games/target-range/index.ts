import type { InputState } from '../../core/input';
import type { GameContext, GameInstance } from '../types';

type DiscKind = 'standard' | 'gold' | 'armored' | 'decoy';

interface Disc {
  id: number;
  kind: DiscKind;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  flashTimer: number;
  koTimer: number;
  rotation: number;
  spin: number;
}

interface FloatingScore {
  text: string;
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

export function createTargetRangeGame(): GameInstance {
  let ctx: GameContext;
  let score = 0;
  let timeLeft = 45;
  let combo = 0;
  let bestCombo = 0;
  let hits = 0;
  let shots = 0;
  let spawnTimer = 0.35;
  let nextDiscId = 1;
  let hitstopTimer = 0;
  let slowMoTimer = 0;
  let slowMoCooldown = 0;
  let recoilScale = 0;
  let prevPrimary = false;
  let prevSecondary = false;
  let pointerX = 0.5;
  let pointerY = 0.5;
  let ended = false;
  let paused = false;
  let lastHudTime = -1;
  let lastHudScore = -1;
  let lastHudCombo = -1;
  let lastHudFocus = -1;

  const discs: Disc[] = [];
  const floaters: FloatingScore[] = [];

  function syncHud(force = false): void {
    const sec = Math.max(0, Math.ceil(timeLeft));
    const focusPct = slowMoTimer > 0 ? 100 : Math.round((1 - slowMoCooldown / 7) * 100);
    if (
      !force &&
      sec === lastHudTime &&
      score === lastHudScore &&
      combo === lastHudCombo &&
      focusPct === lastHudFocus
    ) {
      return;
    }
    lastHudTime = sec;
    lastHudScore = score;
    lastHudCombo = combo;
    lastHudFocus = focusPct;

    ctx.setHud({
      score,
      metrics: [
        { label: 'Time', value: `${sec}s` },
        { label: 'Combo', value: `x${Math.max(1, combo)}` },
        {
          label: 'Focus',
          value: slowMoTimer > 0 ? 'Active' : slowMoCooldown <= 0 ? 'Ready' : `${focusPct}%`,
        },
      ],
      hint: 'Primary Fire · Secondary Slow-Mo · Avoid Red Decoys',
    });
  }

  function spawnDisc(): void {
    const { width, height } = ctx.getSize();
    const elapsed = 45 - timeLeft;
    const ramp = Math.min(1, elapsed / 38);

    const roll = Math.random();
    let kind: DiscKind = 'standard';
    if (roll > 0.88) {
      kind = 'gold';
    } else if (roll > 0.72 && elapsed > 8) {
      kind = 'armored';
    } else if (roll > 0.58 && elapsed > 5) {
      kind = 'decoy';
    }

    const fromLeft = Math.random() < 0.5;
    const marginY = height * 0.16;
    const spawnY = marginY + Math.random() * (height * 0.58);
    const speedMult = 1 + ramp * 0.65;

    const baseSpeed =
      kind === 'gold'
        ? (280 + Math.random() * 110) * speedMult
        : kind === 'armored'
          ? (150 + Math.random() * 60) * speedMult
          : (185 + Math.random() * 100) * speedMult;

    const radius =
      kind === 'gold' ? 21 : kind === 'armored' ? 32 : kind === 'decoy' ? 24 : 26;

    const x = fromLeft ? -radius - 10 : width + radius + 10;
    const vx = fromLeft ? baseSpeed : -baseSpeed;
    const vy = -65 - Math.random() * 110;

    discs.push({
      id: nextDiscId++,
      kind,
      x,
      y: spawnY,
      prevX: x,
      prevY: spawnY,
      vx,
      vy,
      radius,
      hp: kind === 'armored' ? 2 : 1,
      maxHp: kind === 'armored' ? 2 : 1,
      flashTimer: 0,
      koTimer: 0,
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 4,
    });
  }

  function addFloater(text: string, x: number, y: number, color: string): void {
    floaters.push({
      text,
      x,
      y,
      vy: -54,
      life: 0.75,
      maxLife: 0.75,
      color,
    });
  }

  function handleShot(px: number, py: number): void {
    shots++;
    recoilScale = 1;

    ctx.audio.noise({ duration: 0.08, filterFreq: 1900, filterType: 'bandpass', gain: 0.16, reverb: 0.25 });
    ctx.audio.tone({
      freq: 340,
      freqEnd: 95,
      duration: 0.09,
      type: 'triangle',
      gain: 0.18,
      pitchJitter: 0.06,
    });

    // Check top-most active disc hit
    let hitDisc: Disc | null = null;
    for (let i = discs.length - 1; i >= 0; i--) {
      const d = discs[i];
      if (d.koTimer > 0) continue;
      const dx = px - d.x;
      const dy = py - d.y;
      const hitPad = 8; // generous arcade hit forgiveness
      if (dx * dx + dy * dy <= (d.radius + hitPad) * (d.radius + hitPad)) {
        hitDisc = d;
        break;
      }
    }

    if (!hitDisc) {
      combo = 0;
      ctx.fx.burst({
        x: px,
        y: py,
        count: 5,
        color: '#71717A',
        speedMin: 40,
        speedMax: 110,
        lifeMin: 0.15,
        lifeMax: 0.3,
        gravity: 0,
      });
      ctx.haptic(8);
      syncHud();
      return;
    }

    if (hitDisc.kind === 'decoy') {
      combo = 0;
      score = Math.max(0, score - 120);
      hitDisc.koTimer = 0.28;
      hitDisc.flashTimer = 0.15;
      ctx.fx.addTrauma(0.45);
      ctx.fx.burst({ x: hitDisc.x, y: hitDisc.y, count: 16, color: '#EF4444', speedMax: 280 });
      ctx.audio.tone({ freq: 170, freqEnd: 80, duration: 0.24, type: 'sawtooth', gain: 0.22 });
      ctx.haptic([40, 30, 40]);
      addFloater('-120', hitDisc.x, hitDisc.y - 16, '#EF4444');
      syncHud();
      return;
    }

    hits++;
    hitDisc.hp -= 1;
    hitDisc.flashTimer = 0.08;

    if (hitDisc.hp > 0) {
      // Armor crack
      ctx.fx.burst({ x: hitDisc.x, y: hitDisc.y, count: 8, color: '#E4E4E7', speedMax: 190 });
      ctx.audio.tone({ freq: 520, freqEnd: 740, duration: 0.08, type: 'square', gain: 0.14 });
      ctx.haptic(14);
      addFloater('CRACK', hitDisc.x, hitDisc.y - 18, '#E4E4E7');
      return;
    }

    combo = Math.min(8, combo + 1);
    if (combo > bestCombo) bestCombo = combo;

    const basePts =
      hitDisc.kind === 'gold' ? 250 : hitDisc.kind === 'armored' ? 180 : 100;
    const mult = Math.min(5, 1 + Math.floor((combo - 1) / 2));
    const pts = basePts * mult;
    score += pts;

    hitDisc.koTimer = 0.26;

    const burstColor =
      hitDisc.kind === 'gold' ? '#FDE047' : hitDisc.kind === 'armored' ? '#38BDF8' : '#F59E0B';

    if (hitDisc.kind === 'gold') {
      hitstopTimer = 0.05;
      ctx.fx.addTrauma(0.35);
      ctx.fx.burst({ x: hitDisc.x, y: hitDisc.y, count: 24, color: burstColor, speedMax: 320 });
      ctx.audio.chord([587.3, 880, 1174.6], 0.18, 0.14);
      ctx.haptic([24, 24, 36]);
    } else {
      hitstopTimer = 0.025;
      ctx.fx.addTrauma(0.18);
      ctx.fx.burst({ x: hitDisc.x, y: hitDisc.y, count: 14, color: burstColor, speedMax: 240 });
      ctx.audio.tone({
        freq: 460 + combo * 45,
        freqEnd: 720 + combo * 55,
        duration: 0.11,
        type: 'triangle',
        gain: 0.2,
        reverb: 0.22,
      });
      ctx.haptic(18);
    }

    addFloater(`+${pts}`, hitDisc.x, hitDisc.y - 16, burstColor);
    syncHud();
  }

  return {
    init(context: GameContext) {
      ctx = context;
      score = 0;
      timeLeft = 45;
      combo = 0;
      bestCombo = 0;
      hits = 0;
      shots = 0;
      spawnTimer = 0.2;
      hitstopTimer = 0;
      slowMoTimer = 0;
      slowMoCooldown = 0;
      recoilScale = 0;
      prevPrimary = false;
      prevSecondary = false;
      pointerX = 0.5;
      pointerY = 0.5;
      ended = false;
      paused = false;
      discs.length = 0;
      floaters.length = 0;

      // Spawn 2 initial discs so the range feels alive immediately
      spawnDisc();
      spawnDisc();
      syncHud(true);
    },

    update(dt: number, input: InputState) {
      if (paused || ended) return;

      pointerX = input.pointer.x;
      pointerY = input.pointer.y;

      const { width, height } = ctx.getSize();
      const px = pointerX * width;
      const py = pointerY * height;

      const justPrimary = input.buttons.primary && !prevPrimary;
      const justSecondary = input.buttons.secondary && !prevSecondary;
      prevPrimary = input.buttons.primary;
      prevSecondary = input.buttons.secondary;

      if (justSecondary && slowMoCooldown <= 0 && slowMoTimer <= 0) {
        slowMoTimer = 2.6;
        slowMoCooldown = 7.0;
        ctx.audio.tone({ freq: 440, freqEnd: 220, duration: 0.28, type: 'sine', gain: 0.2, reverb: 0.4 });
        ctx.haptic([15, 25, 15]);
        syncHud(true);
      }

      if (justPrimary) {
        handleShot(px, py);
      }

      if (recoilScale > 0) {
        recoilScale = Math.max(0, recoilScale - dt * 6);
      }

      if (slowMoTimer > 0) {
        slowMoTimer = Math.max(0, slowMoTimer - dt);
      } else if (slowMoCooldown > 0) {
        slowMoCooldown = Math.max(0, slowMoCooldown - dt);
      }

      if (hitstopTimer > 0) {
        hitstopTimer = Math.max(0, hitstopTimer - dt);
        ctx.fx.update(dt);
        return;
      }

      const simScale = slowMoTimer > 0 ? 0.38 : 1;
      const simDt = dt * simScale;

      timeLeft = Math.max(0, timeLeft - dt);
      if (timeLeft <= 0 && !ended) {
        ended = true;
        const accuracy = shots > 0 ? Math.round((hits / shots) * 100) : 0;
        ctx.audio.chord([440, 554.4, 659.3], 0.3, 0.16);
        ctx.end({
          score,
          outcome: 'completed',
          stats: [
            { label: 'Score', value: String(score) },
            { label: 'Accuracy', value: `${accuracy}%` },
            { label: 'Max Combo', value: `x${Math.max(1, bestCombo)}` },
          ],
        });
        return;
      }

      spawnTimer -= simDt;
      if (spawnTimer <= 0) {
        spawnDisc();
        const ramp = Math.min(1, (45 - timeLeft) / 40);
        spawnTimer = 1.05 - ramp * 0.45 + Math.random() * 0.3;
      }

      const gravity = 155;
      for (let i = discs.length - 1; i >= 0; i--) {
        const d = discs[i];
        d.prevX = d.x;
        d.prevY = d.y;

        if (d.flashTimer > 0) d.flashTimer = Math.max(0, d.flashTimer - dt);

        if (d.koTimer > 0) {
          d.koTimer -= dt;
          if (d.koTimer <= 0) {
            discs.splice(i, 1);
          }
          continue;
        }

        d.vy += gravity * simDt;
        d.x += d.vx * simDt;
        d.y += d.vy * simDt;
        d.rotation += d.spin * simDt;

        // Gentle vertical bounce off floor horizon so discs stay in playfield
        if (d.y > height * 0.84 && d.vy > 0) {
          d.vy *= -0.78;
          d.y = height * 0.84;
        }

        if (d.x < -90 || d.x > width + 90 || d.y > height + 90) {
          discs.splice(i, 1);
        }
      }

      for (let i = floaters.length - 1; i >= 0; i--) {
        const f = floaters[i];
        f.life -= dt;
        f.y += f.vy * dt;
        if (f.life <= 0) {
          floaters.splice(i, 1);
        }
      }

      ctx.fx.update(dt);
      syncHud();
    },

    render(ctx2d: CanvasRenderingContext2D, alpha: number) {
      const { width, height } = ctx.getSize();

      ctx2d.save();
      ctx2d.fillStyle = '#0C0D10';
      ctx2d.fillRect(0, 0, width, height);

      ctx.fx.applyShake(ctx2d, width, height);

      // Subtle architectural range grid
      ctx2d.strokeStyle = slowMoTimer > 0 ? 'rgba(245, 158, 11, 0.11)' : 'rgba(255, 255, 255, 0.045)';
      ctx2d.lineWidth = 1;
      const horizonY = height * 0.84;
      ctx2d.beginPath();
      ctx2d.moveTo(0, horizonY);
      ctx2d.lineTo(width, horizonY);
      ctx2d.stroke();

      const step = Math.max(90, Math.round(width / 10));
      for (let x = step; x < width; x += step) {
        ctx2d.beginPath();
        ctx2d.moveTo(x, height * 0.14);
        ctx2d.lineTo(x, horizonY);
        ctx2d.stroke();
      }

      // Render discs
      for (const d of discs) {
        const rx = d.prevX + (d.x - d.prevX) * alpha;
        const ry = d.prevY + (d.y - d.prevY) * alpha;

        ctx2d.save();
        ctx2d.translate(rx, ry);

        if (d.koTimer > 0) {
          const t = Math.max(0, d.koTimer / 0.26);
          ctx2d.globalAlpha = t;
          ctx2d.scale(1 + (1 - t) * 0.6, 1 + (1 - t) * 0.6);
        }

        ctx2d.rotate(d.rotation);

        const fill =
          d.flashTimer > 0
            ? '#FFFFFF'
            : d.kind === 'gold'
              ? '#FDE047'
              : d.kind === 'armored'
                ? '#38BDF8'
                : d.kind === 'decoy'
                  ? '#EF4444'
                  : '#F59E0B';

        // Outer ring
        ctx2d.fillStyle = '#181A20';
        ctx2d.beginPath();
        ctx2d.arc(0, 0, d.radius, 0, Math.PI * 2);
        ctx2d.fill();

        ctx2d.lineWidth = d.kind === 'armored' && d.hp === 2 ? 4 : 3;
        ctx2d.strokeStyle = fill;
        ctx2d.stroke();

        // Inner bullseye / pattern
        ctx2d.fillStyle = fill;
        if (d.kind === 'decoy') {
          // Cross mark for hazard decoy
          ctx2d.lineWidth = 3;
          ctx2d.beginPath();
          ctx2d.moveTo(-8, -8);
          ctx2d.lineTo(8, 8);
          ctx2d.moveTo(8, -8);
          ctx2d.lineTo(-8, 8);
          ctx2d.stroke();
        } else {
          ctx2d.beginPath();
          ctx2d.arc(0, 0, d.radius * 0.42, 0, Math.PI * 2);
          ctx2d.fill();
        }

        ctx2d.restore();
      }

      // Render particles
      ctx.fx.render(ctx2d);

      // Floating score popups
      ctx2d.font = '600 16px "JetBrains Mono", monospace';
      ctx2d.textAlign = 'center';
      for (const f of floaters) {
        ctx2d.globalAlpha = Math.max(0, f.life / f.maxLife);
        ctx2d.fillStyle = f.color;
        ctx2d.fillText(f.text, f.x, f.y);
      }
      ctx2d.globalAlpha = 1;

      // Aim reticle
      const rx = pointerX * width;
      const ry = pointerY * height;
      const spread = 14 + recoilScale * 10;

      ctx2d.save();
      ctx2d.translate(rx, ry);
      ctx2d.strokeStyle = '#F4F4F5';
      ctx2d.lineWidth = 2;

      ctx2d.beginPath();
      ctx2d.arc(0, 0, spread, 0, Math.PI * 2);
      ctx2d.stroke();

      ctx2d.strokeStyle = '#F59E0B';
      ctx2d.beginPath();
      ctx2d.moveTo(-spread - 6, 0);
      ctx2d.lineTo(-spread + 4, 0);
      ctx2d.moveTo(spread - 4, 0);
      ctx2d.lineTo(spread + 6, 0);
      ctx2d.moveTo(0, -spread - 6);
      ctx2d.lineTo(0, -spread + 4);
      ctx2d.moveTo(0, spread - 4);
      ctx2d.lineTo(0, spread + 6);
      ctx2d.stroke();

      ctx2d.fillStyle = '#F59E0B';
      ctx2d.beginPath();
      ctx2d.arc(0, 0, 2.5, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.restore();

      ctx2d.restore();
    },

    pause() {
      paused = true;
    },

    resume() {
      paused = false;
      prevPrimary = false;
      prevSecondary = false;
    },

    destroy() {
      discs.length = 0;
      floaters.length = 0;
      ctx.fx.clear();
    },
  };
}
