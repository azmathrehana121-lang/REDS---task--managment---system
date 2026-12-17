import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import { api, ApiError, signedIn, workspaceAccess, projectAccess, issueAccess } from "@/lib/access";
import { text, choice, integer, date, optionalId, labels, preferences as validatePreferences, ISSUE_TYPES, PRIORITIES } from "@/lib/work-validation";
import { STATUSES, noteFor, progressFor, type TaskStatus } from "@/lib/tasks";
import type { Prisma } from "@/lib/generated/prisma/client";

const person = { id: true, name: true, email: true, role: true } as const;
const issueInclude = { assignee: { select: person }, reporter: { select: person }, project: { select: { id: true, key: true, name: true } } } as const;
const handler = api(async (req, ctx) => {
  const user = await signedIn();
  const [resource, id, action] = (await ctx.params).path;
  const method = req.method;
  const url = new URL(req.url);
  const body = !["GET", "DELETE"].includes(method) ? await req.json().catch(() => { throw new ApiError(400, "Invalid JSON."); }) : {};
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ApiError(400, "Expected an object.");
  const ok = (data: unknown, status = 200) => Response.json(data, { status });
  if (user.role === "employee" && resource === "sprints" && method !== "GET") throw new ApiError(403, "Employees cannot manage sprints.");

  if (resource === "people" && id && method === "DELETE") {
    if (user.role !== "admin" && user.role !== "teamlead") throw new ApiError(403, "Only admins and team leads can delete accounts.");
    if (id === user.id) throw new ApiError(403, "You cannot delete your own account.");
    await prisma.$transaction(async tx => {
      const target = await tx.user.findUnique({ where: { id }, select: { role: true } });
      if (!target) throw new ApiError(404, "User not found.");
      if (target.role !== "teamlead" && target.role !== "employee") throw new ApiError(403, "Admin accounts cannot be deleted here.");
      if (user.role === "teamlead") {
        if (target.role !== "employee") throw new ApiError(403, "Team leads can only delete employees.");
        const sharedWorkspace = await tx.membership.findFirst({ where: { userId: id, workspace: { members: { some: { userId: user.id } } } }, select: { workspaceId: true } });
        if (!sharedWorkspace) throw new ApiError(403, "You can only delete employees in your workspaces.");
      }
      await tx.task.updateMany({ where: { assigneeId: id }, data: { assigneeId: null, version: { increment: 1 } } });
      await tx.comment.deleteMany({ where: { userId: id } });
      const deleted = await tx.user.deleteMany({ where: { id, role: { in: user.role === "admin" ? ["teamlead", "employee"] : ["employee"] } } });
      if (deleted.count !== 1) throw new ApiError(409, "The user's role changed. Refresh and try again.");
    });
    return ok({ ok: true });
  }

  if (resource === "people" && method === "GET") {
    if (user.role !== "admin" && user.role !== "teamlead") throw new ApiError(403, "Admin or team lead access required.");
    const workspaceId = url.searchParams.get("workspaceId") ?? "";
    const users = await prisma.user.findMany({ where: user.role === "teamlead" ? { role: "employee" } : {}, select: { ...person, memberships: { where: { workspaceId }, select: { role: true } } }, orderBy: { name: "asc" } });
    return ok(users.map(({ memberships, ...profile }) => ({ userId: profile.id, role: memberships[0]?.role ?? "", user: profile })));
  }

  if (resource === "bootstrap" && method === "GET") {
    const workspaces = await prisma.workspace.findMany({ include: { members: { where: { userId: user.id } }, projects: { where: { members: { some: { userId: user.id } } }, orderBy: { name: "asc" } } }, orderBy: { createdAt: "asc" } });
    const profile = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { preferences: true } });
    return ok({ user, workspaces, preferences: profile.preferences });
  }
  if (resource === "workspaces" && method === "POST" && !id) {
    if (user.role !== "admin" && user.role !== "teamlead") throw new ApiError(403, "Only admins and team leads can create workspaces.");
    return ok(await prisma.workspace.create({ data: { name: text(body.name, "Workspace name", 80), members: { create: { userId: user.id, role: "ADMIN" } } } }), 201);
  }
  if (resource === "workspaces" && id) {
    if (action === "employees" && method === "POST") {
      if (user.role !== "admin" && user.role !== "teamlead") throw new ApiError(403, "Only admins and team leads can add employees.");
      await workspaceAccess(user, id);
      const name = text(body.name, "Name", 80);
      const email = text(body.email, "Email", 254).toLowerCase();
      const role = choice(body.role ?? "employee", ["teamlead", "employee"], "role") as "teamlead" | "employee";
      if (role === "teamlead" && user.role !== "admin") throw new ApiError(403, "Only admins can add team leads.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, "Enter a valid email.");
      if (typeof body.password !== "string" || body.password.length < 8 || body.password.length > 128) throw new ApiError(400, "Password must contain 8–128 characters.");
      const password = await hashPassword(body.password);
      return ok(await prisma.user.create({ data: { name, email, password, role, memberships: { create: { workspaceId: id, role: "MEMBER" } } }, select: person }), 201);
    }
    await workspaceAccess(user, id, method !== "GET");
    if (action === "members" && method === "GET") return ok(await prisma.membership.findMany({ where: { workspaceId: id }, include: { user: { select: { ...person, role: true } } } }));
    if (action === "members" && method === "PATCH") {
      const userId = text(body.userId, "User");
      const role = choice(body.role, ["ADMIN", "MEMBER"], "role");
      if (userId === user.id) throw new ApiError(400, "Ask another administrator to change your own role.");
      return ok(await prisma.membership.update({ where: { workspaceId_userId: { workspaceId: id, userId } }, data: { role } }));
    }
    if (action === "members" && method === "DELETE") {
      const userId = url.searchParams.get("userId") ?? "";
      if (!userId || userId === user.id) throw new ApiError(400, "You cannot remove your own workspace access.");
      await prisma.$transaction(async tx => {
        const assigned = await tx.task.findMany({ where: { assigneeId: userId, project: { workspaceId: id } }, select: { id: true } });
        await tx.task.updateMany({ where: { id: { in: assigned.map(t => t.id) } }, data: { assigneeId: null, version: { increment: 1 } } });
        await tx.activityEvent.createMany({ data: assigned.map(t => ({ taskId: t.id, actorId: user.id, actorName: user.name, changes: { assigneeId: { from: userId, to: null } } })) });
        await tx.projectMember.deleteMany({ where: { userId, project: { workspaceId: id } } });
        await tx.membership.delete({ where: { workspaceId_userId: { workspaceId: id, userId } } });
      });
      return ok({ ok: true });
    }
    if (action === "invitations" && method === "POST") {
      const email = text(body.email, "Email", 254).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, "Enter a valid email.");
      const token = randomBytes(32).toString("hex");
      await prisma.invitation.create({ data: { workspaceId: id, email, role: choice(body.role ?? "MEMBER", ["ADMIN", "MEMBER"], "role"), tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 7 * 86400000) } });
      return ok({ link: `${url.origin}/work?invite=${token}`, email }, 201);
    }
    if (!action && method === "PATCH") return ok(await prisma.workspace.update({ where: { id }, data: { name: text(body.name, "Workspace name", 80) } }));
  }
  if (resource === "invitations" && method === "POST") {
    const tokenHash = createHash("sha256").update(text(body.token, "Invitation token", 100)).digest("hex");
    return ok(await prisma.$transaction(async tx => {
      const invite = await tx.invitation.findUnique({ where: { tokenHash } });
      if (!invite || invite.email !== user.email || invite.acceptedAt || invite.expiresAt <= new Date()) throw new ApiError(400, "Invitation is expired, already used, or belongs to another email address.");
      const claimed = await tx.invitation.updateMany({ where: { id: invite.id, acceptedAt: null }, data: { acceptedAt: new Date() } });
      if (claimed.count !== 1) throw new ApiError(409, "Invitation already used.");
      await tx.membership.upsert({ where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId: user.id } }, create: { workspaceId: invite.workspaceId, userId: user.id, role: invite.role }, update: {} });
      return { workspaceId: invite.workspaceId };
    }));
  }
  if (resource === "projects" && !id && method === "POST") {
    if (user.role !== "admin" && user.role !== "teamlead") throw new ApiError(403, "Only admins and team leads can create projects.");
    const workspaceId = text(body.workspaceId, "Workspace");
    const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { id: true } });
    if (!workspace) throw new ApiError(404, "Workspace not found.");
    const key = text(body.key, "Project key", 10).toUpperCase();
    if (!/^[A-Z][A-Z0-9]{1,9}$/.test(key)) throw new ApiError(400, "Use a project key of 2–10 letters or numbers, starting with a letter.");
    const name = text(body.name, "Project name", 100);
    const description = text(body.description ?? "", "Description", 5000, false);
    return ok(await prisma.$transaction(async tx => {
      await tx.membership.upsert({ where: { workspaceId_userId: { workspaceId, userId: user.id } }, create: { workspaceId, userId: user.id, role: "MEMBER" }, update: {} });
      return tx.project.create({ data: { workspaceId, key, name, description, members: { create: { userId: user.id, role: "ADMIN" } } } });
    }), 201);
  }
  if (resource === "projects" && id) {
    if (user.role === "employee" && method !== "GET") throw new ApiError(403, "Employees can only update the status of assigned issues.");
    const access = await projectAccess(user, id, method !== "GET" && !["issues", "reorder"].includes(action));
    if (!action && method === "GET") return ok(access.project);
    if (!action && method === "PATCH") return ok(await prisma.project.update({ where: { id }, data: { name: text(body.name, "Project name", 100), description: text(body.description ?? "", "Description", 5000, false) } }));
    if (action === "members" && method === "GET") return ok(await prisma.projectMember.findMany({ where: { projectId: id }, include: { user: { select: person } } }));
    if (action === "members" && method === "POST") {
      const userId = text(body.userId, "User");
      await workspaceAccess({ ...user, id: userId }, access.project.workspaceId);
      return ok(await prisma.projectMember.upsert({ where: { projectId_userId: { projectId: id, userId } }, create: { projectId: id, userId, role: choice(body.role ?? "MEMBER", ["ADMIN", "MEMBER"], "role") }, update: {} }));
    }
    if (action === "members" && method === "PATCH") {
      const userId = text(body.userId, "User");
      if (userId === user.id) throw new ApiError(400, "Ask another administrator to change your own role.");
      return ok(await prisma.projectMember.update({ where: { projectId_userId: { projectId: id, userId } }, data: { role: choice(body.role, ["ADMIN", "MEMBER"], "role") } }));
    }
    if (action === "reorder" && method === "POST") {
      const taskId = text(body.taskId, "Issue");
      const beforeId = text(body.beforeId, "Target issue");
      if (taskId === beforeId) return ok({ ok: true });
      return ok(await prisma.$transaction(async tx => {
        await tx.project.update({ where: { id }, data: { nextNumber: { increment: 0 } } });
        const moved = await tx.task.findFirst({ where: { id: taskId, projectId: id } });
        const target = await tx.task.findFirst({ where: { id: beforeId, projectId: id } });
        if (!moved || !target) throw new ApiError(404, "Issue not found.");
        if (moved.version !== integer(body.version, "Version", 100000000)) throw new ApiError(409, "This issue changed. Refresh the board.");
        const backlog = body.mode === "backlog";
        if (backlog && moved.sprintId !== target.sprintId) throw new ApiError(400, "Rank issues within the same backlog or sprint.");
        const column = await tx.task.findMany({ where: { projectId: id, ...(backlog ? { sprintId: target.sprintId } : { status: target.status }), id: { not: taskId } }, orderBy: [{ position: "asc" }, { id: "asc" }] });
        column.splice(column.findIndex(t => t.id === beforeId), 0, moved);
        for (const [position, task] of column.entries()) {
          const progress = progressFor(target.status as TaskStatus, task.progress);
          const result = await tx.task.updateMany({ where: { id: task.id, version: task.version }, data: { position, ...(task.id === taskId && !backlog ? { status: target.status, progress, note: noteFor(target.status as TaskStatus, progress), resolvedAt: target.status === "COMPLETED" ? moved.resolvedAt ?? new Date() : null } : {}), version: { increment: 1 } } });
          if (!result.count) throw new ApiError(409, "The board changed. Refresh and try again.");
        }
        await tx.activityEvent.create({ data: { taskId, actorId: user.id, actorName: user.name, changes: { position: { from: moved.position, to: column.findIndex(t => t.id === taskId) }, ...(!backlog && moved.status !== target.status ? { status: { from: moved.status, to: target.status } } : {}) } } });
        return { ok: true };
      }));
    }
    if (action === "members" && method === "DELETE") {
      const userId = url.searchParams.get("userId") ?? "";
      if (userId === user.id) throw new ApiError(400, "You cannot remove your own project access.");
      await prisma.projectMember.delete({ where: { projectId_userId: { projectId: id, userId } } });
      return ok({ ok: true });
    }
    if (action === "issues" && method === "GET") {
      const q = url.searchParams.get("q")?.slice(0, 200) ?? "";
      const where: Prisma.TaskWhereInput = { projectId: id };
      if (q) where.OR = [{ title: { contains: q, mode: "insensitive" } }, { description: { contains: q, mode: "insensitive" } }, ...(Number.isInteger(Number(q.split("-").pop())) ? [{ number: Number(q.split("-").pop()) }] : [])];
      for (const field of ["status", "type", "priority", "assigneeId", "sprintId"] as const) {
        const value = url.searchParams.get(field);
        if (value) {
          if (field === "assigneeId" || field === "sprintId") where[field] = value === "none" ? null : value;
          else where[field] = value;
        }
      }
      const label = url.searchParams.get("label");
      if (user.role === "employee") where.AND = [{ assigneeId: user.id }];
      if (label) where.labels = { has: label };
      const sort = url.searchParams.get("sort") ?? "position";
      const orderBy = { [(["createdAt", "updatedAt", "title", "dueDate", "position", "number"].includes(sort) ? sort : "position")]: url.searchParams.get("direction") === "desc" ? "desc" : "asc" } as Prisma.TaskOrderByWithRelationInput;
      const page = Math.max(1, Math.min(10000, Math.floor(Number(url.searchParams.get("page")) || 1)));
      const size = Math.max(1, Math.min(500, Math.floor(Number(url.searchParams.get("size")) || 100)));
      const [issues, total] = await Promise.all([prisma.task.findMany({ where, include: issueInclude, orderBy: [orderBy, { id: "asc" }], skip: (page - 1) * size, take: size }), prisma.task.count({ where })]);
      return ok({ issues, total, page, size });
    }
    if (action === "sprints" && method === "GET") {
      const sprints = await prisma.sprint.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" } });
      if (user.role !== "employee") return ok(sprints);
      const assigned = new Set((await prisma.task.findMany({ where: { projectId: id, assigneeId: user.id }, select: { id: true } })).map(task => task.id));
      const visible = (value: Prisma.JsonValue) => Array.isArray(value) ? value.filter(item => item && typeof item === "object" && !Array.isArray(item) && typeof item.id === "string" && assigned.has(item.id)) : [];
      return ok(sprints.map(sprint => ({ ...sprint, baseline: visible(sprint.baseline), result: visible(sprint.result) })));
    }
    if (action === "sprints" && method === "POST") {
      const startsAt = date(body.startsAt ?? null), endsAt = date(body.endsAt ?? null);
      if (startsAt && endsAt && endsAt <= startsAt) throw new ApiError(400, "Sprint end must follow its start.");
      return ok(await prisma.sprint.create({ data: { projectId: id, name: text(body.name, "Sprint name", 100), goal: text(body.goal ?? "", "Goal", 2000, false), startsAt, endsAt } }), 201);
    }
    if (action === "reports" && method === "GET") {
      const issues = await prisma.task.findMany({ where: { projectId: id, ...(user.role === "employee" ? { assigneeId: user.id } : {}) }, select: { id: true, title: true, number: true, assigneeId: true, status: true, priority: true, estimate: true, createdAt: true, resolvedAt: true, assignee: { select: person } } });
      const sprints = await prisma.sprint.findMany({ where: { projectId: id }, orderBy: { createdAt: "asc" } });
      const assigned = new Set(issues.map(issue => issue.id));
      const visible = (value: Prisma.JsonValue) => Array.isArray(value) ? value.filter(item => item && typeof item === "object" && !Array.isArray(item) && typeof item.id === "string" && assigned.has(item.id)) : [];
      return ok({ issues, sprints: user.role === "employee" ? sprints.map(sprint => ({ ...sprint, baseline: visible(sprint.baseline), result: visible(sprint.result) })) : sprints, generatedAt: new Date() });
    }
  }
  if (resource === "issues" && !id && method === "POST") {
    if (user.role !== "admin" && user.role !== "teamlead") throw new ApiError(403, "Only admins and team leads can create issues.");
    const projectId = text(body.projectId, "Project");
    await projectAccess(user, projectId);
    const type = choice(body.type ?? "TASK", ISSUE_TYPES, "issue type");
    const parentId = optionalId(body.parentId, "Parent issue");
    const assigneeId = optionalId(body.assigneeId, "Assignee");
    const sprintId = optionalId(body.sprintId, "Sprint");
    const status = choice(body.status ?? "PENDING", STATUSES, "status") as TaskStatus;
    const progress = progressFor(status, 0);
    const fields = { status, progress, note: noteFor(status, progress), resolvedAt: status === "COMPLETED" ? new Date() : null,
      labels: labels(body.labels ?? []), component: text(body.component ?? "", "Component", 80, false),
      dueDate: date(body.dueDate ?? null), estimate: integer(body.estimate ?? 0, "Estimate", 1000) };
    if (type === "SUBTASK" && !parentId) throw new ApiError(400, "A subtask needs a parent issue.");
    if (parentId) {
      const parent = await issueAccess(user, parentId);
      if (parent.projectId !== projectId || parent.type === "SUBTASK") throw new ApiError(400, "Choose a parent in this project that is not a subtask.");
    }
    if (assigneeId) {
      const employee = await prisma.user.findUnique({ where: { id: assigneeId }, select: { role: true } });
      if (employee?.role !== "employee") throw new ApiError(400, "Choose an employee as the assignee.");
    }
    return ok(await prisma.$transaction(async tx => {
      const project = await tx.project.update({ where: { id: projectId }, data: { nextNumber: { increment: 1 } } });
      if (assigneeId) {
        await tx.membership.upsert({ where: { workspaceId_userId: { workspaceId: project.workspaceId, userId: assigneeId } }, create: { workspaceId: project.workspaceId, userId: assigneeId, role: "MEMBER" }, update: {} });
        await tx.projectMember.upsert({ where: { projectId_userId: { projectId, userId: assigneeId } }, create: { projectId, userId: assigneeId, role: "MEMBER" }, update: {} });
      }
      if (sprintId && !await tx.sprint.findFirst({ where: { id: sprintId, projectId, status: { not: "COMPLETED" } } })) throw new ApiError(400, "Choose an open sprint in this project.");
      const task = await tx.task.create({ data: { ...fields, sprintId, backlogEnteredAt: sprintId ? null : new Date(), projectId, number: project.nextNumber, title: text(body.title, "Summary", 300), description: text(body.description ?? "", "Description", 30000, false), type, priority: choice(body.priority ?? "MEDIUM", PRIORITIES, "priority"), assigneeId, reporterId: user.id, parentId, position: project.nextNumber, events: { create: { actorId: user.id, actorName: user.name, changes: { created: true, status } } } }, include: issueInclude });
      if (task.assigneeId && task.assigneeId !== user.id) await tx.notification.create({ data: { userId: task.assigneeId, taskId: task.id, message: `${user.name} assigned ${project.key}-${task.number} to you.` } });
      return task;
    }), 201);
  }
  if (resource === "issues" && id) {
    const current = await issueAccess(user, id);
    if (user.role === "employee" && method !== "GET" && (method !== "PATCH" || !!action || Object.keys(body).some(key => !["status", "version"].includes(key)) || body.status === undefined)) throw new ApiError(403, "Employees can only update the status of assigned issues.");
    if (!action && method === "GET") return ok(await prisma.task.findUniqueOrThrow({ where: { id }, include: { ...issueInclude, children: { where: user.role === "employee" ? { assigneeId: user.id } : {}, select: { id: true, title: true, number: true, status: true } }, comments: { include: { user: { select: person } }, orderBy: { createdAt: "asc" } }, events: { orderBy: { createdAt: "desc" }, take: 100 }, attachments: { select: { id: true, name: true, size: true, createdAt: true } } } }));
    if (!action && method === "PATCH") {
      const data: Prisma.TaskUncheckedUpdateInput = {};
      if (body.title !== undefined) data.title = text(body.title, "Summary", 300);
      if (body.description !== undefined) data.description = text(body.description, "Description", 30000, false);
      if (body.priority !== undefined) data.priority = choice(body.priority, PRIORITIES, "priority");
      if (body.type !== undefined) {
        data.type = choice(body.type, ISSUE_TYPES, "issue type");
        if (data.type === "SUBTASK" && !(body.parentId ?? current.parentId)) throw new ApiError(400, "Choose a parent for the subtask.");
        if (data.type === "SUBTASK" && await prisma.task.count({ where: { parentId: id } })) throw new ApiError(400, "An issue with children cannot become a subtask.");
      }
      if (body.status !== undefined) {
        const status = choice(body.status, STATUSES, "status") as TaskStatus;
        data.status = status; data.progress = progressFor(status, current.progress); data.note = noteFor(status, Number(data.progress));
        data.resolvedAt = status === "COMPLETED" ? current.resolvedAt ?? new Date() : null;
      }
      if (body.assigneeId !== undefined) {
        const assigneeId = optionalId(body.assigneeId, "Assignee");
        if (assigneeId) await projectAccess({ ...user, id: assigneeId }, current.projectId!);
        data.assigneeId = assigneeId;
      }
      if (body.sprintId !== undefined) {
        const sprintId = optionalId(body.sprintId, "Sprint");
        if (sprintId && sprintId !== current.sprintId) {
          const sprint = await prisma.sprint.findFirst({ where: { id: sprintId, projectId: current.projectId!, status: { not: "COMPLETED" } } });
          if (!sprint) throw new ApiError(400, "Choose an open sprint in this project.");
        }
        data.sprintId = sprintId;
        if (sprintId !== current.sprintId) data.backlogEnteredAt = sprintId ? null : new Date();
      }
      if (body.parentId !== undefined && body.parentId !== current.parentId) {
        const parentId = optionalId(body.parentId, "Parent issue");
        if (parentId) {
          let ancestor: string | null = parentId;
          const seen = new Set([id]);
          while (ancestor) {
            if (seen.has(ancestor)) throw new ApiError(400, "Issue hierarchy cannot contain a cycle.");
            seen.add(ancestor);
            const parent = await issueAccess(user, ancestor);
            if (parent.projectId !== current.projectId || parent.type === "SUBTASK") throw new ApiError(400, "Choose a parent in this project that is not a subtask.");
            ancestor = parent.parentId;
          }
        }
        if ((data.type ?? current.type) === "SUBTASK" && !parentId) throw new ApiError(400, "A subtask needs a parent.");
        data.parentId = parentId;
      }
      if (body.labels !== undefined) {
        data.labels = labels(body.labels);
      }
      if (body.component !== undefined) data.component = text(body.component, "Component", 80, false);
      if (body.dueDate !== undefined) data.dueDate = date(body.dueDate);
      if (body.estimate !== undefined) data.estimate = integer(body.estimate, "Estimate", 1000);
      if (body.position !== undefined) data.position = integer(body.position, "Position", 1000000);
      const version = integer(body.version, "Version", 100000000);
      const changes = Object.fromEntries(Object.entries(data).filter(([field, value]) => JSON.stringify(current[field as keyof typeof current]) !== JSON.stringify(value)).map(([field, value]) => [field, { from: current[field as keyof typeof current], to: value }])) as Prisma.InputJsonObject;
      return ok(await prisma.$transaction(async tx => {
        // Serialize issue edits with board reorders and sprint transitions.
        await tx.project.update({ where: { id: current.projectId! }, data: { nextNumber: { increment: 0 } } });
        if (typeof data.parentId === "string") {
          let ancestor: string | null = data.parentId;
          const seen = new Set([id]);
          while (ancestor) {
            if (seen.has(ancestor)) throw new ApiError(400, "Issue hierarchy cannot contain a cycle.");
            seen.add(ancestor);
            const parent: { type: string; parentId: string | null } = await tx.task.findUniqueOrThrow({ where: { id: ancestor }, select: { type: true, parentId: true } });
            if (parent.type === "SUBTASK") throw new ApiError(400, "A subtask cannot be a parent.");
            ancestor = parent.parentId;
          }
        }
        if (data.type === "SUBTASK" && await tx.task.count({ where: { parentId: id } })) throw new ApiError(400, "An issue with children cannot become a subtask.");
        const changed = await tx.task.updateMany({ where: { id, version, ...(user.role === "employee" ? { assigneeId: user.id } : {}) }, data: { ...data, version: { increment: 1 } } });
        if (!changed.count) throw new ApiError(409, "This issue changed. Reload it before saving again.");
        await tx.activityEvent.create({ data: { taskId: id, actorId: user.id, actorName: user.name, changes } });
        if (typeof data.assigneeId === "string" && data.assigneeId !== user.id && data.assigneeId !== current.assigneeId) await tx.notification.create({ data: { userId: data.assigneeId, taskId: id, message: `${user.name} assigned an issue to you: ${current.title}` } });
        return tx.task.findUniqueOrThrow({ where: { id }, include: issueInclude });
      }));
    }
    if (!action && method === "DELETE") {
      await projectAccess(user, current.projectId!, true);
      if (await prisma.task.count({ where: { parentId: id } })) throw new ApiError(400, "Delete or move subtasks first.");
      await prisma.$transaction(async tx => {
        await tx.notification.updateMany({ where: { taskId: id }, data: { taskId: null } });
        await tx.task.delete({ where: { id } });
      });
      return ok({ ok: true });
    }
    if (action === "comments" && method === "POST") {
      const comment = text(body.body, "Comment", 10000);
      return ok(await prisma.$transaction(async tx => {
        const result = await tx.comment.create({ data: { taskId: id, userId: user.id, body: comment }, include: { user: { select: person } } });
        const members = await tx.projectMember.findMany({ where: { projectId: current.projectId! }, include: { user: { select: person } } });
        const recipients = members.filter(m => m.userId !== user.id && (m.userId === current.assigneeId || m.userId === current.reporterId || comment.includes(`@${m.user.email}`)));
        await tx.notification.createMany({ data: recipients.map(m => ({ userId: m.userId, taskId: id, message: `${user.name} commented on ${current.title}` })) });
        return result;
      }), 201);
    }
    if (action === "attachments" && method === "POST") {
      const name = text(body.name, "File name", 200);
      const encoded = text(body.data, "File", 7_000_000);
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new ApiError(400, "Invalid file encoding.");
      const data = Buffer.from(encoded, "base64");
      if (!data.length || data.length > 5 * 1024 * 1024) throw new ApiError(400, "Files must be between 1 byte and 5 MB.");
      if (await prisma.attachment.count({ where: { taskId: id } }) >= 20) throw new ApiError(400, "Maximum 20 attachments per issue.");
      return ok(await prisma.attachment.create({ data: { taskId: id, name, mime: "application/octet-stream", data, size: data.length }, select: { id: true, name: true, size: true } }), 201);
    }
  }
  if (resource === "attachments" && id && method === "GET") {
    const file = await prisma.attachment.findUnique({ where: { id } });
    if (!file) throw new ApiError(404, "File not found.");
    await issueAccess(user, file.taskId);
    return new Response(new Uint8Array(file.data), { headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } });
  }
  if (resource === "sprints" && id && method === "PATCH") {
    const sprint = await prisma.sprint.findUnique({ where: { id } });
    if (!sprint) throw new ApiError(404, "Sprint not found.");
    await projectAccess(user, sprint.projectId, true);
    const status = choice(body.status, ["ACTIVE", "COMPLETED"], "sprint status");
    return ok(await prisma.$transaction(async tx => {
      // Lock the project row so two administrators cannot start competing sprints.
      await tx.project.update({ where: { id: sprint.projectId }, data: { nextNumber: { increment: 0 } } });
      const fresh = await tx.sprint.findUniqueOrThrow({ where: { id } });
      const tasks = await tx.task.findMany({ where: { sprintId: id }, select: { id: true, status: true, estimate: true } });
      if (status === "ACTIVE") {
        if (fresh.status !== "PLANNED") throw new ApiError(409, "Only planned sprints can be started.");
        if (await tx.sprint.count({ where: { projectId: sprint.projectId, status: "ACTIVE" } })) throw new ApiError(409, "Complete the active sprint first.");
        if (!tasks.length) throw new ApiError(400, "Add issues before starting this sprint.");
        return tx.sprint.update({ where: { id }, data: { status, startsAt: new Date(), baseline: tasks } });
      }
      if (fresh.status !== "ACTIVE") throw new ApiError(409, "Only active sprints can be completed.");
      const result = await tx.sprint.update({ where: { id }, data: { status, completedAt: new Date(), result: tasks } });
      await tx.task.updateMany({ where: { sprintId: id, status: { not: "COMPLETED" } }, data: { sprintId: null, backlogEnteredAt: new Date(), version: { increment: 1 } } });
      return result;
    }));
  }
  if (resource === "notifications") {
    if (method === "GET") return ok(await prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 100 }));
    if (method === "PATCH") { await prisma.notification.updateMany({ where: { userId: user.id, ...(id ? { id } : {}) }, data: { readAt: new Date() } }); return ok({ ok: true }); }
  }
  if (resource === "preferences" && method === "PATCH") {
    const preferences = validatePreferences(body.preferences);
    return ok(await prisma.user.update({ where: { id: user.id }, data: { preferences }, select: { preferences: true } }));
  }
  throw new ApiError(404, "Endpoint not found.");
});
export const GET = handler;
export const POST = handler;
export const PATCH = handler;
export const DELETE = handler;
