import "dotenv/config";
import { randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../lib/generated/prisma/client";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const accounts = [
  { name: "Ashok", email: "ashok@redsxp.com", role: "admin" },
  { name: "Rahesh", email: "rahesh@redsxp.com", role: "admin" },
  { name: "Nikhil", email: "nikhil@redsxp.com", role: "teamlead" },
  { name: "Ansuman", email: "ansuman@redsxp.com", role: "teamlead" },
  { name: "Tripti", email: "tripti@redsxp.com", role: "employee" },
  { name: "Vikram", email: "vikram@redsxp.com", role: "employee" },
] as const;

function generatePassword() {
  const groups = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%&*"];
  const alphabet = groups.join("");
  const chars = groups.map(group => group[randomInt(group.length)]);
  while (chars.length < 18) chars.push(alphabet[randomInt(alphabet.length)]);
  for (let index = chars.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [chars[index], chars[other]] = [chars[other], chars[index]];
  }
  return chars.join("");
}

async function provision() {
  const credentials = await prisma.$transaction(async tx => {
    const result = [];
    for (const account of accounts) {
      const password = generatePassword();
      const salt = randomBytes(16);
      const hash = scryptSync(password, salt, 64);
      const stored = `${salt.toString("hex")}:${hash.toString("hex")}`;
      const user = await tx.user.upsert({ where: { email: account.email }, create: { ...account, password: stored }, update: { role: account.role, password: stored } });
      const [savedSalt, savedHash] = user.password.split(":");
      if (user.role !== account.role || !timingSafeEqual(scryptSync(password, Buffer.from(savedSalt, "hex"), 64), Buffer.from(savedHash, "hex"))) throw new Error(`Verification failed: ${account.email}`);
      result.push({ email: account.email, role: account.role, password });
    }
    return result;
  });
  console.log(JSON.stringify(credentials));
}

provision().catch((error: unknown) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
