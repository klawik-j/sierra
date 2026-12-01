import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { assetKinds, assetTypes } from "@sierra/shared";
import { buildingIconNodes, buildingIcons, BuildingsIcon, fieldIconNodes, fieldIcons, FieldsIcon, machineIconNodes, machineIcons, MachinesIcon } from "../src/features/assets/assetIcons";
import { assetIcon } from "../src/features/assets/badges";

type IconNode = (typeof machineIconNodes)["tractor"][number];
type Point = [x: number, y: number];

const iconSets = { machine: { nodes: machineIconNodes, icons: machineIcons }, building: { nodes: buildingIconNodes, icons: buildingIcons }, field: { nodes: fieldIconNodes, icons: fieldIcons } };
const allIcons: [name: string, nodes: IconNode[]][] = assetKinds.flatMap((kind) => Object.entries(iconSets[kind].nodes).map(([type, nodes]): [string, IconNode[]] => [`${kind} ${type}`, nodes]));

const num = (attrs: Record<string, string>, name: string) => {
  const value = Number(attrs[name]);
  assert.ok(Number.isFinite(value), `${name} is not a number: ${attrs[name]}`);
  return value;
};

const pathArity: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, A: 7, Z: 0 };

/** Points a path passes through: the end point of every command (curve control points are not on the path). */
function pathVertices(d: string): Point[] {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+/g) ?? [];
  const points: Point[] = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  let i = 0;
  while (i < tokens.length) {
    const command = tokens[i++]!;
    const type = command.toUpperCase();
    const arity = pathArity[type];
    assert.ok(arity !== undefined, `unsupported path command "${command}" in "${d}"`);
    const relative = command !== type;
    if (type === "Z") {
      [x, y] = [startX, startY];
      continue;
    }
    let first = true;
    // A command letter may be followed by several sets of arguments ("M2 10 12 4" is a move, then a line).
    do {
      const args = tokens.slice(i, i + arity).map(Number);
      assert.ok(args.length === arity && args.every(Number.isFinite), `bad arguments for "${command}" in "${d}"`);
      i += arity;
      if (type === "H") x = (relative ? x : 0) + args[0]!;
      else if (type === "V") y = (relative ? y : 0) + args[0]!;
      else [x, y] = [(relative ? x : 0) + args[arity - 2]!, (relative ? y : 0) + args[arity - 1]!];
      if (type === "M" && first) [startX, startY] = [x, y];
      first = false;
      points.push([x, y]);
    } while (i < tokens.length && !/[a-zA-Z]/.test(tokens[i]!));
  }
  return points;
}

/** Points that bound a shape: the box of circles, ellipses and rects, and the vertices of paths. */
function extents([tag, attrs]: IconNode): Point[] {
  if (tag === "path") return pathVertices(attrs.d!);
  if (tag === "rect") {
    const [x, y] = [num(attrs, "x"), num(attrs, "y")];
    return [
      [x, y],
      [x + num(attrs, "width"), y + num(attrs, "height")],
    ];
  }
  const [cx, cy] = [num(attrs, "cx"), num(attrs, "cy")];
  const [rx, ry] = tag === "circle" ? [num(attrs, "r"), num(attrs, "r")] : [num(attrs, "rx"), num(attrs, "ry")];
  return [
    [cx - rx, cy - ry],
    [cx + rx, cy + ry],
  ];
}
const circles = (nodes: IconNode[]) => nodes.filter(([tag]) => tag === "circle").map(([, attrs]) => ({ cx: num(attrs, "cx"), cy: num(attrs, "cy"), r: num(attrs, "r") }));
/** Circles that reach the lower part of the icon are wheels; higher ones are parts of the machine (reel, bale). */
const wheels = (nodes: IconNode[]) => circles(nodes).filter((c) => c.cy + c.r > 15);
/** The attributes of the rendered `<svg>` and the markup inside it. */
function rendered(element: ReactElement) {
  const match = /^<svg([^>]*)>(.*)<\/svg>$/.exec(renderToString(element));
  assert.ok(match, "expected a single <svg> element");
  const attrs: Record<string, string | undefined> = Object.fromEntries([...match[1]!.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));
  return { attrs, inner: match[2]! };
}
const endsAtHitch = ([tag, attrs]: IconNode) => tag === "path" && pathVertices(attrs.d!).at(-1)?.join() === "22,15";

describe("pathVertices (test helper)", () => {
  test("follows absolute, relative and repeated commands", () => {
    assert.deepEqual(pathVertices("M2 10 12 4l10 6"), [
      [2, 10],
      [12, 4],
      [22, 10],
    ]);
    assert.deepEqual(pathVertices("M3 15V8a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v7z"), [
      [3, 15],
      [3, 8],
      [7, 4],
      [11, 4],
      [15, 8],
      [15, 15],
    ]);
    assert.deepEqual(pathVertices("m4 18-1 2M7 18l-1 2"), [
      [4, 18],
      [3, 20],
      [7, 18],
      [6, 20],
    ]);
    assert.deepEqual(pathVertices("M12 12c-1.8 0-3 2.6-3 4.5a3 3 0 0 0 6 0c0-1.9-1.2-4.5-3-4.5z"), [
      [12, 12],
      [9, 16.5],
      [15, 16.5],
      [12, 12],
    ]);
    assert.deepEqual(pathVertices("M8 11h.01M12 11h.01"), [
      [8, 11],
      [8.01, 11],
      [12, 11],
      [12.01, 11],
    ]);
  });
});

describe("asset icon sets", () => {
  for (const kind of assetKinds) {
    test(`every ${kind} type has an icon, and there are no icons for other types`, () => {
      assert.deepEqual(Object.keys(iconSets[kind].nodes).sort(), [...assetTypes[kind]].sort());
      assert.deepEqual(Object.keys(iconSets[kind].icons).sort(), [...assetTypes[kind]].sort());
    });
  }

  test("every icon has a drawing", () => {
    for (const [name, nodes] of allIcons) assert.ok(nodes.length > 0, name);
  });

  test("no two icons share a drawing", () => {
    const drawings = allIcons.map(([, nodes]) => JSON.stringify(nodes));
    assert.equal(new Set(drawings).size, drawings.length);
  });

  test("section icons are the tractor, the barn and the arable field", () => {
    assert.equal(MachinesIcon, machineIcons.tractor);
    assert.equal(BuildingsIcon, buildingIcons.barn);
    assert.equal(FieldsIcon, fieldIcons.arable);
  });

  test("icons render like Lucide icons: 24×24 grid, 2px round stroke, no fill, current colour", () => {
    for (const kind of assetKinds) {
      for (const type of assetTypes[kind]) {
        const icons: Record<string, (typeof machineIcons)["tractor"]> = iconSets[kind].icons;
        const { attrs } = rendered(createElement(icons[type]!));
        const { class: className, ...drawing } = attrs;
        assert.deepEqual(
          { width: drawing.width, height: drawing.height, viewBox: drawing.viewBox, fill: drawing.fill, stroke: drawing.stroke, "stroke-width": drawing["stroke-width"], "stroke-linecap": drawing["stroke-linecap"], "stroke-linejoin": drawing["stroke-linejoin"] },
          { width: "24", height: "24", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" },
          `${kind} ${type}`,
        );
        assert.ok(className?.split(" ").includes(`lucide-${kind}-${type}`), `${kind} ${type}: class="${className}"`);
      }
    }
  });

  test("an icon renders exactly its nodes, in order", () => {
    for (const [type, nodes] of Object.entries(machineIconNodes)) {
      const expected = nodes.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(" ")}></${tag}>`).join("");
      assert.equal(rendered(createElement(machineIcons[type as keyof typeof machineIcons])).inner, expected, type);
    }
  });

  test("an icon takes the same props as a Lucide icon", () => {
    const { attrs } = rendered(createElement(buildingIcons.barn, { size: 56, strokeWidth: 1.25, className: "text-muted" }));
    assert.deepEqual({ width: attrs.width, height: attrs.height, viewBox: attrs.viewBox, "stroke-width": attrs["stroke-width"] }, { width: "56", height: "56", viewBox: "0 0 24 24", "stroke-width": "1.25" });
    assert.ok(attrs.class?.split(" ").includes("text-muted"));
  });
});

describe("assetIcon", () => {
  for (const kind of assetKinds) {
    test(`a ${kind} gets the icon of its own type`, () => {
      const icons: Record<string, unknown> = iconSets[kind].icons;
      for (const type of assetTypes[kind]) assert.equal(assetIcon({ kind, type }), icons[type], type);
    });
  }

  test("an unknown type falls back on the kind's other icon", () => {
    assert.equal(assetIcon({ kind: "machine", type: "hovercraft" }), machineIcons.other);
    assert.equal(assetIcon({ kind: "building", type: "castle" }), buildingIcons.other);
    assert.equal(assetIcon({ kind: "machine", type: "" }), machineIcons.other);
    assert.equal(assetIcon({ kind: "building", type: "Barn" }), buildingIcons.other);
    assert.equal(assetIcon({ kind: "field", type: "vineyard" }), fieldIcons.other);
  });

  test("never crosses kinds: a type of the other kind gets the fallback of its own kind", () => {
    const machineOnly = assetTypes.machine.filter((type) => !(assetTypes.building as readonly string[]).includes(type));
    const buildingOnly = assetTypes.building.filter((type) => !(assetTypes.machine as readonly string[]).includes(type));
    assert.ok(machineOnly.length > 0 && buildingOnly.length > 0);
    for (const type of buildingOnly) assert.equal(assetIcon({ kind: "machine", type }), machineIcons.other, type);
    for (const type of machineOnly) assert.equal(assetIcon({ kind: "building", type }), buildingIcons.other, type);
    for (const type of [...machineOnly, ...buildingOnly]) assert.equal(assetIcon({ kind: "field", type }), fieldIcons.other, type);
    for (const type of assetTypes.field.filter((type) => type !== "other")) {
      assert.equal(assetIcon({ kind: "machine", type }), machineIcons.other, type);
      assert.equal(assetIcon({ kind: "building", type }), buildingIcons.other, type);
    }
  });

  test("the fallback icons of the kinds are all different", () => {
    assert.equal(new Set([machineIcons.other, buildingIcons.other, fieldIcons.other]).size, 3);
  });
});

describe("icon drawing rules (docs/ICONS.md)", () => {
  for (const [name, nodes] of allIcons) {
    test(`${name} stays inside the 24×24 grid with room for the stroke, and stands on the ground line y = 20`, () => {
      const points = nodes.flatMap(extents);
      const xs = points.map(([x]) => x);
      const ys = points.map(([, y]) => y);
      // A 2px stroke centred on these coordinates needs 1px on each side, plus Lucide's 1px padding.
      assert.ok(Math.min(...xs) >= 2 && Math.max(...xs) <= 22, `x from ${Math.min(...xs)} to ${Math.max(...xs)}`);
      assert.ok(Math.min(...ys) >= 2, `y from ${Math.min(...ys)}`);
      assert.equal(Math.max(...ys), 20);
    });
  }

  test("wheels come in three sizes (r = 2, 3, 4) and all stand on y = 20", () => {
    for (const [type, nodes] of Object.entries(machineIconNodes)) {
      for (const wheel of wheels(nodes)) {
        assert.ok([2, 3, 4].includes(wheel.r), `${type}: wheel radius ${wheel.r}`);
        assert.equal(wheel.cy + wheel.r, 20, `${type}: wheel at x = ${wheel.cx}`);
      }
    }
  });

  test("self-propelled machines and the fallback machine have at least two wheels", () => {
    for (const type of ["tractor", "combine", "car", "truck", "loader", "other"] as const) assert.ok(wheels(machineIconNodes[type]).length >= 2, type);
  });

  test("the tractor faces right: a large rear wheel on the left, a small front wheel on the right", () => {
    const [rear, front] = wheels(machineIconNodes.tractor).sort((a, b) => a.cx - b.cx);
    assert.equal(wheels(machineIconNodes.tractor).length, 2);
    assert.deepEqual([rear!.r, front!.r], [4, 2]);
  });

  test("machines that work the soil have no wheels", () => {
    for (const type of ["seeder", "plough", "mower"] as const) assert.deepEqual(circles(machineIconNodes[type]), [], type);
  });

  test("towed implements end in a drawbar at the hitch point (22, 15)", () => {
    for (const type of ["trailer", "sprayer", "seeder", "plough", "baler", "mower"] as const) assert.ok(machineIconNodes[type].some(endsAtHitch), type);
  });

  test("self-propelled machines have no drawbar", () => {
    for (const type of ["tractor", "combine", "car", "truck", "loader"] as const) assert.ok(!machineIconNodes[type].some(endsAtHitch), type);
  });

  test("farm buildings share one roof and walls, and differ only by the emblem", () => {
    const shell = buildingIconNodes.cowshed.slice(0, 2);
    assert.deepEqual(
      shell.map(([tag]) => tag),
      ["path", "path"],
    );
    for (const type of ["cowshed", "pigsty", "henhouse", "warehouse", "garage", "workshop", "other"] as const) {
      const nodes = buildingIconNodes[type];
      assert.deepEqual(nodes.slice(0, 2), shell, type);
      assert.ok(nodes.length > 2, `${type} has no emblem`);
    }
  });

  test("the shared shell is a gable roof over walls that stand on the ground", () => {
    const [roof, walls] = buildingIconNodes.cowshed.slice(0, 2).map(([, attrs]) => pathVertices(attrs.d!));
    assert.deepEqual(roof, [
      [2, 10],
      [12, 4],
      [22, 10],
    ]);
    assert.deepEqual(walls, [
      [4, 9],
      [4, 20],
      [20, 20],
      [20, 9],
    ]);
  });

  test("fields share one plot and differ only by what grows on it, drawn inside the plot", () => {
    const plot = fieldIconNodes.arable[0]!;
    assert.deepEqual(pathVertices(plot[1].d!), [
      [7, 6],
      [17, 6],
      [22, 20],
      [2, 20],
    ]);
    for (const [type, nodes] of Object.entries(fieldIconNodes)) {
      assert.deepEqual(nodes[0], plot, type);
      assert.ok(nodes.length > 1, `${type} has no emblem`);
      // Inside the plot (the furrows of arable land run from its far edge to its near edge).
      for (const [x, y] of nodes.slice(1).flatMap(extents)) {
        const spread = ((y - 6) * 5) / 14;
        assert.ok(y >= 6 && y <= 20 && x >= 7 - spread && x <= 17 + spread, `${type}: (${x}, ${y})`);
      }
    }
  });

  test("buildings with their own silhouette do not use the shared shell", () => {
    const shell = buildingIconNodes.cowshed.slice(0, 2).map((node) => JSON.stringify(node));
    for (const type of ["barn", "silo", "house", "greenhouse"] as const) {
      const used = buildingIconNodes[type].map((node) => JSON.stringify(node)).filter((node) => shell.includes(node));
      assert.deepEqual(used, [], type);
    }
  });
});
