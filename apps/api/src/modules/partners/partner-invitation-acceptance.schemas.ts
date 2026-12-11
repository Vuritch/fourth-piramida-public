import * as z from "zod";

export const inspectPartnerInvitationSchema = z
  .object({
    token: z.string().trim().min(32).max(512),
  })
  .strict();

export const acceptPartnerInvitationSchema = z
  .object({
    token: z.string().trim().min(32).max(512),
    password: z.string().min(12).max(128),
    passwordConfirmation: z.string().min(12).max(128),
  })
  .strict()
  .refine(
    (value) => value.password === value.passwordConfirmation,
    {
      message: "Passwords do not match.",
      path: ["passwordConfirmation"],
    },
  );
