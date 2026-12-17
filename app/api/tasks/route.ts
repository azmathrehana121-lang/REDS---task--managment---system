import { prisma } from "@/lib/prisma";
import { taskScope } from "@/lib/access";
import { getCurrentUser } from "@/lib/auth";
import { taskForApi } from "@/lib/tasks";
export async function GET() { const user = await getCurrentUser(); if (!user) return Response.json({error:"Not signed in"},{status:401}); const tasks = await prisma.task.findMany({where:taskScope(user.id, user.role),orderBy:{position:"asc"},take:500}); return Response.json(tasks.map(taskForApi)); }
export async function POST() { const user = await getCurrentUser(); return Response.json({ error: user ? "Use the project issue API at /api/work/issues." : "Not signed in" }, { status: user ? 410 : 401 }); }
export const PATCH = POST;
export const PUT = POST;
export const DELETE = POST;
