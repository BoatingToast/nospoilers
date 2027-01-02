# Discover museum assets

The gallery shell (wing.glb) is an original Blender model in metres. Its second UV set indexes the Cycles diffuse lighting bake (bounce.webp). Movie art is loaded at runtime and excluded from the bake.

[Poly Haven CC0](https://polyhaven.com/license) sources

- [Granite Tile](https://polyhaven.com/a/granite_tile) for the stone floor
- [Black Walnut Veneer](https://polyhaven.com/a/black_walnut_veneer_01) for the timber
- [Plaster Grey 04](https://polyhaven.com/a/plaster_grey_04) for the walls
- [Cinema Lobby](https://polyhaven.com/a/cinema_lobby) HDR environment
- [Mid Century Lounge Chair](https://polyhaven.com/a/mid_century_lounge_chair) in two mesh detail levels

[Metal012](https://ambientcg.com/view?id=Metal012) from [ambientCG](https://docs.ambientcg.com/license/) supplies the bronze-tinted brushed finish. The KTX2 files contain diffuse, OpenGL normal and packed occlusion, roughness and metallic data. The WebP previews support CSS perspective mode.

Basis Universal transcoder files come from Three.js. See BASIS-LICENSE.md and BASIS-LICENSE.txt.

## Visitor assets

Only use scans licensed for public file redistribution. Place up to three self-contained GLBs here and set NEXT_PUBLIC_MUSEUM_VISITORS to their comma-separated filenames at build time. Each scan needs a skinned skeleton, embedded textures, metre units, +Z forward, an origin between the feet and in-place Walk and Idle clips. Match stride speed to the assigned route in components/discover/visitors.ts. This bundle includes no human scans.
