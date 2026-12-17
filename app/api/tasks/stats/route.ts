import { prisma } from "@/lib/prisma";
import { taskScope } from "@/lib/access";
import { getCurrentUser } from "@/lib/auth";
import { STATUSES } from "@/lib/tasks";
export async function GET() { const user = await getCurrentUser(); if (!user) return Response.json({error:"Not signed in"},{status:401}); const groups = await prisma.task.groupBy({by:["status"],where:taskScope(user.id, user.role),_count:{_all:true}}); const byStatus=Object.fromEntries(STATUSES.map(s=>[s,groups.find(g=>g.status===s)?._count._all??0])); return Response.json({total:Object.values(byStatus).reduce((a,b)=>a+b,0),completed:byStatus.COMPLETED,byStatus}); }
