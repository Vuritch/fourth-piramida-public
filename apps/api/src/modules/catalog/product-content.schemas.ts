import * as z from "zod";
import { isLanguageCode, canonicalLanguageCode } from "@fourth-piramida/localization";

export const productContentLocaleSchema = z.string().refine(isLanguageCode).transform(canonicalLanguageCode);

const paragraph = z.string().trim().max(20_000).nullable().default(null);
const shortDescription = z.string().trim().max(500).nullable().default(null);
const contentList = z.array(z.string().trim().min(1).max(500)).max(30).default([]);
const translationContent = z.object({ shortDescription, highlights: contentList, included: contentList,
  notIncluded: contentList, pickupInformation: paragraph, cancellationCopy: paragraph }).strict();

export const putProductTranslationSchema = z.object({
  expectedUpdatedAt: z.iso.datetime().optional(),
  expectedProductUpdatedAt: z.iso.datetime().optional(),
  expectedContent: translationContent.optional(),
  name: z.string().trim().min(2).max(200),
  shortDescription,
  highlights: contentList,
  included: contentList,
  notIncluded: contentList,
  pickupInformation: paragraph,
  cancellationCopy: paragraph,
}).strict();

export const putCategoryTranslationSchema = z.object({
  name: z.string().trim().min(2).max(120),
}).strict();
