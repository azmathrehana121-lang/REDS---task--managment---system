const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

async function signIn(email: string, password: string) {
  const response = await fetch(`${base}/api/auth/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`Sign-in failed: ${response.status}`);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  if (!cookie) throw new Error("Missing session cookie");
  return cookie;
}

async function api(cookie: string, path: string, method = "GET", body?: unknown) {
  return fetch(`${base}/api/work/${path}`, { method, headers: { Cookie: cookie, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60000) });
}

async function verify() {
  const employee = await signIn(process.env.TEST_EMPLOYEE_EMAIL ?? "tripti@redsxp.com", process.env.TEST_EMPLOYEE_PASSWORD ?? "");
  const lead = await signIn("nikhil@redsxp.com", process.env.TEST_LEAD_PASSWORD ?? "");
  const admin = await signIn("ashok@redsxp.com", process.env.TEST_ADMIN_PASSWORD ?? "");
  const bootstrapResponse = await api(employee, "bootstrap");
  if (!bootstrapResponse.ok) throw new Error("Bootstrap failed");
  const bootstrap = await bootstrapResponse.json();
  const workspace = bootstrap.workspaces.find((item: { name: string }) => item.name === "Demo Admin Workspace");
  const project = workspace?.projects.find((item: { key: string }) => item.key === "DEMO");
  if (!project) throw new Error("Shared demo project not visible to Employee");
  for (const [creatorName, creator] of [["Admin", admin], ["Team Lead", lead]]) {
    const createdResponse = await api(creator, "issues", "POST", {
      projectId: project.id, title: "Assignment verification " + Date.now(),
      assigneeId: bootstrap.user.id, labels: ["verification"],
    });
    if (!createdResponse.ok) throw new Error(creatorName + " assignment failed: " + await createdResponse.text());
    const task = await createdResponse.json();
    try {
      const response = await api(employee, "projects/" + project.id + "/issues");
      if (!response.ok) throw new Error("Employee task list failed");
      const { issues } = await response.json();
      if (issues.some((issue: { assigneeId: string }) => issue.assigneeId !== bootstrap.user.id)) throw new Error("Employee can see an unassigned issue");
      if (!issues.some((issue: { id: string }) => issue.id === task.id)) throw new Error("Assigned task missing from Employee account");
      const update = await api(employee, "issues/" + task.id, "PATCH", { status: "IN_PROGRESS", version: task.version });
      if (!update.ok) throw new Error("Employee status update failed: " + await update.text());
      const changed = await update.json();
      for (const [viewerName, viewer] of [["Admin", admin], ["Team Lead", lead]]) {
        const listResponse = await api(viewer, "projects/" + project.id + "/issues");
        if (!listResponse.ok) throw new Error(viewerName + " task list failed");
        const list = await listResponse.json();
        const visible = list.issues.find((issue: { id: string }) => issue.id === task.id);
        if (visible?.status !== "IN_PROGRESS") throw new Error(viewerName + " did not see the status update");
      }
      const denied = await api(employee, "issues/" + task.id, "PATCH", { title: "Unauthorized edit", version: changed.version });
      if (denied.status !== 403) throw new Error("Employee non-status edit was not blocked");
      console.log("PASS: " + creatorName + " assigns task; Employee sees and updates it; Admin and Team Lead see the updated status; other edits blocked.");
    } finally {
      const removed = await api(admin, "issues/" + task.id, "DELETE");
      if (!removed.ok) throw new Error("Could not remove temporary verification task: " + await removed.text());
      console.log("Removed temporary verification task.");
    }
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
