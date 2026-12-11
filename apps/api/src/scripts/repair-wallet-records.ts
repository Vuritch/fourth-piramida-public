import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { database, databaseSchemaSql } from "../database.js";
import { env } from "../env.js";
import { inspectWalletIntegrity } from "../modules/wallet/wallet-integrity.js";
import { repairWalletRecord } from "../modules/wallet/wallet-record-repair.js";
import { WalletDestinationService } from "../modules/wallet/wallet-payout.js";

try {
  const apply=process.argv.includes("--apply"), reason=process.argv[process.argv.indexOf("--reason")+1]??"";
  const report=await inspectWalletIntegrity();
  if(!apply){console.log(JSON.stringify(report,null,2));}
  else {
    const target=new URL(env.DATABASE_URL);
    if(process.env["NODE_ENV"]==="production"||!["localhost","127.0.0.1","[::1]"].includes(target.hostname))throw Error("This repair command is restricted to local non-production databases.");
    if(!process.argv.includes("--reason")||reason.trim().length<10)throw Error("Explain the local repair with --reason (at least 10 characters).");
    const actor=await database.user.findFirst({where:{role:"PLATFORM_ADMIN",suspendedAt:null},orderBy:{createdAt:"asc"},select:{id:true}});
    if(!actor)throw Error("An active Platform Admin is required for the repair audit.");
    const corrections=[];
    const fingerprint=async()=>{
      const rows=[];
      for(const table of ["financial_operations","financial_postings","ledger_entries","wallet_top_up_requests","wallet_payout_requests","wallet_reservations"]){
        const result=await database.$queryRawUnsafe<{count:number;fingerprint:string}[]>(`SELECT count(*)::int count,md5(coalesce(string_agg(to_jsonb(t)::text,'' ORDER BY t.id),'')) fingerprint FROM ${databaseSchemaSql}."${table}" t`);
        rows.push({table,...result[0]});
      }
      return rows;
    };
    const originalHistory=await fingerprint();
    const directory=resolve("../../test-results/wallet-fixes-20261101/record-repair");mkdirSync(directory,{recursive:true});
    const before=[];
    for(const finding of report.findings){
      if(finding.kind==="TOP_UP_OPERATION_MISMATCH")before.push({finding,record:await database.walletTopUpRequest.findUnique({where:{id:finding.id}})});
      else if(finding.kind==="BOOKING_SETTLEMENT_MISMATCH")before.push({finding,record:await database.bookingWalletFunding.findUnique({where:{bookingId:finding.id}})});
    }
    writeFileSync(resolve(directory,`before-${Date.now()}.json`),JSON.stringify({report,records:before,immutableHistory:originalHistory},null,2));
    for(const item of before){
      if(!item.record)continue;
      corrections.push({kind:item.finding.kind,id:item.finding.id,...await repairWalletRecord(item.finding.kind,item.finding.id,item.record.partnerCompanyId,actor.id,reason.trim())});
    }
    // Only the exact deterministic, plaintext showcase fixture is migrated.
    // A new pending revision preserves existing request destinations and requires verification.
    const hex=createHash("sha256").update("FP-SHOWCASE-V1:wallet-dest-hsbc-rev-1").digest("hex");
    const legacyId=`${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
    const legacy=await database.walletDestinationRevision.findUnique({where:{id:legacyId},include:{destination:{include:{wallet:{include:{partnerCompany:{select:{legalName:true}}}}}}}});
    const originalPlaintext="HSBC Bank Egypt - Branch: Zamalek - IBAN: EG540001000200000012345678 - SWIFT: HSBCEGCX";
    if(legacy?.encryptedDetails===originalPlaintext&&legacy.destination.version===legacy.version&&!legacy.destination.safetyRevoked){
      writeFileSync(resolve(directory,`destination-before-${Date.now()}.json`),JSON.stringify(legacy,null,2));
      const replacement=await new WalletDestinationService().save(legacy.destination.partnerCompanyId,actor.id,{id:legacy.destinationId,expectedVersion:legacy.destination.version,label:legacy.destination.label,currencies:legacy.currencies,accountName:legacy.destination.wallet.partnerCompany.legalName,accountNumber:"EG540001000200000012345678",bankName:"HSBC Bank Egypt",instructions:"Branch: Zamalek; SWIFT: HSBCEGCX. Migrated fictional showcase record; verify ownership before payout.",reason:reason.trim()},false);
      corrections.push({kind:"SHOWCASE_DESTINATION_ENCRYPTED",id:legacy.destinationId,changed:true,revisionId:replacement.revisionId,verificationRequired:true});
    }
    const after=await inspectWalletIntegrity();
    const finalHistory=await fingerprint();
    if(JSON.stringify(originalHistory)!==JSON.stringify(finalHistory))throw Error("Financial history changed during this repair window; investigate the saved evidence.");
    writeFileSync(resolve(directory,`after-${Date.now()}.json`),JSON.stringify({corrections,after,immutableHistory:finalHistory},null,2));
    console.log(JSON.stringify({corrections:corrections.length,clean:after.clean,remaining:after.findings},null,2));
    if(!after.clean)process.exitCode=2;
  }
}finally{await database.$disconnect();}
