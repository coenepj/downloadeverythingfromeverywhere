const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("The desktop frontend requires a valid local port.");
}

process.env.PORT = String(port);
process.env.HOST = "127.0.0.1";
await import("./server.js");
