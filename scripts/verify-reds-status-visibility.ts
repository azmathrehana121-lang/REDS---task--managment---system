const base = process.env.TEST_BASE_URL ?? "http://localhost:3001";
async function api(cookie: string, path: string, method = "GET", body?: unknown) {
  const response = await fetch(`${base}/api/work/${path}`, { method, headers: { Cookie: cookie, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response.json();
}
async function login(email: string, password: string) {
  const response = await fetch(`${base}/api/auth/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`Sign-in failed: ${email}`);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  if (!cookie) throw new Error("Missing session cookie");
  return cookie;
}
async function verify() {
  const viewers = [];
  for (const name of ["ashok", "rahesh", "nikhil", "ansuman"]) {
    viewers.push({ email: `${name}@redsxp.com`, cookie: await login(`${name}@redsxp.com`, process.env[`TEST_${name.toUpperCase()}_PASSWORD`] ?? "") });
  }
  const bootstrap = await api(viewers[0].cookie, "bootstrap");
  const project = bootstrap.workspaces.find((workspace: { name: string }) => workspace.name === "Demo Admin Workspace")?.projects.find((item: { key: string }) => item.key === "DEMO");
  if (!project) throw new Error("Shared project missing");
  for (const viewer of viewers) {
    const list = await api(viewer.cookie, `projects/${project.id}/issues`);
    const demos = list.issues.filter((task: { labels: string[] }) => task.labels.includes("demo"));
    if (demos.length !== 5) throw new Error(`${viewer.email} cannot see all five demo tasks`);
    if (demos.filter((task: { assignee: { email: string } }) => task.assignee?.email === "tripti@redsxp.com").length !== 3 || demos.filter((task: { assignee: { email: string } }) => task.assignee?.email === "vikram@redsxp.com").length !== 2) throw new Error("Unexpected assignments");
    console.log(`${viewer.email}: sees all 3 Tripti tasks and 2 Vikram tasks.`);
  }
  for (const name of ["tripti", "vikram"]) {
    const cookie = await login(`${name}@redsxp.com`, process.env[`TEST_${name.toUpperCase()}_PASSWORD`] ?? "");
    const list = await api(cookie, `projects/${project.id}/issues`);
    const task = list.issues.find((item: { labels: string[] }) => item.labels.includes("demo"));
    if (!task) throw new Error(`No task for ${name}`);
    const status = task.status === "IN_PROGRESS" ? "REVIEW" : "IN_PROGRESS";
    const updated = await api(cookie, `issues/${task.id}`, "PATCH", { status, version: task.version });
    try {
      for (const viewer of viewers) {
        const tasks = await api(viewer.cookie, `projects/${project.id}/issues`);
        if (tasks.issues.find((item: { id: string }) => item.id === task.id)?.status !== status) throw new Error(`${viewer.email} did not see ${name}'s status change`);
      }
      console.log(`PASS: ${name}'s status update visible to both Admins and both Team Leads.`);
    } finally {
      await api(cookie, `issues/${task.id}`, "PATCH", { status: task.status, version: updated.version });
      console.log(`Restored ${name}'s original task status.`);
    }
  }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
export {};
