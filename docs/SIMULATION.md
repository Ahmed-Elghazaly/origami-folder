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

## Solving it (`src/sim/simulate.ts`)

Version 1.0 integrated the model as Origami Simulator does, with explicit steps
and damping, and let the 3D view run it live as the slider moved. That was
the source of the crane bug: folding and then unfolding the crane, creases
were driven round past ±180°, the angle unwrapping counted those turns, and on
the way back the paper had to unwind whole turns. Measured with the old code
at the app's own rate (150 steps per frame, stiff paper), creases reached 455°
and the sheet never came to rest at 0%; on flexible paper (300 steps per
frame) it reached 3,249° with bars stretched 3,700%. Explicit steps are also only stable while each is
shorter than the fastest vibration, which a crease pressed against a thin
triangle makes very short.

Version 1.1 replaces it with two solvers that share one energy:

U(x) = Σ bars ½ k (L − L₀)² + Σ hinges ½ k (θ − θ\*)² + Σ hinges ½ · 30k · (|θ| − π)₊²

The last term is **contact**: past ±180° a hinge's layers press on each other,
so it gets 31 times stiffer instead of passing through.

- **Moving** (`step`): linearised backward Euler (Baraff and Witkin, "Large
  steps in cloth simulation", SIGGRAPH 1998), (M + hC + h²K) Δv = h (f − hKv),
  with K the Gauss-Newton stiffness, which is never negative, so the system is
  always symmetric positive definite; solved by conjugate gradients with a
  Jacobi preconditioner, matrix-free. It is stable at any step size and damps
  fast vibrations rather than feeding them.
- **At rest** (`settle`): Newton's method on U with the full Hessian (the
  hinge term dU/dθ · ∇²θ by central differences of the exact gradient), a
  Levenberg-Marquardt term and a line search that only accepts steps that lower
  U. It converges quadratically: a station of the crane takes 5 or 6 steps,
  where with the Gauss-Newton matrix alone it hadn't converged after 100.

## The fold path (`src/sim/path.ts`)

The 3D view no longer runs the solver live. When a pattern loads, a worker
folds it once, in 100 steps of fold amount: at each step the sheet moves for
eight time steps (keeping the momentum that lets a non-rigid pattern snap
through small barriers on the way), and a copy of it is brought exactly to rest
and recorded. The slider plays these 101 frames, blending between neighbours,
so unfolding shows the same shapes as folding, in reverse, and the paper never
moves while the slider is still.

When the layer solver has found the exact flat-folded shape, the last frame is
compared with it after the best rigid fit (Horn's quaternion method). On stiff
paper the crane lands on it to 1.6 × 10⁻¹³ of the paper size, and the app says
so under the controls. Where the paper can't get there, the app says that too:
rigid panels can't fold the crane, which has to bend on the way, and on
flexible paper the crane crumples (its creases stop about 89° short).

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

`node scripts/sim-accuracy.ts` brings the simulation to rest at several fold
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

- **No collisions** apart from the contact at ±180°: one flap can pass through
  another. The layer order of the flat fold comes from the solver instead, in
  the "Folded flat" view and in 3D with **Layers apart**.
- **One path.** A pattern that can't fold rigidly can often fold in more than
  one way; the path is the one the physics finds from a flat sheet, and the
  app checks only its end against the exact flat-folded shape.
- **Crease targets are all the same fraction.** Every crease is driven to the
  same percentage of 180°. In a rigid fold the creases actually move at
  different rates (see the closed forms above), so the model settles on the
  nearest compromise; with rigid panels that compromise lies on the exact motion.
- **Which way the paper buckles** at the very start is decided by a tiny
  out-of-plane nudge; a pattern with several ways to start folding may pick a
  different one from the one you meant.
- Tested in headless Chromium with software WebGL; **not tried on a real phone**.
