import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, openSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const appId = "downloadeverythingfromeverywhere";
const script = fileURLToPath(import.meta.url);
const root = dirname(script);
const backend = join(root, "backend");
const web = join(root, "web");
const settings = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), appId);
const state = join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), appId);
const instanceFile = join(state, "instance.json");
const log = join(state, "app.log");
const host = "127.0.0.1";

async function instance() {
  try {
    const record = JSON.parse(await readFile(instanceFile, "utf8"));
    if (!Number.isSafeInteger(record.pid) || record.pid <= 1 || !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(record.url)) return null;
    const args = (await readFile(`/proc/${record.pid}/cmdline`, "utf8")).split("\0");
    return args[1] === script && args[2] === "--serve" && args[3] === record.key ? record : null;
  } catch {
    return null;
  }
}

async function ports() {
  const listeners = Array.from({ length: 3 }, () => createServer());
  try {
    return await Promise.all(listeners.map((server) => new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, host, () => resolve(server.address().port));
    })));
  } finally {
    await Promise.all(listeners.map((server) => new Promise((resolve) => server.close(resolve))));
  }
}

async function ready(url, marker, signal) {
  const end = Date.now() + 40_000;
  while (Date.now() < end) {
    signal.throwIfAborted();
    try {
      const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(1_500)]) });
      if (response.ok && (await response.text()).includes(marker)) return;
      await response.body?.cancel();
    } catch {
      signal.throwIfAborted();
    }
    await delay(180, undefined, { signal });
  }
  throw new Error("A local app service did not finish starting.");
}

async function serve(key) {
  const controller = new AbortController();
  const children = [];
  const stop = () => controller.abort();
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  const ended = new Promise((resolve) => controller.signal.addEventListener("abort", resolve, { once: true }));

  function start(name, executable, args, cwd, env) {
    const child = spawn(executable, args.map(String), { cwd, env, stdio: ["ignore", "inherit", "inherit"] });
    const exit = new Promise((resolve) => child.once("close", resolve));
    children.push({ child, exit });
    child.once("error", (error) => controller.abort(new Error(`${name} failed to start: ${error.message}`)));
    child.once("exit", (code) => controller.abort(new Error(`${name} stopped (${code ?? "signal"}).`)));
  }

  const temporary = join(state, `instance-${key}.tmp`);
  try {
    const [apiPort, webPort, appPort] = await ports();
    const url = `http://${host}:${appPort}`;
    const env = { ...process.env, NODE_ENV: "production", FRONTEND_ORIGIN: url, SITE_URL: url, DEFE_CATALOG_ORIGIN: url, DEFE_SETTINGS_DIR: settings };
    start("Backend", join(root, "python", "bin", "python3"), ["-E", "-s", "-B", "-m", "api.desktop", apiPort], backend, env);
    start("Frontend", process.execPath, ["desktop-vinext.mjs", webPort], web, env);
    start("Gateway", process.execPath, ["gateway.mjs", appPort, webPort, apiPort, settings], web, env);
    await Promise.all([
      ready(`http://${host}:${webPort}/guide`, "<html", controller.signal),
      ready(`${url}/desktop/scrape/health`, '"ok":true', controller.signal),
    ]);
    await writeFile(temporary, JSON.stringify({ pid: process.pid, key, url }), { mode: 0o600 });
    await rename(temporary, instanceFile);
    console.log(`App ready at ${url}`);
    await ended;
    controller.signal.throwIfAborted();
  } catch (error) {
    if (controller.signal.reason?.name !== "AbortError") throw controller.signal.reason || error;
  } finally {
    for (const { child } of children.reverse()) child.kill();
    const kill = setTimeout(() => {
      for (const { child } of children) if (child.exitCode == null && child.signalCode == null) child.kill("SIGKILL");
    }, 5_000).unref();
    await Promise.all(children.map(({ exit }) => exit));
    clearTimeout(kill);
    if ((await instance())?.key === key) await rm(instanceFile, { force: true });
    await rm(temporary, { force: true });
  }
}

async function launch(openBrowser) {
  let running = await instance();
  if (!running) {
    const fd = openSync(log, "a", 0o600);
    try {
      const child = spawn("flock", ["--nonblock", "--no-fork", join(state, "lock"), process.execPath, script, "--serve", randomUUID()], {
        detached: true, stdio: ["ignore", fd, fd],
      });
      await new Promise((resolve, reject) => {
        child.once("spawn", resolve);
        child.once("error", reject);
      });
      child.unref();
    } finally {
      closeSync(fd);
    }
    const end = Date.now() + 45_000;
    while (!running && Date.now() < end) {
      await delay(180);
      running = await instance();
    }
  }
  if (!running) throw new Error(`The app could not start. See ${log}`);
  console.log(running.url);
  if (openBrowser) {
    const browser = spawn("xdg-open", [running.url], { stdio: "ignore" });
    const code = await new Promise((resolve, reject) => {
      browser.once("error", reject);
      browser.once("exit", resolve);
    });
    if (code !== 0) throw new Error(`Could not open the browser. Open ${running.url}`);
  }
}

await mkdir(state, { mode: 0o700, recursive: true });
await mkdir(settings, { mode: 0o700, recursive: true });
try {
  if (process.argv[2] === "--serve") {
    if (!/^[a-f0-9-]{36}$/.test(process.argv[3] || "")) throw new Error("Invalid launcher session.");
    await serve(process.argv[3]);
  } else if (process.argv[2] === "--stop") {
    const running = await instance();
    if (running) process.kill(running.pid, "SIGTERM");
  } else {
    await launch(process.argv[2] !== "--no-open");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
