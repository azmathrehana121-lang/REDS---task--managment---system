import { getCurrentUser } from "@/lib/auth";
import { redirect } from "next/navigation";
export default async function Layout({ children }: { children: React.ReactNode }) { const user = await getCurrentUser(); if (!user) redirect("/signin"); if (user.role !== "admin") redirect("/work"); return <div className="glass-admin"><header className="glass-admin-head"><a href="/work"><span>REDS</span><sup>™</sup> Task Hub</a><a href="/work?view=People">Back to workspace</a></header><main>{children}</main></div>; }
