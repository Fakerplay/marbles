# Asset sources

Inputs of the asset pipeline (`python3 tools/assets/build_assets.py`). Nothing in this folder is shipped; the pipeline writes
`shared/assets/` from it. All sources are CC0 (public domain dedication), so no attribution is legally required; the credits name
them anyway.

The files here are the ones the game shipped before the pipeline existed (moved with `git mv` from `shared/assets/`, unchanged).
They are themselves derived from the originals named below. The untouched originals were not used as pipeline inputs because the
shipped pictures had been re-encoded (and the sky rotated and clamped) by an earlier, unrecorded step, and the High tier has to
look exactly like the game did; working from the shipped files guarantees that.

| File here | Used for | Origin | Licence |
|---|---|---|---|
| `dirt_diff.jpg` (2048x2048), `dirt_nor.jpg` (2048x2048, OpenGL convention), `dirt_arm.jpg` (1024x1024; red = ambient occlusion, green = roughness, blue = metalness, unused) | the bare ground of the playing field | Poly Haven texture "Dirt Floor" (`dirt_floor`, 2k JPG set: `diff`, `nor_gl`, `arm`), https://polyhaven.com/a/dirt_floor . Identified by comparing with the Poly Haven download (correlation 0.98 to 1.00 per map). | CC0 1.0 |
| `grass_diff.jpg` (2048x2048), `grass_nor.jpg` (1024x1024, OpenGL convention), `grass_arm.jpg` (1024x1024) | the ground under the grass around the field | Poly Haven texture "Forrest Ground 01" (`forrest_ground_01`, 2k JPG set), https://polyhaven.com/a/forrest_ground_01 . Identified the same way (correlation 1.00 per map). | CC0 1.0 |
| `sky_m.png` + `sky_e.png` (2048x1024) | sky, backdrop and image-based lighting. A linear HDR equirectangular photo stored losslessly as an 8-bit mantissa picture and an exponent picture: `value = (m + 0.5) * 2^(e - 136)`. Brightest value 40.125 (the sun was clamped there by the earlier step). | A Poly Haven HDRI at 2k, rotated about the vertical axis and clamped by the earlier step. **The asset's name was not recorded.** The download the earlier step used (`sky_2k.hdr`) matches this picture after rotation; previews of the candidates considered at the time were `clarens_midday`, `dry_orchard_meadow`, `limpopo_golf_course`, `goegap`, `meadow_2`, `noon_grass`, `pretoria_gardens` and `rural_asphalt_road`, and the first two resemble it most. Whoever writes the credits must confirm the name on polyhaven.com before naming it; "an HDRI from Poly Haven (CC0)" is correct as it stands. | CC0 1.0 (all Poly Haven HDRIs) |
| `hand.json` (8,956 vertices, 16,840 triangles, 21 bones, 26 joints; positions in metres) | the players' forearms and hands | The MakeHuman base mesh (`base.obj`) with the default skeleton and weights (`default.mhskel`, `default_weights.mhw`), left forearm and hand cut out, scaled from decimetres to metres and re-skinned to 21 bones by the project's own script. http://www.makehumancommunity.org | CC0 1.0 (MakeHuman base mesh and its assets) |
| `skin_diff.jpg`, `skin_nor.jpg`, `skin_rough.jpg` (2048x2048) | skin colour, fine relief and roughness of the hands | Generated procedurally by the project's own script (no third-party input). | the project's own work |

## What the pipeline makes of them

See the tables in `tools/assets/build_assets.py` (size and WebP quality per texture and set) and the encodings specified in
`tools/assets/asset_lib.py`. `python3 tools/assets/check_assets.py` verifies the result.
