import { pathToFileURL } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import chokidar from "chokidar";
import { readCsv, syncApplications } from "@aa/core";
import { createAppContext, type AppContext } from "./context.js";
import { registerRoutes } from "./routes.js";

export async function createServer(context: AppContext = createAppContext()): Promise<FastifyInstance> {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" } });

  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("access-control-allow-origin", "*");
    reply.header("access-control-allow-headers", "authorization,content-type");
    reply.header("access-control-allow-methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    return payload;
  });
  app.options("*", async (_request, reply) => reply.code(204).send());

  const token = process.env.AA_AUTH_TOKEN;
  if (token) {
    app.addHook("onRequest", async (request, reply) => {
      const header = request.headers.authorization;
      const queryToken = (request.query as { token?: string } | undefined)?.token;
      if (header?.startsWith("Bearer ") && header.slice(7) === token) return;
      if (queryToken === token) return;
      reply.code(401).send({ error: "Unauthorized" });
    });
  }

  await registerRoutes(app, context);

  const watcher = chokidar.watch(context.workspace.positionsCsv, { ignoreInitial: true });
  let syncing = false;
  watcher.on("change", async () => {
    if (syncing) return;
    syncing = true;
    try {
      const { rows } = readCsv(context.workspace);
      syncApplications(context.workspace, rows);
      app.log.info("positions.csv changed — applications reindexed");
    } catch (error) {
      app.log.error(error, "Failed to reindex positions.csv");
    } finally {
      syncing = false;
    }
  });
  app.addHook("onClose", async () => watcher.close());

  return app;
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const port = Number(process.env.PORT ?? 8787);
  createServer()
    .then((app) => app.listen({ port, host: "127.0.0.1" }))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
