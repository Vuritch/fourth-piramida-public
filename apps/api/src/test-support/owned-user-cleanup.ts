type TestDatabase = typeof import("../database.js").database;

/** Fixture teardown only. All assertions run with the last-owner trigger enabled. */
export async function cleanupOwnedUsers(client: TestDatabase, operation: "delete" | "deleteMany", args: unknown) {
  const url = new URL(process.env["TEST_DATABASE_URL"] ?? ""), schema = url.searchParams.get("schema");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || !/^fp_test_[a-z0-9_]+$/.test(schema ?? "")) throw new Error("Owner fixture cleanup requires a local disposable test schema.");
  return client.$transaction(async tx => {
    const rows = await tx.$queryRawUnsafe<{ marker: string | null }[]>("SELECT obj_description(oid,'pg_namespace') AS marker FROM pg_namespace WHERE nspname=$1", schema);
    if (rows[0]?.marker !== "fourth-piramida:owned-disposable-test-schema:v1") throw new Error("Refusing owner fixture cleanup in an unowned schema.");
    const userArgs = args as NonNullable<Parameters<typeof tx.user.findMany>[0]>;
    const ownedUsers = await tx.user.findMany({ ...(userArgs.where ? { where: userArgs.where } : {}), select: { id: true } });
    const ids = ownedUsers.map(u=>u.id);
    const evidence = await tx.bankPaymentEvidence.findMany({ where: { verifiedByUserId: { in: ids } }, select: { id: true } });
    await tx.$executeRawUnsafe(`ALTER TABLE "${schema}".bank_payment_allocations DISABLE TRIGGER bank_payment_allocations_immutable`);
    await tx.$executeRawUnsafe(`ALTER TABLE "${schema}".bank_payment_evidence DISABLE TRIGGER bank_payment_evidence_immutable`);
    await tx.bankPaymentAllocation.deleteMany({ where: { OR: [{ allocatedByUserId: { in: ids } }, { evidenceId: { in: evidence.map(e=>e.id) } }] } });
    await tx.bankPaymentEvidence.deleteMany({ where: { id: { in: evidence.map(e=>e.id) } } });
    await tx.$executeRawUnsafe(`ALTER TABLE "${schema}".bank_payment_allocations ENABLE TRIGGER bank_payment_allocations_immutable`);
    await tx.$executeRawUnsafe(`ALTER TABLE "${schema}".bank_payment_evidence ENABLE TRIGGER bank_payment_evidence_immutable`);
    // DDL and deletion roll back together; no application environment flag bypasses this protection.
    await tx.$executeRawUnsafe(`ALTER TABLE "${schema}"."user" DISABLE TRIGGER protect_last_workspace_owner`);
    const result = operation === "delete" ? await tx.user.delete(args as Parameters<typeof tx.user.delete>[0]) : await tx.user.deleteMany(args as Parameters<typeof tx.user.deleteMany>[0]);
    await tx.$executeRawUnsafe(`ALTER TABLE "${schema}"."user" ENABLE TRIGGER protect_last_workspace_owner`);
    return result;
  });
}
