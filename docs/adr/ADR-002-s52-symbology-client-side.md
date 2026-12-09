# ADR-002: S-52 symbology is applied in the client

- Status: Accepted, implemented in M5b
- Date: 2026-12-07

## Context

The chart engine converts S-57 cells to vector tiles (ogr2ogr + tippecanoe), and the UI styles them
in `data-access/chart/enc-style.ts` with hard-coded colours. Professional ENC display needs the S-52
presentation rules: day/dusk/night palettes, a safety contour that depends on the mariner's safety
depth, SCAMIN, and quilting by compilation scale. Those depend on per-user settings that change at
runtime.

## Decision

- The chart engine keeps the S-57 attributes the rules need (COLOUR, COLPAT, BOYSHP, CATLAM,
  CATSPM, VALSOU, SCAMIN, and the cell's CSCL) in the tiles and does not bake a style.
- The UI turns those attributes into MapLibre style expressions: palettes from the theme
  (`day|dusk|night`), the safety contour and depth shades from the navigation settings, SCAMIN as a
  per-feature `minzoom`, and quilting by CSCL band.
- Symbols are SVG path definitions in `data-access/chart/s52-presentation.ts`, a subset of INT-1/S-52
  for the imported classes. The map draws them on demand (`styleimagemissing`, image names carry the
  palette) and the legend renders the same definitions as SVG. A static sprite was dropped because
  each palette would need its own copy.
- The chart legend is generated from the same style, so there is one source.

## Consequences

- Changing the safety depth or the palette restyles the map instantly, with no re-import.
- The engine writes `enc_compilation_scale` and `enc_depth_contours` into each MBTiles' metadata, so
  the UI can quilt cells and pick each cell's safety contour. Cells imported before M5b lack them:
  they display, but are not quilted and have no safety contour line until re-imported.
- The S-52 colour tables are MapLibre paint, the one admitted exception to the `--gb-*` tokens.
- The tiles grow a little because they keep attributes.
- This is a subset of S-52, not a type-approved ECDIS. The UI must not claim ECDIS compliance.
