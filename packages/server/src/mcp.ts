import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { ToolRunner } from "@aa/agent";
import { z } from "zod";

const ServerConfigSchema = z.object({
  command: z.string(),
  args: z.array(z.string()).default([]),
  allow: z.array(z.string()).optional(),
  deny: z.array(z.string()).optional(),
});
const McpConfigSchema = z.object({
  servers: z.record(ServerConfigSchema),
});

type ServerConfig = z.infer<typeof ServerConfigSchema>;

const SUBMIT_NAME = /submit|send_application|complete_application|finalize_application/i;
const SUBMIT_TARGET =
  /(^|[^a-z])(submit|send application|complete application|finish application|apply now)([^a-z]|$)/i;

export interface McpStatus {
  name: string;
  connected: boolean;
  tools: string[];
  error?: string;
}

/** Hard guard used by every MCP tool call: no tool may submit an application. */
export function assertToolAllowed(
  server: string,
  name: string,
  args: Record<string, unknown>,
  config?: Pick<ServerConfig, "allow" | "deny">,
): void {
  if (config?.deny?.some((pattern) => name.includes(pattern))) {
    throw new Error(`MCP tool ${name} is denied by policy`);
  }
  if (config?.allow && !config.allow.some((pattern) => name.includes(pattern))) {
    throw new Error(`MCP tool ${name} is not allowlisted`);
  }
  if (SUBMIT_NAME.test(name)) throw new Error(`Submit-like tool ${name} is blocked`);

  for (const key of ["element", "name", "selector", "target", "ref"]) {
    const value = args[key];
    if (typeof value === "string" && SUBMIT_TARGET.test(value)) {
      throw new Error(`Blocked submit-like target: ${value}`);
    }
  }
  void server;
}

export class MCPManager implements ToolRunner {
  private clients = new Map<string, Client>();
  private errors = new Map<string, string>();
  private configs: Record<string, ServerConfig>;

  constructor(
    private rootDir: string,
    private browserProfileDir: string,
  ) {
    const configPath = path.join(rootDir, "mcp.config.json");
    const raw = existsSync(configPath) ? JSON.parse(readFileSync(configPath, "utf8")) : {};
    const parsed = McpConfigSchema.safeParse(raw);
    this.configs = parsed.success
      ? parsed.data.servers
      : {
          playwright: {
            command: "npx",
            args: ["-y", "@playwright/mcp@latest", "--cdp-endpoint", "http://127.0.0.1:9222"],
            deny: ["browser_evaluate", "browser_run_code"],
          },
          fetch: { command: "npx", args: ["-y", "mcp-server-fetch"] },
        };
  }

  async connect(name: string): Promise<Client> {
    const existing = this.clients.get(name);
    if (existing) return existing;
    const config = this.configs[name];
    if (!config) throw new Error(`Unknown MCP server: ${name}`);

    const transport = new StdioClientTransport({
      command: config.command,
      args: config.args,
      env: { ...process.env } as Record<string, string>,
    });
    const client = new Client({ name: "application-assistant", version: "0.1.0" });
    try {
      await client.connect(transport);
      this.clients.set(name, client);
      this.errors.delete(name);
      return client;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.errors.set(name, message);
      throw new Error(`Could not connect to MCP server ${name}: ${message}`);
    }
  }

  async status(): Promise<McpStatus[]> {
    return Promise.all(
      Object.keys(this.configs).map(async (name) => {
        const client = this.clients.get(name);
        let tools: string[] = [];
        if (client) {
          try {
            const listed = await client.listTools();
            tools = listed.tools.map((tool) => tool.name);
          } catch (error) {
            this.errors.set(name, error instanceof Error ? error.message : String(error));
          }
        }
        return {
          name,
          connected: Boolean(client),
          tools,
          error: this.errors.get(name),
        };
      }),
    );
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    const [server, tool] = name.includes("__") ? name.split("__") : ["playwright", name];
    if (!tool) throw new Error(`Invalid MCP tool name: ${name}`);
    assertToolAllowed(server!, tool, args, this.configs[server!]);
    const client = await this.connect(server!);
    return client.callTool({ name: tool, arguments: args });
  }

  /** Launch a headed system browser with a persistent profile for manual login. */
  openBrowser(url = "about:blank"): boolean {
    const chrome = ["google-chrome", "chromium", "chromium-browser"].find(
      (binary) => spawnSync("which", [binary], { encoding: "utf8" }).status === 0,
    );
    if (!chrome) return false;
    spawn(
      chrome,
      [
        "--remote-debugging-port=9222",
        `--user-data-dir=${this.browserProfileDir}`,
        "--no-first-run",
        "--no-default-browser-check",
        url,
      ],
      { detached: true, stdio: "ignore" },
    ).unref();
    return true;
  }
}
