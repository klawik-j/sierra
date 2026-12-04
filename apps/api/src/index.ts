import { buildApp } from "./app.js";
import { dbKind, migrate } from "./db/client.js";
import { storageDriver } from "./core/storage.js";
import { startRegisterSync } from "./features/products/index.js";
import { startKsefSync } from "./features/ksef/index.js";

await migrate();
const app = await buildApp();
const port = Number(process.env.PORT || 3002);
await app.listen({ port, host: process.env.HOST || "0.0.0.0" });
app.log.info(`Sierra API on :${port} (db: ${dbKind}, storage: ${storageDriver})`);
// The plant protection register is downloaded from dane.gov.pl in the background and kept current.
startRegisterSync(app.log);
// Connected farms' purchase invoices are downloaded from KSeF once a day, one farm at a time.
startKsefSync(app.log);
