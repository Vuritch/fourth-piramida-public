import * as z from "zod";

export const partnerInvitationIdSchema = z.uuid();

export const createPartnerInvitationSchema = z
  .object({
    email: z.email().trim().max(320),
    name: z.string().trim().min(2).max(200),
    resend: z.boolean().optional(),
  })
  .strict();

export type CreatePartnerInvitationRequest = z.infer<
  typeof createPartnerInvitationSchema
>;
