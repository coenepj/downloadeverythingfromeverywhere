import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(here, "../..");
const fromFrontend = createRequire(resolve(root, "frontend/package.json"));
const { rolldown } = await import(pathToFileURL(fromFrontend.resolve("rolldown")).href);

const [template, sharedCss, css, license] = await Promise.all([
  readFile(resolve(here, "index.html"), "utf8"),
  readFile(resolve(root, "frontend/app/globals.css"), "utf8"),
  readFile(resolve(here, "browser.css"), "utf8"),
  readFile(resolve(root, "LICENSE"), "utf8"),
]);
const bundle = await rolldown({ input: resolve(here, "app.js"), platform: "browser" });
const { output } = await bundle.generate({ format: "iife", codeSplitting: false });
await bundle.close();
if (output.length !== 1 || output[0].type !== "chunk") throw new Error("Expected one browser script.");
const script = output[0].code.replace(/<\/script/gi, "<\\/script");
const page = template
  .replace("<!-- styles -->", () => "<style>\n" + sharedCss + "\n" + css + "\n</style>")
  .replace("<!-- license -->", () => "<!--\n" + license + "-->")
  .replace("<!-- script -->", () => "<script>\n" + script + "\n</script>");
const destination = resolve(process.argv[2] || resolve(root, ".build/Download-Everything-From-Everywhere.html"));
await mkdir(dirname(destination), { recursive: true });
await writeFile(destination, page.replace(/\r\n/g, "\n"));
console.log("Wrote " + destination);
