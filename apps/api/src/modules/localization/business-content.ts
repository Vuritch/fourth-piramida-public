type Content = Readonly<{
  pickupInformation?: string | null; cancellationCopy?: string | null;
  highlights?: readonly string[]; included?: readonly string[]; notIncluded?: readonly string[];
}>;

export function hasTranslatedAdditionalContent(source: Content | undefined, target: Content): boolean {
  if (!source) return true;
  if ((["pickupInformation", "cancellationCopy"] as const)
    .some((key) => source[key]?.trim() && !target[key]?.trim())) return false;
  return !(["highlights", "included", "notIncluded"] as const)
    .some((key) => (source[key] ?? []).filter((value) => value.trim()).length > (target[key] ?? []).filter((value) => value.trim()).length);
}
