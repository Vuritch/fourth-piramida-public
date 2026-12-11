import fs from "node:fs/promises";
import { database } from "../database.js";
import { assertSampleSeedAllowed } from "./sample-seed-guard.js";
import { saveProductImage, attachProductImage } from "../modules/catalog/product-image-storage.js";
import { loadTourPhotoCredits } from "../modules/catalog/tour-photo-credits.js";

/** Adds licensed covers only to the latest local demo tours. Existing covers are preserved. */
export async function seedTourPhotos(actorId: string) {
  assertSampleSeedAllowed();
  const folder = new URL("../../../../fixtures/tour-photos/", import.meta.url);
  const credits = await loadTourPhotoCredits();
  const byKey = new Map(credits.map(row => [row.key, row]));
  const products = await database.product.findMany({ where: { code: { startsWith: "DEMO_" } }, include: { media: { where: { role: "COVER" } } } });
  const uploaded = new Map<string, string>();
  function key(name: string, code: string) {
    if (/Grand Egyptian Museum/.test(name)) return "museum";
    if (/Egyptian Museum|Cairo Museum/.test(name)) return "egyptian-museum";
    if (/Saqqara/.test(name)) return "saqqara";
    if (/Dahshur/.test(name)) return "dahshur";
    if (/Citadel|Old Cairo|Cairo Evening/.test(name)) return "citadel";
    if (/Fayoum|Fayum/.test(name)) return "fayoum";
    if (/Alexandria/.test(name)) return "alexandria";
    if (/Abu Simbel/.test(name)) return "abu-simbel";
    if (/Philae/.test(name)) return "philae";
    if (/Dinner|Celebration/.test(name)) return "cairo-night";
    if (/Airport/.test(name)) return /Cairo/.test(name) ? "cairo-airport" : /Sharm/.test(name) ? "transfer" : "airport";
    if (/Felucca|Sail|Aswan/.test(name)) return "felucca";
    if (/Luxor|Kings|Kom Ombo|Edfu/.test(name)) return "karnak";
    if (/Camel/.test(name)) return "camel";
    if (/Dive|Diving|Ras Mohamed|Marsa Alam/.test(name) && !code.startsWith("DEMO_TRANSFER")) return "coral";
    if (code.startsWith("DEMO_DESERT")) return "safari";
    if (code.startsWith("DEMO_RED_SEA")) return /Giftun|Orange Bay|El Gouna|Glass/.test(name) ? "hurghada" : "reef";
    if (/Hurghada|Sharm|Makadi|El Gouna/.test(name)) return "hurghada";
    if (code.startsWith("DEMO_TRANSFER")) return "transfer";
    return "pyramids";
  }
  let added = 0, preserved = 0;
  for (const product of products) {
    if (product.media.length) { preserved++; continue; }
    const photo = byKey.get(key(product.name, product.code));
    if (!photo) throw new Error("The matching licensed tour photo is missing.");
    let url = uploaded.get(photo.key);
    if (!url) {
      url = (await saveProductImage(await fs.readFile(new URL(photo.file, folder)), actorId)).url;
      uploaded.set(photo.key, url);
    }
    const sourceUrl = url;
    const inserted = await database.$transaction(async tx => {
      // The existing unique cover index also protects a concurrently uploaded cover.
      const result = await tx.productMedia.createMany({ data: [{ productId: product.id, role: "COVER", sourceUrl,
        altText: photo.caption, mimeType: "image/webp", width: photo.width, height: photo.height, sortOrder: 0 }], skipDuplicates: true });
      if (result.count) await attachProductImage(tx, sourceUrl);
      return result.count;
    });
    if (inserted) added++; else preserved++;
  }
  return { tours: products.length, added, preserved, uploadedPhotos: uploaded.size };
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("/seed-tour-photos.ts")) {
  try {
    const actor = await database.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN" }, select: { id: true } });
    console.log(JSON.stringify(await seedTourPhotos(actor.id)));
  } finally { await database.$disconnect(); }
}
