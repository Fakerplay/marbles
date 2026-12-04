# Marbles: credits and licences

Marbles is built from the following work by other people. Thank you.

## In the site

**three.js** {{THREE_VERSION}} (3D engine, bundled into `app.<hash>.js`). MIT licence. {{THREE_COPYRIGHT}}. The full licence text is below; the licence comments of the bundled code are in `app.<hash>.js.LEGAL.txt` beside the bundle.

**Inter** (the typeface of the interface, weights 400 and 500, Latin subset, `fonts/inter-400.woff2` and `fonts/inter-500.woff2`). SIL Open Font Licence, version 1.1. {{INTER_COPYRIGHT}}. The files come unchanged from the `@fontsource/inter` package, version {{FONTSOURCE_VERSION}}. The full licence text is below.

**Ground textures and sky** (in `assets/`). From Poly Haven (https://polyhaven.com), released under CC0 (public domain dedication): the textures "Dirt Floor" (`dirt_floor`) and "Forrest Ground 01" (`forrest_ground_01`) for the packed earth and the grass, and the HDRI "Dry Orchard Meadow" (`dry_orchard_meadow`) for the sky and the lighting.

**Arm and hand mesh** (in `assets/`). Made from the MakeHuman base mesh, released under CC0 (public domain dedication).

**Supabase Realtime client** (online play only: `@supabase/realtime-js` {{SUPABASE_RT_VERSION}} with `@supabase/phoenix` {{PHOENIX_VERSION}}, bundled into `net_supabase.<hash>.js`, which the page fetches only when online play is set up with Supabase). MIT licence. {{SUPABASE_RT_COPYRIGHT}}; {{PHOENIX_COPYRIGHT}}. The full licence texts are below.

{{ASSET_SOURCES}}

## Used to build the site, not part of it

**esbuild** {{ESBUILD_VERSION}} (bundler and minifier). MIT licence.

## Licence text: three.js (MIT)

```
{{THREE_LICENSE}}
```

## Licence text: Supabase Realtime client (MIT)

```
{{SUPABASE_RT_LICENSE}}
```

## Licence text: Phoenix client (MIT)

```
{{PHOENIX_LICENSE}}
```

## Licence text: Inter (SIL Open Font Licence 1.1)

```
{{INTER_LICENSE}}
```
