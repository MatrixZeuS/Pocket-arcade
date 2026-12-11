import type { InputState } from '../../core/input';
import type { GameContext, GameInstance } from '../types';

export function createPointerTestGame(): GameInstance {
  let ctx: GameContext;
  let pointerX = 0.5;
  let pointerY = 0.5;
  let pointerActive = false;
  let primary = false;
  let secondary = false;
  let roll = 0;
  let pitch = 0;
  let paused = false;
  const trail: Array<{ x: number; y: number }> = [];

  return {
    init(context: GameContext) {
      ctx = context;
      trail.length = 0;
      ctx.setHud({
        score: 0,
        metrics: [
          { label: 'Mode', value: 'Dev Diagnostics' },
        ],
        hint: 'Press R to Re-center · Primary/Secondary test buttons · Tilt tests bars',
      });
    },

    update(_dt: number, input: InputState) {
      if (paused) return;
      pointerX = input.pointer.x;
      pointerY = input.pointer.y;
      pointerActive = input.pointer.active;
      primary = input.buttons.primary;
      secondary = input.buttons.secondary;
      roll = input.tilt.roll;
      pitch = input.tilt.pitch;

      trail.push({ x: pointerX, y: pointerY });
      if (trail.length > 22) trail.shift();
    },

    render(ctx2d: CanvasRenderingContext2D) {
      const { width, height } = ctx.getSize();
      const diag = ctx.getDiagnostics?.() ?? { sourceLabel: 'Unknown', latencyMs: null };

      ctx2d.fillStyle = '#0C0D10';
      ctx2d.fillRect(0, 0, width, height);

      // Calibration center cross
      ctx2d.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx2d.lineWidth = 1;
      ctx2d.beginPath();
      ctx2d.moveTo(width * 0.5, 0);
      ctx2d.lineTo(width * 0.5, height);
      ctx2d.moveTo(0, height * 0.5);
      ctx2d.lineTo(width, height * 0.5);
      ctx2d.stroke();

      // Safe zone frame
      ctx2d.strokeRect(48, 84, width - 96, height - 168);

      // Trail
      for (let i = 0; i < trail.length; i++) {
        const pt = trail[i];
        const alpha = ((i + 1) / trail.length) * 0.35;
        ctx2d.fillStyle = `rgba(245, 158, 11, ${alpha})`;
        ctx2d.beginPath();
        ctx2d.arc(pt.x * width, pt.y * height, 4, 0, Math.PI * 2);
        ctx2d.fill();
      }

      // Pointer dot
      const dotX = pointerX * width;
      const dotY = pointerY * height;
      const dotColor =
        primary && secondary
          ? '#10B981'
          : primary
            ? '#F59E0B'
            : secondary
              ? '#38BDF8'
              : '#F4F4F5';

      ctx2d.save();
      ctx2d.translate(dotX, dotY);
      if (primary || secondary) {
        ctx2d.strokeStyle = dotColor;
        ctx2d.lineWidth = 2;
        ctx2d.beginPath();
        ctx2d.arc(0, 0, 26, 0, Math.PI * 2);
        ctx2d.stroke();
      }
      ctx2d.fillStyle = dotColor;
      ctx2d.beginPath();
      ctx2d.arc(0, 0, 12, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.restore();

      // Tilt balance bars at bottom-center (clear of bottom HUD bar)
      const barW = Math.min(320, width * 0.55);
      const barH = 12;
      const barX = (width - barW) * 0.5;
      const barY = height - 118;

      ctx2d.fillStyle = '#181A20';
      ctx2d.fillRect(barX, barY, barW, barH);
      ctx2d.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx2d.strokeRect(barX, barY, barW, barH);

      // Center tick
      ctx2d.fillStyle = 'rgba(255,255,255,0.35)';
      ctx2d.fillRect(width * 0.5 - 1, barY - 4, 2, barH + 8);

      // Roll marker
      const markerX = barX + ((roll + 1) * 0.5) * barW;
      ctx2d.fillStyle = '#F59E0B';
      ctx2d.fillRect(markerX - 6, barY - 3, 12, barH + 6);

      // Pitch vertical bar
      const pBarH = 110;
      const pBarX = barX + barW + 24;
      const pBarY = barY - pBarH + barH;
      ctx2d.fillStyle = '#181A20';
      ctx2d.fillRect(pBarX, pBarY, 12, pBarH);
      ctx2d.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx2d.strokeRect(pBarX, pBarY, 12, pBarH);
      const markerY = pBarY + ((pitch + 1) * 0.5) * pBarH;
      ctx2d.fillStyle = '#38BDF8';
      ctx2d.fillRect(pBarX - 3, markerY - 5, 18, 10);

      // Diagnostic text readout positioned cleanly above bottom HUD bar
      ctx2d.fillStyle = '#A1A1AA';
      ctx2d.font = '500 13px "JetBrains Mono", monospace';
      ctx2d.textAlign = 'left';
      const lines = [
        `SOURCE   ${diag.sourceLabel}`,
        `LATENCY  ${diag.latencyMs !== null ? `${diag.latencyMs} ms` : 'N/A (local)'}`,
        `POINTER  x=${pointerX.toFixed(3)}  y=${pointerY.toFixed(3)}  active=${pointerActive}`,
        `BUTTONS  primary=${primary ? 'DOWN' : 'UP'}  secondary=${secondary ? 'DOWN' : 'UP'}`,
        `TILT     roll=${roll.toFixed(2)}  pitch=${pitch.toFixed(2)}`,
      ];
      lines.forEach((line, idx) => {
        ctx2d.fillText(line, 48, height - 196 + idx * 20);
      });
    },

    pause() {
      paused = true;
    },

    resume() {
      paused = false;
    },

    destroy() {
      trail.length = 0;
    },
  };
}
