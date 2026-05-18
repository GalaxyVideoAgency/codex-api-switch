const MODEL_PRESETS = {
  codex: [
    { value: "gpt-5.5", label: "GPT-5.5（推荐）" },
    { value: "gpt-5.4", label: "GPT-5.4" },
    { value: "gpt-5.4-mini", label: "GPT-5.4 Mini" },
    { value: "gpt-5.3-codex", label: "GPT-5.3 Codex" },
    { value: "gpt-5.1-codex-mini", label: "GPT-5.1 Codex Mini" }
  ],
  claude: [
    { value: "claude-opus-4-7", label: "Claude Opus 4.7（复杂任务）" },
    { value: "claude-sonnet-4-6", label: "Claude Sonnet 4.6（推荐）" },
    { value: "claude-haiku-4-5-20251001", label: "Claude Haiku 4.5（快速）" }
  ],
  custom: []
};

const TYPE_LABELS = {
  codex: "Codex",
  claude: "Claude",
  custom: "自定义"
};

const state = {
  store: { current: null, providers: {} },
  lastAutoType: "codex"
};

const els = {
  form: document.querySelector("#providerForm"),
  providerId: document.querySelector("#providerId"),
  name: document.querySelector("#name"),
  providerType: document.querySelector("#providerType"),
  baseUrl: document.querySelector("#baseUrl"),
  apiKey: document.querySelector("#apiKey"),
  modelPreset: document.querySelector("#modelPreset"),
  modelPresetLabel: document.querySelector("#modelPresetLabel"),
  customModel: document.querySelector("#customModel"),
  customModelLabel: document.querySelector("#customModelLabel"),
  providers: document.querySelector("#providers"),
  template: document.querySelector("#providerTemplate"),
  statusText: document.querySelector("#statusText"),
  currentName: document.querySelector("#currentName"),
  resetButton: document.querySelector("#resetButton"),
  saveUseButton: document.querySelector("#saveUseButton"),
  restoreButton: document.querySelector("#restoreButton")
};

function setStatus(text, isError = false) {
  els.statusText.textContent = text;
  els.statusText.parentElement.style.borderColor = isError ? "#efc9bf" : "";
  els.statusText.parentElement.style.color = isError ? "#9e351d" : "";
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "content-type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok || data.error) {
    throw new Error(data.error || "请求失败");
  }
  return data;
}

async function loadState() {
  const data = await api("/api/state");
  state.store = data.store;
  render();
}

function render() {
  const providers = state.store.providers || {};
  const ids = Object.keys(providers).sort();
  const active = state.store.current;
  els.currentName.textContent = active && providers[active] ? providers[active].name : "未选择";
  els.providers.textContent = "";

  if (!ids.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "还没有渠道，左侧填一次就可以保存。";
    els.providers.append(empty);
    return;
  }

  for (const id of ids) {
    const provider = providers[id];
    const type = provider.type || inferTypeFromModel(provider.model) || "custom";
    const node = els.template.content.firstElementChild.cloneNode(true);
    node.classList.toggle("active", id === active);
    node.querySelector("h3").textContent = provider.name || id;
    node.querySelector(".type-pill").textContent = TYPE_LABELS[type] || TYPE_LABELS.custom;
    node.querySelector(".url").textContent = provider.baseUrl;
    node.querySelector(".model").textContent = provider.model ? `模型 ${provider.model}` : "模型 默认";
    node.querySelector(".key").textContent = provider.apiKeyPreview || "Key 已保存";
    node.querySelector(".switch-button").disabled = id === active;
    node.querySelector(".switch-button").textContent = id === active ? "已启用" : "启用";
    node.querySelector(".switch-button").addEventListener("click", () => switchProvider(id));
    node.querySelector(".edit-button").addEventListener("click", () => editProvider(id));
    node.querySelector(".delete-button").addEventListener("click", () => deleteProvider(id));
    els.providers.append(node);
  }
}

function inferTypeFromModel(model = "") {
  const text = model.toLowerCase();
  if (text.includes("claude")) return "claude";
  if (text.includes("gpt") || text.includes("codex")) return "codex";
  return "custom";
}

function inferTypeFromText(text = "") {
  const value = text.toLowerCase();
  if (value.includes("claude")) return "claude";
  if (value.includes("codex") || value.includes("gpt")) return "codex";
  return null;
}

function updateModelControls(preferredModel = "") {
  const type = els.providerType.value;
  const presets = MODEL_PRESETS[type] || [];
  els.modelPreset.textContent = "";

  if (presets.length) {
    for (const preset of presets) {
      const option = document.createElement("option");
      option.value = preset.value;
      option.textContent = preset.label;
      els.modelPreset.append(option);
    }
    if (preferredModel && presets.some((preset) => preset.value === preferredModel)) {
      els.modelPreset.value = preferredModel;
    }
  }

  const custom = !presets.length || (preferredModel && !presets.some((preset) => preset.value === preferredModel));
  els.modelPresetLabel.hidden = custom;
  els.customModelLabel.hidden = !custom;
  if (custom) {
    els.customModel.value = preferredModel || "";
  } else {
    els.customModel.value = "";
  }
}

function selectedModel() {
  const type = els.providerType.value;
  if ((MODEL_PRESETS[type] || []).length) return els.modelPreset.value;
  return els.customModel.value.trim();
}

function formPayload(use = false) {
  return {
    id: els.providerId.value,
    name: els.name.value.trim(),
    type: els.providerType.value,
    baseUrl: els.baseUrl.value.trim(),
    apiKey: els.apiKey.value.trim(),
    model: selectedModel(),
    use
  };
}

function clearForm() {
  els.providerId.value = "";
  els.form.reset();
  els.providerType.value = "codex";
  state.lastAutoType = "codex";
  updateModelControls();
  els.name.focus();
}

function editProvider(id) {
  const provider = state.store.providers[id];
  if (!provider) return;
  const type = provider.type || inferTypeFromModel(provider.model) || "custom";
  els.providerId.value = id;
  els.name.value = provider.name || id;
  els.providerType.value = type;
  els.baseUrl.value = provider.baseUrl || "";
  els.apiKey.value = "";
  updateModelControls(provider.model || "");
  els.name.focus();
}

async function saveProvider(use = false) {
  setStatus(use ? "正在启用" : "正在保存");
  const data = await api("/api/providers", {
    method: "POST",
    body: JSON.stringify(formPayload(use))
  });
  state.store = data.store;
  clearForm();
  render();
  setStatus(use ? "已启用" : "已保存");
}

async function switchProvider(id) {
  setStatus("正在启用");
  const data = await api("/api/use", {
    method: "POST",
    body: JSON.stringify({ id })
  });
  state.store = data.store;
  render();
  setStatus("已启用");
}

async function deleteProvider(id) {
  setStatus("正在删除");
  const data = await api(`/api/providers/${encodeURIComponent(id)}`, { method: "DELETE" });
  state.store = data.store;
  render();
  setStatus("已删除");
}

async function restoreLatest() {
  setStatus("正在恢复");
  await api("/api/restore", { method: "POST", body: "{}" });
  await loadState();
  setStatus("已恢复");
}

els.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await saveProvider(false);
  } catch (error) {
    setStatus(error.message, true);
  }
});

els.saveUseButton.addEventListener("click", async () => {
  try {
    await saveProvider(true);
  } catch (error) {
    setStatus(error.message, true);
  }
});

els.providerType.addEventListener("change", () => {
  state.lastAutoType = els.providerType.value;
  updateModelControls();
});

els.name.addEventListener("input", () => {
  const inferred = inferTypeFromText(els.name.value);
  if (inferred && inferred !== state.lastAutoType && !els.providerId.value) {
    els.providerType.value = inferred;
    state.lastAutoType = inferred;
    updateModelControls();
  }
});

els.resetButton.addEventListener("click", clearForm);

els.restoreButton.addEventListener("click", async () => {
  try {
    await restoreLatest();
  } catch (error) {
    setStatus(error.message, true);
  }
});

updateModelControls();
loadState().catch((error) => setStatus(error.message, true));
