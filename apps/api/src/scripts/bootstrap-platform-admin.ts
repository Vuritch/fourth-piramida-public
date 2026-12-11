import { createAuth } from "../auth.js";
import { database } from "../database.js";

const EMAIL_VARIABLE = "BOOTSTRAP_PLATFORM_ADMIN_EMAIL";
const NAME_VARIABLE = "BOOTSTRAP_PLATFORM_ADMIN_NAME";
const PASSWORD_VARIABLE = "BOOTSTRAP_PLATFORM_ADMIN_PASSWORD";

function readRequiredEnvironmentVariable(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(
      `${name} is required in the current shell environment.`,
    );
  }

  return value;
}

function validateEmail(email: string): void {
  if (!email.includes("@") || email.length > 320) {
    throw new Error(`${EMAIL_VARIABLE} must be a valid email address.`);
  }
}

function validatePassword(password: string): void {
  if (password.length < 12 || password.length > 128) {
    throw new Error(
      `${PASSWORD_VARIABLE} must contain between 12 and 128 characters.`,
    );
  }
}

async function bootstrapPlatformAdmin(): Promise<void> {
  const email = readRequiredEnvironmentVariable(EMAIL_VARIABLE).toLowerCase();
  const name = readRequiredEnvironmentVariable(NAME_VARIABLE);
  const password = readRequiredEnvironmentVariable(PASSWORD_VARIABLE);

  validateEmail(email);
  validatePassword(password);

  const existingUser = await database.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      role: true,
      partnerCompanyId: true,
    },
  });

  if (existingUser) {
    if (
      existingUser.role === "PLATFORM_ADMIN" &&
      existingUser.partnerCompanyId === null
    ) {
      console.log(
        `PASS: Platform Admin already exists for ${existingUser.email}.`,
      );
      return;
    }

    throw new Error(
      `Refusing to bootstrap ${email}: an existing non-platform-admin user uses this email.`,
    );
  }

  const bootstrapAuth = createAuth({ allowSignUp: true });

  await bootstrapAuth.api.signUpEmail({
    body: {
      email,
      name,
      password,
    },
  });

  const admin = await database.user.update({
    where: { email },
    data: {
      emailVerified: true,
      role: "PLATFORM_ADMIN",
      partnerCompanyId: null,
    },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      emailVerified: true,
    },
  });

  console.log("PASS: Platform Admin created.");
  console.log(`  id: ${admin.id}`);
  console.log(`  email: ${admin.email}`);
  console.log(`  name: ${admin.name}`);
  console.log(`  role: ${admin.role}`);
  console.log(`  emailVerified: ${admin.emailVerified}`);
}

bootstrapPlatformAdmin()
  .catch((error: unknown) => {
    const message =
      error instanceof Error ? error.message : "Unknown bootstrap error.";

    console.error(`ERROR: ${message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await database.$disconnect();
  });
