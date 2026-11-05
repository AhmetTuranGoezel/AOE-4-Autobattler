# Asset Credits

ARC models and reconstructed materials: **Teralix42**,
<https://github.com/Teralix42/ArcRaidersAssets>.
Teralix42 specifically requests credit for the Objects collection and material work.
This project preserves that credit on the viewer itself.

The upstream archive builds on **AstroVal0** and **Silarious**. Extraction and
mapping contributions include the Blend Raiders and FModel communities.
ARC Raiders and the game assets belong to **Embark Studios**. This is an
unofficial fan resource, unaffiliated with and not endorsed by Embark Studios.
The archive does not declare a general asset redistribution license; these
credits do not assert ownership or relicense Embark's game assets.

The browser exports preserve geometry, UVs and rigid part identifiers from the
inspection models. Blender's glTF conversion approximates the reconstructed
Unreal materials; it is not the game's original renderer. Textures are capped
at 1024 pixels for browser use. The upstream models retain the full originals.
Unsupported reconstructed emission is suppressed because the complex shader's
packed channels otherwise export as false green/violet glow. Native emissive
effects are consequently not reproduced. Selection adds its own labeled outline.

Game configuration provenance: `data/upstream-lock.json`. Import snapshot:
`21d92d55cba888658b4751547029cc4947f60733`. The archive identifies stats as
2.4.0 Steam / changelist 1438640. Inspection models contain older snapshot
metadata, recorded per ARC. The underlying script cache used by the maintainer
to recover formulas is not published here; those formulas are labeled as
maintainer interpretation throughout the viewer.

Rendering library: Three.js 0.180.0, MIT license, vendored under
`vendor/three/` with its original `LICENSE`.
