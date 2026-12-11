import { database } from "../database.js";
import { checkFinancialIntegrity } from "../operational-jobs.js";
try { await checkFinancialIntegrity(); }
finally { await database.$disconnect(); }
