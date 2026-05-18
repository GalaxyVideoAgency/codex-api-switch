const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { execFileSync } = require("node:child_process");

const bin = path.resolve(__dirname, "../bin/cas.js");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cas-test-"));
}

test("quick switches codex config and auth", () => {
  const root = tempDir();
  const codexHome = path.join(root, "codex");
  const store = path.join(root, "store");
  fs.mkdirSync(codexHome, { recursive: true });
  fs.writeFileSync(
    path.join(codexHome, "config.toml"),
    'model = "gpt-5.5"\n\n[projects."/tmp/demo"]\ntrust_level = "trusted"\n'
  );
  fs.writeFileSync(path.join(codexHome, "auth.json"), JSON.stringify({ auth_mode: "chatgpt", tokens: { access: "x" } }));

  execFileSync(
    process.execPath,
    [
      bin,
      "quick",
      "--name",
      "Demo API",
      "--type",
      "codex",
      "--base-url",
      "https://api.example.com/v1/",
      "--api-key",
      "sk-test",
      "--codex-home",
      codexHome,
      "--store",
      store
    ],
    { encoding: "utf8" }
  );

  const config = fs.readFileSync(path.join(codexHome, "config.toml"), "utf8");
  assert.match(config, /model_provider = "openai"/);
  assert.match(config, /openai_base_url = "https:\/\/api\.example\.com\/v1"/);
  assert.match(config, /forced_login_method = "api"/);
  assert.match(config, /\[projects\."\/tmp\/demo"\]/);

  const auth = JSON.parse(fs.readFileSync(path.join(codexHome, "auth.json"), "utf8"));
  assert.equal(auth.auth_mode, "apikey");
  assert.equal(auth.OPENAI_API_KEY, "sk-test");
  assert.equal(auth.tokens, undefined);

  const saved = JSON.parse(fs.readFileSync(path.join(store, "providers.json"), "utf8"));
  assert.equal(saved.current, "demo-api");
  assert.equal(saved.providers["demo-api"].type, "codex");
  assert.equal(saved.providers["demo-api"].baseUrl, "https://api.example.com/v1");
});

test("use switches between saved providers", () => {
  const root = tempDir();
  const codexHome = path.join(root, "codex");
  const store = path.join(root, "store");
  fs.mkdirSync(codexHome, { recursive: true });

  execFileSync(process.execPath, [bin, "add", "--name", "one", "--base-url", "https://one.example/v1", "--api-key", "sk-one", "--codex-home", codexHome, "--store", store]);
  execFileSync(process.execPath, [bin, "add", "--name", "two", "--base-url", "https://two.example/v1", "--api-key", "sk-two", "--codex-home", codexHome, "--store", store]);
  execFileSync(process.execPath, [bin, "use", "two", "--codex-home", codexHome, "--store", store]);

  const config = fs.readFileSync(path.join(codexHome, "config.toml"), "utf8");
  const auth = JSON.parse(fs.readFileSync(path.join(codexHome, "auth.json"), "utf8"));
  assert.match(config, /openai_base_url = "https:\/\/two\.example\/v1"/);
  assert.equal(auth.OPENAI_API_KEY, "sk-two");
});
