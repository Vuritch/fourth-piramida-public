/** Service dates are calendar dates in the tour's time zone, never booking creation dates. */
export type PartnerDateTarget = {
  target: "PUBLIC" | "GROUP" | "PARTNER";
  groupId: string | null;
  partnerCompanyId: string | null;
  name?: string;
};
export type PartnerDateRule = {
  id?: string | undefined;
  effect: "ALLOW" | "DENY";
  targets: PartnerDateTarget[];
  scheduleType: "EVERY_DAY" | "WEEKLY" | "SPECIFIC_DATES";
  weekdays: number[];
  dates: string[];
  extraDates: string[];
  departures?: string[] | undefined;
  startDate: string | null;
  endDate: string | null;
};
export type BookingDateDay = {
  date: string;
  bookable: boolean;
  reason: string;
};
export function partnerRuleMatchesDate(
  rule: Pick<PartnerDateRule, "scheduleType" | "weekdays" | "dates" | "extraDates" | "startDate" | "endDate"> & { departures?: string[] | undefined },
  date: string,
  departureLocalTime?: string | undefined
) {
  if (departureLocalTime && rule.departures && rule.departures.length > 0) {
    if (!rule.departures.includes(departureLocalTime)) return false;
  }
  if (rule.startDate && date < rule.startDate || rule.endDate && date > rule.endDate) return false;
  return rule.extraDates.includes(date) || rule.scheduleType === "EVERY_DAY" || (rule.scheduleType === "SPECIFIC_DATES" ? rule.dates.includes(date) : rule.weekdays.includes(new Date(`${date}T00:00:00Z`).getUTCDay()));
}
export function evaluatePartnerDateAccess(
  mode: string,
  rules: readonly PartnerDateRule[],
  partnerCompanyId: string,
  activeGroupIds: readonly string[],
  date: string,
  departureLocalTime?: string | undefined
) {
  const hasCustomAllow = rules.some(rule =>
    rule.effect === "ALLOW" &&
    rule.targets.some(target =>
      (target.target === "PARTNER" && target.partnerCompanyId === partnerCompanyId) ||
      (target.target === "GROUP" && !!target.groupId && activeGroupIds.includes(target.groupId))
    )
  );
  const matching = rules.filter(rule => {
    if (!rule.targets.some(target => {
      if (target.target === "PUBLIC") {
        return rule.effect === "DENY" || !hasCustomAllow;
      }
      return (target.target === "PARTNER" && target.partnerCompanyId === partnerCompanyId) ||
        (target.target === "GROUP" && !!target.groupId && activeGroupIds.includes(target.groupId));
    })) {
      return false;
    }
    if (!departureLocalTime && rule.effect === "DENY" && rule.departures && rule.departures.length > 0) {
      return false;
    }
    return partnerRuleMatchesDate(rule, date, departureLocalTime);
  });
  const blocked = matching.some(rule => rule.effect === "DENY");
  const allowed = !blocked && (mode === "PUBLIC" || matching.some(rule => rule.effect === "ALLOW"));
  return {
    allowed,
    reason: blocked ? "Blocked by a partner access rule." : allowed ? "Allowed by partner access rules." : "This partner is not allowed to book this date.",
    matching
  };
}
export function partnerRuleFingerprint(rule: PartnerDateRule) {
  return JSON.stringify({
    effect: rule.effect,
    targets: rule.targets.map(({
      target,
      groupId,
      partnerCompanyId
    }) => `${target}:${groupId ?? partnerCompanyId ?? ""}`).sort(),
    scheduleType: rule.scheduleType,
    weekdays: [...rule.weekdays].sort(),
    dates: [...rule.dates].sort(),
    extraDates: [...rule.extraDates].sort(),
    departures: [...(rule.departures ?? [])].sort(),
    startDate: rule.startDate,
    endDate: rule.endDate
  });
}

export type RuleConflictType = "EXACT_DUPLICATE" | "CONTRADICTION" | "SUPERSEDES" | "PARTIAL_OVERLAP";

export type RuleConflict = {
  type: RuleConflictType;
  ruleIndexA: number;
  ruleIndexB: number;
  targetName: string;
  targetKey: string;
  severity: "error" | "warning" | "info";
  title: string;
  message: string;
};

export function partnerTargetsOverlap(a: PartnerDateTarget, b: PartnerDateTarget): boolean {
  if (a.target !== b.target) return false;
  if (a.target === "PUBLIC") return true;
  if (a.target === "PARTNER") return Boolean(a.partnerCompanyId && a.partnerCompanyId === b.partnerCompanyId);
  if (a.target === "GROUP") return Boolean(a.groupId && a.groupId === b.groupId);
  return false;
}

export function dateRangesOverlap(
  startA: string | null,
  endA: string | null,
  startB: string | null,
  endB: string | null
): boolean {
  if (endA && startB && endA < startB) return false;
  if (endB && startA && endB < startA) return false;
  return true;
}

export function departureFiltersOverlap(
  depA: readonly string[] | undefined,
  depB: readonly string[] | undefined
): boolean {
  if (!depA || depA.length === 0 || !depB || depB.length === 0) return true;
  return depA.some(t => depB.includes(t));
}

export function recurrenceSchedulesOverlap(
  ruleA: Pick<PartnerDateRule, "scheduleType" | "weekdays" | "dates" | "extraDates">,
  ruleB: Pick<PartnerDateRule, "scheduleType" | "weekdays" | "dates" | "extraDates">
): { overlaps: boolean; aIsBroader: boolean; bIsBroader: boolean } {
  if (ruleA.scheduleType === "EVERY_DAY" && ruleB.scheduleType === "EVERY_DAY") {
    return { overlaps: true, aIsBroader: false, bIsBroader: false };
  }
  if (ruleA.scheduleType === "EVERY_DAY") {
    return { overlaps: true, aIsBroader: true, bIsBroader: false };
  }
  if (ruleB.scheduleType === "EVERY_DAY") {
    return { overlaps: true, aIsBroader: false, bIsBroader: true };
  }
  if (ruleA.scheduleType === "WEEKLY" && ruleB.scheduleType === "WEEKLY") {
    const daysA = new Set(ruleA.weekdays);
    const daysB = new Set(ruleB.weekdays);
    const sharedDays = ruleA.weekdays.filter(d => daysB.has(d));
    const extraOverlap = ruleA.extraDates.some(d => ruleB.extraDates.includes(d));
    const overlaps = sharedDays.length > 0 || extraOverlap;
    const aIsBroader = daysB.size < daysA.size && ruleB.weekdays.every(d => daysA.has(d));
    const bIsBroader = daysA.size < daysB.size && ruleA.weekdays.every(d => daysB.has(d));
    return { overlaps, aIsBroader, bIsBroader };
  }
  if (ruleA.scheduleType === "SPECIFIC_DATES" && ruleB.scheduleType === "SPECIFIC_DATES") {
    const setB = new Set(ruleB.dates);
    const sharedDates = ruleA.dates.filter(d => setB.has(d));
    const overlaps = sharedDates.length > 0;
    const aIsBroader = ruleB.dates.length < ruleA.dates.length && ruleB.dates.every(d => ruleA.dates.includes(d));
    const bIsBroader = ruleA.dates.length < ruleB.dates.length && ruleA.dates.every(d => ruleB.dates.includes(d));
    return { overlaps, aIsBroader, bIsBroader };
  }
  const weekly = ruleA.scheduleType === "WEEKLY" ? ruleA : ruleB;
  const specific = ruleA.scheduleType === "SPECIFIC_DATES" ? ruleA : ruleB;
  const overlaps = specific.dates.some(d => {
    const day = new Date(`${d}T00:00:00Z`).getUTCDay();
    return weekly.weekdays.includes(day) || weekly.extraDates.includes(d);
  });
  return {
    overlaps,
    aIsBroader: ruleA.scheduleType === "WEEKLY",
    bIsBroader: ruleB.scheduleType === "WEEKLY"
  };
}

export function detectRulePairConflict(
  ruleA: PartnerDateRule,
  ruleB: PartnerDateRule,
  indexA: number,
  indexB: number
): RuleConflict | null {
  const matchingTarget = ruleA.targets.find(tA => ruleB.targets.some(tB => partnerTargetsOverlap(tA, tB)));
  if (!matchingTarget) return null;

  if (!dateRangesOverlap(ruleA.startDate, ruleA.endDate, ruleB.startDate, ruleB.endDate)) {
    return null;
  }

  if (!departureFiltersOverlap(ruleA.departures, ruleB.departures)) {
    return null;
  }

  const { overlaps, aIsBroader, bIsBroader } = recurrenceSchedulesOverlap(ruleA, ruleB);
  if (!overlaps) return null;

  const targetName = matchingTarget.name || (matchingTarget.target === "PUBLIC" ? "All partners" : "Target");
  const targetKey = matchingTarget.target + ":" + (matchingTarget.groupId ?? matchingTarget.partnerCompanyId ?? "");

  // 1. Exact duplicate
  if (partnerRuleFingerprint(ruleA) === partnerRuleFingerprint(ruleB)) {
    return {
      type: "EXACT_DUPLICATE",
      ruleIndexA: indexA,
      ruleIndexB: indexB,
      targetName,
      targetKey,
      severity: "info",
      title: "Duplicate Rule",
      message: `Rule #${indexB + 1} is an identical duplicate of Rule #${indexA + 1}. Some rules are identical. You can remove duplicate cards; access is unchanged.`
    };
  }

  // 2. Contradiction: ALLOW vs DENY
  if (ruleA.effect !== ruleB.effect) {
    const denyIndex = ruleA.effect === "DENY" ? indexA : indexB;
    const allowIndex = ruleA.effect === "ALLOW" ? indexA : indexB;
    return {
      type: "CONTRADICTION",
      ruleIndexA: indexA,
      ruleIndexB: indexB,
      targetName,
      targetKey,
      severity: "error",
      title: "Contradiction Conflict",
      message: `Rule #${denyIndex + 1} (Block booking) contradicts Rule #${allowIndex + 1} (Allow booking) for "${targetName}". The Block rule will prevent all bookings on overlapping dates.`
    };
  }

  // 3. Superseding / Overwrite: One rule is broader and overwrites the restricted rule
  const departuresAAll = !ruleA.departures || ruleA.departures.length === 0;
  const departuresBAll = !ruleB.departures || ruleB.departures.length === 0;

  if (bIsBroader || (departuresBAll && !departuresAAll)) {
    return {
      type: "SUPERSEDES",
      ruleIndexA: indexA,
      ruleIndexB: indexB,
      targetName,
      targetKey,
      severity: "warning",
      title: "Rule Overwrite Conflict",
      message: `Rule #${indexB + 1} is broader and overwrites Rule #${indexA + 1} for "${targetName}". "${targetName}" will be allowed on all days/tour time slots covered by Rule #${indexB + 1}, discarding the restrictions in Rule #${indexA + 1}.`
    };
  }

  if (aIsBroader || (departuresAAll && !departuresBAll)) {
    return {
      type: "SUPERSEDES",
      ruleIndexA: indexA,
      ruleIndexB: indexB,
      targetName,
      targetKey,
      severity: "warning",
      title: "Rule Overwrite Conflict",
      message: `Rule #${indexA + 1} is broader and already allows "${targetName}". Rule #${indexB + 1} has a narrower schedule and will have no restricting effect.`
    };
  }

  // 4. Partial overlap
  return {
    type: "PARTIAL_OVERLAP",
    ruleIndexA: indexA,
    ruleIndexB: indexB,
    targetName,
    targetKey,
    severity: "info",
    title: "Overlapping Schedules",
    message: `Rule #${indexA + 1} and Rule #${indexB + 1} have overlapping booking days for "${targetName}".`
  };
}

export function detectRuleConflicts(rules: readonly PartnerDateRule[]): RuleConflict[] {
  const conflicts: RuleConflict[] = [];
  for (let i = 0; i < rules.length; i++) {
    for (let j = i + 1; j < rules.length; j++) {
      const conflict = detectRulePairConflict(rules[i]!, rules[j]!, i, j);
      if (conflict) conflicts.push(conflict);
    }
  }
  return conflicts;
}

export function detectDraftConflicts(
  draft: PartnerDateRule,
  rules: readonly PartnerDateRule[],
  editingIndex: number | null
): RuleConflict[] {
  if (draft.targets.length === 0) return [];
  const conflicts: RuleConflict[] = [];
  for (let i = 0; i < rules.length; i++) {
    if (editingIndex !== null && i === editingIndex) continue;
    const conflict = detectRulePairConflict(rules[i]!, draft, i, rules.length);
    if (conflict) conflicts.push(conflict);
  }
  return conflicts;
}
