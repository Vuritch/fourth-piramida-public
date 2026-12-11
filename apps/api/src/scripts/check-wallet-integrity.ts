import { database } from "../database.js";
import { inspectWalletIntegrity } from "../modules/wallet/wallet-integrity.js";

try {
  const report = await inspectWalletIntegrity();
  console.log(JSON.stringify(report, null, 2));
  if (!report.clean) process.exitCode = 2;
} finally {
  await database.$disconnect();
}
