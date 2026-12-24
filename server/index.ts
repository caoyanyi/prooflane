import {
  mkdirSync,
  openSync,
  closeSync,
  unlinkSync,
  readFileSync,
  chmodSync,
  writeSync,
} from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "./store.js";
import { Worker } from "./worker.js";
import { createApp } from "./app.js";
const dataDir = resolve(process.env.PROOFLANE_DATA_DIR ?? ".runtime");
process.umask(0o077);
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
chmodSync(dataDir, 0o700);
const host = process.env.PROOFLANE_HOST ?? "127.0.0.1";
const port = Number(process.env.PROOFLANE_PORT ?? 4141);
const token = process.env.PROOFLANE_TOKEN;
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw Error("Invalid PROOFLANE_PORT");
if (
  !["127.0.0.1", "::1", "localhost"].includes(host) &&
  (!token || token.length < 24)
)
  throw Error(
    "Non-loopback binding requires PROOFLANE_TOKEN of at least 24 characters",
  );
const lockfile = resolve(dataDir, "server.lock");
function lock() {
  try {
    const fd = openSync(lockfile, "wx", 0o600);
    return fd;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    const pid = Number(readFileSync(lockfile, "utf8"));
    if (!Number.isInteger(pid) || pid <= 0)
      throw Error(
        "Invalid workspace lock. Inspect server.lock before removing.",
      );
    try {
      process.kill(pid, 0);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ESRCH") {
        unlinkSync(lockfile);
        return openSync(lockfile, "wx", 0o600);
      }
      throw err;
    }
    throw Error("Workspace is already in use by another process");
  }
}
const fd = lock();
writeSync(fd, String(process.pid));
const store = new Store(resolve(dataDir, "prooflane.sqlite"));
const worker = new Worker(store);
const app = createApp(store, worker, {
  token,
  allowedHosts: (process.env.PROOFLANE_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean),
  webDir: resolve(dirname(fileURLToPath(import.meta.url)), "../web"),
});
const server = app.listen(port, host, () => {
  console.log(`Prooflane listening on http://${host}:${port}`);
  worker.kick();
});
let shuttingDown = false;
async function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  worker.stop();
  server.close();
  await worker.idle();
  store.close();
  closeSync(fd);
  unlinkSync(lockfile);
  process.exit(exitCode);
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
server.on("error", () => {
  console.error("Server could not listen; check port and host configuration.");
  void shutdown(1);
});
