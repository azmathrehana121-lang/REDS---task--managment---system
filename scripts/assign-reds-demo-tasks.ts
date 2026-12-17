import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../lib/generated/prisma/client";
import { noteFor, progressFor, type TaskStatus } from "../lib/tasks";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const emails = ["ashok@redsxp.com", "rahesh@redsxp.com", "nikhil@redsxp.com", "ansuman@redsxp.com", "tripti@redsxp.com", "vikram@redsxp.com"];

async function run() {
  await prisma.$transaction(async tx => {
    const users = await tx.user.findMany({ where: { email: { in: emails } } });
    if (users.length !== 6) throw new Error("Expected all six REDS accounts");
    const project = await tx.project.findFirstOrThrow({ where: { key: "DEMO", workspace: { name: "Demo Admin Workspace" } } });
    const tasks = await tx.task.findMany({ where: { projectId: project.id, labels: { has: "demo" } }, orderBy: { number: "asc" } });
    if (tasks.length !== 5) throw new Error(`Expected five demo tasks, found ${tasks.length}`);
    for (const user of users) {
      const role = user.role === "employee" ? "MEMBER" : "ADMIN";
      await tx.membership.upsert({ where: { workspaceId_userId: { workspaceId: project.workspaceId, userId: user.id } }, create: { workspaceId: project.workspaceId, userId: user.id, role }, update: { role } });
      await tx.projectMember.upsert({ where: { projectId_userId: { projectId: project.id, userId: user.id } }, create: { projectId: project.id, userId: user.id, role }, update: { role } });
      const preferences = user.preferences && typeof user.preferences === "object" && !Array.isArray(user.preferences) ? user.preferences : {};
      await tx.user.update({ where: { id: user.id }, data: { preferences: { ...preferences, projectId: project.id, defaultView: "Board", filters: { q: "", status: "", type: "", priority: "", assigneeId: "", sprintId: "", label: "", sort: "position", direction: "asc" } } } });
    }
    const employees = ["tripti@redsxp.com", "vikram@redsxp.com"].map(email => users.find(user => user.email === email)!);
    const admin = users.find(user => user.email === "ashok@redsxp.com")!;
    for (const [index, task] of tasks.entries()) {
      const employee = employees[index % employees.length];
      await tx.task.update({ where: { id: task.id }, data: { assigneeId: employee.id, version: { increment: 1 }, events: { create: { actorId: admin.id, actorName: admin.name, changes: { assigneeId: { from: task.assigneeId, to: employee.id } } } } } });
      await tx.notification.create({ data: { userId: employee.id, taskId: task.id, message: `You were assigned ${project.key}-${task.number}: ${task.title}` } });
      console.log(`${project.key}-${task.number}: ${employee.email}`);
    }
    // Exercise the same saved status fields without leaving test changes behind.
    for (const employee of employees) {
      const task = await tx.task.findFirstOrThrow({ where: { projectId: project.id, assigneeId: employee.id, labels: { has: "demo" } } });
      const status: TaskStatus = task.status === "IN_PROGRESS" ? "REVIEW" : "IN_PROGRESS";
      const progress = progressFor(status, task.progress);
      await tx.task.update({ where: { id: task.id }, data: { status, progress, note: noteFor(status, progress) } });
      for (const viewer of users.filter(user => user.role !== "employee")) {
        const visible = await tx.task.findFirst({ where: { id: task.id, project: { members: { some: { userId: viewer.id } } } } });
        if (visible?.status !== status) throw new Error(`Status not visible to ${viewer.email}`);
      }
      await tx.task.update({ where: { id: task.id }, data: { status: task.status, progress: task.progress, note: task.note } });
    }
    console.log("Verified both employees' assignments and status visibility for both Admins and both Team Leads. Original statuses preserved.");
  });
}
run().catch((error: unknown) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
