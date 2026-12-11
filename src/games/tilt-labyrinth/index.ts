import type { InputState } from '../../core/input';
import type { GameContext, GameInstance } from '../types';
import {
  BALL_RADIUS,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  LABYRINTH_STAGES,
  getGateRect,
  resolveCircleRectCollision,
  type BallState,
} from './levels';

export function createTiltLabyrinthGame(): GameInstance {
  let ctx: GameContext;
  let stageIdx = 0;
  let score = 0;
  let lives = 3;
  let stageElapsed = 0;
  let totalElapsed = 0;
  let hopTimer = 0;
  let hopCooldown = 0;
  let flashTimer = 0;
  let prevPrimary = false;
  let paused = false;
  let ended = false;
  let lastHudKey = '';

  const ball: BallState = { x: 0, y: 0, vx: 0, vy: 0 };
  let prevBallX = 0;
  let prevBallY = 0;
  let collectedStars: boolean[] = [];
  let currentRoll = 0;
  let currentPitch = 0;

  function loadStage(index: number): void {
    stageIdx = index;
    const stage = LABYRINTH_STAGES[stageIdx];
    ball.x = stage.spawn.x;
    ball.y = stage.spawn.y;
    ball.vx = 0;
    ball.vy = 0;
    prevBallX = ball.x;
    prevBallY = ball.y;
    stageElapsed = 0;
    hopTimer = 0;
    hopCooldown = 0;
    collectedStars = stage.stars.map(() => false);
    syncHud(true);
  }

  function syncHud(force = false): void {
    const stage = LABYRINTH_STAGES[stageIdx];
    const sec = Math.floor(totalElapsed);
    const key = `${score}|${stageIdx}|${lives}|${sec}|${hopCooldown <= 0 ? 1 : 0}`;
    if (!force && key === lastHudKey) return;
    lastHudKey = key;

    ctx.setHud({
      score,
      metrics: [
        { label: 'Course', value: `${stageIdx + 1}/${LABYRINTH_STAGES.length}` },
        { label: 'Lives', value: String(lives) },
        { label: 'Hop', value: hopCooldown <= 0 ? 'Ready' : `${hopCooldown.toFixed(1)}s` },
      ],
      hint: `${stage.name} · Tilt / WASD to Roll · Primary Hop · Secondary Brake`,
    });
  }

  function getBoardTransform(width: number, height: number) {
    const padX = 48;
    const padY = 86;
    const availW = Math.max(200, width - padX * 2);
    const availH = Math.max(200, height - padY * 2);
    const scale = Math.min(availW / BOARD_WIDTH, availH / BOARD_HEIGHT);
    const offsetX = (width - BOARD_WIDTH * scale) * 0.5;
    const offsetY = (height - BOARD_HEIGHT * scale) * 0.5 + 8;
    return { scale, offsetX, offsetY };
  }

  function boardToScreen(bx: number, by: number): { x: number; y: number } {
    const { width, height } = ctx.getSize();
    const t = getBoardTransform(width, height);
    return {
      x: t.offsetX + bx * t.scale,
      y: t.offsetY + by * t.scale,
    };
  }

  return {
    init(context: GameContext) {
      ctx = context;
      score = 0;
      lives = 3;
      totalElapsed = 0;
      flashTimer = 0;
      prevPrimary = false;
      paused = false;
      ended = false;
      loadStage(0);
    },

    update(dt: number, input: InputState) {
      if (paused || ended) return;

      const stage = LABYRINTH_STAGES[stageIdx];
      stageElapsed += dt;
      totalElapsed += dt;
      if (flashTimer > 0) flashTimer = Math.max(0, flashTimer - dt);
      if (hopTimer > 0) hopTimer = Math.max(0, hopTimer - dt);
      if (hopCooldown > 0) hopCooldown = Math.max(0, hopCooldown - dt);

      currentRoll = input.tilt.roll;
      currentPitch = input.tilt.pitch;

      const justPrimary = input.buttons.primary && !prevPrimary;
      prevPrimary = input.buttons.primary;

      if (justPrimary && hopCooldown <= 0) {
        hopTimer = 0.52;
        hopCooldown = 2.0;
        const pos = boardToScreen(ball.x, ball.y);
        ctx.fx.burst({ x: pos.x, y: pos.y, count: 10, color: '#F59E0B', speedMax: 160, gravity: 0 });
        ctx.audio.tone({ freq: 290, freqEnd: 560, duration: 0.14, type: 'triangle', gain: 0.18 });
        ctx.haptic(16);
      }

      prevBallX = ball.x;
      prevBallY = ball.y;

      const accel = 1350;
      ball.vx += currentRoll * accel * dt;
      ball.vy += currentPitch * accel * dt;

      // Secondary button applies magnetic brake
      const damping = input.buttons.secondary ? Math.exp(-8.5 * dt) : Math.exp(-2.1 * dt);
      ball.vx *= damping;
      ball.vy *= damping;

      // Clamp max speed
      const maxSpeed = 620;
      const speed = Math.hypot(ball.vx, ball.vy);
      if (speed > maxSpeed) {
        ball.vx = (ball.vx / speed) * maxSpeed;
        ball.vy = (ball.vy / speed) * maxSpeed;
      }

      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;

      // Outer border walls (20px thick inside board)
      const border = 20;
      if (ball.x - BALL_RADIUS < border) {
        ball.x = border + BALL_RADIUS;
        if (ball.vx < -40) ctx.audio.tone({ freq: 180, duration: 0.05, gain: 0.07 });
        ball.vx = Math.abs(ball.vx) * 0.52;
      } else if (ball.x + BALL_RADIUS > BOARD_WIDTH - border) {
        ball.x = BOARD_WIDTH - border - BALL_RADIUS;
        if (ball.vx > 40) ctx.audio.tone({ freq: 180, duration: 0.05, gain: 0.07 });
        ball.vx = -Math.abs(ball.vx) * 0.52;
      }
      if (ball.y - BALL_RADIUS < border) {
        ball.y = border + BALL_RADIUS;
        if (ball.vy < -40) ctx.audio.tone({ freq: 180, duration: 0.05, gain: 0.07 });
        ball.vy = Math.abs(ball.vy) * 0.52;
      } else if (ball.y + BALL_RADIUS > BOARD_HEIGHT - border) {
        ball.y = BOARD_HEIGHT - border - BALL_RADIUS;
        if (ball.vy > 40) ctx.audio.tone({ freq: 180, duration: 0.05, gain: 0.07 });
        ball.vy = -Math.abs(ball.vy) * 0.52;
      }

      // Static walls and moving gates (when not hopping over short gates? Walls always block; hopping clears hazards!)
      for (const wall of stage.walls) {
        if (resolveCircleRectCollision(ball, wall, BALL_RADIUS, 0.5)) {
          if (Math.hypot(ball.vx, ball.vy) > 95) {
            ctx.audio.tone({ freq: 210, duration: 0.05, gain: 0.08, pitchJitter: 0.1 });
            ctx.haptic(8);
          }
        }
      }

      for (const gate of stage.gates) {
        const rect = getGateRect(gate, stageElapsed);
        if (resolveCircleRectCollision(ball, rect, BALL_RADIUS, 0.55)) {
          ctx.audio.tone({ freq: 240, duration: 0.06, gain: 0.1 });
          ctx.haptic(12);
        }
      }

      // Bumpers
      for (const b of stage.bumpers) {
        const dx = ball.x - b.x;
        const dy = ball.y - b.y;
        const minDist = BALL_RADIUS + b.r;
        const dist = Math.hypot(dx, dy);
        if (dist < minDist && dist > 0.001) {
          const nx = dx / dist;
          const ny = dy / dist;
          ball.x = b.x + nx * minDist;
          ball.y = b.y + ny * minDist;
          ball.vx = nx * 460;
          ball.vy = ny * 460;
          const pos = boardToScreen(b.x, b.y);
          ctx.fx.addTrauma(0.2);
          ctx.fx.burst({ x: pos.x, y: pos.y, count: 12, color: '#F59E0B', speedMax: 220, gravity: 0 });
          ctx.audio.tone({ freq: 520, freqEnd: 780, duration: 0.09, type: 'triangle', gain: 0.18 });
          ctx.haptic(22);
          score += 25;
        }
      }

      // Stars
      for (let i = 0; i < stage.stars.length; i++) {
        if (collectedStars[i]) continue;
        const s = stage.stars[i];
        const dist = Math.hypot(ball.x - s.x, ball.y - s.y);
        if (dist < BALL_RADIUS + s.r + 4) {
          collectedStars[i] = true;
          score += 150;
          const pos = boardToScreen(s.x, s.y);
          ctx.fx.burst({ x: pos.x, y: pos.y, count: 14, color: '#FDE047', speedMax: 220, gravity: 0 });
          ctx.audio.chord([659.3, 880], 0.16, 0.14);
          ctx.haptic([16, 20, 24]);
        }
      }

      // Hazards (hopping clears hazard pits!)
      if (hopTimer <= 0) {
        for (const h of stage.hazards) {
          const dist = Math.hypot(ball.x - h.x, ball.y - h.y);
          if (dist < h.r + BALL_RADIUS * 0.4) {
            lives -= 1;
            flashTimer = 0.25;
            const pos = boardToScreen(h.x, h.y);
            ctx.fx.addTrauma(0.45);
            ctx.fx.burst({ x: pos.x, y: pos.y, count: 18, color: '#EF4444', speedMax: 260, gravity: 0 });
            ctx.audio.tone({ freq: 240, freqEnd: 85, duration: 0.26, type: 'sawtooth', gain: 0.22 });
            ctx.haptic([45, 35, 45]);

            if (lives <= 0) {
              ended = true;
              ctx.end({
                score,
                outcome: 'gameover',
                stats: [
                  { label: 'Score', value: String(score) },
                  { label: 'Course', value: `${stageIdx + 1}/${LABYRINTH_STAGES.length}` },
                  { label: 'Time', value: `${Math.round(totalElapsed)}s` },
                ],
              });
              return;
            }

            ball.x = stage.spawn.x;
            ball.y = stage.spawn.y;
            ball.vx = 0;
            ball.vy = 0;
            prevBallX = ball.x;
            prevBallY = ball.y;
            break;
          }
        }
      }

      // Goal portal
      const goalDist = Math.hypot(ball.x - stage.goal.x, ball.y - stage.goal.y);
      if (goalDist < stage.goal.r + BALL_RADIUS * 0.35) {
        const timeBonus = Math.max(100, Math.round(600 - stageElapsed * 15));
        score += 300 + timeBonus;
        const pos = boardToScreen(stage.goal.x, stage.goal.y);
        ctx.fx.burst({ x: pos.x, y: pos.y, count: 24, color: '#10B981', speedMax: 280, gravity: 0 });
        ctx.audio.chord([523.3, 659.3, 784, 1046.5], 0.24, 0.14);
        ctx.haptic([25, 30, 50]);

        if (stageIdx + 1 < LABYRINTH_STAGES.length) {
          loadStage(stageIdx + 1);
        } else {
          ended = true;
          ctx.end({
            score,
            outcome: 'victory',
            stats: [
              { label: 'Score', value: String(score) },
              { label: 'Time', value: `${Math.round(totalElapsed)}s` },
              { label: 'Lives Left', value: String(lives) },
            ],
          });
          return;
        }
      }

      ctx.fx.update(dt);
      syncHud();
    },

    render(ctx2d: CanvasRenderingContext2D, alpha: number) {
      const { width, height } = ctx.getSize();
      const stage = LABYRINTH_STAGES[stageIdx];
      const { scale, offsetX, offsetY } = getBoardTransform(width, height);

      ctx2d.save();
      ctx2d.fillStyle = '#0C0D10';
      ctx2d.fillRect(0, 0, width, height);

      ctx.fx.applyShake(ctx2d, width, height);

      ctx2d.save();
      ctx2d.translate(offsetX, offsetY);
      ctx2d.scale(scale, scale);

      // Board surface
      ctx2d.fillStyle = flashTimer > 0 ? '#231416' : '#14161B';
      ctx2d.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

      // Subtle grid on board
      ctx2d.strokeStyle = 'rgba(255,255,255,0.03)';
      ctx2d.lineWidth = 1;
      for (let gx = 60; gx < BOARD_WIDTH; gx += 60) {
        ctx2d.beginPath();
        ctx2d.moveTo(gx, 20);
        ctx2d.lineTo(gx, BOARD_HEIGHT - 20);
        ctx2d.stroke();
      }
      for (let gy = 60; gy < BOARD_HEIGHT; gy += 60) {
        ctx2d.beginPath();
        ctx2d.moveTo(20, gy);
        ctx2d.lineTo(BOARD_WIDTH - 20, gy);
        ctx2d.stroke();
      }

      // Board border frame
      ctx2d.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx2d.lineWidth = 20;
      ctx2d.strokeRect(10, 10, BOARD_WIDTH - 20, BOARD_HEIGHT - 20);

      // Live tilt vector indicator around spawn / rim
      ctx2d.fillStyle = 'rgba(245, 158, 11, 0.22)';
      ctx2d.beginPath();
      ctx2d.arc(
        BOARD_WIDTH * 0.5 + currentRoll * 28,
        BOARD_HEIGHT * 0.5 + currentPitch * 28,
        8,
        0,
        Math.PI * 2,
      );
      ctx2d.fill();

      // Goal vortex
      const pulse = 1 + Math.sin(stageElapsed * 4) * 0.08;
      ctx2d.fillStyle = 'rgba(16, 185, 129, 0.16)';
      ctx2d.beginPath();
      ctx2d.arc(stage.goal.x, stage.goal.y, stage.goal.r * 1.25 * pulse, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.strokeStyle = '#10B981';
      ctx2d.lineWidth = 3;
      ctx2d.beginPath();
      ctx2d.arc(stage.goal.x, stage.goal.y, stage.goal.r, 0, Math.PI * 2);
      ctx2d.stroke();

      // Hazards
      for (const h of stage.hazards) {
        ctx2d.fillStyle = '#090A0D';
        ctx2d.beginPath();
        ctx2d.arc(h.x, h.y, h.r, 0, Math.PI * 2);
        ctx2d.fill();
        ctx2d.strokeStyle = '#EF4444';
        ctx2d.lineWidth = 2.5;
        ctx2d.stroke();
      }

      // Bumpers
      for (const b of stage.bumpers) {
        ctx2d.fillStyle = '#272013';
        ctx2d.beginPath();
        ctx2d.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx2d.fill();
        ctx2d.strokeStyle = '#F59E0B';
        ctx2d.lineWidth = 3;
        ctx2d.stroke();
      }

      // Stars
      for (let i = 0; i < stage.stars.length; i++) {
        if (collectedStars[i]) continue;
        const s = stage.stars[i];
        ctx2d.save();
        ctx2d.translate(s.x, s.y);
        ctx2d.rotate(stageElapsed * 2.2 + i);
        ctx2d.fillStyle = '#FDE047';
        ctx2d.fillRect(-8, -8, 16, 16);
        ctx2d.restore();
      }

      // Walls
      ctx2d.fillStyle = '#272A34';
      ctx2d.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx2d.lineWidth = 2;
      for (const w of stage.walls) {
        ctx2d.fillRect(w.x, w.y, w.w, w.h);
        ctx2d.strokeRect(w.x, w.y, w.w, w.h);
      }

      // Moving gates
      ctx2d.fillStyle = '#F59E0B';
      for (const g of stage.gates) {
        const rect = getGateRect(g, stageElapsed);
        ctx2d.fillRect(rect.x, rect.y, rect.w, rect.h);
      }

      // Marble ball
      const rx = prevBallX + (ball.x - prevBallX) * alpha;
      const ry = prevBallY + (ball.y - prevBallY) * alpha;
      const hopScale = hopTimer > 0 ? 1 + Math.sin((hopTimer / 0.52) * Math.PI) * 0.42 : 1;

      // Shadow
      ctx2d.fillStyle = 'rgba(0,0,0,0.45)';
      ctx2d.beginPath();
      ctx2d.arc(rx + 4, ry + 6 + (hopScale - 1) * 18, BALL_RADIUS, 0, Math.PI * 2);
      ctx2d.fill();

      // Ball body
      ctx2d.save();
      ctx2d.translate(rx, ry);
      ctx2d.scale(hopScale, hopScale);
      ctx2d.fillStyle = '#F4F4F5';
      ctx2d.beginPath();
      ctx2d.arc(0, 0, BALL_RADIUS, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.strokeStyle = hopTimer > 0 ? '#F59E0B' : '#A1A1AA';
      ctx2d.lineWidth = 2.5;
      ctx2d.stroke();
      ctx2d.fillStyle = '#F59E0B';
      ctx2d.beginPath();
      ctx2d.arc(-4, -4, 4, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.restore();

      ctx2d.restore(); // end board transform

      ctx.fx.render(ctx2d);
      ctx2d.restore();
    },

    pause() {
      paused = true;
    },

    resume() {
      paused = false;
      prevPrimary = false;
    },

    destroy() {
      ctx.fx.clear();
    },
  };
}
