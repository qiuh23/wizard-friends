# Wizard v6 asset workshop

Run from the repository root with Blender 5.3.0, Node and the locked project dependencies. The validator uses Three.js 0.186.1 and the contact sheet layout uses Sharp 0.35.5 from the lockfile.

```sh
/opt/homebrew/bin/blender -b --python-exit-code 1 --python scripts/3d/build_all.py
node scripts/3d/validate_v6.mjs
/opt/homebrew/bin/blender -b --python-exit-code 1 --python scripts/3d/render_contact_sheets.py
```

To render only one sheet, append `-- stage`, `-- props` or `-- figurines` to the last command. The CPU Cycles review imports the compressed files, assembles them in a temporary scene and saves the PNGs in `var/3d-review/`. The review camera, lighting and floor stay in that scene.

## Editing

The procedural sources are `table_stage.py`, `hero_props.py`, `ambient_props.py` and `figurines.py`. Each ASSETS entry gives the target glTF dimensions in XYZ order and a modeling function. Model in Blender coordinates with Z up and front toward negative Y. Use `s.n(high, low)` to pick detail counts and `s.group(name, pivot)` to create an animated part. The shared fitting pass translates and scales each pivot with its geometry.

The build replaces the three editable Blender galleries under `assets/blender/` and both GLB directories' named assets under `public/assets/wizard-v6/`. Save any hand edits to a separate file before regenerating. Each Blender collection contains one LOD of one asset. Root positions are spread out for inspection after export. Use the collection names to find the LOD, since Blender suffixes repeated object names inside a gallery.

## Packing and verification

The vertex bake uses 16 deterministic hemisphere rays, distance falloff, height and local curvature. UV0 uses planar and box projections for tiling microtextures. The two LODs have separate geometry and AO. Blender's native exporter writes the EXT meshopt streams. The packing pass uses the same bundled bridge to encode normalized RGBA8 colors, unsigned 16-bit UVs and signed 8-bit normals. The last format requires KHR_mesh_quantization. Only one BIN chunk is stored. The second buffer descriptor reserves the virtual decompressed space required by the extension.

Manifest dimensions come from the packed position bounds and part translations. The validator measures the decoded meshes independently. To check reproducibility, compare the manifest bundle_hash after rebuilding. It is SHA-256 over the sorted GLB paths, each represented by its lowercase SHA-256, two spaces, its path relative to wizard-v6 and a newline. Blender file metadata and review rasterization are outside this hash.
