import { z } from "zod";

const levelSchema = z.enum(["REQUIRED", "OPTIONAL", "NOT_REQUIRED"]).optional();
export const frozenRequirements = z.object({
  requirements: z.object({
    documents: z.array(z.object({
      id: z.uuid(), code: z.string(), title: z.string(), scope: z.enum(["BOOKING", "PASSENGER"]),
      isRequired: z.boolean().optional(),
      adultRequirement: levelSchema, childRequirement: levelSchema, infantRequirement: levelSchema,
    })),
    roomNumber: z.boolean().optional(),
    hotelName: z.boolean().optional(),
  }),
});
