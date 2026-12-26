# Third-party notices

## Shipped in the app

### three.js 0.187.0 (MIT)

Copyright © 2010–2025 three.js authors. Used for the 3D view, including
`OrbitControls` from its examples. https://github.com/mrdoob/three.js

### Crease pattern files from Flat-Folder (MIT)

`src/patterns/crane.json` (the traditional crane) and `src/patterns/bad-twist.json`
("Bad Twist", by Jason S. Ku) are trimmed copies of
`examples/instagram/004_traditional_Crane.fold` and
`examples/unsatisfiable/001_ku_Bad_Twist.fold` from Flat-Folder,
https://github.com/origamimagiro/flat-folder, commit
d50004815fb738d009e5b87b2307fbaefa717ef0.

> MIT License
>
> Copyright (c) 2022 Jason S. Ku (origamimagiro)
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

The crane is a traditional design; "Bad Twist" is Jason S. Ku's example.

## Used only for checking, not shipped

- **Flat-Folder** (MIT): `npm run benchmark` clones it into `.cache/` (ignored
  by git) and reads its example files and published tables. None of its code is
  run or copied; the engine here is an independent implementation. The example
  crease patterns belong to their designers.
- **Origami Simulator** by Amanda Ghassaei (MIT), https://github.com/amandaghassaei/OrigamiSimulator:
  the simulation method follows its paper, and its example SVGs were used to
  compare the traditional bases. Nothing from it is shipped.
- Development tools (TypeScript, Vite, Vitest, Playwright, ESLint, Prettier)
  are under their own licences and are not part of the built app.
