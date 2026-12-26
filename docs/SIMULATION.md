# The 3D fold

The 3D view folds the paper with a **bar-and-hinge** model, the method of
Amanda Ghassaei, Erik Demaine and Neil Gershenfeld's Origami Simulator ("Fast,
Interactive Origami Simulation using GPU Computation", 7OSME, 2018), run on the
CPU. The hinge mechanics follow Liu and Paulino ("Nonlinear mechanics of
non-rigid origami: an efficient computational approach", _Proc. R. Soc. A_,
2017).

## The model (`src/sim/model.ts`)

- Every face is triangulated (ear clipping, best-shaped ear first).
- Every edge, crease or diagonal, is a **bar**: a spring of stiffness EA / L₀
  that resists stretching.
- Every crease is a **hinge** with a torsional spring of stiffness k·L pulling
  its fold angle towards _target = fold % × (+180° valley, −180° mountain)_.
- Every triangulation diagonal and flat line is a **facet hinge** pulled
  towards 0° (flat), so faces resist bending.

The fold angle of a hinge is the signed dihedral angle (valley positive, as in
the FOLD format). Its gradient with respect to the four nodes is Liu and
Paulino's closed form; `tests/sim.test.ts` checks it against finite
differences on random configurations (worst error under 10⁻⁷).

## Integration (`src/sim/simulate.ts`)

Unit masses, semi-implicit Euler, bar and hinge damping, and a step chosen from
the stiffest bar or hinge (a hinge acts on a wing node like a spring of
stiffness k / h², where h is the wing's height above the hinge). Fold angles
are unwrapped between steps so a crease passing ±180° doesn't flip its torque.
The app runs about 9 ms of steps per animation frame and eases the target
between frames.

## Paper stiffness

| Setting      | Bar EA | Crease k | Facet k | What it's for                                          |
| ------------ | ------ | -------- | ------- | ------------------------------------------------------ |
| Flexible     | 20     | 0.7      | 0.2     | Origami Simulator's default balance; faces bend freely |
| Stiff        | 200    | 0.7      | 7       | the default: paper that bends a little, like card      |
| Rigid panels | 2000   | 0.7      | 70      | closest to exact for patterns that fold rigidly        |

The verdict never depends on these: they only change the 3D picture.

## How close to exact is it?

Some patterns fold **rigidly**: every face stays flat and every crease turns
smoothly. For those there is an exact answer to compare with.

### Exact rigid folding (`src/sim/kinematics.ts`)

Going once round a vertex, the rotations about its creases must undo each
other: R(c₁, ρ₁) · R(c₂, ρ₂) · … · R(cₙ, ρₙ) = I (Belcastro & Hull 2002). For a
degree-4 vertex this leaves one degree of freedom. Foldwise solves it by
Newton's method with continuation from the flat sheet, picking the branch with
the requested mountain-valley signs. The test suite checks the solution
against the known closed forms for flat-foldable degree-4 vertices (sectors α,
β, 180° − α, 180° − β), to 9 decimal places:

- branch with ρ₁ = ρ₃: tan(ρ₂/2) / tan(ρ₁/2) = −cos((α+β)/2) / cos((α−β)/2)
- branch with ρ₂ = ρ₄: tan(ρ₂/2) / tan(ρ₁/2) = sin((α+β)/2) / sin((α−β)/2)

(see, for example, Evans, Lang, Magleby and Howell, "Rigidly foldable origami
gadgets and tessellations", _R. Soc. Open Sci._, 2015).

### The simulation against it

`node scripts/sim-accuracy.ts` relaxes the simulation to rest at several fold
amounts and compares every crease's angle with the exact rigid motion through
the same first fold angle. Numbers below are from `docs/sim-accuracy.json`;
each is the **worst** crease, in degrees.

Single vertex, sectors 70°, 80°, 110°, 100°, as the faces get stiffer relative
to the creases (ratio 1 has Origami Simulator's bar stiffness):

| Panel stiffness ratio | 20%  | 40%  | 60%   | 80%   | 95%   |
| --------------------- | ---- | ---- | ----- | ----- | ----- |
| 1                     | 66.7 | 70.0 | 32.3  | 11.6  | 3.24  |
| 10                    | 12.2 | 24.8 | 7.06  | 2.71  | 0.58  |
| 100                   | 1.29 | 3.19 | 0.81  | 0.33  | 0.080 |
| 1000                  | 0.13 | 0.33 | 0.082 | 0.033 | 0.009 |

The error falls tenfold for each tenfold increase in stiffness, which is what
a correct model must do: in a compliant model the creases pull against each
other, and the faces give way in proportion to the torque divided by their
stiffness. With **rigid panels** a 6 × 6 Miura-ori stays within **0.15°, 0.49°
and 0.54°** of the exact motion at 30%, 60% and 90% folded, with bars stretched
by at most **0.08%**. The default "stiff" paper is 1.5°–4° off on the Miura-ori,
and much further on a lone vertex at small folds; that is the price of letting
non-rigid patterns (like the crane) fold at all.

## Known limits

- **No collisions.** Paper can pass through paper. Near 100% the layers of a
  real flat fold are a matter of order, which the "Folded flat" view shows from
  the solver.
- **Crease targets are all the same fraction.** Every crease is driven to the
  same percentage of 180°. In a rigid fold the creases actually move at
  different rates (see the closed forms above), so the model settles on the
  nearest compromise; with rigid panels that compromise lies on the exact motion.
- **Which way the paper buckles** at the very start is decided by a tiny
  out-of-plane nudge; a pattern with several ways to start folding may pick a
  different one from the one you meant.
- Tested in headless Chromium with software WebGL; **not tried on a real phone**.
