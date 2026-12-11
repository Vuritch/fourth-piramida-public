import { database, databaseSchemaSql } from "../../database.js";

type RawQueryClient = Pick<typeof database, "$queryRawUnsafe">;

export async function generateBookingReference(
  client: RawQueryClient = database,
  at: Date = new Date(),
): Promise<string> {
  const year = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo",
    year: "numeric",
  }).format(at);

  const sequence = await client.$queryRawUnsafe<
    readonly { value: bigint }[]
  >(
    `INSERT INTO ${databaseSchemaSql}.booking_reference_counters (year, value) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET value = booking_reference_counters.value + 1 RETURNING value`,
    Number(year),
  );

  const next = sequence[0]?.value;
  if (!next) {
    throw new Error("Booking reference sequence returned no value.");
  }

  return `FP-${year}-${next.toString()}`;
}
