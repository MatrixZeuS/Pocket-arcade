import type { ComingSoonDescriptor, GameDescriptor } from './types';

export const GAMES_REGISTRY: GameDescriptor[] = [
  {
    id: 'target-range',
    title: 'Target Range',
    blurb: 'Track flying discs, chain combos, and trigger slow-motion focus before the clock runs out.',
    inputProfile: 'aim',
    load: async () => {
      const mod = await import('./target-range/index');
      return mod.createTargetRangeGame();
    },
  },
  {
    id: 'tilt-labyrinth',
    title: 'Tilt Labyrinth',
    blurb: 'Tip the board to guide the steel marble through bumpers, gates, and star runs.',
    inputProfile: 'tilt',
    load: async () => {
      const mod = await import('./tilt-labyrinth/index');
      return mod.createTiltLabyrinthGame();
    },
  },
  {
    id: 'starlight-defender',
    title: 'Starlight Defender',
    blurb: 'Aim the orbital turret and fire shockwaves to hold back waves closing on the core.',
    inputProfile: 'aim',
    load: async () => {
      const mod = await import('./starlight-defender/index');
      return mod.createStarlightDefenderGame();
    },
  },
  {
    id: 'pointer-test',
    title: 'Pointer Test',
    blurb: 'Verify pointer tracking, button states, tilt balance, and connection latency.',
    inputProfile: 'aim',
    devOnly: true,
    load: async () => {
      const mod = await import('./pointer-test/index');
      return mod.createPointerTestGame();
    },
  },
];

export const COMING_SOON_GAMES: ComingSoonDescriptor[] = [
  {
    id: 'paper-plane-office',
    title: 'Paper Plane Office',
    blurb: 'Bank through cubicle thermals and land on the boss’s desk.',
    inputProfile: 'tilt',
  },
  {
    id: 'fishing',
    title: 'Fishing',
    blurb: 'Cast your line out to the dock buoys and reel against the current.',
    inputProfile: 'flick',
  },
  {
    id: 'steady-hands',
    title: 'Steady Hands',
    blurb: 'Thread a charged loop along a twisting wire without a single spark.',
    inputProfile: 'twist',
  },
];
