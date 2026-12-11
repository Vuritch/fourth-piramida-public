import { database } from "../database.js";

try {
  const olderReferences = await database.productMedia.findMany({
    where: { sourceUrl: { contains: "/demo-tour-photos/" } },
    distinct: ["productId"],
    select: { productId: true },
  });
  if (olderReferences.length) {
    console.error("Upload replacement images in the Tour Editor for these tours before removing the old static photo files:");
    for (const { productId } of olderReferences) console.error(productId);
    process.exitCode = 1;
  } else {
    console.log("No tour media references the retired static photo directory.");
  }
} finally {
  await database.$disconnect();
}
