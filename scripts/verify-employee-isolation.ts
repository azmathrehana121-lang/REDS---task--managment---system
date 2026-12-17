const base = process.env.TEST_BASE_URL ?? "http://localhost:3001";

async function login(email: string, password: string) {
  const response = await fetch(`${base}/api/auth/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`Sign-in failed for ${email}: ${response.status}`);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  if (!cookie) throw new Error("Missing session");
  return cookie;
}

async function get(cookie: string, path: string) {
  return fetch(`${base}/api/work/${path}`, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(60000) });
}

async function verify() {
  const accounts = [
    { email: "tripti@redsxp.com", password: process.env.TEST_TRIPTI_PASSWORD ?? "" },
    { email: "vikram@redsxp.com", password: process.env.TEST_VIKRAM_PASSWORD ?? "" },
  ];
  const sessions = [];
  for (const account of accounts) {
    const cookie = await login(account.email, account.password);
    const response = await get(cookie, "bootstrap");
    if (!response.ok) throw new Error("Bootstrap failed");
    const data = await response.json();
    const workspace = data.workspaces.find((item: { name: string }) => item.name === "Demo Admin Workspace");
    const project = workspace?.projects.find((item: { key: string }) => item.key === "DEMO");
    if (!project) throw new Error(`Project missing for ${account.email}`);
    const listResponse = await get(cookie, `projects/${project.id}/issues`);
    if (!listResponse.ok) throw new Error("List failed");
    const list = await listResponse.json();
    if (!list.issues.length || list.issues.some((task: { assigneeId: string }) => task.assigneeId !== data.user.id)) throw new Error(`Assignment isolation failed for ${account.email}`);
    sessions.push({ cookie, email: account.email, userId: data.user.id, projectId: project.id, tasks: list.issues });
    console.log(`${account.email}: only own tasks visible (${list.issues.length}).`);
  }
  for (const [index, session] of sessions.entries()) {
    const other = sessions[1 - index];
    const task = other.tasks[0];
    const detail = await get(session.cookie, `issues/${task.id}`);
    if (detail.status !== 404) throw new Error(`${session.email} could open another employee's task`);
    const edit = await fetch(`${base}/api/work/issues/${task.id}`, { method: "PATCH", headers: { Cookie: session.cookie, "Content-Type": "application/json" }, body: JSON.stringify({ status: task.status, version: task.version }), signal: AbortSignal.timeout(60000) });
    if (edit.status !== 404) throw new Error("Cross-employee status edit was not blocked");
    const filtered = await get(session.cookie, `projects/${session.projectId}/issues?assigneeId=${other.userId}`);
    const filteredData = await filtered.json();
    if (!filtered.ok || filteredData.issues.length !== 0) throw new Error("Assignee filter bypassed isolation");
    const reports = await get(session.cookie, `projects/${session.projectId}/reports`);
    const report = await reports.json();
    if (!reports.ok || report.issues.some((item: { assigneeId: string }) => item.assigneeId !== session.userId)) throw new Error("Reports exposed another employee's tasks");
    console.log(`PASS ${session.email}: other employee's detail and status edits blocked; filters and reports remain isolated.`);
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
export {};
