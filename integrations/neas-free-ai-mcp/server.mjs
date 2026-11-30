import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const OLLAMA_BASE_URL = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
const OLLAMA_DEFAULT_MODEL = process.env.OLLAMA_DEFAULT_MODEL || "qwen2.5-coder:1.5b";
const OMNIROUTE_BASE_URL = (process.env.OMNIROUTE_BASE_URL || "http://127.0.0.1:20128").replace(/\/$/, "");
const GITHUB_OWNER = process.env.GITHUB_OWNER || "nextedgeaccesssolutions-ra";
const GITHUB_API = "https://api.github.com";

const server = new McpServer({
  name: "neas-free-ai-github",
  version: "1.0.0",
});

function result(value) {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

function fail(message) {
  return { content: [{ type: "text", text: message }], isError: true };
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(45000),
    headers: {
      Accept: "application/json",
      ...(options.headers || {}),
    },
  });
  const body = await response.text();
  let data;
  try { data = body ? JSON.parse(body) : {}; } catch { data = { raw: body.slice(0, 2000) }; }
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${JSON.stringify(data).slice(0, 1200)}`);
  return data;
}

async function ollamaModels() {
  const data = await fetchJson(`${OLLAMA_BASE_URL}/api/tags`);
  return Array.isArray(data.models) ? data.models : [];
}

async function openRouterFreeModels() {
  const data = await fetchJson("https://openrouter.ai/api/v1/models");
  const models = Array.isArray(data.data) ? data.data : [];
  return models.filter((m) => {
    const p = m.pricing || {};
    return String(m.id || "").endsWith(":free") ||
      (Number(p.prompt) === 0 && Number(p.completion) === 0);
  }).slice(0, 40).map((m) => ({ id: m.id, name: m.name, context_length: m.context_length }));
}

function githubHeaders() {
  const token = process.env.GITHUB_TOKEN;
  return {
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "NEAS-Free-AI-MCP/1.0",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

server.registerTool(
  "neas_ai_status",
  {
    description: "Check local Ollama availability, installed local models, OmniRoute health, and whether optional OpenRouter/GitHub credentials are configured. Never reveals credentials.",
    inputSchema: z.object({}),
  },
  async () => {
    const status = {
      ollama: { available: false, models: [] },
      omniroute: { available: false, base_url: OMNIROUTE_BASE_URL },
      openrouter: { api_key_configured: Boolean(process.env.OPENROUTER_API_KEY) },
      github: { token_configured: Boolean(process.env.GITHUB_TOKEN), default_owner: GITHUB_OWNER },
    };
    try {
      status.ollama.models = (await ollamaModels()).map((m) => m.name);
      status.ollama.available = true;
    } catch (e) { status.ollama.error = String(e.message || e); }
    try {
      await fetchJson(`${OMNIROUTE_BASE_URL}/api/health`);
      status.omniroute.available = true;
    } catch (e) { status.omniroute.error = String(e.message || e); }
    return result(status);
  }
);

server.registerTool(
  "neas_list_free_models",
  {
    description: "List installed local Ollama models and OpenRouter models whose published pricing is zero. OpenRouter free models may be rate-limited and require an API key for inference.",
    inputSchema: z.object({ include_openrouter: z.boolean().default(true) }),
  },
  async ({ include_openrouter }) => {
    const output = { local_ollama: [], openrouter_free: [], notes: [] };
    try { output.local_ollama = (await ollamaModels()).map((m) => ({ name: m.name, size: m.size })); }
    catch (e) { output.notes.push(`Ollama unavailable: ${e.message || e}`); }
    if (include_openrouter) {
      try { output.openrouter_free = await openRouterFreeModels(); }
      catch (e) { output.notes.push(`OpenRouter model catalogue unavailable: ${e.message || e}`); }
    }
    return result(output);
  }
);

server.registerTool(
  "neas_free_ai_chat",
  {
    description: "Run an AI prompt using local Ollama at zero API cost (default), or an OpenRouter model verified as free by the public catalogue. OpenRouter inference requires OPENROUTER_API_KEY. The OmniRoute option is restricted to the local ollama-local provider and requires OMNIROUTE_API_KEY. Paid OpenRouter models are rejected.",
    inputSchema: z.object({
      prompt: z.string().min(1).max(30000),
      provider: z.enum(["ollama", "openrouter_free", "omniroute_local"]).default("ollama"),
      model: z.string().optional(),
      system: z.string().max(8000).optional(),
      max_tokens: z.number().int().min(16).max(8192).default(1024),
    }),
  },
  async ({ prompt, provider, model, system, max_tokens }) => {
    try {
      if (provider === "ollama") {
        const available = await ollamaModels();
        const preferred = ["qwen2.5-coder:1.5b", "qwen3.5:4b-codex", "qwen3.5:4b"];
        const selected = model || (
          available.some((m) => m.name === OLLAMA_DEFAULT_MODEL)
            ? OLLAMA_DEFAULT_MODEL
            : preferred.find((name) => available.some((m) => m.name === name)) || available[0]?.name
        );
        if (!available.some((m) => m.name === selected)) {
          throw new Error(`Model ${selected} is not installed in Ollama. Installed: ${available.map((m) => m.name).join(", ")}`);
        }
        const messages = [];
        if (system) messages.push({ role: "system", content: system });
        messages.push({ role: "user", content: prompt });
        const data = await fetchJson(`${OLLAMA_BASE_URL}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: selected, messages, stream: false, think: false, options: { num_predict: max_tokens } }),
        });
        return result({ provider: "ollama-local", model: selected, free: true, response: data.message?.content || "" });
      }

      if (provider === "openrouter_free") {
        const apiKey = process.env.OPENROUTER_API_KEY;
        if (!apiKey) throw new Error("OPENROUTER_API_KEY is not configured. Local Ollama remains available without an API key.");
        if (!model) throw new Error("Choose a model from neas_list_free_models.");
        const freeModels = await openRouterFreeModels();
        if (!freeModels.some((m) => m.id === model)) throw new Error("Model is not verified as zero-priced in the OpenRouter catalogue. Paid models are blocked.");
        const messages = [];
        if (system) messages.push({ role: "system", content: system });
        messages.push({ role: "user", content: prompt });
        const data = await fetchJson("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}`, "HTTP-Referer": "https://nextedge-access-solutions.com", "X-Title": "NEAS Free AI MCP" },
          body: JSON.stringify({ model, messages, max_tokens }),
        });
        return result({ provider: "openrouter-free", model, free_model_verified: true, response: data.choices?.[0]?.message?.content || "" });
      }

      const apiKey = process.env.OMNIROUTE_API_KEY;
      if (!apiKey) throw new Error("OMNIROUTE_API_KEY is not configured. Use provider=ollama for free local inference.");
      const selected = model || "ollama-local/qwen2.5-coder:1.5b";
      if (!selected.startsWith("ollama-local/")) throw new Error("NEAS policy blocks non-local OmniRoute models in omniroute_local mode.");
      const messages = [];
      if (system) messages.push({ role: "system", content: system });
      messages.push({ role: "user", content: prompt });
      const data = await fetchJson(`${OMNIROUTE_BASE_URL}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model: selected, messages, max_tokens }),
      });
      return result({ provider: "omniroute-local-only", model: selected, free: true, response: data.choices?.[0]?.message?.content || "" });
    } catch (e) {
      return fail(`NEAS AI request failed: ${e.message || e}`);
    }
  }
);

server.registerTool(
  "neas_github_list_repositories",
  {
    description: "List public repositories for the configured NEAS GitHub owner. Uses the optional GITHUB_TOKEN when configured, but does not require it for public repositories.",
    inputSchema: z.object({ owner: z.string().default(GITHUB_OWNER), per_page: z.number().int().min(1).max(100).default(50) }),
  },
  async ({ owner, per_page }) => {
    try {
      const repos = await fetchJson(`${GITHUB_API}/users/${encodeURIComponent(owner)}/repos?per_page=${per_page}&sort=updated`, { headers: githubHeaders() });
      return result(repos.map((r) => ({ name: r.name, full_name: r.full_name, private: r.private, default_branch: r.default_branch, html_url: r.html_url, updated_at: r.updated_at })));
    } catch (e) { return fail(`GitHub repository lookup failed: ${e.message || e}`); }
  }
);

server.registerTool(
  "neas_github_read_file",
  {
    description: "Read a text file from a GitHub repository. Public repositories work without a token; private repositories require GITHUB_TOKEN.",
    inputSchema: z.object({
      owner: z.string().default(GITHUB_OWNER),
      repo: z.string().min(1),
      path: z.string().min(1),
      ref: z.string().default("main"),
    }),
  },
  async ({ owner, repo, path, ref }) => {
    try {
      const url = `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`;
      const file = await fetchJson(url, { headers: githubHeaders() });
      if (Array.isArray(file) || file.type !== "file" || !file.content) throw new Error("Path is not a single text file.");
      if (file.size > 150000) throw new Error("File exceeds the 150 KB safety limit.");
      return result({ path, ref, size: file.size, content: Buffer.from(file.content, "base64").toString("utf8") });
    } catch (e) { return fail(`GitHub file read failed: ${e.message || e}`); }
  }
);

server.registerTool(
  "neas_github_create_issue",
  {
    description: "Create a GitHub issue only when the caller explicitly sets approved=true. Requires GITHUB_TOKEN with Issues write permission.",
    inputSchema: z.object({
      owner: z.string().default(GITHUB_OWNER),
      repo: z.string().min(1),
      title: z.string().min(1).max(200),
      body: z.string().max(60000).default(""),
      approved: z.boolean().default(false),
    }),
  },
  async ({ owner, repo, title, body, approved }) => {
    if (!approved) return fail("Blocked: set approved=true only after the user explicitly approves this exact issue creation.");
    const token = process.env.GITHUB_TOKEN;
    if (!token) return fail("GITHUB_TOKEN is not configured. Public GitHub reads still work; issue creation is disabled.");
    try {
      const data = await fetchJson(`${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`, {
        method: "POST",
        headers: { ...githubHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ title, body }),
      });
      return result({ created: true, number: data.number, html_url: data.html_url, title: data.title });
    } catch (e) { return fail(`GitHub issue creation failed: ${e.message || e}`); }
  }
);

server.registerTool(
  "neas_github_create_pull_request",
  {
    description: "Open a GitHub pull request only when the caller explicitly sets approved=true. Requires GITHUB_TOKEN with Pull requests write permission. Does not merge the pull request.",
    inputSchema: z.object({
      owner: z.string().default(GITHUB_OWNER),
      repo: z.string().min(1),
      title: z.string().min(1).max(256),
      head: z.string().min(1),
      base: z.string().default("main"),
      body: z.string().max(60000).default(""),
      draft: z.boolean().default(true),
      approved: z.boolean().default(false),
    }),
  },
  async ({ owner, repo, title, head, base, body, draft, approved }) => {
    if (!approved) return fail("Blocked: set approved=true only after the user explicitly approves this exact pull request.");
    const token = process.env.GITHUB_TOKEN;
    if (!token) return fail("GITHUB_TOKEN is not configured. Public GitHub reads still work; pull request creation is disabled.");
    try {
      const data = await fetchJson(`${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`, {
        method: "POST",
        headers: { ...githubHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ title, head, base, body, draft }),
      });
      return result({ created: true, number: data.number, html_url: data.html_url, state: data.state, draft: data.draft });
    } catch (e) { return fail(`GitHub pull request creation failed: ${e.message || e}`); }
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
