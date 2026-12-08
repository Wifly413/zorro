# Zorro

A red fox at the treeline, built voxel by voxel in the browser. No models, no
textures, no image files: every cube is generated at load time.

![Zorro: a voxel red fox standing on a snowfield at last light](assets/cover.jpg)

## Run

    python -m http.server 8781 --bind 127.0.0.1

then open <http://127.0.0.1:8781/index.html>. Any port works.

A server is required: ES modules and the import map do not work from `file://`.

## Development checks

With Node.js 22.15 or later, install the locked development dependencies and
run the same type and behavior checks as GitHub Actions.

    npm ci --ignore-scripts
    npm run check

`npm test` runs the camera and geometry tests on their own. The geometry tests
load the vendored three.js from the page's import map.

## Files

| File | Role |
| --- | --- |
| `index.html` | The page: full-bleed canvas, the label rail, the controls, the fallback states |
| `tokens.css` | Colour, type, space and motion tokens |
| `base.css` | Base rules: reset, selection, focus ring, reduced motion |
| `vendor/fonts/` | The two faces, self-hosted (Boska 500 display, Plex Sans text) |
| `src/voxel.js` | Voxel core: sparse volume, face culling, baked neighbour AO, merged geometry, value noise |
| `src/fox.js` | The fox: body profile keyframes, skull, muzzle, ears, legs, brush tail, split into pivot groups |
| `src/forest.js` | Stepped snowfield with a paw-print trail, leaning and young spruces, birches, fallen logs |
| `src/orbit.js` | Camera pose, bounds, recentering and idle drift |
| `src/main.js` | Scene, dusk rig, sky dome, sun bloom, ground mist, snow, orbit camera, the fox's idle acting |
| `vendor/three.module.min.js` | three.js r160, vendored so the page works offline |
| `assets/cover.jpg` | The repo's cover image — a screenshot of the piece; the page itself still ships no image files |

## Technique notes

- **Face culling + baked AO.** Only faces with an empty neighbour are emitted.
- **Per-face tint.** Fixed brightness multipliers so the stepped silhouette reads.
- **One geometry per pivot group.** Body, head, tail and ears move without a skinning engine.
- **Idle acting, not oscillation.** Scripted glances, sniffs, ear flicks and tail
  swishes blended with damped smoothing.
- **Sized by its box.** A `ResizeObserver` on the canvas drives the renderer.

## Controls

Drag to orbit, scroll or pinch to dolly, arrow keys orbit, `+` and `-` dolly,
double-click (or double-tap) and `Home` recentre. **Pause motion** stops the
drift, the snow, the mist and the fox's acting together, and is announced with
`aria-pressed`. The drift also stops while the pointer is over the plate or the
canvas has focus, and resumes 3.2 s after the last interaction.

`?spin=0` starts paused; `?theta=`, `?phi=`, `?r=` set the start pose (clamped).

## States

- **Warming** — the plate announces itself with a one-line status until the first
  frame lands, then the canvas fades in.
- **No WebGL / context lost** — a panel replaces the scene with what the piece is,
  why it is missing, and the fix; the controls disable themselves.
- **Reduced motion** — camera, gestures, snow and mist hold a single composed
  frame; nothing loops.
- **No JavaScript** — the same panel, drawn in HTML.

Nothing is fetched from a third party: the faces are self-hosted, three.js is
vendored, and every voxel is generated at load time.

## License

The code and the artwork are licensed under [CC BY 4.0](LICENSE). The vendored
dependencies keep their own licenses — three.js is MIT, and the two typefaces
remain under their foundries' licenses (self-hosted here only so the page runs
offline).
