import { fileURLToPath } from "node:url";
import base from "../playwright.config.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
export default { ...base, testDir: fileURLToPath(new URL("./", import.meta.url)), outputDir: fileURLToPath(new URL("../playwright-artifacts/partner-workflow/", import.meta.url)),
  use: { ...base.use, actionTimeout: 15000 },
  testMatch: ["partner-workflow-regressions.spec.mjs", "partner-catalog.spec.mjs", "booking-changes-price-preview.spec.mjs", "booking-readiness-ux.spec.mjs", "readiness-booking-workflow.spec.mjs", "live-bookings.spec.mjs", "access.spec.mjs"],
  webServer: base.webServer.map(server => ({ ...server, cwd: root })) };
