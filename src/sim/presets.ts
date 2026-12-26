import type { SimParams } from './simulate.ts';

/**
 * Paper stiffness choices in the app. "Flexible" is Origami Simulator's
 * default balance; "stiff" and "rigid" make the faces 10× and 100× stiffer
 * relative to the creases, which brings rigidly foldable patterns closer to
 * their exact motion (docs/SIMULATION.md has the numbers).
 */
export const STIFFNESS_PRESETS: Record<'flexible' | 'stiff' | 'rigid', SimParams> = {
  flexible: { axial: 20, crease: 0.7, facet: 0.2, damping: 0.45 },
  stiff: { axial: 200, crease: 0.7, facet: 7, damping: 0.5 },
  rigid: { axial: 2000, crease: 0.7, facet: 70, damping: 0.5 },
};
