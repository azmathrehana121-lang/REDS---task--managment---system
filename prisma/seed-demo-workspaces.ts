import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../lib/generated/prisma/client";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

async function seed() {
  for (const role of ["admin", "teamlead"] as const) {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: `demo.${role}@reds.local` } });
    if (user.role !== role) throw new Error(`Unexpected role for ${user.email}`);
    const name = role === "admin" ? "Demo Admin Workspace" : "Demo Team Lead Workspace";
    await prisma.$transaction(async tx => {
      const workspace = await tx.workspace.findFirst({ where: { name, members: { some: { userId: user.id } } } })
        ?? await tx.workspace.create({ data: { name, members: { create: { userId: user.id, role: "ADMIN" } } } });
      const project = await tx.project.upsert({
        where: { workspaceId_key: { workspaceId: workspace.id, key: "DEMO" } },
        create: { workspaceId: workspace.id, key: "DEMO", name: "Demo Project", members: { create: { userId: user.id, role: "ADMIN" } } },
        update: {},
      });
      await tx.projectMember.upsert({ where: { projectId_userId: { projectId: project.id, userId: user.id } }, create: { projectId: project.id, userId: user.id, role: "ADMIN" }, update: {} });
      console.log(`${user.email}: ${workspace.name} / ${project.name}`);
    });
  }
}

seed().catch((error: unknown) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
