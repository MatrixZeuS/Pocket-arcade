export interface RectWall {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MovingGate {
  x: number;
  y: number;
  w: number;
  h: number;
  axis: 'x' | 'y';
  range: number;
  speed: number;
  phase: number;
}

export interface CircleFeature {
  x: number;
  y: number;
  r: number;
}

export interface LabyrinthStage {
  name: string;
  spawn: { x: number; y: number };
  goal: CircleFeature;
  walls: RectWall[];
  gates: MovingGate[];
  hazards: CircleFeature[];
  bumpers: CircleFeature[];
  stars: CircleFeature[];
}

export const BOARD_WIDTH = 960;
export const BOARD_HEIGHT = 580;
export const BALL_RADIUS = 16;

export const LABYRINTH_STAGES: LabyrinthStage[] = [
  {
    name: 'Warm-Up Switchback',
    spawn: { x: 90, y: 100 },
    goal: { x: 870, y: 480, r: 28 },
    walls: [
      { x: 220, y: 20, w: 28, h: 400 },
      { x: 460, y: 160, w: 28, h: 400 },
      { x: 700, y: 20, w: 28, h: 390 },
    ],
    gates: [],
    hazards: [
      { x: 340, y: 130, r: 26 },
      { x: 585, y: 440, r: 26 },
    ],
    bumpers: [
      { x: 340, y: 390, r: 24 },
      { x: 585, y: 190, r: 24 },
    ],
    stars: [
      { x: 115, y: 480, r: 14 },
      { x: 340, y: 270, r: 14 },
      { x: 585, y: 315, r: 14 },
      { x: 840, y: 110, r: 14 },
    ],
  },
  {
    name: 'Pendulum Foundry',
    spawn: { x: 90, y: 290 },
    goal: { x: 870, y: 290, r: 28 },
    walls: [
      { x: 240, y: 140, w: 26, h: 300 },
      { x: 470, y: 20, w: 26, h: 200 },
      { x: 470, y: 360, w: 26, h: 200 },
      { x: 700, y: 140, w: 26, h: 300 },
    ],
    gates: [
      { x: 472, y: 260, w: 22, h: 75, axis: 'y', range: 55, speed: 2.0, phase: 0 },
    ],
    hazards: [
      { x: 360, y: 95, r: 26 },
      { x: 360, y: 485, r: 26 },
      { x: 600, y: 95, r: 26 },
      { x: 600, y: 485, r: 26 },
    ],
    bumpers: [
      { x: 355, y: 290, r: 26 },
      { x: 605, y: 290, r: 26 },
    ],
    stars: [
      { x: 140, y: 80, r: 14 },
      { x: 140, y: 500, r: 14 },
      { x: 590, y: 210, r: 14 },
      { x: 840, y: 90, r: 14 },
    ],
  },
  {
    name: 'Chrono Vault',
    spawn: { x: 85, y: 495 },
    goal: { x: 875, y: 90, r: 28 },
    walls: [
      { x: 20, y: 390, w: 320, h: 24 },
      { x: 200, y: 190, w: 340, h: 24 },
      { x: 480, y: 390, w: 320, h: 24 },
      { x: 680, y: 190, w: 260, h: 24 },
    ],
    gates: [
      { x: 380, y: 290, w: 120, h: 22, axis: 'x', range: 110, speed: 2.3, phase: 0.8 },
      { x: 560, y: 95, w: 22, h: 90, axis: 'y', range: 55, speed: 2.5, phase: 2.1 },
    ],
    hazards: [
      { x: 110, y: 295, r: 26 },
      { x: 310, y: 95, r: 26 },
      { x: 615, y: 495, r: 26 },
      { x: 855, y: 295, r: 26 },
    ],
    bumpers: [
      { x: 420, y: 495, r: 22 },
      { x: 260, y: 295, r: 22 },
      { x: 750, y: 95, r: 22 },
    ],
    stars: [
      { x: 85, y: 90, r: 14 },
      { x: 470, y: 90, r: 14 },
      { x: 760, y: 495, r: 14 },
      { x: 875, y: 495, r: 14 },
    ],
  },
];

export interface BallState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export function resolveCircleRectCollision(ball: BallState, rect: RectWall, radius: number, bounce = 0.45): boolean {
  const closestX = Math.max(rect.x, Math.min(ball.x, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(ball.y, rect.y + rect.h));
  const dx = ball.x - closestX;
  const dy = ball.y - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= radius * radius) return false;

  const dist = Math.sqrt(distSq);
  let nx = 0;
  let ny = 0;
  let overlap = 0;

  if (dist > 0.0001) {
    nx = dx / dist;
    ny = dy / dist;
    overlap = radius - dist;
  } else {
    // Center is inside rect; push out along shortest axis
    const leftPen = ball.x - rect.x;
    const rightPen = rect.x + rect.w - ball.x;
    const topPen = ball.y - rect.y;
    const bottomPen = rect.y + rect.h - ball.y;
    const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
    if (minPen === leftPen) {
      nx = -1;
      overlap = leftPen + radius;
    } else if (minPen === rightPen) {
      nx = 1;
      overlap = rightPen + radius;
    } else if (minPen === topPen) {
      ny = -1;
      overlap = topPen + radius;
    } else {
      ny = 1;
      overlap = bottomPen + radius;
    }
  }

  ball.x += nx * overlap;
  ball.y += ny * overlap;

  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    ball.vx -= (1 + bounce) * vn * nx;
    ball.vy -= (1 + bounce) * vn * ny;
  }
  return true;
}

export function getGateRect(gate: MovingGate, elapsed: number): RectWall {
  const offset = Math.sin(elapsed * gate.speed + gate.phase) * gate.range;
  return {
    x: gate.x + (gate.axis === 'x' ? offset : 0),
    y: gate.y + (gate.axis === 'y' ? offset : 0),
    w: gate.w,
    h: gate.h,
  };
}
