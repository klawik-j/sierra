// ESLint rule `sierra/boundaries`: which folder may import which.
//
// Every workspace (apps/api, apps/web, packages/shared) has the same three layers under src/:
//   core/             code every feature builds on; imports no feature
//   features/<name>/  one feature; imports core, its own files, and other features through their index only
//   everything else   the app layer that wires features together (app.ts, App.tsx, app/, index.ts)
// apps/api/src/db/schema.ts and client.ts count as core.
// One exception: the web's dictionaries core/i18n/pl.ts and en.ts are assembled from each feature's pl.ts and en.ts.
import path from "node:path";

const WORKSPACE = /^(apps\/(?:api|web)|packages\/shared)\/src\/(.+)$/;

/** Where a file sits: `{ workspace, layer, feature, inner }`, or null outside a workspace's src. */
function place(file, root) {
  const rel = path.relative(root, file).split(path.sep).join("/");
  const match = WORKSPACE.exec(rel);
  if (!match) return null;
  const [, workspace, inside] = match;
  const feature = /^features\/([^/]+)(?:\/(.*))?$/.exec(inside);
  if (feature) return { workspace, layer: "feature", feature: feature[1], inner: (feature[2] ?? "").replace(/\.(js|jsx|ts|tsx)$/, "") };
  if (inside.startsWith("core/") || /^db\/(schema|client)\b/.test(inside)) return { workspace, layer: "core" };
  return { workspace, layer: "app" };
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Keep the layers apart: core imports no feature, and a feature is imported through its index." },
    schema: [],
    messages: {
      coreImportsFeature:
        "core must not import a feature ({{target}}). Move what both need into core, or let the feature (or the app layer) pass it in.",
      deepImport:
        'Import the "{{feature}}" feature through its index ("{{index}}"), not a file inside it. If the index does not export this yet, export it there.',
      ownIndex: "Inside a feature, import its files directly, not its own index (that creates an import cycle).",
      deepShared: 'Import from "@sierra/shared", not a path inside the package.',
    },
  },
  create(context) {
    const root = context.cwd;
    const from = place(context.filename, root);

    function check(node, source) {
      if (typeof source !== "string") return;
      if (/^@sierra\/shared\/./.test(source)) return context.report({ node, messageId: "deepShared" });
      if (!from || !source.startsWith(".")) return;
      const to = place(path.resolve(path.dirname(context.filename), source), root);
      if (!to || to.workspace !== from.workspace || to.layer !== "feature") return;
      const target = `features/${to.feature}`;
      if (/\/core\/i18n\/(pl|en)\.ts$/.test(context.filename.split(path.sep).join("/")) && /^(pl|en)$/.test(to.inner)) return;
      if (from.layer === "core") return context.report({ node, messageId: "coreImportsFeature", data: { target } });
      const isIndex = to.inner === "" || to.inner === "index";
      if (from.layer === "feature" && from.feature === to.feature) {
        if (isIndex) context.report({ node, messageId: "ownIndex" });
        return;
      }
      if (!isIndex) {
        const index = source.slice(0, source.length - to.inner.length).replace(/\/$/, "") + (/\.js$/.test(source) ? "/index.js" : "");
        context.report({ node, messageId: "deepImport", data: { feature: to.feature, index } });
      }
    }

    return {
      ImportDeclaration: (node) => check(node.source, node.source.value),
      ExportAllDeclaration: (node) => check(node.source, node.source.value),
      ExportNamedDeclaration: (node) => node.source && check(node.source, node.source.value),
      ImportExpression: (node) => node.source.type === "Literal" && check(node.source, node.source.value),
    };
  },
};
