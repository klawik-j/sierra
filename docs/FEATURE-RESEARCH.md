# Feature research: fields, economics, precision farming

Research for the features a potential client asked for (30 Nov 2026). It covers how the features depend on each other, how they fit Sierra, and what the third-party services allow.

Each finding is marked:

- **Tested**: I called the live service on 30 Nov 2026 and saw the result.
- **Docs**: read in the provider's official documentation, not exercised.
- **Not checked**: from general knowledge or not researched yet. Verify before relying on it.

## 1. Requested features

| # | Feature | Category |
|---|---|---|
| 1 | Fields/parcels registry with boundaries on a map | Fields and land data |
| 2 | Geoportal import: boundary and area from a parcel number | Fields and land data |
| 3 | Soil quality classes (klasy bonitacyjne) | Fields and land data |
| 4 | Treatment log per field (product, dose) | Field operations |
| 5 | Yield records per field and season | Field operations |
| 6 | Costs and revenues per field, crop and season | Economics |
| 7 | KSeF purchase invoice import, feeding a product list | Accounting and purchases |
| 8 | Soil nutrient maps from soil tests | Precision farming |
| 9 | Vegetation maps from satellite images | Precision farming |
| 10 | Water index layer | Precision farming |
| 11 | Yield maps from combine sensors | Precision farming |
| 12 | Fertilizing map built from several layers | Variable-rate fertilizing |
| 13 | Export to the tractor terminal | Variable-rate fertilizing |

## 2. How the features depend on each other

```mermaid
flowchart TD
    F[1 Fields registry + map] --> G[2 Geoportal import]
    G --> S[3 Soil quality classes]
    F --> SE[Seasons and crops per field]
    SE --> T[4 Treatment log]
    SE --> Y[5 Yield records]
    P[Product list + purchases] --> T
    K[7 KSeF import] --> P
    T --> E[6 Economics]
    Y --> E
    P --> E
    F --> V[9 Vegetation map]
    F --> W[10 Water index]
    F --> N[8 Soil nutrient map]
    F --> YM[11 Yield map]
    S --> R[12 Layered fertilizing map]
    V --> R
    W --> R
    N --> R
    YM --> R
    R --> X[13 Export to tractor]
```

What follows from this:

- **The fields registry is the foundation.** Every other feature except KSeF import needs a field with a boundary.
- **Two tracks split off after it** and can be built independently: economics (4, 5, 6, 7) and maps (3, 8 to 13).
- **Two building blocks were not named by the client but are required:** seasons and crops per field, and a product list with purchases. Treatments, yields and economics all hang on them.
- **KSeF import does not depend on fields.** It only fills the product list, so it can be built at any point, but it has little value before the treatment log exists.
- **The export (13) is the end of the longest chain.** It needs at least one map layer and the fertilizing map before it can be built.

## 3. Fit with the current app

- **Fields (1 to 3) fit well.** `assets` already has a `kind` column and a `details` JSON column, and the requirements name fields/parcels as a planned asset kind. Tickets already link to assets, so a field gets tickets, photos and history for free.
- **Field operations and economics (4 to 6) fit well.** Sierra already has "Field work" tickets, time logs and machines. A treatment can be created from a finished ticket, and labour and machine time can later feed the cost side. Reports and cost data are already a role capability.
- **KSeF (7) fits as an optional per-farm integration.** It is the first feature where Sierra stores a credential for an outside system, so it needs encrypted secret storage per organization.
- **Maps (8 to 13) are a different kind of product.** They add map rendering, raster processing and file-format work that Sierra has none of today. They fit as a module on top of fields, but they are the biggest scope increase.
- **Hosting cost.** The target is under about €10/month on a t4g.nano. Features 1 to 7 do not threaten that. Raster work might: a field is only a few thousand 10 m pixels, so it should be light, but this is not measured.

## 4. Third parties

### 4.1 Parcels: ULDK (GUGiK)

Use for feature 2.

- **Access (Docs):** no registration and no API key. Free.
- **Limits (Docs):** 200 requests/minute between 6:00 and 18:00, 40/minute otherwise, 10,000/day per IP. A free IP whitelist is available by e-mail to `uslugi.iip@gugik.gov.pl`.
- **Lookup by parcel id (Tested):** `GetParcelById&id=022602_1.0003.59&result=geom_wkt&srid=4326` returned the parcel polygon in WGS84.
- **Lookup by map point (Tested):** `GetParcelByXY&xy=21.0,52.2,4326` returned the parcel id. This allows "tap the map to add a parcel".
- **Parcel id format:** TERYT-based, for example `022602_1.0003.59` (commune, precinct, parcel number). The farmer usually knows precinct name and parcel number, so the UI needs a commune and precinct picker. ULDK has search requests for this (**Not checked**).

### 4.2 Official area and soil class: KIEG (GUGiK)

Use for features 2 and 3. KIEG is the national service that fronts the county land registers.

- **Access (Tested):** public WMS, no key: `https://integracja.gugik.gov.pl/cgi-bin/KrajowaIntegracjaEwidencjiGruntow`.
- **Layers (Tested):** `dzialki`, `numery_dzialek`, `kontury` (soil class contours), `uzytki` (land use), `budynki`, `obreby`.
- **Attributes at a point (Tested):** `GetFeatureInfo` with `INFO_FORMAT=text/xml` returned the parcel id, the **registered area in hectares** (0.2437 for the test parcel), land use code and contour code.
- **Result:** the official area is available. Sierra does not have to compute it from the polygon.
- **Overlay:** the `kontury` and `uzytki` layers can be shown as a map overlay with no processing on our side.
- **Coverage:** not every county is included. The service has a `powiaty` layer listing the included ones. Coverage for the client's county is **Not checked**.

### 4.3 Soil class polygons: county WFS

Needed only if soil class is used as a calculation layer in feature 12. Viewing it needs only 4.2.

- **Registry (Tested):** `https://integracja.gugik.gov.pl/eziudp/` lists each county's services. For county 0226 it returned an EGiB WFS address.
- **One county (Tested):** `https://wms.powiat-zlotoryja.pl/zlotoryja-egib` offers `ms:kontury_klasyfikacyjne`, `ms:uzytki`, `ms:dzialki`.
- **Risk:** each county runs its own server. I checked one. Layer names, attributes and availability in other counties are **Not checked**, and I expect them to differ. Plan for a per-county adapter and a manual-drawing fallback.

### 4.4 Invoices: KSeF API 2.0 (Ministry of Finance)

Use for feature 7. Source: the official integrator guide at `github.com/CIRFMF/ksef-api`.

- **Environments (Docs):** TEST (`api-test.ksef.mf.gov.pl`), DEMO and PROD (`api.ksef.mf.gov.pl`). TEST accepts self-signed certificates and random NIPs, so development needs no real farm data.
- **Do we need permission as a vendor?** I found no integrator registration or approval step in the guide. Access is granted by the taxpayer, per farm. I did not read every page, so treat this as likely, not certain.
- **Cost:** the guide mentions no fees. I did not find an explicit statement that the API is free (**Not checked**).
- **How a farm connects (Docs):** the farmer creates a KSeF token with the `InvoiceRead` permission and gives it to Sierra. Sierra exchanges it for a short-lived access token (`/auth/challenge`, then token authentication). A KSeF certificate is the alternative.
- **The first token needs a signature (Docs):** generating the first token requires a one-time login with an electronic signature. In practice the farmer does this in the ministry's own KSeF application, not in Sierra.
- **Token rules are changing now (Docs):** new token endpoints (`/tokens/rev2`) add a validity period and an approval step. They reach PROD on 1 Jan 2027. The old token endpoints are retired on 30 Sep 2027. Build against the new ones and plan a "reconnect KSeF" flow for expired tokens.
- **Downloading (Docs):** the recommended sync is `POST /invoices/exports` in adjoining time windows using the High Water Mark date, then deduplication from `_metadata.json`. Purchases are the invoices where the farm is the buyer (`Subject2`).
- **Limits (Docs):** metadata query and export: 8/second, 16/minute, 20/hour. Single invoice by number: 64/hour. A nightly sync per farm fits easily.
- **Invoice content:** invoices are FA(3) XML with line items (name, quantity, unit, price). Field names must be taken from the XSD in the guide (**Not checked**).
- **VAT RR (Docs):** a separate `FA_RR` schema exists and is live on PROD, so flat-rate farmer invoices can be in KSeF.
- **Client libraries:** the official ones are C# and Java. Sierra is TypeScript, so we write a small client from the OpenAPI spec or use a community one (**Not checked**).

Open legal question, **Not checked** (the ministry's pages returned 404 today): which of the client's purchases actually land in KSeF. It depends on whether the farm is an active VAT payer or a flat-rate farmer and whether sellers invoice it by NIP. Ask the client, and confirm with their accountant.

The hard part is not the API. Invoice lines are free text ("Roundup 360 Plus 20L"). Turning them into products with a unit and a price per litre or kilogram needs a matching step the user confirms.

### 4.5 Satellite images: Sentinel-2

Use for features 9 and 10.

- **Access (Tested):** the Earth Search STAC catalogue (`earth-search.aws.element84.com/v1`) needs no key. A query for a point in Poland returned a scene from 29 Nov 2026.
- **Data (Tested):** each scene has cloud-optimized GeoTIFFs for red, near-infrared, short-wave infrared and a scene classification band (for masking clouds).
- **Vegetation index:** NDVI from red and near-infrared, 10 m resolution.
- **Water index:** NDMI or NDWI from near-infrared and short-wave infrared. The short-wave band is 20 m. Which index competitors mean by "water index" is **Not checked**.
- **Processing:** `geotiff` (npm, MIT) reads only the part of the file that covers a field. Not tested on our server size.
- **Alternative:** the Copernicus Data Space services compute indices server-side. Their free quota and terms are **Not checked**.
- **Google Maps imagery cannot be used** for this. It has no near-infrared band, and using it for analysis is against its terms (**Not checked** against the current terms text).
- **Limit:** cloud cover. In autumn and winter there may be weeks without a usable image.

### 4.6 Tractor export and machine files

Use for features 11 and 13.

- **ISOXML (ISO 11783-10)** is the common task-file format for terminals. The `isoxml` npm package (Apache-2.0, v1.11.2) reads and writes it in TypeScript. It exists and is maintained. Its support for prescription grids is **Not checked**.
- **Shapefile** is the usual fallback. `@mapbox/shp-write` writes it, `shpjs` reads it.
- **Yield maps** arrive as ISOXML logs, shapefiles or maker-specific formats. Which formats the client's combine produces is **Not checked**.
- **Maker cloud APIs** (John Deere Operations Center and others) are **Not checked**. File export and import by USB or the maker's portal is the starting point.
- **Real-hardware testing is required.** Terminals differ in which parts of ISOXML they accept.

### 4.7 Soil test results

Use for feature 8. **Not checked.** Results come from regional chemical-agricultural stations or private labs, and I know of no public API. The input is most likely a file (CSV, XLS, shapefile or PDF) with sample points or zones. We need a sample file from the client before designing this.

## 5. Technical foundations

- **Field model:** asset kind `field`, made of one or more cadastral parcels. Store per parcel: id, registered area, boundary. Store per field: its own boundary (it can differ from the parcels), usable area.
- **Geometry storage:** GeoJSON in a JSON column, WGS84. It works on both PGlite and PostgreSQL with no extension. PostGIS is possible later (`@electric-sql/pglite-postgis` exists on npm) but adds a production dependency.
- **Geometry maths:** `@turf/*` for area and intersections, `proj4` for Polish coordinate systems.
- **Map:** MapLibre GL or Leaflet. Both are open source and handle WMS overlays. The base map source is **Not checked** (GUGiK publishes an orthophoto service).
- **External calls go through the API server,** with caching. That keeps us inside ULDK limits and hides KSeF tokens from the browser.
- **Secrets:** KSeF tokens encrypted at rest, per organization, never returned to the client.
- **Background jobs:** KSeF sync and satellite refresh need a scheduler. Sierra has none today.

## 6. Suggested build order

1. **Fields registry and map**, with Geoportal import (ULDK plus KIEG). Features 1, 2 and the view-only part of 3.
2. **Seasons, crops, product list, treatment log, yield records.** Features 4 and 5. Products entered by hand.
3. **Economics report** per field, crop and season. Feature 6.
4. **KSeF import** into the product list. Feature 7.
5. **Satellite layers,** view only. Features 9 and 10.
6. **Soil test and yield map import.** Features 8 and 11.
7. **Layered fertilizing map and tractor export.** Features 12 and 13.

Steps 1 to 4 give a complete economics product with low technical risk. Steps 5 to 7 are where the unknowns are.

## 7. Questions for the client

- Which county are the fields in? (Decides KIEG and WFS coverage.)
- Is the farm an active VAT payer or a flat-rate farmer, and do suppliers invoice it by NIP?
- Which tractor terminal, spreader and combine do they use, and which file formats do those accept and produce?
- Can they send one soil test result file and one yield map file?
- Which competitor apps did they see, and what did "water index" mean there?

## 8. Findings from building step 1 (30 Nov 2026)

Added after step 1 (fields registry, map, Geoportal import) was built. Sections 1 to 7 above are unchanged; where a point below settles something marked **Not checked** there, it says so. Same labels as above.

### ULDK (settles "search requests" in 4.1)

- **Search by precinct name and parcel number (Docs, Tested):** `GetParcelByIdOrNr&id=Krzewina 134`. The first line of the answer is the number of parcels found, then one row per parcel. The name must be the whole precinct name with Polish letters; case does not matter (`krzewina 134` works, `Stara Wies 756` finds nothing, and a prefix such as `Krzew` finds no precinct).
- **Names are not unique (Tested):** "Stara Wieś 756" returns 8 parcels, "Dąbrowa 12" returns 61. Asking for `commune,county,voivodeship` in `result` gives what the user needs to pick the right one. Putting the commune into the query (`Bogatynia Krzewina 134`) found nothing.
- **Precincts by name (Tested):** `GetRegionByNameOrId&id=Krzewina` lists the precincts of that name. Not used: building a parcel id from a precinct id fails where the id carries a map sheet (`060606_2.0014.AR_3.756`), and `GetParcelByIdOrNr` already handles that.
- **Failures (Tested):** always HTTP 200; the first line is `-1 brak wyników`, also for a malformed id or a point in the sea. "Not found" and "county server failed" cannot be told apart.
- **Terms (Docs):** free also in a paid application, no licence agreement; the source has to be named ("Źródło: GUGiK, ULDK").
- **Names differ by source (Tested):** the same parcel came back once as "Obręb 3 / Złotoryja (miasto)" and once as "OBRĘB 3 / ZŁOTORYJA". Sierra tidies names in capitals.

### KIEG (adds to 4.2)

- **Arable parcels (Tested, 10 rural points):** `Oznaczenie konturu` is a comma-separated list of every contour on the parcel, e.g. `RIIIb,Br/RIIIb,S/RIIIb,RIVa,RIVb,W`. It is the same wherever in the parcel the point is, and whichever layer is queried, so **the class at a point cannot be read** and neither can the area of each class. `Oznaczenie użytku` was empty in every answer.
- **Area (Tested):** two or four decimals depending on the county (`0.32`, `17.5600`).
- **Counties without figures (Tested):** 3 of the 10 points (powiat krakowski, szczecinecki, łomżyński) returned the parcel with a blank area and no contours. The `powiaty_uzytki` coverage layer shows the whole country as included, so it does not predict this. Settles "coverage" in 4.2 only in part: the client's county still has to be tried.
- **Speed (Tested):** usually 0.2 to 0.5 s, but single answers took 5 s and 36 s. Sierra waits 8 s, then uses the computed area and lets the user fetch again.
- **Terms (Docs, in the WMS capabilities):** no restrictions except automatic collection of images or `GetFeatureInfo` answers (harvesting). Asking about a parcel the user is adding is fine; a job that refreshes all parcels would not be.
- **Overlay (Tested):** `dzialki` and `kontury` are drawn only from scale 1:10 000 (web map zoom 17), parcel numbers from 1:1 500. Contours are thin lines **without class labels**. Web-mercator (EPSG:3857) is supported and the browser may load the tiles directly.

### Map and geometry (settles "base map source" in 5)

- **Aerial photos (Tested):** GUGiK orthophoto WMTS, `https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMTS/StandardResolution`, has a standard web-mercator tile grid, zoom 0 to 19, no key, browser access allowed.
- **Map with place names (Tested, capabilities only):** GUGiK's topographic WMTS services exist only in Polish grids (EPSG:2180, 4326), not web-mercator.
- **Map with names in web-mercator (Tested, capabilities and tiles, 2026-12-02):** GUGiK also serves a rendering of OpenStreetMap, `https://mapy.geoportal.gov.pl/wss/ext/OSM/BaseMap/service` (WMTS, layer `osm_3857`, zoom 0 to 19, zoom levels named with two digits). Its capabilities state no fee and no restriction on use except harvesting, with the data under the ODbL. Sierra uses it for the map with names, in place of OpenStreetMap's own tile server, whose policy covers light use only.
- **Area maths (Tested):** `@turf/area` assumes a sphere of mean radius and reads 0.39% low in Poland. Sierra computes area on the WGS84 ellipsoid instead; this matched the closed-form value to 0.0001% and a PUWG-1992 calculation to 0.007%, and came within 0.0002 ha of the registered area on five parcels.
- **Registered and geometric area differ (Tested, about 20 parcels):** mostly by under 1%, but by 3 to 4% either way on four of them. The registered figure is the legal one, so a computed area is always shown as computed.
- **National EGiB WFS (Tested, capabilities only):** `https://mapy.geoportal.gov.pl/wss/service/PZGIK/EGIB/WFS/UslugaZbiorcza` offers parcels and buildings for the whole country. Whether it carries the registered area for the counties where KIEG has none is **Not checked**.

## 9. Findings from building step 2 (1 Dec 2026)

Added after step 2 (seasons and crops per field, product list, treatment log, yield records) was built. Same labels as above; "Docs" here means the official legal text.

### The plant protection record (ewidencja zabiegów)

- **What it must contain (Docs, Reg. (EC) 1107/2009 art. 67(1)):** professional users keep records of the products they use for at least **3 years**: product name, time and dose, area and crop. Shown to the authority on request.
- **Content and format (Docs, Implementing Reg. (EU) 2023/564, Annex):** product name and **authorisation number**; date and, where relevant, **start time**; dose (kg or l per ha); treated area (ha); crop by **EPPO code**; **BBCH** growth stage where relevant; location as the LPIS/GSAA parcel of the area-aid application, or another identification the Member State sets. Seed treatment and closed spaces have their own items. The user's name and the reason are not in the Annex; Member States may add items.
- **Electronic (Docs, 2023/564 art. 2, 3, 5):** machine-readable electronic records, made without undue delay; a paper record must be converted within 30 days (Member States may allow until 31 January of the next year for uses before 2030). Applies from **1 January 2026**. Amended by **(EU) 2025/2203** (31 Oct 2025): Member States may leave uses before 1 January 2027 on paper.
- **Poland (Docs, ustawa o środkach ochrony roślin, Dz.U. 2026 poz. 624; amendment Dz.U. 2025 poz. 1697):** art. 35 ust. 3 pkt 2 requires the **reason for the treatment** ("przyczyna wykonania zabiegu") in the record (integrated pest management); art. 37 makes the landholder keep a copy when a contractor sprays; art. 76 makes missing records a petty offence. New art. 78a uses both options: treatments before 1 January 2027 need not be electronic, and paper records may be converted by 31 January of the following year. In practice: electronic for the 2027 season, with conversion due by 31 January 2028 (my reading of the two together). Art. 67 of the Polish act is about training providers, not records.
- **Government tool (Not checked):** the bill's memorandum says the delay is to build an IT tool for farmers; I found no live app or official format. Whether Sierra should export to it can only be decided once it exists.
- **Fertilizers (Docs, nitrates programme, Dz.U. 2023 poz. 244):** holdings of 10 ha or more, or 10 livestock units or more, keep a nitrogen plan or calculation and a record of nitrogen fertilizing (date, crop and area, fertilizer, dose) for 3 years, paper or electronic.
- **What Sierra holds:** a spraying stores all of the 2023/564 items except the EPPO code (crops are Sierra codes, mappable later; mapped in section 12) and the LPIS parcel (a field has its cadastral parcels with TERYT ids; the LPIS "działka rolna" from the area-aid application is a different unit and is not imported). The reason, who did it and the spray volume are stored too. The export is built: section 13.

### Seasons and crops

- **A season is the harvest year (Not checked against an official source; matches common use and the brief).** Autumn sowing and spraying of winter crops belong to next year's harvest. Sierra stores the season on every record and suggests the crop from the date and the kind of work; the user sees and can change it.
- **Several crops per field and season** happen (catch crops, split fields). The model allows any number; one main crop is the common case.
- **Crop list:** a fixed list of about 25 common Polish crops with winter and spring forms apart, plus "other" with a name. EPPO codes for them are **Not checked** and not stored. (Settled in section 12: each crop has its EPPO code.)

### Units and quantities

- Doses are stored per hectare and in total, in the product's own unit (l, ml, kg, g, t, seed units). Small-dose herbicides are dosed in grams (e.g. 20–30 g/ha), so grams and millilitres are units of their own rather than fractions of kg or l. Seed of hybrids (maize, rapeseed, sugar beet) is sold in seed units (jednostki siewne).
- Yields in t, dt (decitonne, "kwintal"), kg or pieces (bales), with grain and straw as separate records, and moisture for grain.

### For step 3

Prices go against `products` (a purchase with a price per product unit) and multiply `treatment_products.quantity`; revenue goes against `yields` per crop and season; labour comes from the ticket a treatment links (`treatments.ticketId`, time logs), machine use from `treatment_machines`. Details: [agents/farm-assets/crops-and-treatments.md](agents/farm-assets/crops-and-treatments.md).

## 10. Findings from building step 3 (1 Dec 2026)

Added after step 3 (purchases, costs, revenues, the economics report) was built. Same labels as above; "Docs" here means the official legal text.

### VAT and income (settles "VAT status" in 7 only as far as the model goes)

- **Flat-rate farmer (Docs, ustawa o VAT, Dz.U. 2025 poz. 775):** exempt on supplies of his produce (art. 43 ust. 1 pkt 3), so he does not deduct input VAT; his real costs are gross. A VAT-registered buyer issues a faktura VAT RR (art. 116) and pays a flat-rate refund (art. 115 ust. 1). Art. 115 ust. 2 sets the base rate at 6.5%; the **7%** in use comes from the temporary rule in art. 146ef ust. 1 pkt 3 (since 2024). His income from a sale is the amount with the refund, so Sierra counts gross for both costs and revenues when the farm chooses "rolnik ryczałtowy".
- **Active VAT payer (Docs, art. 86):** deducts input VAT, so costs and revenues are net.
- **Fertilizers and plant protection products (Docs):** Annex 3 (nominally 7%), raised to **8%** by art. 146ef ust. 1 pkt 2. Sierra's purchase lines default to 8%.
- **Direct payments (Docs, ustawa o Planie Strategicznym WPR, Dz.U. 2026 poz. 1462):** paid per hectare of eligible land (art. 26); coupled payments per hectare of specific crops (art. 29: legumes for seed, fodder crops, starch potatoes, sugar beet, hops and others). Sierra lets a subsidy belong to the whole farm (spread by hectares), a crop (spread over its fields) or a field.
- **Fuel excise refund (Docs, Dz.U. 2026 poz. 546):** a per-hectare-capped refund of excise in farm diesel (rate × 110 l × hectares). Entered as an "other" revenue.
- **KSeF and flat-rate farmers (Docs, ksef.podatki.gov.pl FAQ 2.0):** from 1 Feb 2026 invoices to a NIP are received through KSeF, so fertilizer and chemical invoices to the farm will be there. Issuing VAT RR in KSeF is optional from 1 April 2026 and needs the farmer's statement in KSeF. Whether step 4 can read a flat-rate farmer's purchase invoices with a token he creates is **Not checked**.

### The model (for step 4)

- **Purchases are documents with lines** (`purchases`, `purchase_lines`), with `source` and `sourceRef`, so a KSeF invoice lands in the same tables; a line's `productId` may stay empty until the user matches it. Lines in pieces (a 20 l canister) will need a pack size before they can price a product.
- **Price rule:** latest purchase on or before the treatment day, else the first after it (marked). Simple to check by hand against an invoice; a season average or moving average can replace `pickPrice()` without a data change.
- **Unsold harvest** is valued at the season's average sale price of the crop and shown as an estimate; with no sale at all, it is listed as missing.
- **Labour and machine time** are not priced: Sierra has time logs and machine links but no hourly rates.

Details: [agents/farm-assets/economics.md](agents/farm-assets/economics.md).

## 11. Findings from building step 5 (2 Dec 2026)

Added after step 5 (satellite layers, view only) was built. Steps 4, 6 and 7 are on hold. Same labels as above; "Tested" here means measured against the live services.

### Data and values (settles 4.5)

- **Catalogue (Tested):** Earth Search answers `POST /search` with bbox, dates and `query: {"eo:cloud_cover": {"lt": 95}}`; its `fields` filter is ignored, so a page of 100 items is about 1.7 MB. A season window (15 months) over one field: about 175 items under 95% tile cloud, 2 s per page. No key, no account.
- **Images (Tested):** `geotiff` reads a field's window with HTTP range requests: a 64 KB header and one 1024 px internal tile per band. A 6 ha field: 5 bands, 35 requests, 5 MB, 3.8 s from a home connection, +14 MB of memory. The bucket allows cross-origin reads (`Access-Control-Allow-Origin: *`).
- **The offset (Tested):** for every recent item Earth Search sets `earthsearch:boa_offset_applied: true`, and its files are exactly 1000 below ESA's original values for every pixel, compared with Microsoft Planetary Computer's copy of the same pass (anonymous token, no account). The `raster:bands` entry still says `offset: -0.1`; applying it gives an NDVI of 1.25 on a summer field. So: reflectance = DN / 10 000 when the flag is true, (DN − 1000) / 10 000 for baseline 04.00+ without it, DN / 10 000 before 2022. Items of 2021 exist twice: baseline 03.00 (flag false) and a 05.00 reprocessing (flag true).
- **Independent check of values (Tested):** NDVI of one pixel on 27 Aug 2026 from Earth Search (red 948, NIR 2205) and from the ESA original (1948, 3205 minus 1000) is 0.3987 both ways; using the ESA file without removing the offset would give 0.244, a plausible and wrong value.
- **Clouds (Tested):** the tile's cloud figure says little about one field. Over "Pole za lasem", August to December 2026: 55 passes under 95% tile cloud, 28 of them clear over the field; a tile at 1% had the field fully clouded (morning fog), one at 82% had it clear. Checking a field means reading its scene classification: one small tile, about 200 KB.
- **Alignment (Tested):** NDVI of a 1.2 km window around the field against the GUGiK aerial photo: field edges, strips and the village line up by eye, and the correlation of edges peaks at (0, 0) for two August passes and at (0, +1 pixel) for three autumn ones, in each case within one pixel; the direction varies between passes, as Sentinel-2's own geolocation does. In the app, the change from stubble (parcel 69) to a standing crop (64) on 27 Aug 2026 falls on the cadastral line between them.
- **Licence (Docs):** the Copernicus Sentinel data legal notice allows reproduction, distribution, adaptation and combination; modified data must carry "Contains modified Copernicus Sentinel data [Year]". AWS's registry entry points to the same notice.
- **Water index:** NDMI ((B8A − B11)/(B8A + B11), 20 m) describes water in the crop's leaves; NDWI in its common (McFeeters) form is for open water. Sierra calls it "Wilgotność roślin (NDMI)" and says it does not measure soil moisture. Which index the competitor shows is still **Not checked**.
- **Copernicus Data Space** would compute indices on its side but needs an account; not used. Nothing here needs one.

### The design (for steps 6 and 7)

- **On the server, on demand, kept in the database:** a dates list costs about 200 KB per pass checked, an opened date 5 MB once; the browser gets a few KB. Reading in the browser would cost every phone 5 MB per date. No scheduler.
- **Values on a known grid:** each opened date stores NDVI (10 m) and NDMI (20 m) as numbers on the image's UTM grid with the field's inside mask and the reason for each hidden pixel. A combined fertilizing map can read them for a field and date and resample them; the outline hash keeps old outlines apart.
- **One map component for every layer:** `LandMap` takes a group of data layers for its layer control and a grid of coloured pixels clipped to the outline; soil test and yield maps can use the same props and legend pattern.
- **Server cost:** one image computed at a time, about +15 MB of memory for a usual field and +55 MB at the 3 km limit; three cloud checks at a time.

Details: [agents/farm-assets/satellite.md](agents/farm-assets/satellite.md).

## 12. Findings from building the product register (4 Dec 2026)

Added after Phase A feature 2 (products picked from the official plant protection product register, label checks, EPPO codes) was built. Same labels as above; "Tested" here means downloaded and read on 4 Dec 2026.

### The register on dane.gov.pl (settles "Not checked: how the register is published")

- **Where (Tested):** the ministry (MRiRW) publishes the register as open data, monthly, without a key. The dane.gov.pl API lists each dataset's files, newest first: `https://api.dane.gov.pl/1.4/datasets/<id>/resources?sort=-data_date`; each resource has `title` (with the day it describes, "rejestr podstawowy - 30.11.2026 r."), `data_date` (when it was published, 2026-12-01) and `file_url`.
- **Dataset 550, "Wyszukiwarka środków ochrony roślin" (Tested), what Sierra reads:** "rejestr podstawowy" (XLSX, 390 KB, 2 963 products: `id_sor`, `nazwa`, `producent_prosty`, `NrZezw`, `Rodzaj`, `Zawartosc_SBCZ_prosty`, `TerminZezw`, `TerminDopSprzedazy`, `TerminDopuszczenia`, `etykieta`, `Op`, `BazowySor`) and "rejestr zastosowań" (XLSX, 1.35 MB, 18 691 uses: `id_sor`, `uprawa`, `agrofag`, `dawka`, `termin`, `grupa`, `maloobszarowe`, `metody_stosowania`, `laczne_stosowanie`). They join on `id_sor` (a GUID in braces); every use has a product and two products have no use. The same dataset has "rejestr kart" (CSV, the label as a document per product) and dictionaries of crops (628 distinct values in the uses), pests, active substances, kinds and groups. The CSVs are **Windows-1250**, `;`-separated, quoted, CRLF.
- **Ids are stable (Tested):** the October and November files share 2 945 `id_sor` with the same name and number; 18 were new and 8 gone. So a farm's product can keep the id across months.
- **Dates (Tested):** the three date columns are, in the wording of dataset 981's headers, the authorisation's expiry, the end of the period for selling and distributing stock, and the end of the period for storing and using it. They are dates in Excel's serial form. A product stays listed after its authorisation ends and drops out after its use-up date: the November file still had 8 products past it (e.g. Mepcy, all three dates 15 Oct 2026), and the 8 that left in November had reached it.
- **Text quirks (Tested):** cells carry `_x000D_` (an escaped carriage return) before line breaks; the dose is free text ("Maksymalna dawka dla jednorazowego zastosowania: 0,8 l/ha", "Zalecana dawka …: 0,33-0,65 l/ha", "1 l/ha", per m², per 100 kg of seed, tank mixes with other products). Sierra reads a maximum per hectare from 16 653 of 18 678 uses (89%); the rest are shown as text only. Crops are comma-separated lists of the dictionary's names, with forms apart ("pszenica ozima") and generic names ("pszenica", "zboża").
- **Dataset 981, "Rejestr środków ochrony roślin" (Tested):** one XLSX of 2 971 products with the holder's address, hazard classes and packages, no `id_sor` and no uses. Not needed: dataset 550 has everything the checks use.
- **Dataset 1262, withdrawn products (Tested):** a legacy XLS (BIFF) with month headings in the rows, number and name but no `id_sor`. Not used: Sierra keeps a product that leaves dataset 550 and marks it withdrawn from that month, which is what a farm linked to it needs to know.
- **Cost on Sierra's server (Tested):** reading both files row by row takes about 0.1 s and 30 MB of memory; loading them into the database (one transaction, batches of 200 and 500 rows) about 1.3 s on PGlite. The list of files is 50 KB, so checking for a new month every few hours costs nothing.
- **Licence (Docs):** dane.gov.pl publishes the data for reuse under the Polish act on open data (ustawa o otwartych danych); the source is named wherever Sierra shows it ("Rejestr środków ochrony roślin MRiRW, stan na …, dane.gov.pl").
- **eAgronom (from the earlier research):** its catalogue shows an "in the ŚOR register" flag from a snapshot of 15 Feb 2019. Sierra's register follows the ministry within hours of a new month.

### EPPO codes (settles "EPPO codes Not checked" in 9)

Checked one by one in the EPPO Global Database (`https://gd.eppo.int/taxon/<code>`, and its search) on 4 Dec 2026 (Tested). EPPO has codes of its own for the winter and spring forms of the main cereals and rape, so the record can tell them apart:

| Sierra crop | EPPO code | EPPO name |
|---|---|---|
| winter / spring wheat | TRZAW / TRZAS | soft wheat (winter) / (spring) |
| winter / spring barley | HORVW / HORVS | barley (winter) / (spring) |
| winter / spring triticale | TTLWI / TTLSO | triticale (winter) / (spring) |
| winter rye | SECCW | rye (winter) |
| oats | AVESA | Avena sativa (Sierra has one oats crop; EPPO's AVESW / AVESP are its forms) |
| cereal mix | YCERE | cereals |
| winter / spring rapeseed | BRSNW / BRSNS | rape (winter) / (spring) |
| grain maize, silage maize | ZEAMX | Zea mays (EPPO has no code per use) |
| sugar beet | BEAVA | Beta vulgaris subsp. vulgaris var. altissima |
| potatoes | SOLTU | Solanum tuberosum |
| peas | PIBSX | Pisum sativum |
| faba bean (bobik) | VICFM | Vicia faba subsp. minor |
| lupin | LUPSS | Lupinus sp. |
| soybean | GLXMA | Glycine max |
| sunflower | HELAN | Helianthus annuus |
| buckwheat | FAGES | Fagopyrum esculentum |
| grass | 3GRAC | grass crops |
| clover | TRFSS | Trifolium sp. |
| alfalfa | MEDSA | Medicago sativa |
| fallow | YBRAC | fallow |
| catch crop, other | none | a mix of species, or the farm's own crop |

Which code the government's record tool will expect for a mix or a group, once it exists, is **Not checked**.

Details: [agents/farm-assets/crops-and-treatments.md](agents/farm-assets/crops-and-treatments.md).

## 13. Findings from building records and printouts (4 Dec 2026)

Added after Phase A feature 3 (the plant protection record with its completeness check and exports, the field card, the treatment list export) was built. Same labels as above.

### The record's format (decision)

- **No official electronic format (Not checked again since section 9):** the law asks for "machine-readable" electronic records (2023/564 art. 3) without a schema, and the government tool announced in the memorandum to the Polish amendment was not found. Sierra therefore writes the record in forms anyone can read by machine: **XLSX** and **CSV** (UTF-8 with a byte order mark, `;` and decimal commas as Polish Excel expects, Polish headers, one column per item of the Annex plus the Polish reason, who did it, spray liquid and what the line lacks) and **JSON** (`format: "sierra.plant-protection-record/1"`, English keys, days ISO, crop by EPPO code, location by TERYT parcel identifiers, `missing` per line) for software. The **PDF** is the printed copy for an inspection. When an official format appears, it is one more builder over the same lines (`protectionRows`).
- **One line per product per treatment and field:** the Annex names a product with its dose; a tank mix is several lines. Fertilizers of a mix are not plant protection products and are left out.
- **Location:** the field's cadastral parcels (TERYT identifiers). The Annex prefers the LPIS/GSAA parcel of the area-aid application or another identification the Member State sets; Poland has set none yet, and the LPIS parcel needs the ARiMR GML import (Phase B).
- **Language:** the record's files are always in Polish (the reader is the Polish inspection, PIORiN); the screens follow the user's language.

### Making the documents without the server (Tested on the built app, 4 Dec 2026)

- **PDF:** jsPDF 4.2 with jspdf-autotable 5 in the browser. The chunk is 434 kB (141 kB gzipped) and is loaded only by the records screens, which start fetching it when they open; jsPDF's optional parts (html2canvas, canvg, DOMPurify) become separate chunks that are never requested. Text is in Figtree (the app's own font, SIL Open Font License), cut to Latin with Polish letters with fontTools: 27 kB per weight, fetched once; jsPDF embeds only the glyphs used and a ToUnicode map, so the text can be searched and copied (checked with pdftotext). A record of one line is about 20 kB; a field card with three treatments about 20 kB. The server only answers JSON, so the t4g.nano does no PDF work.
- **XLSX without a library:** a ZIP of stored parts (no compression) with inline strings, a bold frozen header with filters and a second sheet with the farm and the legal basis. Read back without warnings by openpyxl 3.1 and converted by LibreOffice 26.8; SheetJS (about 900 kB, and its npm release is outdated) was not needed.
- **eAgronom (from the earlier research):** its field cards and "Ewidencja zabiegów ŚOR" are listed on its reports page, each behind a padlock until the annual licence is paid. Sierra makes them for every farm and shows the record on screen first, with what each line lacks and a way to fix it.

Details: [agents/farm-assets/records.md](agents/farm-assets/records.md).

## 14. Findings from building stock levels (4 Dec 2026)

Phase A feature 4: stock per product from purchases and treatments ([agents/farm-assets/stock.md](agents/farm-assets/stock.md), REQUIREMENTS §4.17).

### Valuing stock (decision, not a legal requirement for most farms)

- The Polish accounting act (ustawa o rachunkowości, art. 34 ust. 4) allows stock issued to be valued at the weighted average price, first in first out, last in first out or by specific identification. Most family farms keep no accounting books (they are flat-rate farmers or keep only the VAT and tax records), so Sierra's value is information for the farmer, not a book value. First in, first out was chosen because it is what is physically on the shelf and needs no running average to be kept; it equals the economics price rule (latest purchase) whenever the last purchase covers the stock.
- Not checked: whether a farm keeping full books would want another method; a setting can be added then.

### Expired plant protection products

- A product past the register's use-up date (or withdrawn) may not be applied; the register's dates are already loaded (§12), so the stock screen flags such a product while any is in stock, and the fix is to hand it in and count the stock down to zero. Not checked: the disposal rules themselves (collection by the producers' take-back schemes or as hazardous waste); Sierra only says to hand it in for disposal.

### Purchase units and pack sizes (for step 4)

- Purchase lines are typed in a unit of the product's kind (t or kg for a product in kg), so stock converts them exactly. KSeF invoices often count packs ("2 szt." of a 20 l canister): the import has to ask for, or remember per product, a pack size before such a line can count; until then the stock shows the line and does not count it.

## 15. Findings from building crop rotation and planned yields (4 Dec 2026)

Phase B feature 1: the fields × seasons grid, planned yield and rotation hints ([agents/farm-assets/rotation.md](agents/farm-assets/rotation.md), REQUIREMENTS §4.18). Sierra shows the CAP checks below as **hints**, never as ARiMR's decision: it knows the farm's fields and crops, not its aid application, its LPIS parcels or whether it is organic. Labels as above; "Verified" means read in the primary text on 4 Dec 2026.

### GAEC 7 in Poland, claim years 2025 and 2026 (Verified)

- **Source:** rozporządzenie MRiRW z 10 marca 2023 r. w sprawie norm oraz szczegółowych warunków ich stosowania (Dz.U. 2023 poz. 478), consolidated text Dz.U. 2025 poz. 1674 ([PDF](https://api.sejm.gov.pl/eli/acts/DU/2025/1674/text.pdf), [ISAP](https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=WDU20250001674)), § 5; amended by Dz.U. 2024 poz. 369 (only main crops from 2023 count), Dz.U. 2024 poz. 945 (diversification as the fallback, from the EU simplification Reg. (EU) 2024/1468) and Dz.U. 2026 poz. 161 (the national organic exemption repealed from 15.03.2026; the EU rule that certified organic farms are deemed compliant stays, now Art. 13(1) of Reg. 2021/2115 as amended by Reg. (EU) 2025/2649).
- **Who:** farms with more than 10 ha of arable land (grunty orne). Exempt: over 75% of the arable land under grasses or herbaceous forage, fallow, legumes or a mix of them; over 75% of the agricultural area permanent grassland and/or grass (§ 5 ust. 11).
- **The rotation test (ust. 1):** on at least 40% of the arable land the main crop differs from the year before, and on all of it the same main crop is not grown for more than 3 years, counting main crops from 2023 (so 2026 is the first year it can be broken). Left out of this test (ust. 3): fallow, legumes, grasses and herbaceous forage, legume–grass mixtures, perennial crops, seed maize. Land with an undersown crop or a winter or stubble catch crop kept on the dates in ust. 2, recorded in the ARiMR register, counts as meeting it.
- **The diversification fallback (ust. 4), when the rotation test fails:** more than 10 to 30 ha of arable land: at least 2 crops, the largest at most 75%; over 30 ha: at least 3 crops, the largest at most 75%, the two largest at most 95%.
- **What a "crop" is (ust. 5–10):** a botanical genus, its winter and spring forms apart; a species in Brassicaceae, Solanaceae and Cucurbitaceae; fallow one crop; grasses and other herbaceous forage one crop; catch crops and undersown crops do not count (only the main crop).
- **Controls:** EU Reg. 2025/2649 exempts farms up to 30 ha of agricultural area from GAEC 7 controls and penalties from 2026 (Not checked: the exact date it applies from). Sierra still shows the check, since the rule itself applies.
- **ARiMR's page is out of date:** [gov.pl/web/arimr/warunkowosc](https://www.gov.pl/web/arimr/warunkowosc) still shows the 2023 text (3 crops, 65%/90%). Not implemented.
- **2027 (Not checked):** no act for the 2027 claim year was published by 4 Dec 2026; Poland has amended the regulation every February or March. Seasons after 2026 are checked by the 2026 rules and say so.

How Sierra reads it (decisions): arable land is the farm's fields of type "arable" with the season's area (today's, or the one a past season kept when the field's land changed later, §16); a field's main crops with their own areas (or the whole field); a field without a main crop in the season is left out of every share and named as unchecked hectares. The 40% share is over the compared hectares (crops of ust. 3 left out of both sides, and fields without last season's crop left out); whether ust. 3 land also leaves the 40% base is **Not checked** in an official explanation. A catch crop entered in the season or the one before counts as the ust. 2 exception (Sierra does not know if the register is kept, and says so). Clover and lucerne in pure stands are counted as their own genera (Trifolium, Medicago), grass as "grasses and herbaceous forage"; grain and silage maize are one genus. Seed maize cannot be told apart and is not left out. Checked from season 2025.

### The eco-scheme practice "Zróżnicowana struktura upraw" (Verified)

- **Source:** rozporządzenie MRiRW z 13 marca 2023 r. (eco-schemes; Dz.U. 2023 poz. 493), consolidated text Dz.U. 2026 poz. 1570 ([PDF](https://api.sejm.gov.pl/eli/acts/DU/2026/1570/text.pdf)), § 4 ust. 1 pkt 4 and ust. 2 pkt 5 (3 points per hectare of arable land), § 8, Annex 2 pkt 5 and Annex 5. The 2026 rate is 96.86 zł per point (Dz.U. 2026 poz. 1564, § 3).
- **Conditions:** at least 3 crops (as GAEC 7 counts them), one of them improving soil organic matter (Annex 5 list 1); the largest at most 65%; with exactly 3 crops the smallest at least 10%, with more the crops after the two largest at least 10% together; list 1 crops (legumes, grasses and grass–legume mixtures, ...) at least 20%; cereals (list 2: wheat, barley, oats, triticale, rye, spring cereal mixtures; not maize) at most 65%; list 3 crops (beets, potatoes, cabbages, ...) at most 30%; none of the three largest is fallow; rapeseed straw chopped and mixed in. Voluntary: paid only when declared.
- Sierra shows each condition with its figure for the season (straw handling is not checked).

### Agronomic breaks (the integrated production methodologies; Verified where marked)

- **Source:** the integrated production (IP) methodologies approved by the Chief Inspector of Plant Health and Seed Inspection (GIORiN), edited by IOR-PIB, listed at [gov.pl/web/piorin/metodyki-ip2](https://www.gov.pl/web/piorin/metodyki-ip2); and D. Nowak, M. Pikosz, *Zasady układania płodozmianu*, CDR Brwinów 2024 ([PDF](https://cdr.gov.pl/images/wydawnictwa/2024/2024-ZASADY-UKLADANIA-PLODOZMIANU.pdf)).
- **Breaks Sierra checks** (whole seasons without the crop before it returns to the field): winter and spring rapeseed as one group 3 (IP rzepak ozimy 2023: "co najmniej 4 lata" and at most 25% of the rotation, read as returning every fourth year; Verified), sugar beet 3 (IP burak cukrowy 2023, a required point; Verified), potatoes 3 (IP ziemniak 2024), field pea 3 (IP groch: "nie częściej jak co 4 lata"), faba bean 3 (IP bobik 2025), lupin 4 (IP łubin: "co najmniej 4-letnią przerwę", 5–6 on light soils; Verified), soybean 3 (IP soja), sunflower 3 (IP słonecznik 2024: "nie częściej niż co 4 lata"), red clover and lucerne 3 after the stand ends (CDR 2024: legumes "co 4–6 lat"; Verified), oats 3 (IP owies 2025). Sugar beet straight after rapeseed is flagged (both host the beet cyst nematode; IP burak cukrowy).
- **The same crop again** (winter and spring forms of one plant together, e.g. wheat after wheat, maize after maize) is an information hint from the second season in a row; the IP methodologies for wheat and triticale want no cereal but oats before them and recommend breaks for cereals and maize, but the CDR guide allows wheat every second year, so Sierra does not warn about cereal sequences beyond the repeat.
- **Not used:** the IP sources disagree on some figures (pea for sugar/shelling 1-in-3 vs 1-in-4; potatoes 3 vs 4) and give cereal share limits (40–60% in the CDR guide) that are advice, not rules; the old 1/4 "zmęczenie gleby" tables of the Kodeks Dobrej Praktyki Rolniczej (2004) have no numbers.

## 16. Findings from building field geometry (4 Dec 2026)

Phase B feature 2: boundaries drawn and edited by hand, split and merge, excluded areas and field shape export ([agents/farm-assets/field-geometry.md](agents/farm-assets/field-geometry.md), REQUIREMENTS §4.12 FR-F10 to FR-F15).

### Drawing on the map (decision)

- **Libraries looked at (Tested, npm, 4 Dec 2026):** `@geoman-io/leaflet-geoman-free` 2.20.8 (MIT) is 298 kB minified, 78 kB gzipped, plus 26 kB of CSS, and draws its own desktop toolbar; `leaflet-draw` is unmaintained since 2018. Sierra needs only a polygon and a line, by finger and mouse, with its own panels, so it has a small editor of its own (`shapeEditor.ts`, 2.6 kB, and 3 kB of Leaflet code in the map chunk). Corners are Leaflet markers, which drag by touch and mouse alike in Leaflet 1.9.
- **Clipping (Tested):** `polyclip-ts` 0.16 (MIT, what `@turf/union` 7 uses) does union, intersection and difference exactly enough that two pieces cut from one field share their cut edge and dissolve when merged again. With `bignumber.js` it is about 40 kB minified, loaded only on the editing screens. `@turf/buffer` pulls in a JSTS port (several hundred kB); a buffer is instead a union of a rectangle per segment and a circle per point in a local metric plane.
- **Snapping:** to the corners and edges of the field's parcels and the neighbouring fields the app already holds. Snapping to the KIEG parcel lines on the map would need the parcels' vectors from ULDK for the whole view, which the terms allow only for parcels a user looks at; left out.

### Field shape files (Tested on 4 Dec 2026 with GDAL 3.12.4 through pyogrio 0.13, and pyshp 3.1)

- **Shapefile:** ESRI's 1998 technical description: polygon records (type 5), outer rings clockwise and holes anticlockwise, big-endian file and record headers, little-endian contents; `.shx` offsets in 16-bit words; dBASE III `.dbf` with field names of at most 10 characters and text fields of at most 254 bytes. GDAL and pyshp read the text as UTF-8 when a `.cpg` file says `UTF-8`; without it older tools assume a code page and garble Polish letters. The `.prj` is the ESRI WKT of WGS84 (`GCS_WGS_1984`); GDAL reports EPSG:4326 for it. Files written by Sierra open in both, through the ZIP too (`/vsizip/`).
- **KML 2.2:** GDAL's LIBKML driver reads `ExtendedData` as fields; a `Data` named `name` clashes with the placemark's own name (GDAL renames it `name2`), so the name is written only as the placemark's name.
- **GeoJSON:** RFC 7946 (WGS84, anticlockwise outer rings); GDAL reads it as EPSG:4326.
- **What farms load these into (Not checked):** tractor and spreader terminals (John Deere, Trimble, Müller, Amazone) generally take Shapefile boundaries in WGS84; the exact requirements of the client's terminal are still the open question of §7.

### eAgronom, for comparison (from the 2026 research)

- eAgronom's "Specjalne obszary" are a typed reduced area per field, picked as the area type when adding a task; Sierra draws the area instead, so the treated area is measured and shown on the map, and offers it by default for sprayings and fertilizing.
- eAgronom keeps a geometry per season; Sierra keeps one current boundary (decided with the client) and freezes the area of past seasons instead.

## 17. Findings from building the ARiMR application import (4 Dec 2026)

Phase B feature 3: the declared agricultural parcels (działki rolne) of the area-aid application imported from the eWniosekPlus GML ([agents/farm-assets/arimr-import.md](agents/farm-assets/arimr-import.md), REQUIREMENTS §4.19). No real exported file was available (client decision, 4 Dec 2026), so the parser follows the code that writes the file and is tolerant of everything around it. **Verified** below means seen in the source named; **Inferred** means worked out from it and not seen in a real file.

### The eWniosekPlus export (Verified in ARiMR's served code, 4 Dec 2026)

- **Who writes it:** the browser, not ARiMR's server. "Powierzchnie deklarowane (Działki rolne)" → "Eksportuj do GML" runs code in `https://ewniosek.arimr.gov.pl/main.dart.js_254.part.js` (a Dart web app) that calls OpenLayers: `new ol.format.GML32({featureNS: "https://www.arimr.gov.pl/gospodarstwa/uprawa", featureType: "uprawa", srsName: "EPSG:2180"})`. The file is downloaded from a `data:application/gml+xml;version=3.2.1;charset=utf-8,` URI: **UTF-8, a bare `.gml`, not a ZIP**. The 2026 manual (gov.pl attachment `69dc67ca-de4b-44fd-b910-741c6ed73e47`, §16) names it like `…PLA-26-0002_uprawy_2026-02-26godz06-54-33.gml`; about 40 kB for 7 parcels.
- **Properties of each `uprawa`, in this order, an element left out when empty:** `geometry` (OpenLayers' default geometry name), `gospodarstwo` (the farm's id; that it is the 9-digit producer number is Inferred), `oznaczenie_uprawy` (the designation, A, B, …; the CSV export calls the same field "Oznaczenie Uprawy / działki rolnej"), `powierzchnia` (hectares as a plain number, a dot for decimals), `lista_platnosci` and `lista_ekoschematow` (codes joined with ", ", e.g. `PWD_2327, UPP_2327`, `E_ZSU`; their exact text is Inferred), `czy_niezgloszona`, `czy_ekologiczna` (from 2024; filled from the wrong field, so not used), `roslina_uprawna` (the crop **in words**, e.g. "pszenżyto ozime"), `geometria_pow_niekoszonych` and `geometria_pow_koszenia` (WKT text, not used).
- **Not in the file:** a crop code, the application year and number (only in the file name), the reference (cadastral) parcels (only in the CSV export).
- **Geometry (from OpenLayers' writer, Inferred for the exact layout):** root `elements` holding one `featureMembers` (GML 3.2 namespace, written without prefixes, `fid` as a plain attribute, no XML declaration); `Polygon` → `exterior`/`interior` → `LinearRing` → `posList srsDimension="2"`; a multi-part parcel as `MultiSurface/surfaceMember/Polygon`; `srsName="EPSG:2180"` on the polygon and each ring. **Axis order easting first**: EPSG:2180 is registered through proj4 in that app, which works east-north, although the EPSG definition is northing first. ARiMR's own GeoServer shows the rule: the same parcel comes back as `549870.171 273819.0959` (N E) under `urn:x-ogc:def:crs:EPSG:2180` and as `273819.0959 549870.171` under `EPSG:2180` (gsa_public WFS, Verified by the research; lon 15.6462, lat 52.767 — a unit test checks Sierra's conversion lands there).
- **Older variants:** the same app still holds code for campaigns up to 2022 (`uprawa` with `gospodarstwo`, `powierzchnia`, `roslina_uprawna`, `zalesieniowa`, no designation) and for `element-efa`; the reference parcels export is `dzialkaReferencyjna` in `https://www.arimr.gov.pl/lpis/dzialki/referencyjne`. The **import** into eWniosekPlus is a different schema (`geometrie_referencyjne_schema.xsd`, gov.pl attachment `0a16f6de-0875-4846-b848-7baa81a22bd3`, Verified): `gr:GeometriaReferencyjna` with `identyfikator`, `etykieta`, `powierzchnia`, and srsName one of `urn:ogc:def:crs:EPSG::2180`, `urn:ogc:def:crs:EPSG::4326`, `EPSG:2180`, `EPSG:4326`.
- **The public GSA layer** (`geoportal-w2.arimr.gov.pl/geoserver/gsa_public/wfs`, `uprawy_rolne_<year>`, GML 3.1.1; Verified by the research) carries `roslina` ("pszenica zwyczajna ozima"), `roslina_skrocona`, `grupa_roslin`, `gr_upraw` (payment groups such as PWD, UPP, ONW) and `pow` as text with its unit ("0.32 ha"). No list of crop codes was found; fiboa counts about 700 distinct `roslina` values in 2025–2026 ([fiboa data survey](https://github.com/fiboa/data-survey/blob/main/data/PL.md)).
- **Not found:** a real exported file, a forum post or QGIS guide showing one, any open-source reader of it. One file exported by a farmer would settle what is still Inferred: the farm id, `fid`, the payment and eco-scheme text, coordinate precision.

### How Sierra reads it (decisions)

- **Tolerant parser, no XML library:** a small reader of elements, attributes, text and CDATA (`packages/shared/src/features/lpis/xml.ts`) that refuses any `<!DOCTYPE` outright, so no entity is declared, expanded or fetched (XXE, "billion laughs"), and limits depth and size. Names are matched by local name, so prefixes and namespaces do not matter. Features are what `featureMember`, `featureMembers` or `member` hold (else the elements carrying polygons); attributes are recognised by normalised name (`oznaczenie_uprawy`, `oznaczenie`, `roslina_uprawna`, `roslina`, `kod_uprawy`, `powierzchnia`, `pow`, …) in any order. Geometry: `Polygon` and `PolygonPatch` with `exterior`/`interior` or GML 2's `outerBoundaryIs`/`innerBoundaryIs`, positions in `posList` (any `srsDimension`), `pos`, GML 2 `coordinates` (with its `cs`, `ts`, `decimal`) or `coord`; several polygons make a MultiPolygon. Area: a bare number is hectares unless the outline shows it is square metres or ares; "0.32 ha", "3200 m2" and decimal commas are read. The text is decoded in the encoding the XML declaration names (UTF-8 by default; windows-1250 and ISO-8859-2 from older Polish software). A ZIP is opened on the server (stored or deflated entries, sizes checked before and while inflating).
- **Axis order:** URN and `http://www.opengis.net/def/crs/EPSG/0/2180` forms northing first, the short `EPSG:2180` easting first (what eWniosekPlus writes); when the positions leave Poland in that order but not in the other, the other is used (warning `axes_swapped`); when both lie in Poland and the file matches none of the farm's fields but would in the other order, the other order is used too. Degrees (EPSG:4326 or CRS84) are told apart by their ranges in Poland. Other grids (PUWG 2000 zones, web Mercator) are refused with a reason.
- **Projection:** EPSG:2180 written out (Krüger's series to n⁶ after Karney 2011, `projection.ts`, no library). Tested against proj4 on a 41 × 41 grid over Poland (worst difference 5 nm), against the meridian arc integrated numerically on GRS80 (under 1 mm), and against ARiMR's own service (above).
- **Crops:** the declared crop is kept in ARiMR's words and read into Sierra's list by its words: the plant ("pszenżyto" before "żyto", "kukurydza na ziarno"/"na kiszonkę") and its form ("ozim…"/"jar…"); what the words do not settle (wheat or barley without the form, maize without its use, mixtures, orchards) is left for the farmer to pick. The EPPO code follows from Sierra's crop (§12).

### The location in the plant protection record

- Implementing Reg. (EU) 2023/564, Annex: the location of the treatment is the agricultural parcel or the reference parcel as in the IACS/LPIS where the farm applies for aid. Sierra names the field's agricultural parcels of the season's imported application ("działki rolne A, B (wniosek ARiMR 2027)") and keeps the cadastral parcels as the fallback and alongside in the files.

## 18. Findings from building the KSeF import (4 Dec 2026)

Phase B feature 4: purchase invoices from KSeF ([agents/farm-assets/ksef.md](agents/farm-assets/ksef.md), REQUIREMENTS §4.20). Settles most of 4.4. "Tested" here means run against the ministry's TEST environment (`api-test.ksef.mf.gov.pl/v2`) on 4 Dec 2026 with made-up NIPs, with a self-signed certificate (XAdES) built with the official C# client's test utilities; "Docs" the guide at `github.com/CIRFMF/ksef-api` (changelog 2.11.0) and its OpenAPI.

### Access and tokens

- **No vendor registration (Tested):** a random checksum-valid NIP signed in with a self-signed `TINPL-<NIP>` certificate straight away on TEST; no `/testdata` subject or person was needed. On production the farmer signs in to the ministry's Aplikacja Podatnika KSeF (`ap.ksef.mf.gov.pl`) and makes the token there.
- **Token format (Tested):** `<reference>|nip-<NIP>|exp-<yyyyMMdd>|<64 hex>` for tokens of the new rules (`POST /tokens/rev2`); the OpenAPI still shows a three-part example. Sierra reads the NIP and the last day from it, and accepts three-part tokens too.
- **Token rules (Docs):** `/tokens/rev2` (validity: `validFrom` up to 60 days ahead, `validTo` up to 365 days after it, default 90 days; statuses incl. `NotYetActive`, `AwaitingApproval`, `ApprovalExpired`, `Expired`) are on TEST since 25 Nov 2026, on DEMO and PROD from **1 Jan 2027** (the regulation). The old `/tokens` endpoints are retired on **30 Sep 2027**. A token generated after signing in with Węzeł Krajowy (Profil Zaufany) or XAdES needs no approval; one generated in a session opened with a token waits up to 24 h for approval (`POST /tokens/{ref}/approve`). At most 100 tokens per context.
- **Not checked:** the ksef.podatki.gov.pl FAQ still says a token is valid until revoked, and the app's page says it handles tokens "do 31 grudnia 2026 r." — whether tokens made before 2027 keep working after 1 Jan 2027 is not stated. Sierra shows the expiry when KSeF or the token says it and asks for a new token when KSeF refuses one.
- **Sign-in (Tested):** `POST /auth/ksef-token` answers 202 even for a wrong, revoked or other-NIP token; the refusal is in `GET /auth/rev2/{ref}`: `status.code` 450 with details "Nieprawidłowy token.", "Nieprawidłowe kodowanie tokenu.", "Token unieważniony.", "Token nie może być użyty w kontekście nip-…" (Docs add "Token poza okresem ważności", and 415 for no permissions). The access token lasts 15 minutes, the refresh token 7 days; `DELETE /auth/sessions/current` ends the refresh token, the access token runs out by itself.
- **A read-only token may read its own status (Tested):** `GET /tokens/rev2/{own reference}` answered 200 with `validTo` in a session opened with an `InvoiceRead`-only token.

### Downloading

- **Export (Tested):** `POST /invoices/exports` answers **201**; the status was ready ~2 s later. A package part is AES-256-CBC/PKCS#7 with the export's key and IV, downloaded without auth from a pre-signed URL valid for an hour; the ZIP holds `{ksefNumber}.xml` (byte-identical to what the seller sent) and `_metadata.json` (`{"invoices": [...]}`, amounts as JSON numbers, negative for a correction, `invoiceType` "Vat"/"Kor"; it does not say which invoice a correction corrects: that is only in the XML's `DaneFaKorygowanej`). An empty export has `parts: []`.
- **High Water Mark (Tested):** on TEST `permanentStorageHwmDate` trailed the export's completion by about 2 minutes, so a just-sent invoice appears in an HWM-restricted export ~2 minutes later.
- **Limits (Tested):** `GET /rate-limits` on TEST: export and metadata 8/s, 16/min, **20/h**; export status 10/s, 60/min, 600/h; single invoice 64/h. No rate-limit headers on ordinary answers. Limits count per context and IP, so farms do not share them.

### FA(3) invoices

- **Accepted as written (Tested):** the three fixture invoices (`apps/api/test/ksef-fixtures`: an agricultural supplier's invoice with fertilizer in t, a 5 l canister in "szt.", diesel in l and coffee; a KOR with a state-before row (`StanPrzed`) and a state-after row; a fuel station's invoice) validated against the XSD and were accepted by TEST on the first try. `Podmiot2` needs `JST` and `GV` in FA(3).
- **Lines:** `P_7` name, `P_8A` unit (free text), `P_8B` quantity, `P_9A` unit net price, `P_11` net value (or `P_11A` gross value on invoices priced gross), `P_11Vat` optional, `P_12` rate code ("23", "8", "5", "0 KR", "zw", "oo", "np I", …), `StanPrzed` on corrections. Totals `P_13_x`, `P_14_x`, `P_15`.

### Not checked

- Whether a flat-rate farmer's own token reads all his purchase invoices (open since §10): the API does not distinguish; he needs a NIP for invoices to be addressed to him.
- Production behaviour of the High Water Mark lag and package sizes for large farms.
