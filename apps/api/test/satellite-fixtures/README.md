# Satellite test fixtures

Recorded on 2 December 2026 by `record.mjs` in this folder (`node apps/api/test/satellite-fixtures/record.mjs`, needs the internet). The API tests (`satellite-fake.ts`) and the browser tests' stand-in (`e2e/satellite.mjs`) serve these files instead of the live services.

- `stac-items.json`: six Earth Search entries for tile 33UXU, trimmed to the properties and band addresses the app reads.
- `<scene>-<band>.tif`: the window of each band over Goślinowo 64 and 69 (the demo farm's "Pole za lasem") with about 200 m around: 74 × 82 pixels of 10 m, 37 × 41 of 20 m, the real values.

Each recorded image is cut to the window, so its grid starts at the window's corner, not the tile's. The entries say so in `red`'s `proj:transform`, which the app reads the grid from.

| Scene | Date | Over the field | Bands |
|---|---|---|---|
| `S2B_33UXU_20261202_0_L2A` | 2 Dec 2026 | 34% clear (cirrus) | SCL |
| `S2A_33UXU_20261202_1_L2A` | 2 Dec 2026 | 0% clear | SCL |
| `S2A_33UXU_20261129_0_L2A` | 29 Nov 2026 | clear | all |
| `S2C_33UXU_20261120_0_L2A` | 20 Nov 2026 | cloud (tile only 25% cloudy) | SCL |
| `S2B_33UXU_20260827_0_L2A` | 27 Aug 2026 | clear | all |
| `S2A_33UXU_20260801_0_L2A` | 1 Aug 2026 | partly cloudy (60%) | all |

`satellite-fake.ts` adds three entries the app must leave out: an older processing of 27 August, an image off the field, and one without its classification band.
