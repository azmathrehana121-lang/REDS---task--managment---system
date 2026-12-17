import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export async function signedIn() {
  const user = await getCurrentUser();
  if (!user) throw new ApiError(401, "Sign in to continue.");
  return user;
}
export type Actor = Awaited<ReturnType<typeof signedIn>>;
export const taskScope = (userId: string, role?: string) => ({ project: { members: { some: { userId } } }, ...(role === "employee" ? { assigneeId: userId } : {}) });
export async function workspaceAccess(user: Actor, id: string, admin = false) {
  const membership = await prisma.membership.findUnique({ where: { workspaceId_userId: { workspaceId: id, userId: user.id } } });
  if (!membership) throw new ApiError(404, "Workspace not found.");
  if (admin && membership.role !== "ADMIN") throw new ApiError(403, "Workspace administrator access required.");
  return membership;
}
export async function projectAccess(user: Actor, id: string, admin = false) {
  const member = await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: id, userId: user.id } }, include: { project: true } });
  if (!member) throw new ApiError(404, "Project not found.");
  if (admin && member.role !== "ADMIN") throw new ApiError(403, "Project administrator access required.");
  return member;
}
export async function issueAccess(user: Actor, id: string) {
  const task = await prisma.task.findFirst({ where: { id, ...taskScope(user.id, user.role) } });
  if (!task) throw new ApiError(404, "Issue not found.");
  return task;
}
export function api(handler: (req: Request, ctx: { params: Promise<{ path: string[] }> }) => Promise<Response>) {
  return async (req: Request, ctx: { params: Promise<{ path: string[] }> }) => {
    try {
      if (!["GET", "HEAD"].includes(req.method)) {
        const origin = req.headers.get("origin");
        if (origin && origin !== new URL(req.url).origin) throw new ApiError(403, "Cross-origin requests are not allowed.");
      }
      return await handler(req, ctx);
    } catch (error) {
      if (error instanceof ApiError) return Response.json({ error: error.message }, { status: error.status });
      if (typeof error === "object" && error && "code" in error && error.code === "P2002") return Response.json({ error: "This record already exists." }, { status: 409 });
      console.error("Workspace request failed", error);
      return Response.json({ error: "The request could not be completed. Please retry." }, { status: 500 });
    }
  };
}
