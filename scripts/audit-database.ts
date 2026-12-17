import "dotenv/config";
import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../lib/generated/prisma/client";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3001";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname), "Use a localhost application only.");
const database = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
let db = database();
const marker = randomBytes(8).toString("hex");
const userIds: string[] = [], workspaceIds: string[] = [], projectIds: string[] = [];
const checks: string[] = [];
const findings: { severity: string; issue: string; evidence: unknown }[] = [];
const covered = new Set<string>();
type Actor = { id: string; email: string; cookie: string; password?: string };
const record = (name: string, actual: unknown, expected: unknown) => { assert.deepEqual(actual, expected, name); checks.push(name); };
async function http(actor: Actor | null, path: string, method = "GET", body?: unknown, expected = 200) {
  const response = await fetch(base + path, { method, headers: { ...(actor ? { Cookie: actor.cookie } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(30000) });
  const json = response.headers.get("content-type")?.includes("application/json") ? await response.json() : await response.text();
  if (expected) record(`${method} ${path.replace(/[a-f0-9-]{30,}/g, ":id").split("?")[0]} returns ${expected}`, response.status, expected);
  covered.add(`${method} ${path.replace(/[a-f0-9-]{30,}/g, ":id").split("?")[0]}`);
  return { json, response };
}
const api = async (actor: Actor, path: string, method = "GET", body?: unknown, status = 200) => (await http(actor, "/api/work/" + path, method, body, status)).json;
async function signup(name: string): Promise<Actor> {
  const email = `db-audit-${name}-${marker}@example.test`, password = randomBytes(24).toString("base64url");
  const result = await http(null, "/api/auth/signup", "POST", { name: `DB audit ${name}`, email, password }, 201);
  userIds.push(result.json.id);
  const saved = await db.user.findUniqueOrThrow({ where: { id: result.json.id } });
  record("Sign-up inserts the user into PostgreSQL", saved.email, email);
  record("Passwords are stored as salted hashes", saved.password !== password && /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(saved.password), true);
  return { id: saved.id, email, password, cookie: result.response.headers.get("set-cookie")!.split(";")[0] };
}
async function counts() {
  const [users, workspaces, projects, tasks, sprints, comments, events, attachments, notices, invitations, memberships, projectMembers] = await Promise.all([
    db.user.count(), db.workspace.count(), db.project.count(), db.task.count(), db.sprint.count(), db.comment.count(), db.activityEvent.count(), db.attachment.count(), db.notification.count(), db.invitation.count(), db.membership.count(), db.projectMember.count(),
  ]);
  return { users, workspaces, projects, tasks, sprints, comments, events, attachments, notices, invitations, memberships, projectMembers };
}
async function main() {
  const before = await counts();
  let failure: string | undefined;
  try {
    await http(null, "/api/auth/me", "GET", undefined, 401);
    const owner = await signup("owner"), member = await signup("member"), outsider = await signup("outsider");
    await http(null, "/api/auth/signin", "POST", { email: owner.email, password: "wrong-password" }, 401);
    const login = await http(null, "/api/auth/signin", "POST", { email: owner.email, password: owner.password });
    owner.cookie = login.response.headers.get("set-cookie")!.split(";")[0];
    record("Signed-in identity reads the saved user", (await http(owner, "/api/auth/me")).json.id, owner.id);
    record("Session cookies are HttpOnly", /httponly/i.test(login.response.headers.get("set-cookie")!), true);
    await http(owner, "/api/users", "GET", undefined, 403);
    const admin = await db.user.findFirst({ where: { role: "admin" }, select: { id: true, email: true } });
    if (admin) {
      // Use the app's existing signed-session format; do not alter any existing account.
      const payload = `${admin.id}.${Math.floor(Date.now() / 1000) + 600}`;
      const signature = createHmac("sha256", process.env.AUTH_SECRET!).update(payload).digest("base64url");
      const actor: Actor = { ...admin, cookie: `reds_session=${payload}.${signature}` };
      const directory = await http(actor, "/api/users");
      record("User directory contains persisted accounts", directory.json.users.some((u: { id: string }) => u.id === owner.id), true);
      record("User directory does not expose password hashes", directory.json.users.some((u: object) => "password" in u), false);
      const email = `db-audit-admin-created-${marker}@example.test`;
      const created = await http(actor, "/api/users", "POST", { email, password: randomBytes(24).toString("hex") }, 201);
      userIds.push(created.json.id);
      record("Admin user creation writes to PostgreSQL", (await db.user.findUniqueOrThrow({ where: { id: created.json.id } })).email, email);
    }
    const workspace = await api(owner, "workspaces", "POST", { name: `Database audit ${marker}` }, 201);
    workspaceIds.push(workspace.id);
    record("Workspace saved", (await db.workspace.findUniqueOrThrow({ where: { id: workspace.id } })).name, workspace.name);
    record("Workspace creator membership saved", (await db.membership.findUniqueOrThrow({ where: { workspaceId_userId: { workspaceId: workspace.id, userId: owner.id } } })).role, "ADMIN");
    await api(owner, `workspaces/${workspace.id}`, "PATCH", { name: `Database audit renamed ${marker}` });
    record("Workspace settings update persisted", (await db.workspace.findUniqueOrThrow({ where: { id: workspace.id } })).name, `Database audit renamed ${marker}`);
    const project = await api(owner, "projects", "POST", { workspaceId: workspace.id, key: "AUDIT", name: "Persistence audit", description: "Temporary verification" }, 201);
    projectIds.push(project.id);
    await api(owner, `projects/${project.id}`, "GET");
    await api(owner, `projects/${project.id}`, "PATCH", { name: "Updated project", description: "Updated description" });
    record("Project settings saved", (await db.project.findUniqueOrThrow({ where: { id: project.id } })).description, "Updated description");
    await api(outsider, `projects/${project.id}/issues`, "GET", undefined, 404);
    const invite = await api(owner, `workspaces/${workspace.id}/invitations`, "POST", { email: member.email }, 201);
    const token = new URL(invite.link).searchParams.get("invite")!;
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const invitation = await db.invitation.findUniqueOrThrow({ where: { tokenHash } });
    record("Invitation token stored as a hash", invitation.tokenHash === tokenHash && invitation.tokenHash !== token, true);
    record("Invitation email saved", invitation.email, member.email);
    await api(member, "invitations", "POST", { token });
    record("Invitation acceptance persisted", !!(await db.invitation.findUniqueOrThrow({ where: { tokenHash } })).acceptedAt, true);
    await api(member, "invitations", "POST", { token }, 400);
    await api(owner, `workspaces/${workspace.id}/members`, "GET");
    await api(owner, `workspaces/${workspace.id}/members`, "PATCH", { userId: member.id, role: "ADMIN" });
    record("Workspace role update persisted", (await db.membership.findUniqueOrThrow({ where: { workspaceId_userId: { workspaceId: workspace.id, userId: member.id } } })).role, "ADMIN");
    await api(owner, `workspaces/${workspace.id}/members`, "PATCH", { userId: member.id, role: "MEMBER" });
    await api(owner, `projects/${project.id}/members`, "POST", { userId: member.id });
    await api(owner, `projects/${project.id}/members`, "GET");
    await api(owner, `projects/${project.id}/members`, "PATCH", { userId: member.id, role: "ADMIN" });
    record("Project role update persisted", (await db.projectMember.findUniqueOrThrow({ where: { projectId_userId: { projectId: project.id, userId: member.id } } })).role, "ADMIN");
    await api(owner, `projects/${project.id}/members`, "PATCH", { userId: member.id, role: "MEMBER" });
    const sprint = await api(owner, `projects/${project.id}/sprints`, "POST", { name: "Audit sprint", goal: "Verify saving", startsAt: "2026-12-12", endsAt: "2026-12-31" }, 201);
    record("Sprint fields persisted", (await db.sprint.findUniqueOrThrow({ where: { id: sprint.id } })).goal, "Verify saving");
    await api(owner, `projects/${project.id}/sprints`);
    const epic = await api(owner, "issues", "POST", { projectId: project.id, title: "Audit epic", type: "EPIC", description: "Saved description" }, 201);
    let issue = await api(owner, "issues", "POST", { projectId: project.id, title: "Audit story", type: "STORY", priority: "HIGH", assigneeId: member.id, parentId: epic.id, description: "Initial content" }, 201);
    const saved = await db.task.findUniqueOrThrow({ where: { id: issue.id } });
    record("Issue creation fields saved", [saved.title, saved.type, saved.priority, saved.assigneeId, saved.parentId, saved.reporterId, saved.description], ["Audit story", "STORY", "HIGH", member.id, epic.id, owner.id, "Initial content"]);
    record("Issue keys increment in database", saved.number, epic.number + 1);
    record("Issue creation history persisted", await db.activityEvent.count({ where: { taskId: issue.id } }), 1);
    const child = await api(member, "issues", "POST", { projectId: project.id, title: "Audit subtask", type: "SUBTASK", parentId: issue.id }, 201);
    record("Subtask relationship saved", (await db.task.findUniqueOrThrow({ where: { id: child.id } })).parentId, issue.id);
    let rich = await api(owner, "issues", "POST", { projectId: project.id, title: "Creation field probe", status: "IN_PROGRESS", labels: ["create-label"], component: "UI", dueDate: "2026-12-20", estimate: 8, sprintId: sprint.id }, 201);
    const richDb = await db.task.findUniqueOrThrow({ where: { id: rich.id } });
    record("All issue creation fields persist", [richDb.status, richDb.labels, richDb.component, richDb.dueDate?.toISOString(), richDb.estimate, richDb.sprintId], ["IN_PROGRESS", ["create-label"], "UI", "2026-12-20T00:00:00.000Z", 8, sprint.id]);
    rich = await api(owner, `issues/${rich.id}`, "PATCH", { version: rich.version, sprintId: null });
    issue = await api(owner, `issues/${issue.id}`, "PATCH", { version: issue.version, title: "Updated story", description: "Updated content", priority: "CRITICAL", labels: ["audit", "release"], component: "Frontend", dueDate: "2026-12-20", estimate: 5, sprintId: sprint.id, status: "IN_PROGRESS" });
    await db.$disconnect(); db = database();
    const reconnected = await db.task.findUniqueOrThrow({ where: { id: issue.id } });
    record("Issue updates survive a fresh database connection", [reconnected.title, reconnected.description, reconnected.priority, reconnected.labels, reconnected.component, reconnected.dueDate?.toISOString(), reconnected.estimate, reconnected.sprintId, reconnected.status], ["Updated story", "Updated content", "CRITICAL", ["audit", "release"], "Frontend", "2026-12-20T00:00:00.000Z", 5, sprint.id, "IN_PROGRESS"]);
    await api(owner, `issues/${issue.id}`, "GET");
    await api(owner, `issues/${issue.id}`, "PATCH", { version: 0, title: "Lost update" }, 409);
    record("Rejected stale writes leave saved title unchanged", (await db.task.findUniqueOrThrow({ where: { id: issue.id } })).title, "Updated story");
    const filtered = await api(owner, `projects/${project.id}/issues?label=audit&priority=CRITICAL`);
    record("Filtered API reads persisted rows", filtered.total, 1);
    await api(owner, `projects/${project.id}/reorder`, "POST", { taskId: rich.id, beforeId: epic.id, version: rich.version, mode: "backlog" });
    const ranked = await db.task.findMany({ where: { projectId: project.id, sprintId: null }, orderBy: { position: "asc" } });
    record("Backlog ranking saved", ranked.findIndex(t => t.id === rich.id) < ranked.findIndex(t => t.id === epic.id), true);
    const comment = await api(owner, `issues/${issue.id}/comments`, "POST", { body: `Database verification @${member.email}` }, 201);
    record("Comment text saved", (await db.comment.findUniqueOrThrow({ where: { id: comment.id } })).body, `Database verification @${member.email}`);
    const bytes = Buffer.from(`Database attachment ${marker}`);
    const file = await api(owner, `issues/${issue.id}/attachments`, "POST", { name: "audit.txt", data: bytes.toString("base64") }, 201);
    const attachment = await db.attachment.findUniqueOrThrow({ where: { id: file.id } });
    record("Attachment bytes saved intact", Buffer.from(attachment.data).equals(bytes) && attachment.size === bytes.length, true);
    const download = await fetch(`${base}/api/work/attachments/${file.id}`, { headers: { Cookie: member.cookie } });
    record("Downloaded bytes match database bytes", Buffer.from(await download.arrayBuffer()).equals(bytes), true);
    await api(outsider, `attachments/${file.id}`, "GET", undefined, 404);
    const notices = await api(member, "notifications");
    record("Assignment/comment notifications saved", notices.length >= 2 && await db.notification.count({ where: { userId: member.id, taskId: issue.id } }) >= 2, true);
    await api(member, `notifications/${notices[0].id}`, "PATCH", {});
    record("Notification read state saved", !!(await db.notification.findUniqueOrThrow({ where: { id: notices[0].id } })).readAt, true);
    await api(member, "notifications", "PATCH", {});
    record("Mark all read persists", await db.notification.count({ where: { userId: member.id, readAt: null } }), 0);
    const preferences = { defaultView: "Board", projectId: project.id, savedFilters: [{ name: "Critical issues", filters: { priority: "CRITICAL" } }] };
    await api(member, "preferences", "PATCH", { preferences });
    record("Preferences saved as JSON", (await db.user.findUniqueOrThrow({ where: { id: member.id } })).preferences, preferences);
    record("Bootstrap returns saved preferences", (await api(member, "bootstrap")).preferences, preferences);
    for (const preferences of [{ savedFilters: "not-an-array" }, { filters: { priority: 123 } }, { savedFilters: [{ name: "Bad", filters: [] }] }, { defaultView: "Unknown" }, { filters: { direction: "wrong" } }, { savedFilters: [{ name: "", filters: {} }] }]) {
      await api(outsider, "preferences", "PATCH", { preferences }, 400);
    }
    record("Invalid preferences never reach PostgreSQL", (await db.user.findUniqueOrThrow({ where: { id: outsider.id } })).preferences, {});
    const taskCount = await db.task.count({ where: { projectId: project.id } });
    const numberBefore = (await db.project.findUniqueOrThrow({ where: { id: project.id } })).nextNumber;
    for (const field of ["assigneeId", "parentId", "sprintId"]) {
      for (const invalid of [123, false, [], {}]) {
        await api(owner, "issues", "POST", { projectId: project.id, title: "Bad identifier", [field]: invalid }, 400);
        await api(owner, `issues/${issue.id}`, "PATCH", { version: issue.version, [field]: invalid }, 400);
      }
    }
    await api(owner, "issues", "POST", { projectId: project.id, title: "Bad sprint", sprintId: "missing-sprint" }, 400);
    record("Rejected creates do not insert tasks or consume issue numbers", [await db.task.count({ where: { projectId: project.id } }), (await db.project.findUniqueOrThrow({ where: { id: project.id } })).nextNumber], [taskCount, numberBefore]);
    record("Rejected edits preserve issue relations and version", [(await db.task.findUniqueOrThrow({ where: { id: issue.id } })).assigneeId, (await db.task.findUniqueOrThrow({ where: { id: issue.id } })).version], [member.id, issue.version]);
    await api(owner, `sprints/${sprint.id}`, "PATCH", { status: "ACTIVE" });
    record("Sprint start and baseline persisted", (await db.sprint.findUniqueOrThrow({ where: { id: sprint.id } })).status, "ACTIVE");
    const baseline = (await db.sprint.findUniqueOrThrow({ where: { id: sprint.id } })).baseline as { estimate: number }[];
    record("Committed points snapshot saved", baseline.reduce((n, row) => n + row.estimate, 0), 5);
    const unfinished = await api(owner, "issues", "POST", { projectId: project.id, title: "Carryover issue" }, 201);
    await api(owner, `issues/${unfinished.id}`, "PATCH", { version: unfinished.version, sprintId: sprint.id });
    issue = await api(owner, `issues/${issue.id}`, "PATCH", { version: issue.version, status: "COMPLETED" });
    record("Completion status/date persisted", [ (await db.task.findUniqueOrThrow({ where: { id: issue.id } })).status, !!(await db.task.findUniqueOrThrow({ where: { id: issue.id } })).resolvedAt ], ["COMPLETED", true]);
    await api(owner, `sprints/${sprint.id}`, "PATCH", { status: "COMPLETED" });
    const completedSprint = await db.sprint.findUniqueOrThrow({ where: { id: sprint.id } });
    record("Sprint completion persisted", completedSprint.status === "COMPLETED" && !!completedSprint.completedAt && Array.isArray(completedSprint.result), true);
    record("Unfinished issue returned to backlog in database", (await db.task.findUniqueOrThrow({ where: { id: unfinished.id } })).sprintId, null);
    const reports = await api(owner, `projects/${project.id}/reports`);
    record("Reports read current database status", reports.issues.find((t: { id: string }) => t.id === issue.id).status, "COMPLETED");
    const stats = await http(owner, "/api/tasks/stats");
    record("Legacy statistics match scoped database records", stats.json.total, await db.task.count({ where: { project: { members: { some: { userId: owner.id } } } } }));
    await http(owner, "/api/tasks");
    for (const [path, method] of [["/api/tasks", "POST"], ["/api/tasks/reorder", "POST"], [`/api/tasks/${issue.id}`, "GET"], [`/api/tasks/${issue.id}`, "PATCH"]]) await http(owner, path, method, method === "GET" ? undefined : {}, 410);
    await api(member, `issues/${issue.id}`, "DELETE", undefined, 403);
    await api(owner, `issues/${child.id}`, "DELETE");
    await api(owner, `issues/${issue.id}`, "DELETE");
    record("Delete removes the task from PostgreSQL", await db.task.findUnique({ where: { id: issue.id } }), null);
    record("Delete cascades comments/events/attachments", [await db.comment.count({ where: { taskId: issue.id } }), await db.activityEvent.count({ where: { taskId: issue.id } }), await db.attachment.count({ where: { taskId: issue.id } })], [0, 0, 0]);
    const danglingNotices = await db.notification.count({ where: { taskId: issue.id } });
    record("Deleted issues leave no broken notification links", danglingNotices, 0);
    record("Historical notifications are preserved without issue links", await db.notification.count({ where: { userId: member.id, taskId: null } }) >= 2, true);
    await api(owner, `projects/${project.id}/members?userId=${member.id}`, "DELETE");
    record("Project membership removal saved", await db.projectMember.count({ where: { projectId: project.id, userId: member.id } }), 0);
    await api(owner, `workspaces/${workspace.id}/members?userId=${member.id}`, "DELETE");
    record("Workspace membership removal saved", await db.membership.count({ where: { workspaceId: workspace.id, userId: member.id } }), 0);
    await http(owner, "/api/auth/signout", "POST", {});
    await http(null, "/api/auth/me", "GET", undefined, 401);
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
    process.exitCode = 1;
  } finally {
    try {
      await db.task.updateMany({ where: { projectId: { in: projectIds } }, data: { parentId: null } });
      await db.task.deleteMany({ where: { projectId: { in: projectIds } } });
      await db.sprint.deleteMany({ where: { projectId: { in: projectIds } } });
      await db.project.deleteMany({ where: { id: { in: projectIds } } });
      await db.workspace.deleteMany({ where: { id: { in: workspaceIds } } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
      const after = await counts();
      record("Temporary database records cleaned up; pre-existing row counts preserved", after, before);
      mkdirSync("reports", { recursive: true });
      const result = { checkedAtUtc: new Date().toISOString(), applicationChanged: true, checksPassed: checks.length, checks, coveredEndpoints: [...covered].sort(), findings, failure: failure ?? null, beforeCounts: before, afterCounts: after };
      writeFileSync("reports/database-api-audit.json", JSON.stringify(result, null, 2) + "\n");
      console.log(JSON.stringify({ checksPassed: checks.length, endpointVariations: covered.size, findings, failure: failure ?? null, beforeCounts: before, afterCounts: after }, null, 2));
    } finally { await db.$disconnect(); }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
