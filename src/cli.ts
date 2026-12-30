#!/usr/bin/env node
import { execFile } from "node:child_process";
import { startServer } from "./server.js";

const VERSION = '0.1.0';

function printHelp(): void {
  console.log([
    "snagview v" + VERSION + " — local UI stress tester",
    "",
    "Usage:",
    "  snagview [target] [options]",
    "",
    "Target:",
    "  (omitted)                 Open bundled example page (Example data)",
    "  ./path/to/index.html      Serve a local HTML file and sibling assets",
    "  http://localhost:5173     Proxy a local dev server (localhost / 127.0.0.1 only)",
    "",
    "Options:",
    "  --port <number>           Port on 127.0.0.1 (default: 4173)",
    "  --no-open                 Do not open the browser automatically",
    "  -v, --version             Print version",
    "  -h, --help                Show help",
  ].join("\n"));
}

function openBrowser(url: string): void {
  const cmd =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
      ? "cmd"
      : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  execFile(cmd, args, () => {
    // Ignore if no desktop browser opener is available
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let target: string | undefined;
  let port: number | undefined;
  let shouldOpen = true;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "-h" || arg === "--help") {
      printHelp();
      return;
    }
    if (arg === "-v" || arg === "--version") {
      console.log(VERSION);
      return;
    }
    if (arg === "--no-open") {
      shouldOpen = false;
      continue;
    }
    if (arg === "--port" && args[i + 1]) {
      port = Number(args[++i]);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        console.error("Invalid --port value.");
        process.exit(1);
      }
      continue;
    }
    if (!arg.startsWith("-")) {
      target = arg;
    }
  }

  const running = await startServer({ target, port });
  console.log("");
  console.log("  snagview running at " + running.url);
  console.log("  Target: " + running.targetLabel);
  console.log("  Press Ctrl+C to stop.");
  console.log("");

  if (shouldOpen) {
    openBrowser(running.url);
  }
}

main().catch((err) => {
  console.error("Error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
