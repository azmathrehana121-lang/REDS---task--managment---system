import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../lib/generated/prisma/client";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const keep = ["ashok@redsxp.com", "rahesh@redsxp.com", "nikhil@redsxp.com", "ansuman@redsxp.com", "tripti@redsxp.com", "vikram@redsxp.com"];

async function run() {
  const users = await prisma.user.findMany({ select: { id: true, email: true, role: true } });
  console.log(JSON.stringify(users.map(user => ({ email: user.email, role: user.role, action: keep.includes(user.email) ? "keep" : "remove" }))));
  if (!process.argv.includes("--apply")) return;
  await prisma.$transaction(async tx => {
    const retained = await tx.user.findMany({ where: { email: { in: keep } }, select: { id: true, email: true } });
    if (retained.length !== keep.length) throw new Error("All six retained accounts must exist before cleanup.");
    const removing = await tx.user.findMany({ where: { email: { notIn: keep } }, select: { id: true } });
    const ids = removing.map(user => user.id);
    await tx.task.updateMany({ where: { assigneeId: { in: ids } }, data: { assigneeId: null, version: { increment: 1 } } });
    await tx.comment.deleteMany({ where: { userId: { in: ids } } });
    const deleted = await tx.user.deleteMany({ where: { id: { in: ids }, email: { notIn: keep } } });
    const remaining = await tx.user.findMany({ select: { email: true, role: true }, orderBy: { email: "asc" } });
    if (remaining.length !== 6 || remaining.some(user => !keep.includes(user.email))) throw new Error("Unexpected remaining accounts; rolling back.");
    console.log(JSON.stringify({ removed: deleted.count, remaining }));
  });
}

run().catch((error: unknown) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
