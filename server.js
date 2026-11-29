import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const STATIC_FILES = new Map([
  ["/", { file: "index.html", contentType: "text/html; charset=utf-8" }],
  ["/index.html", { file: "index.html", contentType: "text/html; charset=utf-8" }],
  ["/style.css", { file: "style.css", contentType: "text/css; charset=utf-8" }],
  ["/script.js", { file: "script.js", contentType: "application/javascript; charset=utf-8" }],
  ["/compat.js", { file: "compat.js", contentType: "application/javascript; charset=utf-8" }],
]);

/**
 * Resolves the local `@mdn/browser-compat-data` JSON file path.
 * @returns {string}
 */
export function resolveBcdDataPath() {
  return require.resolve("@mdn/browser-compat-data");
}

/**
 * Creates a lightweight static + BCD data HTTP server for local dev and testing.
 * @param {{ rootDir?: string, bcdDataPath?: string }} [options]
 * @returns {http.Server}
 */
export function createAppServer(options = {}) {
  const rootDir = options.rootDir ?? __dirname;
  const bcdDataPath = options.bcdDataPath ?? resolveBcdDataPath();

  return http.createServer(async (req, res) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Method Not Allowed");
        return;
      }

      const url = new URL(req.url || "/", "http://localhost");
      const pathname = decodeURIComponent(url.pathname);

      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

      if (pathname === "/data.json") {
        const bcdJson = await fs.readFile(bcdDataPath);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
        });
        res.end(req.method === "HEAD" ? undefined : bcdJson);
        return;
      }

      const entry = STATIC_FILES.get(pathname);
      if (!entry) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }

      const resolved = path.resolve(rootDir, entry.file);
      const relative = path.relative(rootDir, resolved);
      if (relative.startsWith("..") || path.isAbsolute(relative)) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Forbidden");
        return;
      }

      const content = await fs.readFile(resolved);
      res.writeHead(200, { "Content-Type": entry.contentType });
      res.end(req.method === "HEAD" ? undefined : content);
    } catch (error) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(error instanceof Error ? error.message : "Internal Server Error");
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const server = createAppServer();
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    const boundPort = typeof address === "object" && address ? address.port : port;
    console.log(`The Web Of ... dev server running at http://127.0.0.1:${boundPort}`);
  });
}
