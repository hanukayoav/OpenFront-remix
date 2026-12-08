# FrontierX Nations — Map & Data Validation Report

- **Scenario:** FrontierX Nations | World, December 2026 (`2026-12-07`)
- **Target Terrain Grid:** `World` (`2000 × 1000`, 651,569 land tiles)
- **Compact Runtime Dataset:** `resources/nations/nations-2026-12.json` (106,246 bytes)
- **Ownership Grid Binary:** `resources/nations/ownership-world.rle` (60,327 bytes RLE -> 2,000,000 bytes)
- **Map Preview:** `docs/nations-map-preview.png`

## 1. Pinned Natural Earth Sources & Checksums

| Dataset                              | Version  | SHA-256                                                            |
| ------------------------------------ | -------- | ------------------------------------------------------------------ |
| `ne_10m_admin_0_countries.zip`       | `v5.1.1` | `ce1ac7036499a0edd641fbc093cd209a98f96a49d2eca8480aaacad35138a7f6` |
| `ne_10m_admin_0_map_units.zip`       | `v5.1.1` | `45bebe2aaf8bf42b9daf4428594925bcb11eabd32fe9dc6e0acf681438053eb5` |
| `ne_10m_populated_places_simple.zip` | `v5.1.2` | `2963ee08f7743f13f37d5243acd77a2f7a510e26a36c7e04b920f1b381f2b251` |

## 2. Projection & Tile Alignment

- **Projection:** Shifted Equirectangular (`centralMeridian=11.74°E`, `lonSpan=359.3°`, `latTop=83.65°N`, `latBottom=-79.95°S`).
- **World Seam:** `lon = -168.26°` (Bering Strait); seam-crossing polygons (Chukotka, Aleutians, Fiji) are unwrapped and split before rasterization.
- **Alignment IoU vs `world/map.bin`:** `0.9739` global (North America `0.9639`, South America `0.9847`, Europe `0.9705`, Africa `0.9887`, Asia `0.9760`, Oceania `0.9553`, Greenland `0.9683`).
- **Owned Land Tiles:** 553,870 / 651,569 (85.01%)
- **Neutral Claimable Land Tiles (Terra Nullius, owner=0):** 97,699 (14.99%, including 96,534 Antarctica tiles)
- **Coastal Fringe Snapped (same connected landmass, ≤8 px):** 10,397 tiles
- **Water / Rivers / Canals / Impassable Integrity:** Verified 0 non-land tiles assigned.

## 3. Boundary Convention & Overlap Resolution

1. **Base layer:** Natural Earth `ne_10m_admin_0_countries` matched via `ISO_A3_EH` / `ISO_A3` / `ADM0_A3`, rasterized largest-area first so enclaves and microstates (`VAT`, `SMR`, `MCO`, `LIE`, `AND`, `SGP`, `BHR`, `LSO`, `SWZ`) retain their tiles.
2. **Map-unit layer:** `ne_10m_admin_0_map_units` applied for `PSE` (`GAZ` + `WEB`), `GRL`, and `TWN`.
3. **Sub-national states/regions consolidated into parent countries (not separate):**
   - `MAP-USA-AK` (Alaska), `MAP-USA-CA` (California), `MAP-USA-TX` (Texas) remain part of `USA`.
   - `MAP-CAN-NU` (Nunavut), `MAP-CAN-QC` (Quebec), `MAP-CAN-YT` (Yukon) remain part of `CAN`.
   - `MAP-RUS-SIBERIA` (Siberia) remains part of `RUS`.
4. **Antarctica:** Left completely unowned (`owner=0`, Terra Nullius) across all 96,534 passable land tiles (`y ≥ 880`) so any nation can expand onto and claim Antarctica; `MAP-AQ-WEST`, `MAP-AQ-CENTRAL`, and `MAP-AQ-EAST` remain Ranked-Only.
5. **Non-disputed dependencies mapped to administering roster parent:**
   - `ALD` → `FIN` (27 land tiles)
   - `ESB` → `GBR` (3 land tiles)
   - `FRO` → `DNK` (27 land tiles)
   - `GGY` → `GBR` (7 land tiles)
   - `HKG` → `CHN` (10 land tiles)
   - `IMN` → `GBR` (8 land tiles)
   - `JEY` → `GBR` (2 land tiles)
   - `MAC` → `CHN` (2 land tiles)
   - `NCL` → `FRA` (69 land tiles)
   - `PRI` → `USA` (41 land tiles)
   - `SPM` → `FRA` (7 land tiles)
   - `USG` → `CUB` (2 land tiles)
   - `WSB` → `GBR` (3 land tiles)
6. **Disputed / indeterminate / non-roster polygons + Antarctica kept Neutral claimable land (`owner=0`):**
   - `ATA` (Antarctica — unowned claimable landmass, `y ≥ 880`): 96,534 land tiles
   - `BRT` (Bir Tawil (Indeterminate)): 14 land tiles
   - `CNM` (Cyprus U.N. Buffer Zone (Indeterminate)): 13 land tiles
   - `CYN` (Northern Cyprus (Disputed, not in roster)): 29 land tiles
   - `FLK` (Falkland Islands (Disputed)): 108 land tiles
   - `GIB` (Gibraltar (Disputed)): 1 land tiles
   - `KAS` (Siachen Glacier (Indeterminate)): 13 land tiles
   - `KOS` (Kosovo (Disputed, not in roster)): 59 land tiles
   - `SAH` (Western Sahara (Indeterminate)): 349 land tiles
   - `SOL` (Somaliland (Unrecognized de facto, not in roster)): 531 land tiles
   - `SPI` (Southern Patagonian Ice Field (Indeterminate)): 10 land tiles
7. **Unresolved Natural Earth mappings:** 0 (None).

## 4. Roster Coverage, Spawns & Microstate / High-Res Evaluation

- **Total Roster Entries:** 207
- **Playable Countries on World (`2000×1000`):** 174
- **Unplayable (Ranked-Only) Entries:** 33 (23 small islands + 7 parent-country sub-regions + 3 Antarctica slots)
- **Spawn Sources:** `world_manifest`: 57, `capital`: 113, `interior_fallback`: 4

### Existing 72 World Manifest Spawn Verification

- **Playable Sovereign Manifest Spawns Checked:** 62 / 72 (excluding 10 sub-national/Antarctic slots now merged into parents or left unowned)
- **Valid & Kept:** 57 / 62
- **Replaced (fell outside country's Natural Earth polygon):** 5 / 62

| ID    | Country  | Manifest Coords | Owner at Manifest | Derived Spawn | Source    |
| ----- | -------- | --------------- | ----------------- | ------------- | --------- |
| `PAK` | Pakistan | `[1320, 282]`   | `TJK`             | `[1342, 305]` | `capital` |
| `LVA` | Latvia   | `[1067, 168]`   | `LTU`             | `[1069, 163]` | `capital` |
| `NER` | Niger    | `[956, 389]`    | `DZA`             | `[946, 429]`  | `capital` |
| `BEN` | Benin    | `[932, 476]`    | `GHA`             | `[949, 472]`  | `capital` |
| `BTN` | Bhutan   | `[1419, 338]`   | `CHN`             | `[1434, 343]` | `capital` |

### Microstates & Higher-Resolution Grid Evaluation (`World` vs `GiantWorldMap`)

All mainland microstates are represented on `World` (`2000×1000`), including `VAT` (1 tile), `LIE` (3), `MCO` (3), `SMR` (3), `AND` (6), `SGP` (6), `BHR` (10), `LUX` (24), `BRN` (31), `PSE` (36).

Evaluating the engine's existing higher-resolution `GiantWorldMap` (`4108×1948`, 2,335,403 land tiles = 3.58× `World`):

- `GiantWorldMap` only recovers **1** of the 23 missing small islands (`MUS` = 17 tiles) while **losing** `MCO` and `SGP` (net **172** vs **174** non-regional countries), has lower alignment against Natural Earth (`0.9242` vs `0.9739`), does not match the 72 pinned `World` manifest coordinates, and multiplies simulation land-tile footprint by 3.58×.
- Therefore, Nations uses `World` (`2000×1000`) as its grid, keeping the 23 small island states below `map-generator`'s 30-tile island threshold in Country Rankings with an explicit status explanation.

### Ranked-Only / Non-Separate Entries (33)

| Rank | ID                | Entry                            | Reason                                                                                             |
| ---- | ----------------- | -------------------------------- | -------------------------------------------------------------------------------------------------- |
| #149 | `MLT`             | Malta                            | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #152 | `MUS`             | Mauritius                        | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #158 | `BHS`             | Bahamas                          | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #163 | `BRB`             | Barbados                         | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #172 | `MDV`             | Maldives                         | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #173 | `MAP-CAN-NU`      | Nunavut                          | Included within Canada (CAN) on the World map rather than a separate playable nation.              |
| #174 | `MAP-CAN-QC`      | Quebec                           | Included within Canada (CAN) on the World map rather than a separate playable nation.              |
| #175 | `MAP-CAN-YT`      | Yukon                            | Included within Canada (CAN) on the World map rather than a separate playable nation.              |
| #176 | `MAP-RUS-SIBERIA` | Siberia                          | Included within Russia (RUS) on the World map rather than a separate playable nation.              |
| #177 | `MAP-USA-AK`      | Alaska                           | Included within United States (USA) on the World map rather than a separate playable nation.       |
| #178 | `MAP-USA-CA`      | California                       | Included within United States (USA) on the World map rather than a separate playable nation.       |
| #179 | `MAP-USA-TX`      | Texas                            | Included within United States (USA) on the World map rather than a separate playable nation.       |
| #181 | `CPV`             | Cabo Verde                       | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #186 | `LCA`             | Saint Lucia                      | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #188 | `COM`             | Comoros                          | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #189 | `GRD`             | Grenada                          | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #190 | `VCT`             | Saint Vincent and the Grenadines | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #192 | `WSM`             | Samoa                            | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #193 | `KNA`             | Saint Kitts and Nevis            | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #194 | `STP`             | Sao Tome and Principe            | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #195 | `DMA`             | Dominica                         | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #196 | `NRU`             | Nauru                            | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #197 | `SYC`             | Seychelles                       | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #198 | `MAP-AQ-CENTRAL`  | Antarctica                       | Antarctica is unowned, fully claimable neutral land on the World map.                              |
| #199 | `MAP-AQ-EAST`     | East Antarctica                  | Antarctica is unowned, fully claimable neutral land on the World map.                              |
| #200 | `MAP-AQ-WEST`     | West Antarctica                  | Antarctica is unowned, fully claimable neutral land on the World map.                              |
| #201 | `TON`             | Tonga                            | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #202 | `TUV`             | Tuvalu                           | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #203 | `ATG`             | Antigua and Barbuda              | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #204 | `FSM`             | Micronesia                       | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #205 | `KIR`             | Kiribati                         | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #206 | `MHL`             | Marshall Islands                 | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |
| #207 | `PLW`             | Palau                            | No landmass present on World (2000×1000) terrain grid (island area below engine terrain threshold) |

## 5. Starting Warship Placement Verification

- **Playable countries requesting warships:** 105
- **Warships placed on valid ocean tiles (navigable on `map.bin` & `map4x.bin`):** 282 / 282
- **Placement exceptions:** 0
