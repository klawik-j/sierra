

export const assetKinds = ["machine", "building", "field"] as const;

export type AssetKind = (typeof assetKinds)[number];

export const assetTypes = {
  machine: ["tractor", "combine", "car", "truck", "trailer", "sprayer", "seeder", "plough", "loader", "baler", "mower", "other"],
  building: ["barn", "cowshed", "pigsty", "henhouse", "warehouse", "garage", "workshop", "silo", "house", "greenhouse", "other"],
  field: ["arable", "meadow", "pasture", "orchard", "forest", "other"],
} as const satisfies Record<AssetKind, readonly string[]>;

export const assetStatuses = ["operational", "attention", "out_of_service", "retired"] as const;

export type AssetStatus = (typeof assetStatuses)[number];

export const meterKinds = ["hours", "km"] as const;

export type MeterKind = (typeof meterKinds)[number];
