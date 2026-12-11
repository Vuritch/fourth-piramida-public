// Fixture events appear in the app; they must never create outbound email.
process.env["SMTP_HOST"] = "";
process.env["SMTP_FROM"] = "";
const {
  database
} = await import("../database.js");
const {
  seedLatestProject
} = await import("./latest-project-seed.js");
const {
  env
} = await import("../env.js");
const {
  assertSampleSeedAllowed
} = await import("./sample-seed-guard.js");
const {
  runExclusiveDatabaseJob
} = await import("@fourth-piramida/database");
const { seedTourPhotos } = await import("./seed-tour-photos.js");
try {
  assertSampleSeedAllowed();
  const result = await runExclusiveDatabaseJob(env.DATABASE_URL, 734101, async () => {
    const seeded = await seedLatestProject(Number(process.env["SEED_BOOKINGS_PER_PARTNER"] ?? 96));
    const actor = await database.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN" }, select: { id: true } });
    return { ...seeded, photos: await seedTourPhotos(actor.id) };
  });
  if (!result.acquired) throw new Error("Another latest-project seed is running. Wait for it to finish.");
  console.log(JSON.stringify(result.result, null, 2));
} finally {
  await database.$disconnect();
}
