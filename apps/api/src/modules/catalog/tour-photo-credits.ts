import { readFile } from "node:fs/promises";
import { database } from "../../database.js";

type TourPhotoCredit = {
  key: string;
  file: string;
  caption: string;
  artist: string;
  source: string;
  license: string;
  licenseUrl: string;
  width: number;
  height: number;
  uploadChecksum: string;
};

let credits: Promise<TourPhotoCredit[]> | undefined;

export function loadTourPhotoCredits(): Promise<TourPhotoCredit[]> {
  credits ??= readFile(new URL("../../../assets/tour-photo-credits.json", import.meta.url), "utf8")
    .then(value => JSON.parse(value) as TourPhotoCredit[]);
  return credits;
}

export async function listReferencedTourPhotoCredits() {
  const manifest = await loadTourPhotoCredits();
  const uploads = await database.productImageUpload.findMany({
    where: { checksum: { in: manifest.map(credit => credit.uploadChecksum) } },
    select: { fileName: true, checksum: true },
  });
  if (!uploads.length) return [];

  const urlsByChecksum = new Map(uploads.map(upload => [upload.checksum?.trim(), `/uploads/products/${upload.fileName}`]));
  const usedPhotos = await database.productMedia.findMany({
    where: { sourceUrl: { in: [...urlsByChecksum.values()] } },
    distinct: ["sourceUrl"],
    select: { sourceUrl: true },
  });
  const referenced = new Set(usedPhotos.map(photo => photo.sourceUrl));
  return manifest.flatMap(({ key, uploadChecksum, caption, artist, source, license, licenseUrl }) => {
    const url = urlsByChecksum.get(uploadChecksum);
    if (!url || !referenced.has(url)) return [];
    return [{ key, caption, artist, source, license, licenseUrl }];
  });
}
