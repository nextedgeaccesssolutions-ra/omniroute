import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const serverPath = resolve(here, "server.mjs");
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverPath],
  cwd: root,
  env: {
    ...process.env,
    OLLAMA_BASE_URL: "http://127.0.0.1:11434",
    OLLAMA_DEFAULT_MODEL: "model-not-installed-fallback-check",
    GITHUB_OWNER: "nextedgeaccesssolutions-ra",
  },
});
const client = new Client({ name: "neas-mcp-smoke-test", version: "1.0.0" });
try {
  await client.connect(transport);
  const tools = await client.listTools();
  const expected = [
    "neas_ai_status",
    "neas_list_free_models",
    "neas_free_ai_chat",
    "neas_github_list_repositories",
    "neas_github_read_file",
    "neas_github_create_issue",
    "neas_github_create_pull_request",
  ];
  const actual = tools.tools.map((tool) => tool.name);
  for (const name of expected) {
    if (!actual.includes(name)) throw new Error("Missing MCP tool: " + name);
  }
  console.log("MCP_TOOLS", actual.join(","));
  const status = await client.callTool({ name: "neas_ai_status", arguments: {} });
  console.log("STATUS", JSON.stringify(status).slice(0, 1200));
  const repos = await client.callTool({
    name: "neas_github_list_repositories",
    arguments: { per_page: 3 },
  });
  if (repos.isError) throw new Error("GitHub public repository read failed.");
  console.log("GITHUB_READ", JSON.stringify(repos).slice(0, 1200));
  const chat = await client.callTool({
    name: "neas_free_ai_chat",
    arguments: {
      prompt: "Reply exactly: NEAS FREE MCP TEST PASSED",
      provider: "ollama",
      max_tokens: 64,
    },
  });
  if (chat.isError) throw new Error(JSON.stringify(chat));
  console.log("LOCAL_INFERENCE", JSON.stringify(chat).slice(0, 1200));
} finally {
  await client.close();
}
