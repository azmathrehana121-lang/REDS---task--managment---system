import "dotenv/config";
import { randomBytes, scryptSync } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../lib/generated/prisma/client";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const accounts = [
  { name: "Demo Admin", email: "demo.admin@reds.local", role: "admin", password: "DemoAdmin@2026!" },
  { name: "Demo Team Lead", email: "demo.teamlead@reds.local", role: "teamlead", password: "DemoLead@2026!" },
  { name: "Demo Employee", email: "demo.employee@reds.local", role: "employee", password: "DemoEmployee@2026!" },
] as const;

async function seed() {
  await prisma.$transaction(async (tx) => {
    for (const account of accounts) {
      const salt = randomBytes(16);
      const password = `${salt.toString("hex")}:${scryptSync(account.password, salt, 64).toString("hex")}`;
      const data = { name: account.name, email: account.email, role: account.role, password };
      const user = await tx.user.upsert({ where: { email: account.email }, create: data, update: data });
      const [saltHex, hashHex] = user.password.split(":");
      if (user.role !== account.role || scryptSync(account.password, Buffer.from(saltHex, "hex"), 64).toString("hex") !== hashHex) {
        throw new Error(`Demo account verification failed: ${account.email}`);
      }
      console.log(`Verified ${user.role} account: ${user.email}`);
    }
  });
}

seed()
  .catch((error: unknown) => { console.error(error); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
