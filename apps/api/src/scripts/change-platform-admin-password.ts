import { auth } from "../auth.js";
import { database } from "../database.js";

const EMAIL_VARIABLE = "PLATFORM_ADMIN_EMAIL";
const CURRENT_PASSWORD_VARIABLE = "PLATFORM_ADMIN_CURRENT_PASSWORD";
const NEW_PASSWORD_VARIABLE = "PLATFORM_ADMIN_NEW_PASSWORD";

function readRequiredEnvironmentVariable(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`${name} is required in the current shell environment.`);
  }

  return value;
}

function validateNewPassword(password: string): void {
  if (password.length < 12 || password.length > 128) {
    throw new Error(
      `${NEW_PASSWORD_VARIABLE} must contain between 12 and 128 characters.`,
    );
  }
}

async function changePlatformAdminPassword(): Promise<void> {
  const email = readRequiredEnvironmentVariable(EMAIL_VARIABLE).toLowerCase();
  const currentPassword = readRequiredEnvironmentVariable(
    CURRENT_PASSWORD_VARIABLE,
  );
  const newPassword = readRequiredEnvironmentVariable(NEW_PASSWORD_VARIABLE);

  validateNewPassword(newPassword);

  if (currentPassword === newPassword) {
    throw new Error("The new password must differ from the current password.");
  }

  const user = await database.user.findUnique({
    where: { email },
    select: {
      email: true,
      role: true,
      partnerCompanyId: true,
    },
  });

  if (
    !user ||
    user.role !== "PLATFORM_ADMIN" ||
    user.partnerCompanyId !== null
  ) {
    throw new Error(
      `Refusing password rotation: ${email} is not a valid Platform Admin.`,
    );
  }

  const signIn = await auth.api.signInEmail({
    returnHeaders: true,
    body: {
      email,
      password: currentPassword,
    },
  });

  const cookieHeader = signIn.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";", 1)[0])
    .filter((cookie): cookie is string => Boolean(cookie))
    .join("; ");

  if (!cookieHeader) {
    throw new Error("Better Auth did not return a session cookie.");
  }

  await auth.api.changePassword({
    headers: new Headers({
      cookie: cookieHeader,
    }),
    body: {
      currentPassword,
      newPassword,
      revokeOtherSessions: true,
    },
  });

  console.log(`PASS: Platform Admin password changed for ${email}.`);
  console.log("PASS: Other sessions were revoked.");
}

changePlatformAdminPassword()
  .catch((error: unknown) => {
    const message =
      error instanceof Error ? error.message : "Unknown password-change error.";

    console.error(`ERROR: ${message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await database.$disconnect();
  });
