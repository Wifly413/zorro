# PRODUCT

## What this is

Zorro is a single-page, self-contained voxel portrait: a red fox standing at the
treeline at last light, generated in the browser from code. There is no model
file, no texture, no photograph and no network asset — the fox, the snowfield,
the forest and the light are all computed at load time.

## Who it is for

Someone who arrives from a link and has no context. They see one scene and one
sentence. There is no task to complete and nothing to buy: the surface is the
work. A curator, an editor or a portfolio owner is a real second reader — they
need the piece to be citable, self-contained and legible under its own text.

## What success looks like

- In two seconds the visitor knows what they are looking at and why it exists.
- The artwork is the loudest thing on the page at every viewport.
- Exploration is discoverable without reading documentation: orbit, dolly, pause,
  recentre, each named for what it does.
- Nothing the page promises is broken when the environment fails: no WebGL, no
  JavaScript, reduced motion, a phone with no pointer.

## Constraints (these are product truth, not style choices)

- **No external assets.** No CDN, no stock photography, no model files. Fonts are
  self-hosted; three.js is vendored; the scene is procedural.
- **The artwork is authored, not generated per visitor.** Do not replace the
  fox's rig, palette or voxel construction to solve a layout problem.
- **One viewport, no document.** The plate is a single composed frame; there is
  no scroll to design for.
- **The scene must survive its own failure.** A refused WebGL context, a lost
  context, reduced motion and script-off all have an honest state.
