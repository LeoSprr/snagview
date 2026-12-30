import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateMarkdownReport, generateJsonReport, generateFixesCss } from "./report.js";
import type { ReportInput } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "..", "..");
const WEB_DIR = path.join(PKG_ROOT, "src", "web");
const DEMO_DIR = path.join(PKG_ROOT, "examples", "demo-site");

export type TargetMode =
  | { kind: "demo"; dir: string; entryFile: string; label: string }
  | { kind: "file"; dir: string; entryFile: string; label: string }
  | { kind: "proxy"; baseUrl: URL; label: string };

export interface ServerOptions {
  target?: string;
  port?: number;
}

export interface RunningServer {
  server: http.Server;
  port: number;
  url: string;
  targetLabel: string;
  isExampleData: boolean;
  close: () => Promise<void>;
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

export function resolveTarget(rawTarget?: string): TargetMode {
  if (!rawTarget || rawTarget.trim() === '') {
    return {
      kind: "demo",
      dir: DEMO_DIR,
      entryFile: path.join(DEMO_DIR, "index.html"),
      label: "examples/demo-site/index.html (Example data)",
    };
  }

  const trimmed = rawTarget.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host !== "localhost" && host !== "127.0.0.1" && host !== "::1" && host !== "[::1]") {
      throw new Error("snagview only proxies local dev servers (localhost / 127.0.0.1). Refused: " + parsed.origin);
    }
    return {
      kind: "proxy",
      baseUrl: parsed,
      label: parsed.href,
    };
  }

  const resolved = path.resolve(process.cwd(), trimmed);
  if (!fs.existsSync(resolved)) {
    throw new Error("Target file or directory not found: " + resolved);
  }
  const stat = fs.statSync(resolved);
  if (stat.isDirectory()) {
    const indexPath = path.join(resolved, "index.html");
    if (!fs.existsSync(indexPath)) {
      throw new Error("Directory does not contain index.html: " + resolved);
    }
    return {
      kind: "file",
      dir: resolved,
      entryFile: indexPath,
      label: path.relative(process.cwd(), indexPath) || indexPath,
    };
  }

  return {
    kind: "file",
    dir: path.dirname(resolved),
    entryFile: resolved,
    label: path.relative(process.cwd(), resolved) || resolved,
  };
}

export function injectInspectorScript(html: string): string {
  const snippet = '<script src="/inspector.js" data-snagview-injected="1"></script>';
  if (html.includes("data-snagview-injected")) return html;
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, snippet + '\n</body>');
  }
  if (/<\/html>/i.test(html)) {
    return html.replace(/<\/html>/i, snippet + '\n</html>');
  }
  return html + '\n' + snippet;
}

export function safeJoin(rootDir: string, reqRelPath: string): string | null {
  const normalizedRoot = path.resolve(rootDir);
  const cleaned = decodeURIComponent(reqRelPath.split('?')[0]).replace(/^\/+/, '');
  const full = path.resolve(normalizedRoot, cleaned);
  if (full !== normalizedRoot && !full.startsWith(normalizedRoot + path.sep)) {
    return null;
  }
  return full;
}

function isAllowedLocalHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true;
  const host = hostHeader.split(':')[0].toLowerCase();
  return host === "127.0.0.1" || host === "localhost";
}

function readBody(req: http.IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  let mode = resolveTarget(options.target);
  let uploadedHtml: { name: string; content: string } | null = null;

  const server = http.createServer(async (req, res) => {
    try {
      if (!isAllowedLocalHost(req.headers.host)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end("Forbidden host");
        return;
      }

      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = reqUrl.pathname;

      // Studio static assets
      if (pathname === "/" || pathname === "/index.html") {
        const html = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(html);
        return;
      }
      if (pathname === "/app.css" || pathname === "/app.js" || pathname === "/inspector.js") {
        const filePath = safeJoin(WEB_DIR, pathname);
        if (!filePath || !fs.existsSync(filePath)) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const ext = path.extname(filePath);
        res.writeHead(200, {
          "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
          "Cache-Control": "no-store",
        });
        res.end(fs.readFileSync(filePath));
        return;
      }

      // API: server info
      if (pathname === "/api/info" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(
          JSON.stringify({
            targetLabel: uploadedHtml ? uploadedHtml.name : mode.label,
            isExampleData: !uploadedHtml && mode.kind === "demo",
            mode: uploadedHtml ? 'uploaded' : mode.kind,
          })
        );
        return;
      }

      // API: upload dropped single HTML file
      if (pathname === "/api/upload-html" && req.method === "POST") {
        const raw = await readBody(req);
        const parsed = JSON.parse(raw) as { name?: string; html?: string };
        if (!parsed.html || typeof parsed.html !== 'string') {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Missing html field" }));
          return;
        }
        uploadedHtml = {
          name: (parsed.name || "dropped-page.html").slice(0, 120),
          content: parsed.html,
        };
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, targetLabel: uploadedHtml.name }));
        return;
      }

      // API: reset back to CLI target
      if (pathname === "/api/reset-target" && req.method === "POST") {
        uploadedHtml = null;
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, targetLabel: mode.label, isExampleData: mode.kind === "demo" }));
        return;
      }

      // API: generate export bundle
      if (pathname === "/api/export" && req.method === "POST") {
        const raw = await readBody(req);
        const input = JSON.parse(raw) as ReportInput;
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(
          JSON.stringify({
            markdown: generateMarkdownReport(input),
            json: generateJsonReport(input),
            fixesCss: generateFixesCss(input.fixes),
          })
        );
        return;
      }

      // Target preview route: /target/...
      if (pathname === "/target" || pathname.startsWith("/target/")) {
        const subPath = pathname === "/target" ? "/" : pathname.slice("/target".length) || "/";

        if (uploadedHtml && (subPath === '/' || subPath === '/index.html')) {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
          res.end(injectInspectorScript(uploadedHtml.content));
          return;
        }

        if (mode.kind === "proxy") {
          const upstream = new URL(subPath + reqUrl.search, mode.baseUrl);
          const upstreamRes = await fetch(upstream.href, {
            headers: { "Accept": req.headers.accept || "*/*" },
          });
          const contentType = upstreamRes.headers.get("content-type") || "application/octet-stream";
          const buf = Buffer.from(await upstreamRes.arrayBuffer());
          if (contentType.includes("text/html")) {
            const injected = injectInspectorScript(buf.toString('utf8'));
            res.writeHead(upstreamRes.status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
            res.end(injected);
          } else {
            res.writeHead(upstreamRes.status, { "Content-Type": contentType, "Cache-Control": "no-store" });
            res.end(buf);
          }
          return;
        }

        // File or demo mode
        const filePath =
          subPath === "/" || subPath === ""
            ? mode.entryFile
            : safeJoin(mode.dir, subPath);
        if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Target asset not found");
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        if (ext === ".html" || ext === ".htm") {
          const html = fs.readFileSync(filePath, "utf8");
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
          res.end(injectInspectorScript(html));
        } else {
          res.writeHead(200, {
            "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
            "Cache-Control": "no-store",
          });
          res.end(fs.readFileSync(filePath));
        }
        return;
      }

      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("snagview server error: " + msg);
    }
  });

  const desiredPort = options.port ?? 4173;
  const actualPort = await new Promise<number>((resolve, reject) => {
    const tryListen = (p: number) => {
      server.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === "EADDRINUSE" && options.port === undefined) {
          tryListen(0);
        } else {
          reject(err);
        }
      });
      server.listen(p, "127.0.0.1", () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') resolve(addr.port);
        else resolve(p);
      });
    };
    tryListen(desiredPort);
  });

  return {
    server,
    port: actualPort,
    url: 'http://127.0.0.1:' + actualPort,
    targetLabel: mode.label,
    isExampleData: mode.kind === "demo",
    close: () => new Promise<void>((res, rej) => server.close((e) => (e ? rej(e) : res()))),
  };
}
