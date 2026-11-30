# NEAS Free AI + GitHub MCP

A local, approval-gated MCP server for NEAS development workflows. It runs on the Windows laptop beside OmniRoute and Ollama.

## What it provides

| MCP tool | Purpose |
| --- | --- |
| neas_ai_status | Check Ollama, OmniRoute, and optional credential availability without revealing secrets |
| neas_list_free_models | List installed Ollama models and zero-priced OpenRouter models |
| neas_free_ai_chat | Run local Ollama inference by default; optionally use a verified OpenRouter free model or an OmniRoute model restricted to local Ollama |
| neas_github_list_repositories | List repositories for the configured GitHub owner |
| neas_github_read_file | Read a text file from a GitHub repository |
| neas_github_create_issue | Create an issue only with approved=true and a GitHub token |
| neas_github_create_pull_request | Open a PR only with approved=true and a GitHub token; it never merges |

## Cost and safety policy

- Default inference uses the local Ollama endpoint at http://127.0.0.1:11434 and the installed qwen2.5-coder:1.5b model. This does not consume API credits; local electricity and hardware are still used.
- OpenRouter inference is optional. The server fetches the public model catalogue and rejects models unless they are listed as zero-priced or have a :free suffix. An OPENROUTER_API_KEY is still required, and free endpoints can be rate-limited or unavailable.
- The optional OmniRoute mode accepts only model IDs beginning with ollama-local/; it requires OMNIROUTE_API_KEY. Other OmniRoute providers are blocked in this MCP's free-only mode.
- GitHub public repository reads do not require a token. Private repository access and write actions require GITHUB_TOKEN.
- GitHub issue and PR tools require the caller to set approved=true for that exact action. PRs are created as drafts by default and are never merged by this server.
- Credentials are read from process environment variables and are never returned by the status tool. Never commit tokens or .env files.

## Install on Windows

Run from PowerShell:

    cd C:\Users\nexte\omniroute\integrations\neas-free-ai-mcp
    powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1

The installer registers the server with:
- Claude Code (user scope)
- Codex CLI / Codex desktop (user Codex MCP configuration)
- Claude Desktop's local MCP configuration, where supported by the installed desktop/Cowork client

Restart each client after installation. Existing MCP servers are preserved.

## Environment variables

| Variable | Default | Use |
| --- | --- | --- |
| OLLAMA_BASE_URL | http://127.0.0.1:11434 | Local Ollama |
| OLLAMA_DEFAULT_MODEL | qwen2.5-coder:1.5b | Default local model |
| OMNIROUTE_BASE_URL | http://127.0.0.1:20128 | Local OmniRoute |
| OMNIROUTE_API_KEY | unset | Optional OmniRoute gateway authentication |
| OPENROUTER_API_KEY | unset | Optional OpenRouter free-model inference |
| GITHUB_OWNER | nextedgeaccesssolutions-ra | Default GitHub owner |
| GITHUB_TOKEN | unset | Optional GitHub private reads and approved writes |

Set optional secrets in the MCP client's protected environment configuration or a local secret manager. Do not place them in this repository.

## Client compatibility

### Local clients

Claude Code and Codex use the MCP server over stdio. Claude Desktop/Cowork can use the same local stdio server if the installed desktop version supports local MCP configuration.

### ChatGPT web

ChatGPT web custom MCP connections require a remotely reachable HTTPS MCP endpoint and an account/plan that supports custom MCP connectors. A local stdio server at 127.0.0.1 is not reachable from ChatGPT's cloud. This project does not expose the laptop's gateway to the public internet or create an unauthenticated tunnel. Use the local Codex app/CLI integration on this laptop, or deploy a separately authenticated HTTPS MCP endpoint after confirming account support.

## Manual launch

    node .\server.mjs

The server uses the MCP stdio transport. Do not print logs to stdout; MCP protocol messages use stdout.