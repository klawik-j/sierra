import type { ParcelDataDto } from "@sierra/shared";

/**
 * Real cadastral parcels near Gniezno for the demo farm's fields, so seeding needs no network.
 * Source: Główny Urząd Geodezji i Kartografii (GUGiK) — ULDK (boundaries) and KIEG (registered area, class contours),
 * fetched on 2026-11-30. Public register data; the demo farm itself is fictional.
 */
export const seedParcels: ParcelDataDto[] = [
  {
    teryt: "300303_2.0006.64",
    number: "64",
    precinct: "Goślinowo",
    commune: "Gniezno",
    county: "powiat gnieźnieński",
    voivodeship: "wielkopolskie",
    geometry: {"type":"Polygon","coordinates":[[[17.6203445,52.5677004],[17.6199402,52.5690416],[17.6196851,52.5699054],[17.6199034,52.5701233],[17.6202909,52.5701634],[17.6204621,52.5702074],[17.6219717,52.5705828],[17.6222252,52.5706433],[17.6224518,52.5706979],[17.6226653,52.5699773],[17.6230693,52.5685985],[17.6222709,52.5684034],[17.6219303,52.568321],[17.6216282,52.5682203],[17.6215512,52.5681946],[17.6208045,52.567892],[17.6203445,52.5677004]]]},
    areaHa: 4.87,
    areaSource: "registry",
    computedAreaHa: 4.8752,
    soilClasses: ["RIIIa", "RIIIb"],
  },
  {
    teryt: "300303_2.0006.69",
    number: "69",
    precinct: "Goślinowo",
    commune: "Gniezno",
    county: "powiat gnieźnieński",
    voivodeship: "wielkopolskie",
    geometry: {"type":"Polygon","coordinates":[[[17.6195656,52.5674909],[17.6189564,52.5695794],[17.6191156,52.5695863],[17.6192947,52.569637],[17.6194368,52.5697108],[17.6195036,52.5697596],[17.6196851,52.5699054],[17.6199402,52.5690416],[17.6203445,52.5677004],[17.6202069,52.5676423],[17.6199154,52.567562],[17.6195656,52.5674909]]]},
    areaHa: 1.31,
    areaSource: "registry",
    computedAreaHa: 1.3232,
    soilClasses: ["RIIIa", "RIIIb"],
  },
  {
    teryt: "300303_2.0027.96/10",
    number: "96/10",
    precinct: "Strzyżewo Smykowe",
    commune: "Gniezno",
    county: "powiat gnieźnieński",
    voivodeship: "wielkopolskie",
    geometry: {"type":"Polygon","coordinates":[[[17.7006617,52.5805907],[17.7006921,52.5805028],[17.7008319,52.5800993],[17.6988113,52.5798397],[17.6970698,52.5796164],[17.6953502,52.5793946],[17.694924,52.5793396],[17.6944953,52.5792846],[17.6936173,52.5791698],[17.6935596,52.5793538],[17.6935233,52.5797503],[17.6933499,52.5802967],[17.6932746,52.5806256],[17.6932351,52.5809617],[17.6948851,52.5811731],[17.6964963,52.5813795],[17.6982126,52.5815994],[17.7000505,52.5818348],[17.7019426,52.5820785],[17.7020386,52.5820901],[17.7020535,52.5820279],[17.7002897,52.5818013],[17.7006617,52.5805907]]]},
    areaHa: 9.9535,
    areaSource: "registry",
    computedAreaHa: 9.9621,
    soilClasses: ["ŁIV", "RIIIb", "RIVa", "RIVb", "RV"],
  },
  {
    teryt: "300303_2.0027.93",
    number: "93",
    precinct: "Strzyżewo Smykowe",
    commune: "Gniezno",
    county: "powiat gnieźnieński",
    voivodeship: "wielkopolskie",
    geometry: {"type":"Polygon","coordinates":[[[17.694924,52.5793396],[17.6953502,52.5793946],[17.6954551,52.5791251],[17.6956101,52.578727],[17.6939834,52.5785129],[17.6936597,52.578666],[17.6936875,52.5789644],[17.6936173,52.5791698],[17.6944953,52.5792846],[17.694924,52.5793396]]]},
    areaHa: 0.95,
    areaSource: "registry",
    computedAreaHa: 0.9405,
    soilClasses: ["ŁIV", "RIIIb"],
  },
];
