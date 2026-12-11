import { z } from "zod";

export const cursorQuerySchema = z.object({
  paged: z.literal("1").optional(), cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(100).default(""),
});

export function cursorResult<T extends { id: string }>(found: T[], limit: number, total?: number) {
  const items = found.slice(0, limit);
  return { items, nextCursor: found.length > limit ? items.at(-1)?.id ?? null : null, ...(total === undefined ? {} : { total }) };
}
