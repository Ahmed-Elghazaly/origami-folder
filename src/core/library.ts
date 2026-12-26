/**
 * The pattern library: each entry says who made it, where the file came
 * from, and what the engine should find. tests/patterns.test.ts checks every
 * expectation, and docs/PATTERNS.md records how each was verified.
 */
import craneJson from '../patterns/crane.json';
import badTwistJson from '../patterns/bad-twist.json';
import type { CreasePattern } from './cp.ts';
import { parseFold } from './io.ts';
import * as P from './patterns.ts';

export interface LibraryEntry {
  id: string;
  title: string;
  /** Who designed it. */
  credit: string;
  /** Where the coordinates came from. */
  source: string;
  blurb: string;
  build: () => CreasePattern;
  /** What the analysis should find. */
  expect: { verdict: 'flat-foldable' | 'not-flat-foldable'; states?: string; reason?: string };
  group: 'Traditional' | 'Tessellations and twists' | 'Single vertices' | 'Can’t fold flat';
  /** Paper stiffness that suits the 3D view (rigidly foldable patterns use rigid panels). */
  paper?: 'flexible' | 'stiff' | 'rigid';
}

const fold = (json: unknown): (() => CreasePattern) => {
  const text = JSON.stringify(json);
  return () => parseFold(text).cp;
};

export const LIBRARY: LibraryEntry[] = [
  {
    id: 'half',
    title: 'Fold in half',
    credit: 'Everyone',
    source: 'Built from its geometry in src/core/patterns.ts',
    blurb: 'One valley fold. The simplest flat fold there is.',
    build: P.halfFold,
    expect: { verdict: 'flat-foldable', states: '1' },
    group: 'Traditional',
  },
  {
    id: 'square-base',
    title: 'Square base',
    credit: 'Traditional',
    source: 'Built from its geometry in src/core/patterns.ts',
    blurb:
      'Also called the preliminary base. In the flat base only one diagonal is folded; the other diagonal is a pre-crease that ends up flat.',
    build: () => P.squareBase(),
    expect: { verdict: 'flat-foldable', states: '1' },
    group: 'Traditional',
  },
  {
    id: 'waterbomb-base',
    title: 'Waterbomb base',
    credit: 'Traditional',
    source: 'Built from its geometry in src/core/patterns.ts',
    blurb: 'The square base turned inside out: diagonals are mountains, one midline is a valley.',
    build: () => P.waterbombBase(),
    expect: { verdict: 'flat-foldable', states: '1' },
    group: 'Traditional',
  },
  {
    id: 'bird-base',
    title: 'Bird base',
    credit: 'Traditional',
    source: 'Built from its geometry in src/core/patterns.ts (kite creases at exactly 22.5°)',
    blurb: 'A square base petal-folded on both sides: the starting point of the crane and the flapping bird.',
    build: () => P.birdBase(),
    expect: { verdict: 'flat-foldable', states: '1' },
    group: 'Traditional',
  },
  {
    id: 'crane',
    title: 'Crane',
    credit: 'Traditional (orizuru)',
    source: 'Crease pattern file by Jason S. Ku, from Flat-Folder’s examples (MIT licence)',
    blurb:
      'The flat crane, wings down. Flat-Folder lists 72 faces, 892 overlapping face pairs and 5 valid stacking orders; this engine finds the same.',
    build: fold(craneJson),
    expect: { verdict: 'flat-foldable', states: '5' },
    group: 'Traditional',
    paper: 'stiff',
  },
  {
    id: 'miura',
    title: 'Miura-ori',
    credit: 'Koryo Miura',
    source: 'Built from its geometry in src/core/patterns.ts (6 × 6 cells, 70° parallelograms)',
    blurb:
      'The parallelogram fold used for solar panels in space. It folds rigidly, with every panel flat: with rigid panels the 3D model stays within half a degree of the exact motion and stretches by less than 0.1%.',
    build: () => P.miuraOri({ rows: 6, cols: 6, angle: 70 }),
    expect: { verdict: 'flat-foldable', states: '1' },
    group: 'Tessellations and twists',
    paper: 'rigid',
  },
  {
    id: 'twist',
    title: 'Square twist',
    credit: 'Shuzo Fujimoto',
    source: 'Built from its geometry in src/core/patterns.ts (60° twist, trimmed outline)',
    blurb: 'A central square that rotates as four pleats fold around it.',
    build: () => P.squareTwist({ side: 0.3, twist: 60, paper: 'trimmed' }),
    expect: { verdict: 'flat-foldable', states: '1' },
    group: 'Tessellations and twists',
  },
  {
    id: 'degree4',
    title: 'Four creases at a point',
    credit: 'Geometry',
    source: 'Built from its geometry in src/core/patterns.ts (sectors 70°, 80°, 110°, 100°)',
    blurb:
      'One vertex with three mountains and a valley. It folds rigidly with one degree of freedom; the test suite checks the 3D model against the exact rigid motion.',
    build: () => P.degree4Vertex(70, 80),
    expect: { verdict: 'flat-foldable', states: '1' },
    group: 'Single vertices',
    paper: 'rigid',
  },
  {
    id: 'bad-twist',
    title: 'Square twist on a square sheet',
    credit: 'Jason S. Ku',
    source: 'Crease pattern file from Flat-Folder’s unsatisfiable examples (MIT licence)',
    blurb:
      'Every vertex passes every local test, yet no stacking order exists: the central square and its four pleats would have to pass through each other. Flat-Folder files this one as unsatisfiable too.',
    build: fold(badTwistJson),
    expect: { verdict: 'not-flat-foldable', states: '0', reason: 'layers' },
    group: 'Can’t fold flat',
  },
  {
    id: 'kawasaki-fail',
    title: 'Angles that don’t add up',
    credit: 'Demonstration',
    source: 'Built in src/core/patterns.ts',
    blurb:
      'Alternate angles around the vertex add up to 181.4° and 178.6°, not 180°: Kawasaki’s theorem fails.',
    build: P.kawasakiFail,
    expect: { verdict: 'not-flat-foldable', reason: 'kawasaki' },
    group: 'Can’t fold flat',
  },
  {
    id: 'maekawa-fail',
    title: 'Square base with one crease flipped',
    credit: 'Demonstration',
    source: 'Built in src/core/patterns.ts',
    blurb:
      'Half of one midline is a valley instead of a mountain: 3 mountains and 3 valleys meet, so Maekawa’s theorem fails.',
    build: P.maekawaFail,
    expect: { verdict: 'not-flat-foldable', reason: 'maekawa' },
    group: 'Can’t fold flat',
  },
  {
    id: 'blb-fail',
    title: 'Big-little-big',
    credit: 'Demonstration',
    source: 'Built in src/core/patterns.ts',
    blurb:
      'Kawasaki and Maekawa both hold, but the smallest angle (40°) has two mountains on either side. Its neighbours would have to cut through it.',
    build: P.bigLittleBigFail,
    expect: { verdict: 'not-flat-foldable', reason: 'blb' },
    group: 'Can’t fold flat',
  },
];

export function entry(id: string): LibraryEntry | undefined {
  return LIBRARY.find((e) => e.id === id);
}
