import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";

test("requestRateLimit: middleware isolates authenticated users behind the same IP address", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema")!, /^fp_test_[a-z0-9_]+$/);
  const { database } = await import("./database.js");
  try {
  const { requestRateLimit } = await import("./request-rate-limit.js");
  const middleware = requestRateLimit(`api_test_${randomUUID()}`, 2, 60);

  const sharedIp = "192.168.1.100";
  const reqA = { ip: sharedIp, headers: {} } as any;
  const resA = {
    locals: { authSession: { user: { id: "user_alice" } } },
    setHeader: () => {},
    status: (code: number) => ({ json: (data: any) => ({ code, data }) }),
  } as any;

  let nextCalled = 0;
  await middleware(reqA, resA, () => { nextCalled += 1; });
  await middleware(reqA, resA, () => { nextCalled += 1; });
  assert.equal(nextCalled, 2);

  let status429 = false;
  const blockedResA = {
    ...resA,
    status: (code: number) => {
      if (code === 429) status429 = true;
      return { json: () => {} };
    },
  };
  await middleware(reqA, blockedResA, () => { nextCalled += 1; });
  assert.equal(status429, true);

  // Bob behind the exact same shared IP has his own quota
  const reqB = { ip: sharedIp, headers: {} } as any;
  const resB = {
    locals: { authSession: { user: { id: "user_bob" } } },
    setHeader: () => {},
    status: (code: number) => ({ json: (data: any) => ({ code, data }) }),
  } as any;

  let bobCalled = false;
  await middleware(reqB, resB, () => { bobCalled = true; });
  assert.equal(bobCalled, true);
  } finally { await database.$disconnect(); }
});

