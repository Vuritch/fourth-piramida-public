import assert from "node:assert/strict";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const isolatedSchema = testDatabaseUrl
  ? /^fp_test_[a-z0-9_]+$/.test(new URL(testDatabaseUrl).searchParams.get("schema") ?? "")
  : false;

test("Google sign-in requests the account chooser on every attempt", { skip: !isolatedSchema }, async () => {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testDatabaseUrl;
  process.env["GOOGLE_CLIENT_ID"] = "isolated-google-client.apps.googleusercontent.com";
  process.env["GOOGLE_CLIENT_SECRET"] = "isolated-google-secret";
  process.env["BETTER_AUTH_URL"] = "http://localhost:3000";
  process.env["WEB_ORIGIN"] = "http://localhost:3000";
  process.env["BETTER_AUTH_SECRET"] = "isolated-google-test-secret-at-least-32-characters";
  const { auth } = await import("./auth.js");
  const { database } = await import("./database.js");
  const states: string[] = [];
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await auth.handler(new Request("http://localhost:3000/api/auth/sign-in/social", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ provider: "google", callbackURL: "http://localhost:3000/complete-profile", disableRedirect: true }),
      }));
      assert.equal(response.status, 200);
      const payload = await response.json() as { url: string; redirect: boolean };
      const authorizationUrl = new URL(payload.url);
      const state = authorizationUrl.searchParams.get("state");
      assert.ok(state);
      states.push(state);
      assert.equal(payload.redirect, false);
      assert.equal(authorizationUrl.origin, "https://accounts.google.com");
      assert.equal(authorizationUrl.searchParams.get("prompt"), "select_account");
      assert.equal(authorizationUrl.searchParams.get("redirect_uri"), "http://localhost:3000/api/auth/callback/google");
      assert.ok(response.headers.getSetCookie().length > 0);
    }
    assert.notEqual(states[0], states[1]);
  } finally {
    await database.verification.deleteMany({ where: { identifier: { in: states } } });
    await database.$disconnect();
  }
});
