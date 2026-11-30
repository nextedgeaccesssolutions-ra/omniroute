# NEAS Free AI + GitHub MCP installer for Windows PowerShell 5.1+
$ErrorActionPreference = "Stop"
$server = Join-Path $PSScriptRoot "server.mjs"
$node = (Get-Command node.exe -ErrorAction Stop).Source
$claude = Get-Command claude -ErrorAction SilentlyContinue
$codex = Get-Command codex -ErrorAction SilentlyContinue
$repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent

if (-not (Test-Path $server)) { throw "Missing MCP server: $server" }
if (-not (Test-Path (Join-Path $repoRoot "node_modules\@modelcontextprotocol\sdk"))) {
  throw "MCP SDK dependency not found under $repoRoot. Run npm install in the OmniRoute root."
}

$envArgs = @(
  "OLLAMA_BASE_URL=http://127.0.0.1:11434",
  "OLLAMA_DEFAULT_MODEL=qwen2.5-coder:1.5b",
  "OMNIROUTE_BASE_URL=http://127.0.0.1:20128",
  "GITHUB_OWNER=nextedgeaccesssolutions-ra"
)

if ($claude) {
  & claude mcp remove neas-free-ai --scope user 2>$null | Out-Null
  & claude mcp add --scope user neas-free-ai --env $envArgs[0] --env $envArgs[1] --env $envArgs[2] --env $envArgs[3] -- $node $server
  if ($LASTEXITCODE -ne 0) { Write-Warning "Claude Code registration returned exit code $LASTEXITCODE" }
} else { Write-Warning "Claude Code CLI not found; skipped." }

if ($codex) {
  & codex mcp remove neas-free-ai 2>$null | Out-Null
  & codex mcp add neas-free-ai --env $envArgs[0] --env $envArgs[1] --env $envArgs[2] --env $envArgs[3] -- $node $server
  if ($LASTEXITCODE -ne 0) { Write-Warning "Codex registration returned exit code $LASTEXITCODE" }
} else { Write-Warning "Codex CLI not found; skipped." }

# Preserve existing Claude Desktop MCP servers and add the NEAS server.
$configPath = Join-Path $env:APPDATA "Claude\claude_desktop_config.json"
$configDir = Split-Path $configPath -Parent
New-Item -ItemType Directory -Force -Path $configDir | Out-Null
if (Test-Path $configPath) {
  $config = Get-Content $configPath -Raw | ConvertFrom-Json
} else {
  $config = New-Object PSObject
}
if ($null -eq $config.PSObject.Properties["mcpServers"]) {
  $config | Add-Member -MemberType NoteProperty -Name mcpServers -Value (New-Object PSObject)
}
$servers = [ordered]@{}
$config.mcpServers.PSObject.Properties | ForEach-Object { $servers[$_.Name] = $_.Value }
$servers["neas-free-ai"] = @{
  command = $node
  args = @($server)
  env = @{
    OLLAMA_BASE_URL = "http://127.0.0.1:11434"
    OLLAMA_DEFAULT_MODEL = "qwen2.5-coder:1.5b"
    OMNIROUTE_BASE_URL = "http://127.0.0.1:20128"
    GITHUB_OWNER = "nextedgeaccesssolutions-ra"
  }
}
$config.mcpServers = $servers
$config | ConvertTo-Json -Depth 30 | Set-Content -Path $configPath -Encoding UTF8

Write-Host ""
Write-Host "NEAS Free AI MCP registration finished."
Write-Host "Default inference: local Ollama / qwen2.5-coder:1.5b (no API credit)."
Write-Host "OpenRouter free inference requires OPENROUTER_API_KEY in the MCP client environment."
Write-Host "GitHub public reads are enabled; GitHub writes require GITHUB_TOKEN and approved=true."
Write-Host "Restart Claude Code, Codex, and Claude Desktop/Cowork to load the MCP server."

