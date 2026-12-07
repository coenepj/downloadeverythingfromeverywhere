import { spawn } from "node:child_process";
import { access, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const backend = join(root, "backend");
const web = join(root, "frontend", "dist", "standalone");
const settings = join(root, ".data");
const win = process.platform === "win32";
const python = win ? join(root, ".venv", "Scripts", "python.exe") : join(root, ".venv", "bin", "python");
const base = "http://127.0.0.1:38080";

for (const [path, hint] of [[python, "Set up the backend virtual environment."], [join(web, "server.js"), "Build the frontend first."]]) {
  try { await access(path); } catch { throw new Error(`${hint} Missing ${path}`); }
}
await mkdir(settings, { recursive: true, mode: 0o700 });
const env = { ...process.env, NODE_ENV: "production", FRONTEND_ORIGIN: base, DEFE_SETTINGS_DIR: settings, DEFE_CATALOG_ORIGIN: base, SITE_URL: base };

const processes = [];
let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of processes.reverse()) child.kill();
}

function start(name, executable, args, cwd, extraEnv = {}) {
  const child = spawn(executable, args, { cwd, env: { ...env, ...extraEnv }, stdio: "inherit" });
  processes.push(child);
  child.once("error", (error) => {
    console.error(`${name} could not start: ${error.message}`);
    stop(1);
  });
  child.once("exit", (code, signal) => {
    if (stopping) return;
    console.error(`${name} stopped (${signal || code}).`);
    stop(1);
  });
}

process.once("SIGINT", () => stop());
process.once("SIGTERM", () => stop());
start("Backend", python, ["-E", "-s", "-B", "-m", "api.desktop", "38081"], backend);
start("Frontend", process.execPath, ["server.js"], web, { HOST: "127.0.0.1", PORT: "38082" });
start("Gateway", process.execPath, ["gateway.mjs", "38080", "38082", "38081", settings], join(root, "desktop-server"));
console.log(`Open ${base} once the services finish starting.`);
