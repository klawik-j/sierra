// Tests of the `sierra/boundaries` rule; run by `npm run lint`.
import path from "node:path";
import { test } from "node:test";
import { RuleTester } from "eslint";
import tseslint from "typescript-eslint";
import rule from "./boundaries.js";

const root = path.resolve(import.meta.dirname, "../..");
const tester = new RuleTester({ languageOptions: { parser: tseslint.parser } });
const at = (file, code) => ({ filename: path.join(root, file), code });
const bad = (file, code, messageId) => ({ ...at(file, code), errors: [{ messageId }] });

test("sierra/boundaries", () => {
  tester.run("boundaries", rule, {
    valid: [
      // core: itself, packages, the shared package
      at("apps/web/src/core/api.ts", 'import { useT } from "./i18n"; import { z } from "zod"; import type { Role } from "@sierra/shared";'),
      // a feature: core, its own files, another feature's index
      at("apps/web/src/features/tickets/TicketForm.tsx", 'import { Button } from "../../core/ui"; import { smartSort } from "./TicketRow";'),
      at("apps/web/src/features/tickets/drawer/Comments.tsx", 'import { TicketRow } from "../TicketRow"; import { useAssets } from "../../assets";'),
      at("apps/api/src/features/notes/routes.ts", 'import { nextTicketNumber } from "../tickets/index.js"; import { db } from "../../db/client.js";'),
      at("packages/shared/src/features/notes/schemas.ts", 'import { text } from "../../core/schemas"; export * from "../tickets";'),
      // the app layer wires features together, through their indexes
      at("apps/web/src/App.tsx", 'import { TicketsPage } from "./features/tickets"; import { Layout } from "./app/Layout";'),
      at("apps/api/src/app.ts", 'import { ticketRoutes } from "./features/tickets/index.js"; const later = import("./features/notes/index.js");'),
      // the dictionaries are assembled from the features' texts
      at("apps/web/src/core/i18n/pl.ts", 'import { pl as tickets } from "../../features/tickets/pl";'),
      at("apps/web/src/core/i18n/en.ts", 'import { en as tickets } from "../../features/tickets/en";'),
      // tests and scripts are outside src and may reach in
      at("apps/web/test/ticket-row.test.ts", 'import { smartSort } from "../src/features/tickets/TicketRow";'),
      at("scripts/icon-sheet.ts", 'import { machineIconNodes } from "../apps/web/src/features/assets/assetIcons";'),
    ],
    invalid: [
      bad("apps/web/src/core/Layout.tsx", 'import { TicketDrawer } from "../features/tickets";', "coreImportsFeature"),
      bad("apps/web/src/core/i18n/pl.ts", 'import { statusMeta } from "../../features/tickets/badges";', "coreImportsFeature"),
      bad("apps/web/src/core/i18n/index.tsx", 'import { pl } from "../../features/tickets/pl";', "coreImportsFeature"),
      bad("apps/api/src/core/activity.ts", 'import { loadTicket } from "../features/tickets/index.js";', "coreImportsFeature"),
      bad("apps/api/src/db/schema.ts", 'import type { TicketRow } from "../features/tickets/index.js";', "coreImportsFeature"),
      bad("apps/web/src/features/assets/AssetPage.tsx", 'import { TicketList } from "../tickets/TicketRow";', "deepImport"),
      bad("apps/api/src/features/notes/routes.ts", 'import { loadTicket } from "../tickets/access.js";', "deepImport"),
      bad("apps/web/src/App.tsx", 'import { TicketsPage } from "./features/tickets/TicketsPage";', "deepImport"),
      bad("apps/web/src/features/assets/index.ts", 'export * from "../tickets/TicketRow";', "deepImport"),
      bad("apps/web/src/features/assets/AssetPage.tsx", 'const later = import("../tickets/TicketRow");', "deepImport"),
      bad("apps/web/src/features/tickets/TicketForm.tsx", 'import { TicketRow } from "./index";', "ownIndex"),
      bad("apps/web/src/features/tickets/drawer/Comments.tsx", 'import { TicketRow } from "..";', "ownIndex"),
      bad("apps/web/src/features/tickets/TicketForm.tsx", 'import { ticketInput } from "@sierra/shared/src/schemas";', "deepShared"),
    ],
  });
});
