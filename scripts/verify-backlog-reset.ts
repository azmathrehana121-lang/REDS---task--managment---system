import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../lib/generated/prisma/client";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3001";
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

async function verify() {
  const login = await fetch(`${base}/api/auth/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "ashok@redsxp.com", password: process.env.TEST_ASHOK_PASSWORD }), signal: AbortSignal.timeout(60000) });
  if (!login.ok) throw new Error("Admin sign-in failed");
  const cookie = login.headers.get("set-cookie")?.split(";")[0];
  if (!cookie) throw new Error("Missing session");
  const project = await prisma.project.findFirstOrThrow({ where: { key: "DEMO", workspace: { name: "Demo Admin Workspace" } } });
  const oldEntry = new Date(Date.now() - 7 * 86400000);
  const task = await prisma.task.create({ data: { title: "Temporary backlog reset verification", projectId: project.id, backlogEnteredAt: oldEntry } });
  const sprint = await prisma.sprint.create({ data: { projectId: project.id, name: "Temporary backlog reset verification" } });
  async function patch(version: number, data: Record<string, unknown>) {
    const response = await fetch(`${base}/api/work/issues/${task.id}`, { method: "PATCH", headers: { Cookie: cookie!, "Content-Type": "application/json" }, body: JSON.stringify({ ...data, version }), signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`Update failed: ${response.status} ${await response.text()}`);
    return response.json();
  }
  try {
    const inSprint = await patch(task.version, { sprintId: sprint.id });
    if (inSprint.backlogEnteredAt !== null) throw new Error("Backlog clock was not cleared on sprint entry");
    const returned = await patch(inSprint.version, { sprintId: null });
    const entered = new Date(returned.backlogEnteredAt).getTime();
    if (!returned.backlogEnteredAt || entered <= oldEntry.getTime() || Math.floor((Date.now() - entered) / 86400000) !== 0) throw new Error("Backlog age did not reset to zero");
    const unchanged = await patch(returned.version, { sprintId: null });
    if (unchanged.backlogEnteredAt !== returned.backlogEnteredAt) throw new Error("Repeated backlog save reset the clock");
    console.log("PASS: Sprint entry clears backlog clock; return resets age to 0 days; repeated backlog saves preserve the entry time.");
  } finally {
    await prisma.task.delete({ where: { id: task.id } });
    await prisma.sprint.delete({ where: { id: sprint.id } });
    console.log("Removed temporary verification task and sprint.");
  }
}
verify().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
