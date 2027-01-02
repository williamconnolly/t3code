// Persistent, synthetic data shared by checkouts on this machine. Never seed from the live home.
import * as NodeChildProcess from "node:child_process";
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeUtil from "node:util";

const home = NodePath.join(NodeOS.homedir(), ".t3", "trail-lab");
const data = NodePath.join(home, "userdata");
const project = NodePath.join(home, "Atlas");
const runtime = NodePath.join(data, "server-runtime.json");
const working = [
  "01 Check trail distances",
  "02 Review path markers",
  "03 Plan walking directions",
  "04 Refresh transit stops",
  "05 Audit trail gradients",
  "06 Check offline maps",
  "07 Review park hours",
  "08 Set up Jump Desktop Connect with a long title that must stay on one line",
];
const completed = ["Update trail signs", "Map the riverside loop", "Review transit links"];
const run = NodeUtil.promisify(NodeChildProcess.execFile);
async function cli(command, action, ...args) {
  for (let attempt = 0; ; attempt++) {
    try {
      const { stdout } = await run(
        process.execPath,
        ["apps/server/src/bin.ts", command, action, "--base-dir", home, ...args],
        { timeout: 60000 },
      );
      return stdout.trim();
    } catch (error) {
      // Replay publishes its model catalog asynchronously. Only retry a rejected start.
      if (action !== "start" || attempt >= 10 || !error.stderr?.includes("not advertised"))
        throw error;
      await NodeTimersPromises.setTimeout(2000);
    }
  }
}

async function seed() {
  const list = () => cli("thread", "list", "--project", project, "--json").then(JSON.parse);
  const rows = await list().catch(async (error) => {
    if (!error.stderr?.includes("No T3 Code project matches")) throw error;
    await cli("project", "add", project);
    return list();
  });
  const titles = [...completed, ...working];
  for (const title of titles) {
    const active = working.includes(title);
    const model = active ? "trail-lab" : "todo-list";
    const matches = rows.filter((item) => item.title === title);
    if (matches.length > 1) throw new Error(`Multiple Atlas threads named ${title}`);
    const [row] = matches;
    if (!row) {
      await cli(
        "thread",
        "start",
        "--provider",
        "devReplay",
        "--model",
        model,
        "--local",
        ...(active ? [] : ["--wait"]),
        project,
        title,
      );
    } else if (row.providerInstanceId !== "devReplay" || row.model !== model) {
      throw new Error(`Refusing to send to a modified fixture: ${title}`);
    } else if (
      (active || row.status !== "completed") &&
      ["completed", "failed", "interrupted", "cancelled", "idle"].includes(row.status)
    ) {
      await cli("thread", "send", "--fresh", ...(active ? [] : ["--wait"]), row.threadId, title);
    }
  }
  const seeded = await list();
  for (const title of titles) {
    const row = seeded.find((item) => item.title === title);
    const expected = working.includes(title) ? "running" : "completed";
    if (row?.status !== expected || row.settled) {
      throw new Error(`Expected ${title} to be ${expected}, got ${row?.status ?? "missing"}`);
    }
  }
  console.log(
    "[Trail Lab] Atlas ready. Stop individual runs in the app. Run vp run trail-lab seed to restore them.",
  );
}

async function start() {
  NodeFS.mkdirSync(data, { recursive: true, mode: 0o700 });
  NodeFS.mkdirSync(project, { recursive: true });
  const settings = NodePath.join(data, "settings.json");
  if (!NodeFS.existsSync(settings)) {
    NodeFS.writeFileSync(
      settings,
      JSON.stringify({
        environmentName: "Trail Lab",
        defaultModelSelection: { instanceId: "devReplay", model: "todo-list" },
      }),
      {
        flag: "wx",
        mode: 0o600,
      },
    );
  }
  const previous = NodeFS.existsSync(runtime) ? NodeFS.readFileSync(runtime, "utf8") : null;
  const child = NodeChildProcess.spawn(
    process.execPath,
    [
      "scripts/dev-runner.ts",
      "dev",
      "--home-dir",
      home,
      "--no-seed",
      "--no-auto-bootstrap-project-from-cwd",
      "--host",
      "127.0.0.1",
      "--port",
      "29473",
    ],
    { stdio: "inherit", env: { ...process.env, T3CODE_PORT_OFFSET: "15700" } },
  );
  const exit = NodeEvents.once(child, "exit");
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => child.kill(signal));
  }
  try {
    for (let attempt = 0; attempt < 240; attempt++) {
      if (child.exitCode !== null || child.signalCode !== null) break;
      if (NodeFS.existsSync(runtime) && NodeFS.readFileSync(runtime, "utf8") !== previous) {
        await seed();
        process.exitCode = (await exit)[0] ?? 1;
        return;
      }
      await NodeTimersPromises.setTimeout(500);
    }
    if (child.exitCode === null && child.signalCode === null)
      throw new Error("Trail Lab startup timed out.");
    process.exitCode = child.exitCode ?? 1;
  } catch (error) {
    child.kill();
    await exit;
    throw error;
  }
}

for (const dir of [home, data, project]) {
  if (NodeFS.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error(`Trail Lab requires a dedicated directory, not a symlink: ${dir}`);
  }
}

if (process.argv.length === 2) await start();
else if (process.argv[2] === "seed") await seed();
else throw new Error("Usage: vp run trail-lab [seed]");
