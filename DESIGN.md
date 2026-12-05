# DESIGN

## The world

A night observation plate: a dark glacial field, one hairline-drawn frame, and a
single warm object inside it. The chrome behaves like an instrument's labelling —
quiet, cold and precise — so the fox's copper is the only warm thing on screen.

## Ground and colour

- **Field** `oklch(14% 0.018 265)` — cool ink, not a warm black. Never cream.
- **Snow** `oklch(97% 0.008 250)` for primary text, **frost** `87% 0.022 250` for
  secondary, **muted** `72% 0.02 255` for the colophon. All three sit above 8:1 on
  the field, so text is never composed directly on the scene.
- **Ice** `oklch(85% 0.07 235)` is the interactive colour: buttons, focus,
  selection. It is deliberately the opposite temperature from the fur (hue 235 vs
  ~55), so a control can never be mistaken for the subject. The copper belongs to
  the fox and nowhere else.
- Rules are snow at 16 % and 30 %; the field-2 surface carries panels.

## Type

- **Boska 500** for the single display voice (the title) and panel headings.
- **Plex Sans** for annotation, controls and colophon: engineered, works at 12 px.
- Both self-hosted as woff2 and preloaded. One display size, one lead size, one
  micro size; no more.

## Composition

- **Wide screens:** a label rail pinned to the left, full height, with its own
  solid ground and a hairline on its right edge. Controls live at the rail's foot.
  The camera is shifted right by half the rail width so the subject is composed
  into the stage, never under the text.
- **Narrow screens:** the rail becomes a held strip at the top and the controls a
  strip at the foot, both feathering into the scene over 70–90 px rather than
  ending in a hard band.
- **Corner ticks:** four 1 px L marks inside the stage. They frame the observation
  and carry no information; they are the page's one graphic signature.

## The scene's own details

- The colophon prints the light the scene actually uses (`sun 347° · 24°`),
  computed from the same vector as the sun in `main.js`.
- The eye is two voxels tall so the face reads at poster distance in the composed
  framing.

## Motion

One authored moment: the drift (a slow arc) plus the fox's idle acting. Motion is
gated by a single switch. **Pause motion** stops drift, acting, snow and mist
together, and the frame goes byte-stable within a second. Reduced motion holds one
composed frame. Nothing animates on scroll; there is no scroll.

## States

Warming (line + indeterminate hairline, then a fade-in), no-WebGL panel, context
lost panel, script-off panel. Controls disable with the scene, and the pause
control reports its state through `aria-pressed`.
