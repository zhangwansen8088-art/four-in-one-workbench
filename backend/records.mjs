import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const MAX_RECORDS_PER_TASK = 60;
const MAX_TEXT = 12_000;
const LINK_TTL_MS = 24 * 60 * 60 * 1_000;
const POLL_MS = 3_000;

function text(value, limit = MAX_TEXT) {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function finite(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function safeUsage(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const keys = [
    "inputTokens", "cachedInputTokens", "cacheWriteInputTokens", "outputTokens",
    "reasoningOutputTokens", "totalTokens", "contextUsedTokens", "contextWindowTokens",
    "contextUsagePercent", "cacheHitRatePercent", "sessionCacheHitRatePercent",
    "outputTokensPerSecond", "sessionOutputTokensPerSecond", "timeToFirstOutputMs",
    "latestRequestTimeToFirstOutputMs",
  ];
  const usage = {};
  for (const key of keys) {
    const number = finite(value[key]);
    if (number !== undefined) usage[key] = number;
  }
  return Object.keys(usage).length ? usage : null;
}

function safeSession(value) {
  return {
    id: text(value?.id, 160),
    title: text(value?.title, 240),
    harness: text(value?.harness, 120),
    cwd: text(value?.cwd, 1_000),
  };
}

function stripHtml(value) {
  return text(String(value ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " "));
}

function conclusionFromTopic(topic, report = null) {
  const reportText = text(report?.markdown_content) || stripHtml(report?.html_content);
  if (reportText) return reportText;
  const sections = [];
  for (const agenda of Array.isArray(topic?.agendas) ? topic.agendas : []) {
    const summary = text(agenda?.conclusion_summary, 4_000);
    const points = (Array.isArray(agenda?.conclusion_key_points) ? agenda.conclusion_key_points : [])
      .map((item) => text(item, 1_000)).filter(Boolean);
    const disagreements = (Array.isArray(agenda?.open_disagreements) ? agenda.open_disagreements : [])
      .map((item) => text(item, 1_000)).filter(Boolean);
    if (!summary && !points.length && !disagreements.length) continue;
    sections.push([
      `## ${text(agenda?.title, 500) || "议程结论"}`,
      summary ? `结论：${summary}` : "",
      points.length ? `关键点：\n${points.map((item) => `- ${item}`).join("\n")}` : "",
      disagreements.length ? `待决分歧：\n${disagreements.map((item) => `- ${item}`).join("\n")}` : "",
    ].filter(Boolean).join("\n"));
  }
  return sections.join("\n\n");
}

function emptyState() {
  return { version: 1, records: [], links: [] };
}

export async function activateRecords(ctx, { invoke } = {}) {
  const file = path.join(ctx.dataDir, "task-records.json");
  let state = emptyState();
  try {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    if (parsed?.version === 1 && Array.isArray(parsed.records) && Array.isArray(parsed.links)) {
      state = {
        version: 1,
        records: parsed.records.filter((item) => item && typeof item === "object" && !Array.isArray(item)),
        links: parsed.links.filter((item) => item && typeof item === "object" && !Array.isArray(item)),
      };
    }
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  let chain = Promise.resolve();
  let closed = false;
  let polling = false;
  let lastPollError = "";

  async function persist() {
    await mkdir(ctx.dataDir, { recursive: true });
    const temporary = `${file}.tmp-${process.pid}-${randomUUID()}`;
    await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    await rename(temporary, file);
  }

  function mutate(operation) {
    const next = chain.then(async () => {
      const result = operation(state);
      await persist();
      return result;
    });
    chain = next.catch(() => undefined);
    return next;
  }

  function recentRecords(taskId) {
    return state.records
      .filter((item) => item.taskId === taskId)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, MAX_RECORDS_PER_TASK);
  }

  function recordUsage(taskId, scopeId, session, usage, source = "session") {
    const cleanUsage = safeUsage(usage);
    if (!taskId || !cleanUsage) return null;
    const cleanSession = safeSession(session);
    const previous = recentRecords(taskId).find((item) => item.kind === "usage" && item.sessionId === cleanSession.id);
    if (previous && previous.usage?.totalTokens === cleanUsage.totalTokens &&
        previous.usage?.contextUsedTokens === cleanUsage.contextUsedTokens &&
        previous.usage?.outputTokens === cleanUsage.outputTokens) return previous;
    const record = {
      id: randomUUID(),
      taskId,
      scopeId: text(scopeId, 160),
      kind: "usage",
      title: "会话用量快照",
      text: sessionUsageText(cleanSession, cleanUsage),
      sessionId: cleanSession.id,
      sessionTitle: cleanSession.title,
      usage: cleanUsage,
      source,
      createdAt: new Date().toISOString(),
    };
    state.records.push(record);
    return record;
  }

  function sessionUsageText(session, usage) {
    const parts = [];
    if (usage.contextUsedTokens !== undefined || usage.contextWindowTokens !== undefined) {
      parts.push(`上下文 ${usage.contextUsedTokens ?? "未知"} / ${usage.contextWindowTokens ?? "未知"} Token`);
    }
    if (usage.totalTokens !== undefined) parts.push(`累计 ${usage.totalTokens} Token`);
    if (usage.outputTokens !== undefined) parts.push(`输出 ${usage.outputTokens} Token`);
    if (usage.cacheHitRatePercent !== undefined) parts.push(`缓存命中 ${usage.cacheHitRatePercent.toFixed(2)}%`);
    if (usage.timeToFirstOutputMs !== undefined || usage.latestRequestTimeToFirstOutputMs !== undefined) {
      parts.push(`首字延迟 ${usage.latestRequestTimeToFirstOutputMs ?? usage.timeToFirstOutputMs} ms`);
    }
    return `${session.title || session.id || "当前会话"}：${parts.join("；")}`;
  }

  async function readTopic(topicId) {
    if (typeof invoke !== "function" || !topicId) return null;
    return invoke("althing/topics/get", { topicId, includeDispatchContributions: false });
  }

  async function topicWithReport(topic) {
    if (!topic) return { topic, report: null, conclusion: "" };
    let report = null;
    const reportId = text(topic.final_report_id, 160);
    if (reportId) {
      try { report = await invoke("althing/reports/get", { topicId: topic.id, reportId, locale: "zh-CN" }); } catch {}
    }
    let conclusion = conclusionFromTopic(topic, report);
    if (!conclusion) {
      const latest = Array.isArray(topic.reports) ? topic.reports.at(-1) : null;
      if (latest?.id) {
        try { report = await invoke("althing/reports/get", { topicId: topic.id, reportId: latest.id, locale: "zh-CN" }); } catch {}
        conclusion = conclusionFromTopic(topic, report);
      }
    }
    return { topic, report, conclusion };
  }

  function linkAge(link) {
    const created = Date.parse(link?.createdAt);
    return Number.isFinite(created) ? Date.now() - created : Number.POSITIVE_INFINITY;
  }

  async function markLinkError(link, error) {
    const linkId = text(link?.id, 160);
    if (!linkId) return;
    try {
      await mutate(() => {
        const current = state.links.find((item) => item.id === linkId);
        if (!current || current.status !== "pending") return;
        current.status = "error";
        current.error = text(error?.message || error, 1_000) || "自动回写失败";
        current.failedAt = new Date().toISOString();
      });
    } catch (writeError) {
      lastPollError = text(writeError?.message || writeError, 1_000);
    }
  }

  async function processLinkedTopic(link, topics) {
    if (!text(link?.id) || !text(link?.taskId) || !text(link?.marker)) {
      throw new Error("invalid council link identity");
    }
    const marker = text(link.marker, 240);
    const topicSummary = topics.find((topic) => text(topic?.id) === link.topicId ||
      (marker && JSON.stringify(topic).includes(marker)));
    if (!topicSummary?.id) return false;
    const full = await readTopic(topicSummary.id);
    if (!full) throw new Error(`council topic ${topicSummary.id} is unavailable`);
    const status = text(full?.status ?? topicSummary.status);
    if (!["completed", "archived"].includes(status)) return false;
    const { topic, conclusion } = await topicWithReport(full);
    if (!topic || !conclusion) return false;
    await mutate(() => {
      const current = state.links.find((item) => item.id === link.id);
      if (!current || current.status !== "pending") return;
      const duplicate = state.records.some((item) => item.taskId === current.taskId &&
        item.kind === "council" && item.topicId === topic.id);
      if (!duplicate) {
        state.records.push({
          id: randomUUID(),
          taskId: current.taskId,
          scopeId: current.scopeId,
          kind: "council",
          title: text(topic.title, 240) || "议会结论",
          text: conclusion,
          topicId: topic.id,
          sessionId: current.sessionId,
          sessionTitle: current.sessionTitle,
          usage: safeUsage(current.usage),
          createdAt: new Date().toISOString(),
        });
      }
      current.topicId = topic.id;
      current.status = "recorded";
      current.error = "";
      current.recordedAt = new Date().toISOString();
    });
    return true;
  }

  async function pollLinks() {
    if (closed || polling || typeof invoke !== "function") return;
    polling = true;
    try {
      const invalid = state.links.filter((link) => link?.status === "pending" && !text(link?.id));
      if (invalid.length) {
        await mutate(() => {
          for (const link of invalid) {
            link.status = "error";
            link.error = "invalid council link identity";
            link.failedAt = new Date().toISOString();
          }
        });
      }
      const expired = state.links.filter((link) => link?.status === "pending" && linkAge(link) >= LINK_TTL_MS);
      if (expired.length) {
        await mutate(() => {
          for (const link of expired) {
            link.status = "expired";
            link.error = "council link expired before completion";
            link.failedAt = new Date().toISOString();
          }
        });
      }
      const pending = state.links.filter((link) => link?.status === "pending");
      if (!pending.length) {
        lastPollError = "";
        return;
      }
      let listed;
      try {
        listed = await invoke("althing/topics/list", { limit: 500 });
      } catch (error) {
        lastPollError = text(error?.message || error, 1_000) || "althing/topics/list failed";
        return;
      }
      const topics = Array.isArray(listed) ? listed : Array.isArray(listed?.topics) ? listed.topics : [];
      let linkError = "";
      for (const link of pending) {
        try {
          await processLinkedTopic(link, topics);
        } catch (error) {
          linkError = text(error?.message || error, 1_000) || "council auto-record failed";
          lastPollError = linkError;
          await markLinkError(link, error);
        }
      }
      if (!linkError) lastPollError = "";
    } catch (error) {
      lastPollError = text(error?.message || error, 1_000);
    } finally {
      polling = false;
    }
  }

  ctx.handle("fi.records.list", async (rawParams) => {
    const params = rawParams && typeof rawParams === "object" ? rawParams : {};
    const taskId = text(params.taskId, 160);
    if (!taskId) throw new Error("taskId is required");
    return {
      records: recentRecords(taskId),
      pollError: lastPollError,
      links: state.links.filter((link) => link?.taskId === taskId)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .slice(0, 20),
    };
  });

  ctx.handle("fi.records.captureUsage", async (rawParams) => {
    const params = rawParams && typeof rawParams === "object" ? rawParams : {};
    const taskId = text(params.taskId, 160);
    if (!taskId) throw new Error("taskId is required");
    return mutate(() => ({ record: recordUsage(taskId, text(params.scopeId, 160), params.session, params.usage) }));
  });

  ctx.handle("fi.records.armCouncil", async (rawParams) => {
    const params = rawParams && typeof rawParams === "object" ? rawParams : {};
    const taskId = text(params.taskId, 160);
    const marker = text(params.marker, 240);
    if (!taskId || !marker) throw new Error("taskId and marker are required");
    return mutate(() => {
      const existing = state.links.find((link) => link.taskId === taskId && link.marker === marker && link.status === "pending");
      if (existing) return { link: existing };
      const session = safeSession(params.session);
      const link = {
        id: randomUUID(),
        taskId,
        scopeId: text(params.scopeId, 160),
        marker,
        sessionId: session.id,
        sessionTitle: session.title,
        usage: safeUsage(params.usage),
        status: "pending",
        topicId: null,
        createdAt: new Date().toISOString(),
        recordedAt: null,
      };
      state.links.push(link);
      return { link };
    });
  });

  const timer = setInterval(() => { void pollLinks(); }, POLL_MS);
  timer.unref?.();
  void pollLinks();
  return () => {
    closed = true;
    clearInterval(timer);
  };
}
