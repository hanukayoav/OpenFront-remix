# FrontierX Nations — Map & Data Validation Report

- **Scenario:** FrontierX Nations | World, December 2026 (`2026-12-07`)
- **Target Terrain Grid:** `World` (`2000 × 1000`, 651,569 land tiles)
- **Compact Runtime Dataset:** `resources/nations/nations-2026-12.json` (105,598 bytes)
- **Ownership Grid Binary:** `resources/nations/ownership-world.rle` (66,441 bytes RLE -> 2,000,000 bytes)
- **Map Preview:** `docs/nations-map-preview.png`

## 1. Pinned Natural Earth Sources & Checksums

| Dataset                               | Version  | SHA-256                                                            |
| ------------------------------------- | -------- | ------------------------------------------------------------------ |
| `ne_10m_admin_0_countries.zip`        | `v5.1.1` | `ce1ac7036499a0edd641fbc093cd209a98f96a49d2eca8480aaacad35138a7f6` |
| `ne_10m_admin_0_map_units.zip`        | `v5.1.1` | `45bebe2aaf8bf42b9daf4428594925bcb11eabd32fe9dc6e0acf681438053eb5` |
| `ne_10m_admin_1_states_provinces.zip` | `v5.1.1` | `efc59726337323058f9446210adc96673179cd344e053666ee3d28cb58ba2b05` |
| `ne_10m_populated_places_simple.zip`  | `v5.1.2` | `2963ee08f7743f13f37d5243acd77a2f7a510e26a36c7e04b920f1b381f2b251` |

## 2. Projection & Tile Alignment

- **Projection:** Shifted Equirectangular (`centralMeridian=11.74°E`, `lonSpan=359.3°`, `latTop=83.65°N`, `latBottom=-79.95°S`).
- **World Seam:** `lon = -168.26°` (Bering Strait); seam-crossing polygons (Chukotka, Aleutians, Fiji, Antarctica) are unwrapped and split before rasterization.
- **Alignment IoU vs `world/map.bin`:** `0.9739` global (North America `0.9639`, South America `0.9847`, Europe `0.9705`, Africa `0.9887`, Asia `0.9760`, Oceania `0.9553`, Greenland `0.9683`).
- **Owned Land Tiles:** 650,404 / 651,569 (99.82%)
- **Neutral Land Tiles (Terra Nullius, owner=0):** 1,165 (0.18%)
- **Coastal Fringe Snapped (same connected landmass, ≤8 px):** 10,395 tiles
- **Water / Rivers / Canals / Impassable Integrity:** Verified 0 non-land tiles assigned.

## 3. Boundary Convention & Overlap Resolution

1. **Base layer:** Natural Earth `ne_10m_admin_0_countries` matched via `ISO_A3_EH` / `ISO_A3` / `ADM0_A3`, rasterized largest-area first so enclaves and microstates (`VAT`, `SMR`, `MCO`, `LIE`, `AND`, `SGP`, `BHR`, `LSO`, `SWZ`) retain their tiles.
2. **Map-unit layer:** `ne_10m_admin_0_map_units` applied for `PSE` (`GAZ` + `WEB`), `GRL`, and `TWN`.
3. **Parent–region carving (`ne_10m_admin_1_states_provinces`):**
   - `MAP-USA-AK`, `MAP-USA-CA`, `MAP-USA-TX` carved from `USA`.
   - `MAP-CAN-NU`, `MAP-CAN-QC`, `MAP-CAN-YT` carved from `CAN`.
   - `MAP-RUS-SIBERIA` carved from `RUS` using Siberian + Far Eastern Federal Districts (`RUS` manifest spawn sits in Urals; `MAP-RUS-SIBERIA` manifest spawn sits in Sakha/Far Eastern).
   - `MAP-AQ-WEST` (`x < 700`), `MAP-AQ-CENTRAL` (`700 ≤ x < 1550`), `MAP-AQ-EAST` (`x ≥ 1550`) partition Antarctica (`y ≥ 880`).
4. **Non-disputed dependencies mapped to administering roster parent:**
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
5. **Disputed / indeterminate / non-roster polygons kept Neutral (Terra Nullius, `owner=0`):**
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
6. **Unresolved Natural Earth mappings:** 0 (None).

## 4. Roster Coverage, Spawns & Microstate / High-Res Evaluation

- **Total Roster Entries:** 207
- **Playable Countries on World (`2000×1000`):** 184
- **Unplayable (Ranked-Only) Countries:** 23
- **Spawn Sources:** `world_manifest`: 66, `capital`: 114, `interior_fallback`: 4

### Existing 72 World Manifest Spawn Verification

- **Valid & Kept:** 66 / 72
- **Replaced (fell outside country's Natural Earth polygon):** 6 / 72

| ID           | Country  | Manifest Coords | Owner at Manifest | Derived Spawn | Source    |
| ------------ | -------- | --------------- | ----------------- | ------------- | --------- |
| `PAK`        | Pakistan | `[1320, 282]`   | `TJK`             | `[1342, 305]` | `capital` |
| `LVA`        | Latvia   | `[1067, 168]`   | `LTU`             | `[1069, 163]` | `capital` |
| `NER`        | Niger    | `[956, 389]`    | `DZA`             | `[946, 429]`  | `capital` |
| `BEN`        | Benin    | `[932, 476]`    | `GHA`             | `[949, 472]`  | `capital` |
| `BTN`        | Bhutan   | `[1419, 338]`   | `CHN`             | `[1434, 343]` | `capital` |
| `MAP-CAN-YT` | Yukon    | `[243, 131]`    | `CAN`             | `[183, 140]`  | `capital` |

### Microstates & Higher-Resolution Grid Evaluation (`World` vs `GiantWorldMap`)

All mainland microstates are represented on `World` (`2000×1000`), including `VAT` (1 tile), `LIE` (3), `MCO` (3), `SMR` (3), `AND` (6), `SGP` (6), `BHR` (10), `LUX` (24), `BRN` (31), `PSE` (36).

Evaluating the engine's existing higher-resolution `GiantWorldMap` (`4108×1948`, 2,335,403 land tiles = 3.58× `World`):

- `GiantWorldMap` only recovers **1** of the 23 missing small islands (`MUS` = 17 tiles) while **losing** `MCO` and `SGP` (net **172** vs **174** non-regional countries), has lower alignment against Natural Earth (`0.9242` vs `0.9739`), does not match the 72 pinned `World` manifest coordinates, and multiplies simulation land-tile footprint by 3.58×.
- Therefore, Nations uses `World` (`2000×1000`) as its grid, keeping the 23 small island states below `map-generator`'s 30-tile island threshold in Country Rankings with an explicit status explanation.

### Unplayable (Ranked-Only) Island Nations (23)

| Rank | ID    | Country                          |
| ---- | ----- | -------------------------------- |
| #149 | `MLT` | Malta                            |
| #152 | `MUS` | Mauritius                        |
| #158 | `BHS` | Bahamas                          |
| #163 | `BRB` | Barbados                         |
| #172 | `MDV` | Maldives                         |
| #181 | `CPV` | Cabo Verde                       |
| #186 | `LCA` | Saint Lucia                      |
| #188 | `COM` | Comoros                          |
| #189 | `GRD` | Grenada                          |
| #190 | `VCT` | Saint Vincent and the Grenadines |
| #192 | `WSM` | Samoa                            |
| #193 | `KNA` | Saint Kitts and Nevis            |
| #194 | `STP` | Sao Tome and Principe            |
| #195 | `DMA` | Dominica                         |
| #196 | `NRU` | Nauru                            |
| #197 | `SYC` | Seychelles                       |
| #201 | `TON` | Tonga                            |
| #202 | `TUV` | Tuvalu                           |
| #203 | `ATG` | Antigua and Barbuda              |
| #204 | `FSM` | Micronesia                       |
| #205 | `KIR` | Kiribati                         |
| #206 | `MHL` | Marshall Islands                 |
| #207 | `PLW` | Palau                            |

## 5. Starting Warship Placement Verification

- **Playable countries requesting warships:** 105
- **Warships placed on valid ocean tiles (navigable on `map.bin` & `map4x.bin`):** 282 / 282
- **Placement exceptions:** 0
