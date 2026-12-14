import { activate as activatePromptPlus } from "../prompt/backend/index.mjs";
import { activate as activateAlthing } from "../althing/backend/index.mjs";
import { activate as activateTaskBoard } from "../board/backend/index.mjs";
import { activateRecords } from "./records.mjs";

async function copyMissing(source, target) {
  const { constants } = await import("node:fs");
  const { copyFile, lstat, mkdir, readdir } = await import("node:fs/promises");
  const path = await import("node:path");
  let info;
  try {
    info = await lstat(source);
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
  if (info.isSymbolicLink()) return false;
  if (info.isDirectory()) {
    await mkdir(target, { recursive: true });
    for (const name of await readdir(source)) {
      await copyMissing(path.join(source, name), path.join(target, name));
    }
    return true;
  }
  if (!info.isFile()) return false;
  await mkdir(path.dirname(target), { recursive: true });
  try {
    await copyFile(source, target, constants.COPYFILE_EXCL);
    return true;
  } catch (error) {
    if (error?.code === "EEXIST") return false;
    throw error;
  }
}

async function seedLegacyEngineData(ctx) {
  const path = await import("node:path");
  const hostDataRoot = path.dirname(ctx.dataDir);
  const specs = [
    {
      source: path.join(hostDataRoot, "codexhost-prompt-enhancer"),
      target: path.join(ctx.dataDir, "prompt"),
      entries: ["model-profile.json", "settings.json", "workspace.json", "workbench-rewrites.json"],
    },
    {
      source: path.join(hostDataRoot, "the-althing"),
      target: path.join(ctx.dataDir, "althing"),
      entries: ["settings.json", "index.json", "events.jsonl", "topics", "staging", "transfers", "harness-health.json"],
    },
  ];
  for (const spec of specs) {
    for (const entry of spec.entries) {
      await copyMissing(path.join(spec.source, entry), path.join(spec.target, entry));
    }
  }
}

async function readLegacyValues(file) {
  try {
    const { readFile } = await import("node:fs/promises");
    const parsed = JSON.parse(await readFile(file, "utf8"));
    return parsed && typeof parsed.values === "object" && parsed.values !== null && !Array.isArray(parsed.values)
      ? parsed.values
      : parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : {};
  } catch {
    return {};
  }
}

async function seedLegacyTaskBoards(ctx) {
  const { constants } = await import("node:fs");
  const { copyFile, mkdir, readdir } = await import("node:fs/promises");
  const path = await import("node:path");
  const hostDataRoot = path.dirname(ctx.dataDir);
  const source = path.join(hostDataRoot, "group-task-board", "boards");
  const target = path.join(ctx.dataDir, "boards");
  try {
    const existing = await readdir(target).catch((error) => {
      if (error?.code === "ENOENT") return [];
      throw error;
    });
    if (existing.length) return false;
    const legacyFiles = (await readdir(source)).filter((name) => name.endsWith(".json"));
    if (!legacyFiles.length) return false;
    await mkdir(target, { recursive: true });
    for (const name of legacyFiles) {
      await copyFile(path.join(source, name), path.join(target, name), constants.COPYFILE_EXCL).catch((error) => {
        if (error?.code !== "EEXIST") throw error;
      });
    }
    return true;
  } catch {
    return false;
  }
}

export async function activate(ctx) {
  const cleanups = [];
  const handlers = new Map();
  const routedCtx = Object.create(ctx);
  routedCtx.handle = (name, handler) => {
    if (handlers.has(name)) throw new Error(`duplicate merged backend method: ${name}`);
    handlers.set(name, handler);
    ctx.handle(name, handler);
  };
  const invokeHandled = async (method, params) => {
    const handler = handlers.get(method);
    if (!handler) throw new Error(`unknown internal backend method: ${method}`);
    return handler(params ?? {});
  };
  try {
    await seedLegacyEngineData(routedCtx);
    const path = await import("node:path");
    const promptDataDir = path.join(ctx.dataDir, "prompt");
    const althingDataDir = path.join(ctx.dataDir, "althing");
    const promptCtx = Object.create(routedCtx);
    promptCtx.dataDir = promptDataDir;
    promptCtx.readSettings = async () => ({
      ...(await ctx.readSettings()),
      ...(await readLegacyValues(path.join(promptDataDir, "settings.json"))),
    });
    // Althing's bridge locates cli-credentials.json by walking up from ctx.dataDir.
    // Keep ctx.dataDir at the plugin root, but make the engine store topics in althing/.
    const althingCtx = Object.create(routedCtx);
    althingCtx.dataDir = ctx.dataDir;
    althingCtx.readSettings = async () => ({
      ...(await ctx.readSettings()),
      ...(await readLegacyValues(path.join(althingDataDir, "settings.json"))),
      dataDir: althingDataDir,
    });
    cleanups.push(await activatePromptPlus(promptCtx));
    cleanups.push(await activateAlthing(althingCtx));
    await seedLegacyTaskBoards(routedCtx);
    cleanups.push(await activateTaskBoard(routedCtx));
    cleanups.push(await activateRecords(routedCtx, { invoke: invokeHandled }));
  } catch (error) {
    for (const cleanup of cleanups.reverse()) {
      try {
        if (typeof cleanup === "function") await cleanup();
        else await cleanup?.dispose?.();
      } catch {}
    }
    throw error;
  }

  let disposed = false;
  return async () => {
    if (disposed) return;
    disposed = true;
    for (const cleanup of cleanups.reverse()) {
      try {
        if (typeof cleanup === "function") await cleanup();
        else await cleanup?.dispose?.();
      } catch {}
    }
  };
}
