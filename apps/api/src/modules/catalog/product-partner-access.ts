import type { Prisma } from "@fourth-piramida/database";
import { evaluatePartnerDateAccess, type PartnerDateRule } from "@fourth-piramida/access";
import { database } from "../../database.js";
export function partnerAccessTargetWhere(partnerCompanyId: string): Prisma.ProductAccessRuleWhereInput {
  return {
    OR: [{
      target: "PUBLIC"
    }, {
      target: "PARTNER",
      partnerCompanyId
    }, {
      target: "GROUP",
      group: {
        isArchived: false,
        memberships: {
          some: {
            partnerCompanyId
          }
        }
      }
    }]
  };
}
export function partnerAccessDateWhere(serviceDate: Date, departureLocalTime?: string): Prisma.ProductAccessRuleWhereInput {
  const date = serviceDate.toISOString().slice(0, 10);
  const departureCondition: Prisma.ProductAccessScheduleWhereInput = departureLocalTime
    ? {
        OR: [
          { departures: { equals: [] } },
          { departures: { has: departureLocalTime } }
        ]
      }
    : {};
  return {
    AND: [{
      OR: [{
        startDate: null
      }, {
        startDate: {
          lte: serviceDate
        }
      }]
    }, {
      OR: [{
        endDate: null
      }, {
        endDate: {
          gte: serviceDate
        }
      }]
    }, {
      OR: [{
        scheduleId: null
      }, {
        schedule: {
          is: {
            AND: [
              {
                OR: [{
                  scheduleType: "EVERY_DAY"
                }, {
                  scheduleType: "WEEKLY",
                  weekdays: {
                    has: serviceDate.getUTCDay()
                  }
                }, {
                  scheduleType: "SPECIFIC_DATES",
                  dates: {
                    has: date
                  }
                }, {
                  extraDates: {
                    has: date
                  }
                }]
              },
              departureCondition
            ]
          }
        }
      }]
    }]
  };
}
// Discovery ignores today's weekday; booking checks always evaluate the actual service date.
export function partnerProductAccessWhere(partnerCompanyId: string, serviceDate?: Date, departureLocalTime?: string): Prisma.ProductWhereInput {
  const target = partnerAccessTargetWhere(partnerCompanyId);
  const customTarget: Prisma.ProductAccessRuleWhereInput = {
    OR: [{
      target: "PARTNER",
      partnerCompanyId
    }, {
      target: "GROUP",
      group: {
        isArchived: false,
        memberships: {
          some: {
            partnerCompanyId
          }
        }
      }
    }]
  };
  const today = new Date(new Date().toISOString().slice(0, 10));
  const window: Prisma.ProductAccessRuleWhereInput = serviceDate ? partnerAccessDateWhere(serviceDate, departureLocalTime) : {
    OR: [{
      endDate: null
    }, {
      endDate: {
        gte: today
      }
    }]
  };
  const denyWindow: Prisma.ProductAccessRuleWhereInput = serviceDate
    ? (departureLocalTime
        ? partnerAccessDateWhere(serviceDate, departureLocalTime)
        : {
            ...partnerAccessDateWhere(serviceDate),
            OR: [
              { scheduleId: null },
              { schedule: { is: { departures: { equals: [] } } } }
            ]
          })
    : {
        startDate: null,
        endDate: null,
        OR: [{
          scheduleId: null
        }, {
          schedule: {
            is: {
              scheduleType: "EVERY_DAY",
              departures: { equals: [] }
            }
          }
        }]
      };
  return {
    AND: [{
      OR: [{
        partnerAccessMode: "PUBLIC"
      }, {
        accessRules: {
          some: {
            effect: "ALLOW",
            AND: [customTarget, window]
          }
        }
      }, {
        AND: [{
          accessRules: {
            none: {
              effect: "ALLOW",
              AND: [customTarget]
            }
          }
        }, {
          accessRules: {
            some: {
              effect: "ALLOW",
              target: "PUBLIC",
              AND: [window]
            }
          }
        }]
      }]
    }, {
      accessRules: {
        none: {
          effect: "DENY",
          AND: [target, denyWindow]
        }
      }
    }]
  };
}
export async function partnerCanBookProduct(
  productId: string,
  partnerCompanyId: string,
  serviceDate?: Date,
  txOrDeparture?: Pick<typeof database, "product"> | string,
  maybeTx?: Pick<typeof database, "product">
) {
  const departureLocalTime = typeof txOrDeparture === "string" ? txOrDeparture : undefined;
  const tx = typeof txOrDeparture === "object" && txOrDeparture !== null ? txOrDeparture : (maybeTx ?? database);
  return !!(await tx.product.findFirst({
    where: {
      id: productId,
      status: "PUBLISHED",
      category: {
        isActive: true
      },
      ...partnerProductAccessWhere(partnerCompanyId, serviceDate, departureLocalTime)
    },
    select: {
      id: true
    }
  }));
}
export const accessRulesInclude = {
  schedule: true,
  group: {
    select: {
      name: true
    }
  },
  partnerCompany: {
    select: {
      legalName: true,
      displayName: true
    }
  }
} as const;
type StoredRule = Prisma.ProductAccessRuleGetPayload<{ include: typeof accessRulesInclude }>;
export function groupAccessRules(rows: StoredRule[]): PartnerDateRule[] {
  const grouped = new Map<string, PartnerDateRule>();
  for (const row of rows) {
    const key = row.scheduleId ?? row.id;
    const rule = grouped.get(key) ?? {
      id: key,
      effect: row.effect as PartnerDateRule["effect"],
      targets: [],
      scheduleType: (row.schedule?.scheduleType ?? "EVERY_DAY") as PartnerDateRule["scheduleType"],
      weekdays: row.schedule?.weekdays ?? [],
      dates: row.schedule?.dates ?? [],
      extraDates: row.schedule?.extraDates ?? [],
      departures: row.schedule?.departures ?? [],
      startDate: row.startDate?.toISOString().slice(0, 10) ?? null,
      endDate: row.endDate?.toISOString().slice(0, 10) ?? null
    };
    rule.targets.push({
      target: row.target as PartnerDateRule["targets"][number]["target"],
      groupId: row.groupId,
      partnerCompanyId: row.partnerCompanyId,
      name: row.group?.name ?? row.partnerCompany?.displayName ?? row.partnerCompany?.legalName ?? "All partners"
    });
    grouped.set(key, rule);
  }
  return [...grouped.values()];
}
export async function partnerRuleContext(productId: string, partnerCompanyId: string, client: any = database) {
  const [product, groups] = await Promise.all([client.product.findUnique({
    where: {
      id: productId
    },
    select: {
      status: true,
      partnerAccessMode: true,
      category: {
        select: {
          isActive: true
        }
      },
      accessRules: {
        include: accessRulesInclude
      }
    }
  }), client.partnerGroupMembership.findMany({
    where: {
      partnerCompanyId,
      group: {
        isArchived: false
      }
    },
    select: {
      groupId: true
    }
  })]);
  return {
    product,
    groupIds: (groups as Array<{ groupId: string }>).map(group => group.groupId),
    rules: groupAccessRules(product?.accessRules ?? [])
  };
}
export { evaluatePartnerDateAccess };
