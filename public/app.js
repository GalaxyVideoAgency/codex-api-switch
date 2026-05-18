const state = {
  store: { current: null, providers: {} }
};

const els = {
  form: document.querySelector("#providerForm"),
  providerId: document.querySelector("#providerId"),
  name: document.querySelector("#name"),
  baseUrl: document.querySelector("#baseUrl"),
  apiKey: document.querySelector("#apiKey"),
  model: document.querySelector("#model"),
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
    throw new Error(data.error || "Request failed.");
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
  els.currentName.textContent = active && providers[active] ? providers[active].name : "None";
  els.providers.textContent = "";

  if (!ids.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No channels saved";
    els.providers.append(empty);
    return;
  }

  for (const id of ids) {
    const provider = providers[id];
    const node = els.template.content.firstElementChild.cloneNode(true);
    node.classList.toggle("active", id === active);
    node.querySelector("h3").textContent = provider.name || id;
    node.querySelector(".url").textContent = provider.baseUrl;
    node.querySelector(".model").textContent = provider.model ? `Model ${provider.model}` : "Model default";
    node.querySelector(".key").textContent = provider.apiKeyPreview || "Key saved";
    node.querySelector(".switch-button").disabled = id === active;
    node.querySelector(".switch-button").addEventListener("click", () => switchProvider(id));
    node.querySelector(".edit-button").addEventListener("click", () => editProvider(id));
    node.querySelector(".delete-button").addEventListener("click", () => deleteProvider(id));
    els.providers.append(node);
  }
}

function formPayload(use = false) {
  return {
    id: els.providerId.value,
    name: els.name.value.trim(),
    baseUrl: els.baseUrl.value.trim(),
    apiKey: els.apiKey.value.trim(),
    model: els.model.value.trim(),
    use
  };
}

function clearForm() {
  els.providerId.value = "";
  els.form.reset();
  els.name.focus();
}

function editProvider(id) {
  const provider = state.store.providers[id];
  if (!provider) return;
  els.providerId.value = id;
  els.name.value = provider.name || id;
  els.baseUrl.value = provider.baseUrl || "";
  els.apiKey.value = "";
  els.model.value = provider.model || "";
  els.name.focus();
}

async function saveProvider(use = false) {
  setStatus(use ? "Switching" : "Saving");
  const data = await api("/api/providers", {
    method: "POST",
    body: JSON.stringify(formPayload(use))
  });
  state.store = data.store;
  clearForm();
  render();
  setStatus(use ? "Switched" : "Saved");
}

async function switchProvider(id) {
  setStatus("Switching");
  const data = await api("/api/use", {
    method: "POST",
    body: JSON.stringify({ id })
  });
  state.store = data.store;
  render();
  setStatus("Switched");
}

async function deleteProvider(id) {
  setStatus("Deleting");
  const data = await api(`/api/providers/${encodeURIComponent(id)}`, { method: "DELETE" });
  state.store = data.store;
  render();
  setStatus("Deleted");
}

async function restoreLatest() {
  setStatus("Restoring");
  await api("/api/restore", { method: "POST", body: "{}" });
  await loadState();
  setStatus("Restored");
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

els.resetButton.addEventListener("click", clearForm);

els.restoreButton.addEventListener("click", async () => {
  try {
    await restoreLatest();
  } catch (error) {
    setStatus(error.message, true);
  }
});

loadState().catch((error) => setStatus(error.message, true));
