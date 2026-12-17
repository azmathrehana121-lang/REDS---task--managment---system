import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../lib/generated/prisma/client";
import { noteFor, progressFor, type TaskStatus } from "../lib/tasks";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const tasks: { title: string; status: TaskStatus; priority: string; description: string }[] = [
  { title: "Design the dashboard layout", status: "PENDING", priority: "HIGH", description: "Prepare a clear dashboard layout with task counts and recent activity." },
  { title: "Build the employee profile page", status: "PENDING", priority: "MEDIUM", description: "Display the employee name, email, and account role." },
  { title: "Implement task status updates", status: "IN_PROGRESS", priority: "HIGH", description: "Allow assigned employees to move tasks through the workflow." },
  { title: "Review project navigation", status: "REVIEW", priority: "MEDIUM", description: "Check workspace and project dropdown behavior on desktop and mobile." },
  { title: "Verify role permissions", status: "COMPLETED", priority: "HIGH", description: "Verify the Admin, Team Lead, and Employee permissions." },
];

async function seed() {
  await prisma.$transaction(async tx => {
    const admin = await tx.user.findUniqueOrThrow({ where: { email: "demo.admin@reds.local" } });
    const employee = await tx.user.findUniqueOrThrow({ where: { email: "demo.employee@reds.local" } });
    const lead = await tx.user.findUniqueOrThrow({ where: { email: "demo.teamlead@reds.local" } });
    const project = await tx.project.findFirstOrThrow({ where: { key: "DEMO", workspace: { name: "Demo Admin Workspace", members: { some: { userId: admin.id } } } } });
    for (const user of [employee, lead]) {
      await tx.membership.upsert({ where: { workspaceId_userId: { workspaceId: project.workspaceId, userId: user.id } }, create: { workspaceId: project.workspaceId, userId: user.id, role: "MEMBER" }, update: {} });
      await tx.projectMember.upsert({ where: { projectId_userId: { projectId: project.id, userId: user.id } }, create: { projectId: project.id, userId: user.id, role: "MEMBER" }, update: {} });
      const preferences = user.preferences && typeof user.preferences === "object" && !Array.isArray(user.preferences) ? user.preferences : {};
      await tx.user.update({ where: { id: user.id }, data: { preferences: { ...preferences, projectId: project.id, defaultView: "Board", filters: { q: "", status: "", type: "", priority: "", assigneeId: "", sprintId: "", label: "", sort: "position", direction: "asc" } } } });
    }
    for (const task of tasks) {
      const existing = await tx.task.findFirst({ where: { projectId: project.id, title: task.title, labels: { has: "demo" } } });
      if (existing) { console.log(`Already exists: DEMO-${existing.number} ${existing.title}`); continue; }
      const counter = await tx.project.update({ where: { id: project.id }, data: { nextNumber: { increment: 1 } } });
      const progress = progressFor(task.status, 0);
      const created = await tx.task.create({ data: { ...task, projectId: project.id, number: counter.nextNumber, position: counter.nextNumber, assigneeId: employee.id, reporterId: admin.id, labels: ["demo"], progress, note: noteFor(task.status, progress), resolvedAt: task.status === "COMPLETED" ? new Date() : null, events: { create: { actorId: admin.id, actorName: admin.name, changes: { created: true, status: task.status } } } } });
      console.log(`Created DEMO-${created.number}: ${created.title} (${created.status})`);
    }
    const count = await tx.task.count({ where: { projectId: project.id, labels: { has: "demo" }, title: { in: tasks.map(task => task.title) } } });
    if (count !== 5) throw new Error("Expected five demo tasks");
    console.log("Verified five demo tasks in Demo Admin Workspace / Demo Project, assigned to demo.employee@reds.local.");
  });
}
seed().catch((error: unknown) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
