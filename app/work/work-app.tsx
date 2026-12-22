
"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { GlassIcon } from "../glass-icons";

type Person = { id: string; name: string; email: string; role?: "admin" | "teamlead" | "employee" };
type Member = { userId: string; role: string; user: Person };
type Project = { id: string; name: string; key: string; description: string; workspaceId: string };
type Workspace = { id: string; name: string; members: { role: string }[]; projects: Project[] };
type Snapshot = { id: string; estimate: number; status: string };
type Sprint = { id: string; name: string; goal: string; status: string; startsAt: string | null; endsAt: string | null; completedAt: string | null; baseline: Snapshot[]; result: Snapshot[] };
type Issue = { id: string; title: string; description: string; number: number; type: string; priority: string; status: string; assigneeId: string | null; assignee: Person | null; reporter: Person | null; labels: string[]; component: string; dueDate: string | null; estimate: number; sprintId: string | null; parentId: string | null; projectId: string; position: number; version: number; project: Project; createdAt: string; backlogEnteredAt: string | null; resolvedAt: string | null };
type Detail = Issue & { comments: { id: string; body: string; user: Person; createdAt: string }[]; events: { id: string; actorName: string; changes: Record<string, unknown>; createdAt: string }[]; attachments: { id: string; name: string; size: number }[]; children: { id: string; title: string; number: number; status: string }[] };
type Notice = { id: string; message: string; taskId: string | null; readAt: string | null; createdAt: string };
type Filters = { q: string; status: string; type: string; priority: string; assigneeId: string; sprintId: string; label: string; sort: string; direction: string };
type Preferences = { filters?: Filters; savedFilters?: { name: string; filters: Filters }[]; defaultView?: string; projectId?: string };
const STATUSES = ["PENDING", "IN_PROGRESS", "REVIEW", "COMPLETED"];
const TYPES = ["EPIC", "STORY", "BUG", "TASK", "SUBTASK"];
const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const EMPTY_FILTERS: Filters = { q: "", status: "", type: "", priority: "", assigneeId: "", sprintId: "", label: "", sort: "position", direction: "asc" };
const names: Record<string, string> = { PENDING: "To do", IN_PROGRESS: "In progress", REVIEW: "In review", COMPLETED: "Done" };
const views = ["Summary", "Board", "Backlog", "Issues", "Reports", "People"];
const label = (s: string) => names[s] ?? s.charAt(0) + s.slice(1).toLowerCase().replaceAll("_", " ");
const day = (s: string | null) => s ? new Date(s).toLocaleDateString() : "—";
function deadlineLabel(dueDate: string | null) {
  if (!dueDate) return "No due date";
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const due = new Date(dueDate.slice(0, 10) + "T00:00:00Z").getTime();
  const days = Math.round((due - today) / 86400000);
  if (!Number.isFinite(days)) return "No due date";
  if (days === 0) return "Due today";
  const count = Math.abs(days);
  return `${count} ${count === 1 ? "day" : "days"} ${days < 0 ? "overdue" : "left"}`;
}

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api/work/${path}`, { method, cache: "no-store", ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const data = await res.json();
  if (res.status === 401) { window.location.href = new URL(`/signin?next=${encodeURIComponent(window.location.pathname + window.location.search)}`, window.location.origin).href; throw new Error("Please sign in."); }
  if (!res.ok) throw new Error(data.error ?? "Request failed.");
  return data;
}
function Select({ title, value, onChange, options, blank }: { title: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; blank?: string }) {
  return <label className="wk-field"><span>{title}</span><select aria-label={title} value={value} onChange={e => onChange(e.target.value)}>{blank !== undefined && <option value="">{blank}</option>}{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
}
function ProjectDropdown({ projects, value, onSelect, onCreate, canCreate }: { projects: Project[]; value: string; onSelect: (id: string) => void; onCreate: () => void; canCreate: boolean }) {
  const dropdown = useRef<HTMLDetailsElement>(null);
  const selected = projects.find(project => project.id === value);
  return <div className="wk-field"><span>Project</span><details className="wk-project-dropdown" ref={dropdown}><summary>{selected ? `${selected.key} · ${selected.name}` : "Choose a project"}<svg className="wk-project-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></summary><div className="wk-project-options">{projects.map(project => <button type="button" key={project.id} onClick={() => { onSelect(project.id); if (dropdown.current) dropdown.current.open = false; }}>{project.key} · {project.name}</button>)}{canCreate && <button type="button" className="wk-project-create" onClick={() => { if (dropdown.current) dropdown.current.open = false; onCreate(); }}>+ New project</button>}{!projects.length && !canCreate && <p>No projects available</p>}</div></details></div>;
}
function Modal({ title, subtitle, children, close, wide = false }: { title: string; subtitle?: string; children: ReactNode; close: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, select')?.focus();
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);
  return <dialog ref={ref} className={`wk-modal${wide ? " wk-modal--wide" : ""}`} onCancel={e => { e.preventDefault(); close(); }} aria-label={title}><div className="wk-modal-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button type="button" onClick={close} aria-label="Close dialog">×</button></div><div className="wk-modal-body">{children}</div></dialog>;
}

export function WorkApp() {
  const [user, setUser] = useState<(Person & { role: string }) | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [view, setView] = useState("Summary");
  const [preferences, setPreferences] = useState<Preferences>({});
  const [issues, setIssues] = useState<Issue[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [members, setMembers] = useState<Member[]>([]);
  const [team, setTeam] = useState<Member[]>([]);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [report, setReport] = useState<{ issues: Issue[]; sprints: Sprint[]; generatedAt: string } | null>(null);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [selected, setSelected] = useState<string[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [modal, setModal] = useState("");
  const [newAccountRole, setNewAccountRole] = useState<"teamlead" | "employee">("employee");
  const [parentId, setParentId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [inviteLink, setInviteLink] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [dragId, setDragId] = useState("");
  const requestSequence = useRef(0);
  const workspace = workspaces.find(w => w.id === workspaceId);
  const isWorkspaceMember = !!workspace?.members.length;
  const project = workspace?.projects.find(p => p.id === projectId);
  const canCreateWorkspaceOrProject = user?.role === "admin" || user?.role === "teamlead";
  const canViewPeople = user?.role === "admin" || user?.role === "teamlead";
  const visibleViews = views.filter(v => v !== "People" || canViewPeople);
  const workspaceAdmin = workspace?.members[0]?.role === "ADMIN";
  const projectAdmin = members.find(m => m.userId === user?.id)?.role === "ADMIN";
  const options = (values: string[]) => values.map(value => ({ value, label: label(value) }));

  const boot = useCallback(async () => {
    const data = await request<{ user: Person & { role: string }; workspaces: Workspace[]; preferences: Preferences }>("bootstrap");
    setUser(data.user); setWorkspaces(data.workspaces); setPreferences(data.preferences);
    return data;
  }, []);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(boot).then(data => {
      if (!active) return;
      const params = new URLSearchParams(window.location.search);
      const found = data.workspaces.find(w => w.id === params.get("workspace")) ?? data.workspaces.find(w => w.projects.some(p => p.id === (params.get("project") ?? data.preferences.projectId))) ?? data.workspaces[0];
      setWorkspaceId(found?.id ?? "");
      setProjectId(found?.projects.find(p => p.id === (params.get("project") ?? data.preferences.projectId))?.id ?? found?.projects[0]?.id ?? "");
      const initialView = params.get("view") ?? data.preferences.defaultView ?? "Summary";
      setView(views.includes(initialView) && (initialView !== "People" || data.user.role === "admin" || data.user.role === "teamlead") ? initialView : "Summary");
      setInviteToken(params.get("invite") ?? "");
      if (data.preferences.filters) setFilters({ ...EMPTY_FILTERS, ...data.preferences.filters });
      if (params.get("issue")) void request<Detail>(`issues/${params.get("issue")}`).then(setDetail).catch(e => setError(e.message));
    }).catch(e => setError(e.message)).finally(() => setLoading(false));
    return () => { active = false; };
  }, [boot]);

  const refresh = useCallback(async () => {
    const sequence = ++requestSequence.current;
    if (!projectId) { setIssues([]); setMembers([]); setSprints([]); setReport(null); return; }
    const search = new URLSearchParams({ ...filters, page: String(page), size: "100" });
    const [list, people, cycles, reports] = await Promise.all([
      request<{ issues: Issue[]; total: number }>(`projects/${projectId}/issues?${search}`),
      request<Member[]>(`projects/${projectId}/members`), request<Sprint[]>(`projects/${projectId}/sprints`), request<{ issues: Issue[]; sprints: Sprint[]; generatedAt: string }>(`projects/${projectId}/reports`),
    ]);
    if (sequence !== requestSequence.current) return;
    setIssues(list.issues); setTotal(list.total); setMembers(people); setSprints(cycles); setReport(reports); setSelected([]);
  }, [projectId, filters, page]);
  useEffect(() => { requestSequence.current++; let active = true; const timer = setTimeout(() => { if (active) void refresh().catch(e => setError(e.message)); }, 200); return () => { active = false; clearTimeout(timer); }; }, [refresh]);
  useEffect(() => {
    if (!projectId || busy || detail || selected.length || dragId) return;
    const sync = () => {
      if (document.visibilityState === "visible") void refresh().catch(e => setError(e.message));
    };
    const timer = window.setInterval(sync, 5000);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [projectId, busy, detail, selected.length, dragId, refresh]);
  const refreshTeam = useCallback(async () => {
    if (user?.role === "admin" || user?.role === "teamlead") {
      setTeam(await request<Member[]>(`people?workspaceId=${encodeURIComponent(workspaceId)}`));
      return;
    }
    if (!workspaceId || !isWorkspaceMember) { setTeam([]); return; }
    setTeam(await request<Member[]>(`workspaces/${workspaceId}/members`));
  }, [workspaceId, isWorkspaceMember, user?.role]);
  useEffect(() => { void Promise.resolve().then(refreshTeam).catch(e => setError(e.message)); }, [refreshTeam, view]);
  useEffect(() => { void request<Notice[]>("notifications").then(setNotices).catch(e => setError(e.message)); }, []);

  useEffect(() => {
    if (loading) return;
    const params = new URLSearchParams({ view, ...(workspaceId ? { workspace: workspaceId } : {}), ...(projectId ? { project: projectId } : {}), ...(detail ? { issue: detail.id } : {}), ...(inviteToken ? { invite: inviteToken } : {}) });
    window.history.replaceState({}, "", `/work?${params}`);
  }, [loading, view, workspaceId, projectId, detail, inviteToken]);

  const navigate = (nextView: string) => {
    if (nextView === "People" && !canViewPeople) return;
    setView(nextView);
    if (nextView === "Notifications") void request<Notice[]>("notifications").then(setNotices).catch(e => setError(e.message));
    const params = new URLSearchParams({ view: nextView, ...(projectId ? { project: projectId } : {}) });
    window.history.replaceState({}, "", `/work?${params}`);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(""); setMessage("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); } finally { setBusy(false); }
  };
  const openIssue = async (id: string) => {
    const data = await request<Detail>(`issues/${id}`); setDetail(data);
    setProjectId(data.projectId);
    const owner = workspaces.find(w => w.projects.some(p => p.id === data.projectId));
    if (owner) setWorkspaceId(owner.id);
    window.history.replaceState({}, "", `/work?project=${data.projectId}&view=${view}&issue=${id}`);
  };
  const closeIssue = () => { setDetail(null); window.history.replaceState({}, "", `/work?project=${projectId}&view=${view}`); };
  const patch = async (issue: Issue, data: Record<string, unknown>) => { await request(`issues/${issue.id}`, "PATCH", { ...data, version: issue.version }); };
  const filter = (key: keyof Filters, value: string) => { setPage(1); setFilters(f => ({ ...f, [key]: value })); };
  const savePreferences = async (next: Preferences) => { await request("preferences", "PATCH", { preferences: next }); setPreferences(next); setMessage("Preferences saved."); };
  const submitCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
    void run(async () => {
      if (modal === "workspace") {
        const created = await request<Workspace>("workspaces", "POST", data); await boot(); setWorkspaceId(created.id); setProjectId("");
      } else if (modal === "project") {
        const created = await request<Project>("projects", "POST", { ...data, workspaceId }); await boot(); setProjectId(created.id); setFilters(EMPTY_FILTERS);
      } else if (modal === "employee") {
        await request(`workspaces/${workspaceId}/employees`, "POST", { ...data, role: newAccountRole }); await refreshTeam();
      } else if (modal === "issue") {
        if (!canCreateWorkspaceOrProject) throw new Error("Only admins and team leads can create issues.");
        const created = await request<Issue>("issues", "POST", { ...data, projectId, parentId: parentId || data.parentId || null }); await refresh(); await openIssue(created.id);
      } else if (modal === "sprint") { await request(`projects/${projectId}/sprints`, "POST", data); await refresh(); }
      else if (modal === "invite") {
        const invite = await request<{ link: string }>(`workspaces/${workspaceId}/invitations`, "POST", data); setInviteLink(invite.link);
      }
      setModal(""); setParentId(""); setMessage("Saved successfully.");
    });
  };
  const applyBulk = (data: Record<string, unknown>) => void run(async () => {
    let changed = 0;
    try { for (const issue of issues.filter(i => selected.includes(i.id))) { await patch(issue, data); changed++; } }
    finally { await refresh(); setMessage(`${changed} issues updated.`); }
  });
  const move = (id: string, data: Record<string, unknown>) => void run(async () => {
    if (!canCreateWorkspaceOrProject && Object.keys(data).some(key => key !== "status")) return;
    const issue = issues.find(i => i.id === id); if (!issue || (Object.keys(data).length === 1 && data.status === issue.status)) return;
    const optimistic = { ...issue, ...data } as Issue;
    setIssues(current => current.map(task => task.id === id ? optimistic : task));
    try {
      const saved = await request<Issue>(`issues/${issue.id}`, "PATCH", { ...data, version: issue.version });
      setIssues(current => current.map(task => task.id === id ? saved : task));
    } catch (error) {
      setIssues(current => current.map(task => task.id === id ? issue : task));
      throw error;
    }
    await refresh();
  });
  const reorder = (taskId: string, beforeId: string) => void run(async () => { if (!canCreateWorkspaceOrProject) return; const issue = issues.find(i => i.id === taskId); if (!issue || taskId === beforeId) return; await request(`projects/${projectId}/reorder`, "POST", { taskId, beforeId, version: issue.version }); await refresh(); });
  const card = (issue: Issue) => <article onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); e.stopPropagation(); const taskId = e.dataTransfer.getData("text/plain") || dragId; setDragId(""); const dragged = issues.find(task => task.id === taskId); if (!dragged || taskId === issue.id) return; if (dragged.status !== issue.status || !canCreateWorkspaceOrProject) move(taskId, { status: issue.status }); else reorder(taskId, issue.id); }} className="wk-issue-card" draggable={!busy} onDragStart={e => { e.dataTransfer.effectAllowed = "move"; setDragId(issue.id); e.dataTransfer.setData("text/plain", issue.id); }} onDragEnd={() => setDragId("")} key={issue.id}>
    <div className="wk-card-meta"><span>{label(issue.type)}</span><span className={`wk-priority ${issue.priority.toLowerCase()}`}>{label(issue.priority)}</span></div>
    <button className="wk-issue-title" onClick={() => void run(() => openIssue(issue.id))}>{issue.title}</button>
    <div className="wk-tags">{issue.labels.map(t => <span key={t}>{t}</span>)}</div>
    <footer><span>{project?.key}-{issue.number}</span><span title={issue.assignee?.email}>{issue.assignee?.name ?? "Unassigned"}</span></footer>
  </article>;

  // Updated skeleton loading section
//   if (loading) {
//   return (
//     <main className="wk-loading" aria-label="Loading workspace">
//       <div className="wk-loading-inner">
//         <div className="wk-skeleton-title wk-skeleton-pulse" />

//         <div className="wk-skeleton-grid">
//           {[1, 2, 3].map((item) => (
//             <section className="wk-skeleton-card" key={item}>
//               <div className="wk-skeleton-line medium wk-skeleton-pulse" />
//               <div className="wk-skeleton-line wk-skeleton-pulse" />
//               <div className="wk-skeleton-line short wk-skeleton-pulse" />
//             </section>
//           ))}
//         </div>

//         <span className="wk-sr-only">Loading your workspace…</span>
//       </div>
//     </main>
//   );
// }
  

  
if (loading) {
  return (
    <div className="wk-app wk-loading-app" aria-label="Loading workspace">
      <div className="wk-spectrum" aria-hidden="true" />

      {/* Header skeleton */}
      <header className="wk-global wk-skeleton-nav">
        <div className="wk-skeleton-logo" />
        <div className="wk-skeleton-nav-center" />
        <div className="wk-skeleton-profile">
          <div className="wk-skeleton-avatar" />
          <div className="wk-skeleton-profile-text" />
        </div>
      </header>

      <div className="wk-loading-layout">
        {/* Sidebar skeleton */}
        <aside className="wk-sidebar wk-skeleton-sidebar">
          <div className="wk-skeleton-project" />
          <div className="wk-skeleton-sidebar-heading" />

          <div className="wk-skeleton-nav-list">
            {Array.from({ length: 7 }).map((_, i) => (
              <div className="wk-skeleton-nav-item" key={i}>
                <span className="wk-skeleton-icon" />
                <span className="wk-skeleton-line" />
              </div>
            ))}
          </div>

          <div className="wk-skeleton-sidebar-footer">
            <div className="wk-skeleton-avatar" />
            <div className="wk-skeleton-profile-text" />
          </div>
        </aside>

        {/* Main content skeleton */}
        <main className="wk-main wk-skeleton-main">
          <div className="wk-skeleton-heading">
            <div className="wk-skeleton-title" />
            <div className="wk-skeleton-subtitle" />
          </div>

          {/* Summary cards */}
          <div className="wk-skeleton-cards">
            {Array.from({ length: 4 }).map((_, i) => (
              <div className="wk-skeleton-card" key={i}>
                <div className="wk-skeleton-line short" />
                <div className="wk-skeleton-number" />
                <div className="wk-skeleton-line medium" />
              </div>
            ))}
          </div>

          {/* Main content panels */}
          <div className="wk-skeleton-content">
            <div className="wk-skeleton-panel">
              <div className="wk-skeleton-panel-heading" />
              {Array.from({ length: 5 }).map((_, i) => (
                <div className="wk-skeleton-row" key={i}>
                  <span className="wk-skeleton-icon" />
                  <span className="wk-skeleton-line" />
                  <span className="wk-skeleton-line small" />
                </div>
              ))}
            </div>

            <div className="wk-skeleton-panel">
              <div className="wk-skeleton-panel-heading" />
              {Array.from({ length: 4 }).map((_, i) => (
                <div className="wk-skeleton-task" key={i}>
                  <div className="wk-skeleton-line medium" />
                  <div className="wk-skeleton-line short" />
                </div>
              ))}
            </div>
          </div>

          {/* Footer skeleton */}
          <footer className="wk-footer wk-footer-skeleton" aria-hidden="true">
            <span className="wk-skeleton-line wk-footer-skeleton-left" />
            <span className="wk-skeleton-line wk-footer-skeleton-right" />
          </footer>
        </main>
      </div>

      <span className="wk-sr-only">Loading workspace...</span>
    </div>
  );
}


  return <div className="wk-app" data-view={view}>
    <div className="wk-spectrum" aria-hidden="true" />
    <header className="wk-global"><a className="wk-brand" href="/work"><span className="wk-wordmark">REDS</span><sup>™</sup><span className="wk-product">Task Hub</span></a><div className="wk-global-actions"><span className="wk-profile">{user?.role === "admin" ? "Admin" : user?.role === "teamlead" ? "Team Lead" : user?.role === "employee" ? "Employee" : ""}</span><button onClick={() => void run(async () => { await fetch("/api/auth/signout", { method: "POST" }); window.location.href = new URL("/signin", window.location.origin).href; })}>Sign out</button></div></header>
    <aside className="wk-sidebar">
      <Select title="Workspace" value={workspaceId} onChange={id => { if (id === "new-workspace") { if (canCreateWorkspaceOrProject) setModal("workspace"); return; } setWorkspaceId(id); setProjectId(workspaces.find(w => w.id === id)?.projects[0]?.id ?? ""); setFilters(EMPTY_FILTERS); }} options={[...workspaces.map(w => ({ value: w.id, label: w.name })), ...(canCreateWorkspaceOrProject ? [{ value: "new-workspace", label: "+ New workspace" }] : [])]} blank={workspaces.length ? undefined : "No workspaces yet"} />
      <ProjectDropdown projects={workspace?.projects ?? []} value={projectId} onSelect={id => { setProjectId(id); setFilters(EMPTY_FILTERS); setPage(1); }} canCreate={canCreateWorkspaceOrProject && !!workspace} onCreate={() => setModal("project")} />
      <nav aria-label="Project navigation">{visibleViews.map(v => <button key={v} className={view === v ? "active" : ""} aria-current={view === v ? "page" : undefined} onClick={() => navigate(v)} title={v}><span className="wk-dock-icon"><GlassIcon view={v} /></span><span className="wk-dock-label">{v}</span></button>)}</nav>
      <div className="wk-sidebar-foot">{workspaceAdmin ? "Workspace administrator" : "Workspace member"}<small>Project access is managed separately.</small></div>
    </aside>
    <main className="wk-main">
      <div className="wk-page-head"><div><p>{workspace?.name ?? "Your workspace"}{project ? ` / ${project.name}` : ""}</p><h1>{view}</h1></div>{view === "People" ? workspace && canViewPeople && (user?.role === "admin" ? <details className="wk-project-dropdown wk-add-person"><summary>+ Add person <svg className="wk-add-person-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></summary><div className="wk-project-options">{(["teamlead", "employee"] as const).map(role => <button type="button" key={role} disabled={busy} onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); setNewAccountRole(role); setModal("employee"); }}>{role === "teamlead" ? "Add Team Lead" : "Add Employee"}</button>)}</div></details> : <button className="wk-primary" disabled={busy} onClick={() => { setNewAccountRole("employee"); setModal("employee"); }}>+ Add employee</button>) : project && canCreateWorkspaceOrProject && <button className="wk-primary" disabled={busy} onClick={() => { setParentId(""); setModal("issue"); }}>+ Add task</button>}</div>
      {error && <div className="wk-alert" role="alert">{error} <button onClick={() => void run(async () => { await boot(); await refresh(); })}>Retry</button></div>}
      {message && <div className="wk-success" role="status">{message}</div>}
      {inviteToken && <section className="wk-panel"><h2>Workspace invitation</h2><p>Accept using the account matching the invited email address.</p><button disabled={busy} onClick={() => void run(async () => { const accepted = await request<{ workspaceId: string }>("invitations", "POST", { token: inviteToken }); await boot(); setWorkspaceId(accepted.workspaceId); setProjectId(""); setInviteToken(""); window.history.replaceState({}, "", "/work"); setMessage("Invitation accepted. A project administrator can now add you to a project."); })}>Accept invitation</button></section>}
      {inviteLink && <section className="wk-panel"><h2>Invitation ready</h2><p>Share this link with the invited person. It expires after seven days.</p><input readOnly value={inviteLink} aria-label="Invitation link" /><button onClick={() => void run(async () => { await navigator.clipboard.writeText(inviteLink); setMessage("Invitation link copied."); })}>Copy link</button></section>}
      {!workspace && <section className="wk-empty"><h2>Organize your team’s work</h2><p>Create a workspace, then add your first project. If you were invited, open your invitation link.</p><button className="wk-primary" onClick={() => setModal("workspace")}>Create workspace</button></section>}
      {workspace && !project && !["People", "Settings", "Notifications"].includes(view) && <section className="wk-empty"><h2>No project selected</h2><p>{workspaceAdmin ? "Create your first project to start tracking work." : "Ask a project administrator to add you to a project."}</p>{workspaceAdmin && <button onClick={() => setModal("project")}>Create project</button>}</section>}

      {project && view === "Summary" && <>
        <div className="wk-metrics">{[{ title: "Total issues", value: report?.issues.length ?? 0 }, ...STATUSES.map(status => ({ title: label(status), value: report?.issues.filter(i => i.status === status).length ?? 0 }))].map(m => <section className="wk-panel" key={m.title}><span>{m.title}</span><strong>{m.value}</strong></section>)}</div>
        <div className="wk-two"><section className="wk-panel"><h2>Assigned to you</h2>{(report?.issues ?? []).filter(i => i.assigneeId === user?.id && i.status !== "COMPLETED").map(i => <button className="wk-list-link" key={i.id} onClick={() => void run(() => openIssue(i.id))}>{project.key}-{i.number} · {i.title}</button>)}{!(report?.issues ?? []).some(i => i.assigneeId === user?.id && i.status !== "COMPLETED") && <p>No open issues assigned to you.</p>}</section><section className="wk-panel"><h2>Current sprint</h2>{sprints.find(s => s.status === "ACTIVE") ? <><h3>{sprints.find(s => s.status === "ACTIVE")?.name}</h3><p>{sprints.find(s => s.status === "ACTIVE")?.goal}</p><button onClick={() => navigate("Board")}>Open board</button></> : <><p>No active sprint.</p><button onClick={() => navigate("Backlog")}>Plan upcoming work</button></>}</section></div>
      </>}

      {project && ["Board", "Issues", "Backlog"].includes(view) && <>
        <section className="wk-toolbar wk-filter-panel" aria-label="Issue filters">
          <div className="wk-filter-primary">
          <label className="wk-field wk-search"><span>Search issues</span><input value={filters.q} placeholder="Summary, description or key" onChange={e => filter("q", e.target.value)} /></label>
          <Select title="Status" value={filters.status} onChange={v => filter("status", v)} options={options(STATUSES)} blank="All statuses" />
          <Select title="Priority" value={filters.priority} onChange={v => filter("priority", v)} options={options(PRIORITIES)} blank="All priorities" />
          </div>
          <details className="wk-filter-extra"><summary>More filters & sorting <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></summary><div className="wk-filter-grid">
          <Select title="Type" value={filters.type} onChange={v => filter("type", v)} options={options(TYPES)} blank="All types" />
{user?.role !== "employee" && <Select title="Assignee" value={filters.assigneeId} onChange={v => filter("assigneeId", v)} options={[{ value: "none", label: "Unassigned" }, ...members.map(m => ({ value: m.userId, label: m.user.name }))]} blank="Everyone" />}
          <Select title="Sprint" value={filters.sprintId} onChange={v => filter("sprintId", v)} options={[{ value: "none", label: "Backlog" }, ...sprints.map(s => ({ value: s.id, label: s.name }))]} blank="All sprints" />
          <label className="wk-field"><span>Label</span><input value={filters.label} onChange={e => filter("label", e.target.value)} placeholder="Exact label" /></label>
          <Select title="Sort" value={filters.sort} onChange={v => filter("sort", v)} options={options(["position", "number", "title", "createdAt", "updatedAt", "dueDate"])} />
          <Select title="Order" value={filters.direction} onChange={v => filter("direction", v)} options={[{ value: "asc", label: "Ascending" }, { value: "desc", label: "Descending" }]} />
          </div></details>
        </section>
        <p className="wk-muted">Showing {issues.length} of {total} matching issues. Filters apply to this view.</p>
        {view === "Board" && <div className="wk-board">{STATUSES.map(status => <section className="wk-column" key={status} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const taskId = e.dataTransfer.getData("text/plain") || dragId; setDragId(""); move(taskId, { status }); }}><h2>{label(status)} <span>{issues.filter(i => i.status === status).length}</span></h2>{issues.filter(i => i.status === status).map(card)}{!issues.some(i => i.status === status) && <p className="wk-muted">Drop a task here to update its status.</p>}</section>)}</div>}
        {view === "Issues" && <>
          {selected.length > 0 && <div className="wk-bulk"><b>{selected.length} selected</b><Select title="Change status" value="" blank="Choose status" options={options(STATUSES)} onChange={v => v && applyBulk({ status: v })} />{canCreateWorkspaceOrProject && <Select title="Change assignee" value="" blank="Choose assignee" options={[{ value: "none", label: "Unassigned" }, ...members.map(m => ({ value: m.userId, label: m.user.name }))]} onChange={v => v && applyBulk({ assigneeId: v === "none" ? null : v })} />}</div>}
          <div className="wk-table-wrap"><table><thead><tr><th><input type="checkbox" aria-label="Select all visible issues" checked={issues.length > 0 && selected.length === issues.length} onChange={e => setSelected(e.target.checked ? issues.map(i => i.id) : [])} /></th>{["Key", "Summary", "Type", "Status", "Priority", "Assignee", "Due"].map(t => <th key={t}>{t}</th>)}</tr></thead><tbody>{issues.map(i => <tr key={i.id}><td><input type="checkbox" aria-label={`Select ${project.key}-${i.number}`} checked={selected.includes(i.id)} onChange={e => setSelected(p => e.target.checked ? [...p, i.id] : p.filter(id => id !== i.id))} /></td><td>{project.key}-{i.number}</td><td><button className="wk-link" onClick={() => void run(() => openIssue(i.id))}>{i.title}</button></td><td>{label(i.type)}</td><td><span className={`wk-status ${i.status.toLowerCase()}`}>{label(i.status)}</span></td><td>{label(i.priority)}</td><td>{i.assignee?.name ?? "Unassigned"}</td><td>{day(i.dueDate)}</td></tr>)}</tbody></table>{!issues.length && <p className="wk-empty">No matching issues. Create an issue or adjust the filters.</p>}</div>
        </>}
        {view === "Backlog" && <>
          {canCreateWorkspaceOrProject && projectAdmin && <button disabled={busy} onClick={() => setModal("sprint")}>+ Create sprint</button>}
          {[...sprints.filter(s => s.status !== "COMPLETED"), { id: "", name: "Backlog", status: "BACKLOG", goal: "Work not assigned to a sprint", startsAt: null, endsAt: null }].map(s => <section className="wk-panel wk-sprint" key={s.id} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); move(e.dataTransfer.getData("text/plain"), { sprintId: s.id || null }); }}><div className="wk-section-head"><div><h2>{s.name} <span className="wk-status">{label(s.status)}</span></h2><p>{s.goal} {s.endsAt && `· Ends ${day(s.endsAt)}`}</p></div>{canCreateWorkspaceOrProject && projectAdmin && s.id && <button disabled={busy} onClick={() => void run(async () => { await request(`sprints/${s.id}`, "PATCH", { status: s.status === "PLANNED" ? "ACTIVE" : "COMPLETED" }); await refresh(); setMessage(s.status === "ACTIVE" ? "Sprint completed. Unfinished issues returned to the backlog." : "Sprint started."); })}>{s.status === "PLANNED" ? "Start sprint" : "Complete sprint"}</button>}</div>
            {issues.filter(i => (i.sprintId ?? "") === s.id).map((i, index, list) => <div className="wk-backlog-row" draggable={!busy && canCreateWorkspaceOrProject} onDragStart={e => e.dataTransfer.setData("text/plain", i.id)} key={i.id}><span>{project.key}-{i.number}</span><button className="wk-link" onClick={() => void run(() => openIssue(i.id))}>{i.title}</button><span className="wk-backlog-age" title={i.dueDate ? `Due ${day(i.dueDate)}` : "No due date set"}>{deadlineLabel(i.dueDate)}</span>{canCreateWorkspaceOrProject && <Select title="Sprint" value={i.sprintId ?? ""} blank="Backlog" options={sprints.filter(c => c.status !== "COMPLETED").map(c => ({ value: c.id, label: c.name }))} onChange={v => move(i.id, { sprintId: v || null })} />}{canCreateWorkspaceOrProject && <button disabled={busy || index === 0} aria-label={`Move ${i.title} up`} onClick={() => void run(async () => { const previous = list[index - 1]; await request(`projects/${projectId}/reorder`, "POST", { taskId: i.id, beforeId: previous.id, version: i.version, mode: "backlog" }); await refresh(); })}>Move up</button>}</div>)}
            {!issues.some(i => (i.sprintId ?? "") === s.id) && <p className="wk-muted">No matching issues in this group.</p>}
          </section>)}
        </>}
        {total > 100 && <div className="wk-pagination"><button disabled={page === 1} onClick={() => setPage(p => p - 1)}>Previous</button><span>Page {page} of {Math.ceil(total / 100)}</span><button disabled={page * 100 >= total} onClick={() => setPage(p => p + 1)}>Next</button></div>}
      </>}

      {project && view === "Reports" && report && <>
        <div className="wk-two"><section className="wk-panel"><h2>Issue status</h2>{STATUSES.map(s => { const count = report.issues.filter(i => i.status === s).length; return <div className="wk-report-row" key={s}><span>{label(s)}</span><meter value={count} min={0} max={Math.max(1, report.issues.length)} /><b>{count}</b></div>; })}<p className="wk-muted">Counts include every issue in this project.</p></section><section className="wk-panel"><h2>Delivery</h2><p><strong>{report.issues.filter(i => i.status === "COMPLETED").length}</strong> completed issues</p><p><strong>{report.issues.filter(i => i.status !== "COMPLETED" && i.assignee).length}</strong> assigned open issues</p><p><strong>{report.issues.filter(i => i.resolvedAt && new Date(i.resolvedAt).getTime() >= new Date(report.generatedAt).getTime() - 7 * 86400000).length}</strong> resolved in the last seven days</p></section></div>
        <section className="wk-panel"><h2>Sprint delivery history</h2><p>Committed points are captured when a sprint starts. Delivered points and scope are captured when it completes.</p><div className="wk-table-wrap"><table><thead><tr>{["Sprint", "Status", "Committed points", "Delivered points", "Completed issues", "Completed on"].map(t => <th key={t}>{t}</th>)}</tr></thead><tbody>{report.sprints.map(s => <tr key={s.id}><td>{s.name}</td><td>{label(s.status)}</td><td>{s.status === "PLANNED" ? "—" : s.baseline.reduce((n, i) => n + i.estimate, 0)}</td><td>{s.status === "COMPLETED" ? s.result.filter(i => i.status === "COMPLETED").reduce((n, i) => n + i.estimate, 0) : "—"}</td><td>{s.status === "COMPLETED" ? `${s.result.filter(i => i.status === "COMPLETED").length} / ${s.result.length}` : "—"}</td><td>{day(s.completedAt)}</td></tr>)}</tbody></table></div>{!report.sprints.length && <p>No sprint history yet. Complete a sprint to see delivery results.</p>}</section>
      </>}

      {canViewPeople && view === "People" && <>
        <section className="wk-panel"><div className="wk-section-head"><h2>{user?.role === "admin" ? "All users" : "All employees"}</h2>{workspaceAdmin && <button onClick={() => setModal("invite")}>Invite member</button>}</div><div className="wk-table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th aria-label="Actions" /></tr></thead><tbody>{team.map(m => <tr key={m.userId}><td>{m.user.name}</td><td>{m.user.email}</td><td>{m.user.role === "teamlead" ? "Team Lead" : m.user.role === "admin" ? "Admin" : m.user.role === "employee" ? "Employee" : "Loading…"}</td><td style={{ textAlign: "right" }}>{(user?.role === "admin" ? m.user.role === "teamlead" || m.user.role === "employee" : user?.role === "teamlead" && m.user.role === "employee" && isWorkspaceMember && !!m.role) && <button type="button" disabled={busy} aria-label={`Delete ${m.user.name} account`} onClick={() => { if (window.confirm(`Permanently delete ${m.user.name} and their comments? Their access to all workspaces and projects will be removed.`)) void run(async () => { await request(`people/${encodeURIComponent(m.userId)}`, "DELETE"); await refreshTeam(); await refresh(); setMessage("Account deleted."); }); }}><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6" /></svg></button>}</td></tr>)}</tbody></table></div></section>
      </>}
      {view === "Settings" && <div className="wk-two">
        {workspace && <section className="wk-panel"><h2>Workspace settings</h2><form onSubmit={e => { e.preventDefault(); const data = Object.fromEntries(new FormData(e.currentTarget)); void run(async () => { await request(`workspaces/${workspaceId}`, "PATCH", data); await boot(); setMessage("Workspace updated."); }); }}><label className="wk-field"><span>Workspace name</span><input key={workspace.id + workspace.name} name="name" defaultValue={workspace.name} required maxLength={80} disabled={!workspaceAdmin} /></label>{workspaceAdmin && <button disabled={busy}>Save workspace</button>}</form></section>}
        {project && <section className="wk-panel"><h2>Project settings</h2><form key={project.id + project.name} onSubmit={e => { e.preventDefault(); const data = Object.fromEntries(new FormData(e.currentTarget)); void run(async () => { await request(`projects/${projectId}`, "PATCH", data); await boot(); setMessage("Project updated."); }); }}><label className="wk-field"><span>Name</span><input name="name" defaultValue={project.name} disabled={!projectAdmin} required maxLength={100} /></label><label className="wk-field"><span>Description</span><textarea name="description" defaultValue={project.description} disabled={!projectAdmin} maxLength={5000} /></label>{projectAdmin && <button disabled={busy}>Save project</button>}</form></section>}
        <section className="wk-panel"><h2>Your preferences</h2><Select title="Default view" value={preferences.defaultView ?? "Summary"} options={visibleViews.map(v => ({ value: v, label: v }))} onChange={v => setPreferences(p => ({ ...p, defaultView: v }))} /><button disabled={busy} onClick={() => void run(() => savePreferences({ ...preferences, projectId, filters }))}>Save preferences and current filters</button>{preferences.savedFilters?.map(f => <div className="wk-section-head" key={f.name}><span>{f.name}</span><button onClick={() => void run(() => savePreferences({ ...preferences, savedFilters: preferences.savedFilters?.filter(x => x.name !== f.name) }))}>Delete saved filter</button></div>)}</section>
      </div>}
      {view === "Notifications" && <section className="wk-panel"><div className="wk-section-head"><h2>Your notifications</h2><button disabled={busy} onClick={() => void run(async () => { await request("notifications", "PATCH", {}); setNotices(await request<Notice[]>("notifications")); })}>Mark all read</button></div>{notices.map(n => <div className={`wk-notice ${!n.readAt ? "unread" : ""}`} key={n.id}><button className="wk-link" onClick={() => void run(async () => { await request(`notifications/${n.id}`, "PATCH", {}); setNotices(await request<Notice[]>("notifications")); if (n.taskId) await openIssue(n.taskId); })}>{n.message}</button><small>{day(n.createdAt)}{!n.readAt ? " · Unread" : ""}</small></div>)}{!notices.length && <p>You’re all caught up.</p>}</section>}
    </main>

    {modal && <Modal title={{ workspace: "Create workspace", project: "Create project", issue: parentId ? "Create subtask" : "Create issue", sprint: "Plan sprint", invite: "Invite member", employee: newAccountRole === "teamlead" ? "Add team lead" : "Add employee" }[modal] ?? "Create"} subtitle={modal === "issue" ? `${project?.key} · ${project?.name}` : undefined} close={() => setModal("")}><form className="wk-form wk-create-form" onSubmit={submitCreate}>{error && <div className="wk-alert" role="alert">{error}</div>}
      {["workspace", "project", "sprint"].includes(modal) && <label className="wk-field"><span>Name</span><input autoFocus name="name" required maxLength={modal === "workspace" ? 80 : 100} /></label>}
      {modal === "employee" && <><label className="wk-field"><span>Name</span><input autoFocus name="name" required maxLength={80} /></label><label className="wk-field"><span>Email</span><input name="email" type="email" required maxLength={254} /></label><div className="wk-field"><label htmlFor="employee-password">Password</label><div className="wk-password-controls"><input id="employee-password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /><button type="button" onClick={event => { const input = event.currentTarget.form?.elements.namedItem("password"); if (input instanceof HTMLInputElement) { const bytes = crypto.getRandomValues(new Uint8Array(18)); input.value = "Aa1!" + Array.from(bytes, byte => "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%"[byte % 59]).join(""); input.type = "text"; } }}>Generate password</button></div></div></>}
      {modal === "project" && <><label className="wk-field"><span>Project key</span><input name="key" placeholder="WEB" minLength={2} maxLength={10} pattern="[A-Za-z][A-Za-z0-9]{1,9}" required /></label><label className="wk-field"><span>Description</span><textarea name="description" maxLength={5000} /></label></>}
      {modal === "issue" && <div className="wk-create-grid">
        <label className="wk-field wk-span-full"><span>Summary <em aria-hidden="true">*</em></span><input name="title" autoFocus required maxLength={300} placeholder="What needs to be done?" /></label>
        <label className="wk-field wk-span-full"><span>Description <small>Optional</small></span><textarea name="description" rows={4} maxLength={30000} placeholder="Add context, requirements, or acceptance criteria…" /></label>
        <label className="wk-field"><span>Issue type</span><select aria-label="Issue type" name="type" defaultValue={parentId ? "SUBTASK" : "TASK"}>{(parentId ? ["SUBTASK"] : TYPES.filter(t => t !== "SUBTASK")).map(t => <option key={t} value={t}>{label(t)}</option>)}</select></label>
        <label className="wk-field"><span>Priority</span><select aria-label="Priority" name="priority" defaultValue="MEDIUM">{PRIORITIES.map(t => <option key={t} value={t}>{label(t)}</option>)}</select></label>
        <label className="wk-field"><span>Assign to employee</span><select aria-label="Assign to employee" name="assigneeId"><option value="">Unassigned</option>{team.filter(m => m.user.role === "employee").map(m => <option value={m.userId} key={m.userId}>{m.user.name} · {m.user.email}</option>)}</select><small>The employee will get access to this project and their assigned task.</small></label>
        {!parentId && <label className="wk-field"><span>Parent issue <small>Optional</small></span><select aria-label="Parent issue" name="parentId"><option value="">No parent</option>{issues.filter(i => i.type !== "SUBTASK").map(i => <option key={i.id} value={i.id}>{project?.key}-{i.number} · {i.title}</option>)}</select></label>}
      </div>}
      {modal === "sprint" && <><label className="wk-field"><span>Sprint goal</span><textarea name="goal" maxLength={2000} /></label><label className="wk-field"><span>Planned start</span><input name="startsAt" type="date" /></label><label className="wk-field"><span>Planned end</span><input name="endsAt" type="date" /></label></>}
      {modal === "invite" && <><label className="wk-field"><span>Email address</span><input autoFocus name="email" type="email" required maxLength={254} /></label><label className="wk-field"><span>Workspace role</span><select name="role"><option value="MEMBER">Member</option><option value="ADMIN">Administrator</option></select></label><p>Generate a link to share with this person. Project access is granted separately.</p></>}
      <div className="wk-form-actions"><button type="button" onClick={() => setModal("")}>Cancel</button><button className="wk-primary" disabled={busy}>{busy ? "Saving…" : modal === "employee" ? (newAccountRole === "teamlead" ? "Add team lead" : "Add employee") : modal === "issue" ? "Create issue" : "Create"}</button></div>
    </form></Modal>}
    {detail && <IssueDialog statusOnly={user?.role === "employee"} key={detail.id + detail.version} issue={detail} error={error} parents={issues.filter(i => i.id !== detail.id && i.type !== "SUBTASK")} members={detail.projectId === projectId ? members : []} sprints={detail.projectId === projectId ? sprints : []} busy={busy} close={closeIssue} save={data => void run(async () => { await patch(detail, data); await openIssue(detail.id); await refresh(); setMessage("Issue updated."); })} comment={body => void run(async () => { await request(`issues/${detail.id}/comments`, "POST", { body }); await openIssue(detail.id); })} upload={file => void run(async () => { if (file.size > 5 * 1024 * 1024) throw new Error("Choose a file smaller than 5 MB."); const data = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1]); reader.onerror = reject; reader.readAsDataURL(file); }); await request(`issues/${detail.id}/attachments`, "POST", { name: file.name, data }); await openIssue(detail.id); })} subtask={canCreateWorkspaceOrProject ? () => { setParentId(detail.id); setProjectId(detail.projectId); setDetail(null); setModal("issue"); } : undefined} open={id => void run(() => openIssue(id))} remove={() => { if (window.confirm("Delete this issue permanently?")) void run(async () => { await request(`issues/${detail.id}`, "DELETE"); closeIssue(); await refresh(); }); }} canDelete={canCreateWorkspaceOrProject && !!projectAdmin && detail.projectId === projectId} reload={() => void run(() => openIssue(detail.id))} />}
  </div>;
}

function IssueDialog({ statusOnly, issue, error, parents, members, sprints, busy, close, save, comment, upload, subtask, open, remove, canDelete, reload }: { statusOnly: boolean; issue: Detail; error: string; parents: Issue[]; members: Member[]; sprints: Sprint[]; busy: boolean; close: () => void; save: (data: Record<string, unknown>) => void; comment: (text: string) => void; upload: (file: File) => void; subtask?: () => void; open: (id: string) => void; remove: () => void; canDelete: boolean; reload: () => void }) {
  const [commentText, setCommentText] = useState("");
  const select = (name: string, values: { value: string; label: string }[], current: string, title: string) => <label className="wk-field"><span>{title}</span><select aria-label={title} name={name} defaultValue={current}>{values.map(v => <option key={v.value} value={v.value}>{v.label}</option>)}</select></label>;
  return <Modal title={`${issue.project.key}-${issue.number}`} subtitle={issue.project.name} wide close={close}>{error && <div className="wk-alert" role="alert">{error}</div>}<form className="wk-form" onSubmit={e => { e.preventDefault(); const data = Object.fromEntries(new FormData(e.currentTarget)); if (statusOnly) { save({ status: data.status }); return; } save({ ...data, labels: String(data.labels).split(",").map(s => s.trim()).filter(Boolean), estimate: Number(data.estimate) }); }}>
    <fieldset disabled={statusOnly} style={{ display: "contents" }}><label className="wk-field"><span>Summary</span><input name="title" defaultValue={issue.title} required maxLength={300} /></label>
    <label className="wk-field"><span>Description</span><textarea name="description" defaultValue={issue.description} rows={5} maxLength={30000} /></label>
    <div className="wk-two">{select("status", STATUSES.map(value => ({ value, label: label(value) })), issue.status, "Status")}{select("type", TYPES.map(value => ({ value, label: label(value) })), issue.type, "Type")}{select("priority", PRIORITIES.map(value => ({ value, label: label(value) })), issue.priority, "Priority")}{select("assigneeId", [{ value: "", label: "Unassigned" }, ...members.map(m => ({ value: m.userId, label: m.user.name })), ...(issue.assignee && !members.some(m => m.userId === issue.assigneeId) ? [{ value: issue.assignee.id, label: issue.assignee.name }] : [])], issue.assigneeId ?? "", "Assignee")}{select("sprintId", [{ value: "", label: "Backlog" }, ...sprints.filter(s => s.status !== "COMPLETED" || s.id === issue.sprintId).map(s => ({ value: s.id, label: s.name }))], issue.sprintId ?? "", "Sprint")}<label className="wk-field"><span>Story points</span><input name="estimate" type="number" min={0} max={1000} defaultValue={issue.estimate} required /></label><label className="wk-field"><span>Due date</span><input name="dueDate" type="date" defaultValue={issue.dueDate?.slice(0, 10) ?? ""} /></label><label className="wk-field"><span>Component</span><input name="component" defaultValue={issue.component} maxLength={80} /></label></div>
    {select("parentId", [{ value: "", label: "No parent" }, ...parents.map(p => ({ value: p.id, label: `${issue.project.key}-${p.number} · ${p.title}` })), ...(issue.parentId && !parents.some(p => p.id === issue.parentId) ? [{ value: issue.parentId, label: "Current parent" }] : [])], issue.parentId ?? "", "Parent issue")}<label className="wk-field"><span>Labels, separated by commas</span><input name="labels" defaultValue={issue.labels.join(", ")} /></label>
    </fieldset>{statusOnly && select("status", STATUSES.map(value => ({ value, label: label(value) })), issue.status, "Status")}
    <p className="wk-muted">Reported by {issue.reporter?.name ?? "Legacy import"} · Created {day(issue.createdAt)}</p>
    <div className="wk-form-actions">{canDelete && <button type="button" className="wk-danger" onClick={remove} disabled={busy}>Delete issue</button>}<button type="button" onClick={reload} disabled={busy}>Reload latest</button><button className="wk-primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button></div>
  </form>
    {issue.type !== "SUBTASK" && <section className="wk-detail-section"><div className="wk-section-head"><h3>Child issues</h3>{subtask && <button onClick={subtask}>+ Add subtask</button>}</div>{issue.children.map(child => <button className="wk-list-link" key={child.id} onClick={() => open(child.id)}>{issue.project.key}-{child.number} · {child.title} · {label(child.status)}</button>)}</section>}
    <section className="wk-detail-section"><h3>Attachments</h3>{issue.attachments.map(a => <a className="wk-list-link" key={a.id} href={`/api/work/attachments/${a.id}`}>{a.name} · {Math.ceil(a.size / 1024)} KB</a>)}<label className="wk-field"><span>Attach file (up to 5 MB)</span><input type="file" disabled={busy || statusOnly} onChange={e => { if (e.target.files?.[0]) upload(e.target.files[0]); e.target.value = ""; }} /></label></section>
    <section className="wk-detail-section"><h3>Comments</h3>{issue.comments.map(c => <article className="wk-comment" key={c.id}><b>{c.user.name}</b><small>{day(c.createdAt)}</small><p>{c.body}</p></article>)}<form onSubmit={e => { e.preventDefault(); comment(commentText); setCommentText(""); }}><label className="wk-field"><span>Add a comment · mention a member with @email</span><textarea disabled={statusOnly} required maxLength={10000} value={commentText} onChange={e => setCommentText(e.target.value)} /></label><button disabled={busy || statusOnly || !commentText.trim()}>Post comment</button></form></section>
    <section className="wk-detail-section"><h3>Activity history</h3>{issue.events.map(e => <div className="wk-event" key={e.id}><b>{e.actorName}</b> · {day(e.createdAt)}<ul>{Object.entries(e.changes).filter(([field]) => !["note", "progress", "resolvedAt"].includes(field)).map(([field, change]) => <li key={field}>{activityText(field, change, members, sprints)}</li>)}</ul></div>)}</section>
  </Modal>;
}

function activityText(field: string, change: unknown, members: Member[], sprints: Sprint[]) {
  if (field === "created") return "Created this issue";
  if (field === "description") return "Updated the description";
  if (field === "parentId") return "Changed the parent issue";
  if (field === "position") return "Changed the issue order";
  const values = change as { from?: unknown; to?: unknown };
  const format = (value: unknown) => {
    if (value === null || value === "") return "None";
    if (field === "assigneeId") return members.find(m => m.userId === value)?.user.name ?? "Previous member";
    if (field === "sprintId") return sprints.find(s => s.id === value)?.name ?? "Previous sprint";
    if (field === "dueDate") return day(String(value));
    if (Array.isArray(value)) return value.join(", ") || "None";
    return label(String(value ?? "None"));
  };
  const title = ({ assigneeId: "Assignee", sprintId: "Sprint", dueDate: "Due date", estimate: "Story points" } as Record<string,string>)[field] ?? label(field);
  return `${title}: ${format(values.from)} → ${format(values.to)}`;
}
