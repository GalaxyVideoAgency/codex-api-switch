#!/usr/bin/env node

const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const readline = require("readline");

const VERSION = "0.1.0";

function usage() {
  return `codex-api-switch ${VERSION}

Usage:
  cas add [--name <name>] [--type <type>] [--base-url <url>] [--api-key <key>] [--model <model>] [--use]
  cas use <name>
  cas quick [--name <name>] [--type <type>] [--base-url <url>] [--api-key <key>] [--model <model>]
  cas web [--host <host>] [--port <port>]
  cas list
  cas current
  cas remove <name>
  cas restore

Options:
  --api-key-stdin       Read API key from stdin.
  --codex-home <path>   Override Codex home. Default: $CODEX_HOME or ~/.codex.
  --store <path>        Override switcher store directory. Default: ~/.codex-api-switch.
  --host <host>         Web UI host. Default: 127.0.0.1.
  --port <port>         Web UI port. Default: 17667.
  -h, --help            Show help.

Examples:
  cas quick --base-url https://api.example.com/v1 --api-key sk-...
  cas add --name openrouter --base-url https://openrouter.ai/api/v1 --api-key sk-... --model gpt-5.5 --use
  cas web
  cas use openrouter`;
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("-")) {
      out._.push(arg);
      continue;
    }
    if (arg === "--use" || arg === "--api-key-stdin" || arg === "-h" || arg === "--help") {
      out[arg.replace(/^--?/, "")] = true;
      continue;
    }
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      out[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.replace(/^--/, "");
    const value = argv[i + 1];
    if (!value || value.startsWith("-")) {
      throw new Error(`Missing value for ${arg}`);
    }
    out[key] = value;
    i += 1;
  }
  return out;
}

function resolvePaths(args) {
  const home = os.homedir();
  const codexHome = path.resolve(args["codex-home"] || process.env.CODEX_HOME || path.join(home, ".codex"));
  const storeHome = path.resolve(args.store || path.join(home, ".codex-api-switch"));
  return {
    codexHome,
    storeHome,
    configPath: path.join(codexHome, "config.toml"),
    authPath: path.join(codexHome, "auth.json"),
    storePath: path.join(storeHome, "providers.json"),
    backupDir: path.join(storeHome, "backups")
  };
}

function ensureDir(dir, mode = 0o700) {
  fs.mkdirSync(dir, { recursive: true, mode });
  try {
    fs.chmodSync(dir, mode);
  } catch (_) {
    // Best effort on filesystems that do not support chmod.
  }
}

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJsonPrivate(file, data) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch (_) {}
}

function loadStore(paths) {
  return readJson(paths.storePath, { version: 1, current: null, providers: {} });
}

function saveStore(paths, store) {
  writeJsonPrivate(paths.storePath, store);
}

function slugify(input) {
  return String(input)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function normalizeUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch (_) {
    throw new Error(`Invalid base URL: ${url}`);
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Base URL must start with http:// or https://");
  }
  return parsed.toString().replace(/\/$/, "");
}

function tomlString(value) {
  return JSON.stringify(String(value));
}

function splitTomlTopLevel(content) {
  const match = content.match(/(^|\n)\s*\[[^\]]+\]/);
  if (!match) return { top: content, rest: "" };
  const index = match.index + (match[1] ? 1 : 0);
  return { top: content.slice(0, index), rest: content.slice(index) };
}

function upsertTopLevelToml(content, updates) {
  const keys = Object.keys(updates);
  const { top, rest } = splitTomlTopLevel(content);
  const keyPattern = new RegExp(`^\\s*(${keys.map(escapeRegExp).join("|")})\\s*=`);
  const kept = top
    .split(/\r?\n/)
    .filter((line) => !keyPattern.test(line))
    .join("\n")
    .replace(/\n{3,}$/g, "\n\n");
  const inserted = keys.map((key) => `${key} = ${tomlString(updates[key])}`).join("\n") + "\n";
  const spacer = kept.trim() ? "\n" : "";
  return inserted + spacer + kept.replace(/^\n+/, "") + rest;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function backup(paths) {
  ensureDir(paths.backupDir);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const copied = [];
  for (const file of [paths.configPath, paths.authPath]) {
    if (!fs.existsSync(file)) continue;
    const dest = path.join(paths.backupDir, `${path.basename(file)}.${stamp}.bak`);
    fs.copyFileSync(file, dest);
    copied.push(dest);
  }
  return copied;
}

function applyProvider(paths, provider) {
  ensureDir(paths.codexHome);
  const backups = backup(paths);
  const currentConfig = fs.existsSync(paths.configPath) ? fs.readFileSync(paths.configPath, "utf8") : "";
  const updates = {
    model_provider: "openai",
    openai_base_url: provider.baseUrl,
    forced_login_method: "api"
  };
  if (provider.model) updates.model = provider.model;
  fs.writeFileSync(paths.configPath, upsertTopLevelToml(currentConfig, updates), { mode: 0o600 });

  const auth = readJson(paths.authPath, {});
  auth.auth_mode = "apikey";
  auth.OPENAI_API_KEY = provider.apiKey;
  delete auth.tokens;
  delete auth.last_refresh;
  writeJsonPrivate(paths.authPath, auth);
  return backups;
}

function providerForOutput(provider) {
  return {
    name: provider.name,
    type: provider.type || "custom",
    baseUrl: provider.baseUrl,
    model: provider.model || "",
    apiKeyPreview: maskSecret(provider.apiKey),
    createdAt: provider.createdAt,
    updatedAt: provider.updatedAt
  };
}

function maskSecret(value) {
  if (!value) return "";
  if (value.length <= 10) return "********";
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}

function storeForOutput(store) {
  const providers = {};
  for (const [id, provider] of Object.entries(store.providers || {})) {
    providers[id] = providerForOutput(provider);
  }
  return {
    version: store.version || 1,
    current: store.current || null,
    providers
  };
}

function readRequestJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error("Request body is too large."));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (_) {
        reject(new Error("Invalid JSON body."));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function sendFile(res, filePath) {
  const ext = path.extname(filePath);
  const types = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml"
  };
  fs.readFile(filePath, (error, content) => {
    if (error) {
      sendJson(res, error.code === "ENOENT" ? 404 : 500, { error: "File not found." });
      return;
    }
    res.writeHead(200, {
      "content-type": types[ext] || "application/octet-stream",
      "cache-control": "no-store"
    });
    res.end(content);
  });
}

function upsertProviderFromBody(store, body) {
  const name = String(body.name || "").trim();
  const id = slugify(body.id || name);
  if (!id) throw new Error("Provider name cannot be empty.");
  const existing = store.providers[id] || {};
  const type = normalizeProviderType(body.type || existing.type || "custom");
  const baseUrl = normalizeUrl(body.baseUrl || existing.baseUrl || "");
  const apiKey = String(body.apiKey || existing.apiKey || "").trim();
  if (!apiKey) throw new Error("API key cannot be empty.");
  const model = String(body.model || existing.model || "").trim();
  const now = new Date().toISOString();
  store.providers[id] = {
    name: name || existing.name || id,
    type,
    baseUrl,
    apiKey,
    model: model || undefined,
    createdAt: existing.createdAt || now,
    updatedAt: now
  };
  return { id, provider: store.providers[id] };
}

function createWebServer(paths) {
  const publicDir = path.resolve(__dirname, "../public");
  return http.createServer(async (req, res) => {
    try {
      const requestUrl = new URL(req.url, "http://127.0.0.1");
      if (requestUrl.pathname === "/api/state" && req.method === "GET") {
        sendJson(res, 200, { ok: true, store: storeForOutput(loadStore(paths)) });
        return;
      }

      if (requestUrl.pathname === "/api/providers" && req.method === "POST") {
        const body = await readRequestJson(req);
        const store = loadStore(paths);
        const { id, provider } = upsertProviderFromBody(store, body);
        let backups = [];
        if (body.use) {
          backups = applyProvider(paths, provider);
          store.current = id;
        }
        saveStore(paths, store);
        sendJson(res, 200, { ok: true, id, backups, store: storeForOutput(store) });
        return;
      }

      if (requestUrl.pathname === "/api/use" && req.method === "POST") {
        const body = await readRequestJson(req);
        const id = slugify(body.id || "");
        const store = loadStore(paths);
        if (!id || !store.providers[id]) throw new Error("Unknown provider.");
        const backups = applyProvider(paths, store.providers[id]);
        store.current = id;
        saveStore(paths, store);
        sendJson(res, 200, { ok: true, id, backups, store: storeForOutput(store) });
        return;
      }

      if (requestUrl.pathname.startsWith("/api/providers/") && req.method === "DELETE") {
        const id = slugify(decodeURIComponent(requestUrl.pathname.slice("/api/providers/".length)));
        const store = loadStore(paths);
        if (!id || !store.providers[id]) throw new Error("Unknown provider.");
        delete store.providers[id];
        if (store.current === id) store.current = null;
        saveStore(paths, store);
        sendJson(res, 200, { ok: true, store: storeForOutput(store) });
        return;
      }

      if (requestUrl.pathname === "/api/restore" && req.method === "POST") {
        const restored = restoreLatest(paths);
        sendJson(res, 200, { ok: true, restored });
        return;
      }

      if (req.method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed." });
        return;
      }

      const requested = requestUrl.pathname === "/" ? "/index.html" : requestUrl.pathname;
      const filePath = path.resolve(publicDir, `.${requested}`);
      if (!filePath.startsWith(publicDir)) {
        sendJson(res, 403, { error: "Forbidden." });
        return;
      }
      sendFile(res, filePath);
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }
  });
}

function startWeb(paths, args) {
  const host = args.host || "127.0.0.1";
  const port = Number(args.port || 17667);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error("Port must be between 1 and 65535.");
  }
  const server = createWebServer(paths);
  server.listen(port, host, () => {
    console.log(`Codex API Switch UI: http://${host}:${port}`);
    console.log("Press Ctrl+C to stop.");
  });
}

function latestBackups(paths) {
  if (!fs.existsSync(paths.backupDir)) return null;
  const files = fs.readdirSync(paths.backupDir).sort().reverse();
  const config = files.find((f) => f.startsWith("config.toml."));
  const auth = files.find((f) => f.startsWith("auth.json."));
  if (!config && !auth) return null;
  return {
    config: config ? path.join(paths.backupDir, config) : null,
    auth: auth ? path.join(paths.backupDir, auth) : null
  };
}

function restoreLatest(paths) {
  const latest = latestBackups(paths);
  if (!latest) throw new Error("No backups found.");
  if (latest.config) fs.copyFileSync(latest.config, paths.configPath);
  if (latest.auth) fs.copyFileSync(latest.auth, paths.authPath);
  return latest;
}

async function question(prompt, { hidden = false } = {}) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  if (hidden) {
    process.stdout.write(prompt);
    rl.stdoutMuted = true;
    rl._writeToOutput = function writeToOutput(text) {
      if (rl.stdoutMuted && text.trim()) rl.output.write("*");
      else rl.output.write(text);
    };
  }
  const answer = await new Promise((resolve) => rl.question(hidden ? "" : prompt, resolve));
  rl.close();
  if (hidden) process.stdout.write("\n");
  return answer.trim();
}

async function readApiKey(args) {
  if (args["api-key-stdin"]) {
    return fs.readFileSync(0, "utf8").trim();
  }
  if (args["api-key"]) return args["api-key"];
  return question("API Key: ", { hidden: true });
}

async function collectProvider(args, store, useName) {
  const name = args.name || useName || (await question("Name: "));
  const id = slugify(name);
  if (!id) throw new Error("Provider name cannot be empty.");
  const existing = store.providers[id] || {};
  const type = normalizeProviderType(args.type || existing.type || "custom");
  const baseUrl = normalizeUrl(args["base-url"] || existing.baseUrl || (await question("Base URL: ")));
  const apiKey = await readApiKey(args);
  if (!apiKey) throw new Error("API key cannot be empty.");
  const model = args.model !== undefined ? args.model : existing.model;
  const now = new Date().toISOString();
  return {
    id,
    provider: {
      name,
      type,
      baseUrl,
      apiKey,
      model: model || undefined,
      createdAt: existing.createdAt || now,
      updatedAt: now
    }
  };
}

function normalizeProviderType(type) {
  const value = String(type || "custom").trim().toLowerCase();
  if (["codex", "claude", "custom"].includes(value)) return value;
  return "custom";
}

function printProvider(id, provider, active) {
  const marker = active ? "*" : " ";
  const type = provider.type ? ` type=${provider.type}` : "";
  const model = provider.model ? ` model=${provider.model}` : "";
  console.log(`${marker} ${id}  ${provider.baseUrl}${type}${model}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h) {
    console.log(usage());
    return;
  }
  const command = args._[0] || "help";
  const paths = resolvePaths(args);
  const store = loadStore(paths);

  if (command === "help") {
    console.log(usage());
    return;
  }

  if (command === "web") {
    startWeb(paths, args);
    return;
  }

  if (command === "add" || command === "quick") {
    const fallbackName = command === "quick" ? "default" : undefined;
    const { id, provider } = await collectProvider(args, store, fallbackName);
    store.providers[id] = provider;
    if (command === "quick" || args.use) {
      const backups = applyProvider(paths, provider);
      store.current = id;
      console.log(`Switched Codex to '${id}'.`);
      if (backups.length) console.log(`Backups: ${backups.join(", ")}`);
    } else {
      console.log(`Saved provider '${id}'.`);
    }
    saveStore(paths, store);
    return;
  }

  if (command === "use") {
    const id = slugify(args._[1] || "");
    if (!id || !store.providers[id]) throw new Error(`Unknown provider: ${args._[1] || ""}`);
    const backups = applyProvider(paths, store.providers[id]);
    store.current = id;
    saveStore(paths, store);
    console.log(`Switched Codex to '${id}'.`);
    if (backups.length) console.log(`Backups: ${backups.join(", ")}`);
    return;
  }

  if (command === "list") {
    const ids = Object.keys(store.providers).sort();
    if (!ids.length) {
      console.log("No providers saved yet. Run: cas quick");
      return;
    }
    for (const id of ids) printProvider(id, store.providers[id], id === store.current);
    return;
  }

  if (command === "current") {
    if (!store.current || !store.providers[store.current]) {
      console.log("No active provider recorded by codex-api-switch.");
      return;
    }
    printProvider(store.current, store.providers[store.current], true);
    return;
  }

  if (command === "remove") {
    const id = slugify(args._[1] || "");
    if (!id || !store.providers[id]) throw new Error(`Unknown provider: ${args._[1] || ""}`);
    delete store.providers[id];
    if (store.current === id) store.current = null;
    saveStore(paths, store);
    console.log(`Removed provider '${id}'.`);
    return;
  }

  if (command === "restore") {
    const restored = restoreLatest(paths);
    console.log("Restored latest Codex config backup.");
    if (restored.config) console.log(`config.toml <- ${restored.config}`);
    if (restored.auth) console.log(`auth.json <- ${restored.auth}`);
    return;
  }

  throw new Error(`Unknown command: ${command}\n\n${usage()}`);
}

main().catch((error) => {
  console.error(`Error: ${error.message}`);
  process.exit(1);
});
