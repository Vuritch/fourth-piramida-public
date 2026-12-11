import { writeFile } from "node:fs/promises";
import { database } from "../database.js";
import { previewMonthlyCutover,runMonthlyFinance } from "../modules/finance/monthly-finance.service.js";
const args=process.argv.slice(2),apply=args.includes("--apply"),partnerId=args.find(a=>a.startsWith("--partner="))?.slice(10),output=args.find(a=>a.startsWith("--output="))?.slice(9);
try{
 const rows=[];let cursor:string|undefined;
 do{const partners=await database.partnerCompany.findMany({where:partnerId?{id:partnerId}:{},select:{id:true},orderBy:{id:"asc"},take:50,...(cursor?{cursor:{id:cursor},skip:1}:{})});for(const p of partners)rows.push(await previewMonthlyCutover(p.id));cursor=partners.length===50?partners.at(-1)?.id:undefined;}while(cursor);
 const report={readOnly:!apply,createdAt:new Date().toISOString(),partners:rows,blocked:rows.filter(r=>r.blocking.length>0).length};
 if(output)await writeFile(output,JSON.stringify(report,null,2));else console.log(JSON.stringify(report,null,2));
 if(apply){if(report.blocked)throw new Error("Resolve reconciliation findings before applying the monthly cutover.");const result=await runMonthlyFinance(new Date(),partnerId);console.log(JSON.stringify(result));if(result.failures.length)process.exitCode=1;}
}finally{await database.$disconnect();}
