export const WORKBENCH_TAB_ID = "four-in-one-workbench";

const USAGE_NUMBER_FIELDS = Object.freeze([
  "inputTokens",
  "cachedInputTokens",
  "cacheWriteInputTokens",
  "outputTokens",
  "reasoningOutputTokens",
  "totalTokens",
  "totalCostUsd",
  "totalCredits",
  "contextUsedTokens",
  "contextWindowTokens",
  "contextUsagePercent",
  "cacheHitRatePercent",
  "sessionCacheHitRatePercent",
  "outputTokensPerSecond",
  "sessionOutputTokensPerSecond",
  "timeToFirstOutputMs",
  "latestRequestTimeToFirstOutputMs",
]);

const WORKBENCH_ICON_SVG =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">' +
      '<rect x="2.5" y="3" width="19" height="18" rx="4" fill="#2563eb" fill-opacity="0.12" stroke="#2563eb" stroke-width="1.7"/>' +
      '<path d="M6.5 7.5h11M6.5 12h11M6.5 16.5h7" stroke="#2563eb" stroke-width="1.8" stroke-linecap="round"/>' +
      '<circle cx="7" cy="7.5" r="1.2" fill="#16a34a"/>' +
      '<circle cx="7" cy="12" r="1.2" fill="#d97706"/>' +
      '<circle cx="7" cy="16.5" r="1.2" fill="#60a5fa"/>' +
    "</svg>",
  );

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function clean(value, fallback = "") {
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim();
  return text || fallback;
}

function nonNegativeNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function formatInteger(value) {
  const number = nonNegativeNumber(value);
  return number === undefined ? "—" : Math.round(number).toLocaleString("zh-CN");
}

function formatPercent(value) {
  const number = nonNegativeNumber(value);
  return number === undefined ? "—" : `${number.toFixed(number >= 10 ? 1 : 2)}%`;
}

function formatDuration(value) {
  const number = nonNegativeNumber(value);
  if (number === undefined) return "—";
  return number >= 1000 ? `${(number / 1000).toFixed(number >= 10_000 ? 0 : 1)} s` : `${Math.round(number)} ms`;
}

function truncateText(value, limit = 120) {
  const text = clean(value).replace(/\s+/gu, " ");
  const points = Array.from(text);
  return points.length <= limit ? text : `${points.slice(0, Math.max(0, limit - 1)).join("")}…`;
}

function normalizeUsageSnapshot(value) {
  const source = value?.usage ?? value;
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const usage = {};
  for (const key of USAGE_NUMBER_FIELDS) {
    const number = nonNegativeNumber(source[key]);
    if (number !== undefined) usage[key] = number;
  }
  return Object.keys(usage).length ? usage : null;
}

function usagePercent(usage) {
  const explicit = nonNegativeNumber(usage?.contextUsagePercent);
  if (explicit !== undefined) return explicit;
  const used = nonNegativeNumber(usage?.contextUsedTokens);
  const capacity = nonNegativeNumber(usage?.contextWindowTokens);
  return used !== undefined && capacity ? (used / capacity) * 100 : undefined;
}

function normalizeSession(raw, fallbackId = "") {
  if (!raw && !fallbackId) return null;
  const value = raw?.thread ?? raw ?? {};
  const id = clean(value.id ?? value.threadId ?? value.sessionId ?? raw?.threadId ?? raw?.sessionId, fallbackId);
  if (!id) return null;
  const harness = value.harness ?? raw?.harness ?? {};
  return {
    id,
    title: clean(value.title ?? value.name ?? raw?.title ?? raw?.name, id),
    harness: clean(harness.name ?? value.harnessName ?? value.harnessId ?? raw?.harnessName ?? raw?.harnessId),
    cwd: clean(value.cwd ?? raw?.cwd),
    usage: value.usage ?? raw?.usage ?? null,
  };
}

function normalizeParams(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
}

function stripHtmlText(value) {
  return clean(String(value ?? "").replace(/<[^>]*>/gu, " ").replace(/\s+/gu, " "));
}

function councilConclusionText(topic, report = null) {
  const reportText = clean(report?.markdown_content) || stripHtmlText(report?.html_content);
  if (reportText) return reportText.slice(0, 12_000);
  const sections = [];
  for (const agenda of Array.isArray(topic?.agendas) ? topic.agendas : []) {
    const summary = clean(agenda?.conclusion_summary);
    const points = (Array.isArray(agenda?.conclusion_key_points) ? agenda.conclusion_key_points : [])
      .map((item) => clean(item)).filter(Boolean);
    const disagreements = (Array.isArray(agenda?.open_disagreements) ? agenda.open_disagreements : [])
      .map((item) => clean(item)).filter(Boolean);
    if (!summary && !points.length && !disagreements.length) continue;
    sections.push([
      `## ${clean(agenda?.title, "议程结论")}`,
      summary ? `结论：${summary}` : "",
      points.length ? `关键点：\n${points.map((item) => `- ${item}`).join("\n")}` : "",
      disagreements.length ? `待决分歧：\n${disagreements.map((item) => `- ${item}`).join("\n")}` : "",
    ].filter(Boolean).join("\n"));
  }
  return sections.join("\n\n").slice(0, 12_000);
}

function topicUpdatedAt(topic) {
  return clean(topic?.updated_at ?? topic?.updatedAt ?? topic?.created_at ?? topic?.createdAt);
}

function topicIdFromParams(params) {
  return clean(params?.topicId ?? params?.activeTopicId ?? params?.fiTopicId);
}

function createUsageTile(doc, key, label) {
  const tile = element(doc, "div", "fi-wb-metric");
  tile.dataset.fiWbMetric = key;
  const title = element(doc, "span", "fi-wb-metric-label", label);
  const value = element(doc, "strong", "fi-wb-metric-value", "—");
  const note = element(doc, "small", "fi-wb-metric-note", "等待会话");
  tile.append(title, value, note);
  return { tile, label: title, value, note };
}

async function readHostUsage(doc, threadId, signal) {
  const fetcher = doc.defaultView?.fetch?.bind(doc.defaultView) ?? globalThis.fetch;
  if (typeof fetcher !== "function") throw new Error("当前环境没有同源读取能力");
  const response = await fetcher("/api/ch/v1/rpc", {
    method: "POST",
    credentials: "same-origin",
    mode: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ method: "codexhost/thread/usage/inspect", params: { threadId } }),
    signal,
  });
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(response.ok ? "宿主返回的用量数据无法读取" : `宿主用量接口返回 HTTP ${response.status}`);
  }
  if (!response.ok) {
    const reason = clean(body?.error?.message ?? body?.error, `HTTP ${response.status}`);
    throw new Error(`宿主用量接口返回 HTTP ${response.status}：${reason}`);
  }
  const result = body?.result ?? body;
  if (clean(result?.threadId) && clean(result.threadId) !== threadId) {
    throw new Error("宿主返回的会话身份与当前会话不一致");
  }
  return normalizeUsageSnapshot(result?.usage);
}

const ROOM_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

async function rpcPost(doc, method, params, signal) {
  const fetcher = doc.defaultView?.fetch?.bind(doc.defaultView) ?? globalThis.fetch;
  if (typeof fetcher !== "function") throw new Error("当前环境没有同源读取能力");
  const response = await fetcher("/api/ch/v1/rpc", {
    method: "POST",
    credentials: "same-origin",
    mode: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ method, params }),
    signal,
  });
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(response.ok ? "宿主返回的数据无法读取" : `宿主接口返回 HTTP ${response.status}`);
  }
  if (!response.ok) {
    const reason = clean(body?.error?.message ?? body?.error, `HTTP ${response.status}`);
    throw new Error(`宿主接口返回 HTTP ${response.status}：${reason}`);
  }
  return body?.result ?? body;
}

function visibleGroupRoomId(doc) {
  const host = doc.querySelector?.("[data-group-chat-page]");
  const roomId = clean(host?.getAttribute?.("data-group-chat-page"));
  return ROOM_ID_PATTERN.test(roomId) ? roomId : "";
}

async function readGroupUsage(doc, roomId, signal) {
  const result = await rpcPost(doc, "codexhost/groups/usage/inspect", { roomId }, signal);
  const members = Array.isArray(result?.members) ? result.members : [];
  const rows = members
    .map((member) => ({
      memberId: clean(member?.memberId),
      harnessId: clean(member?.harnessId),
      usage: normalizeUsageSnapshot(member?.usage),
    }))
    .filter((member) => member.usage);
  const sum = (field) => {
    const values = rows.map((row) => nonNegativeNumber(row.usage?.[field])).filter((value) => value !== undefined);
    return values.length ? values.reduce((total, value) => total + value, 0) : undefined;
  };
  let bestContext = null;
  for (const row of rows) {
    const percent = usagePercent(row.usage);
    if (!bestContext || (percent ?? -1) > (bestContext.percent ?? -1)) {
      bestContext = { ...row, percent };
    }
  }
  const inputTokens = sum("inputTokens");
  const cachedInputTokens = sum("cachedInputTokens");
  const outputTokens = sum("outputTokens");
  const totalTokens = sum("totalTokens");
  const usage = rows.length
    ? {
        ...(inputTokens === undefined ? {} : { inputTokens }),
        ...(cachedInputTokens === undefined ? {} : { cachedInputTokens }),
        ...(outputTokens === undefined ? {} : { outputTokens }),
        ...(totalTokens === undefined ? {} : { totalTokens }),
        ...(inputTokens && cachedInputTokens !== undefined
          ? { cacheHitRatePercent: Math.min(100, (cachedInputTokens / inputTokens) * 100) }
          : {}),
        ...(bestContext?.usage?.contextUsedTokens === undefined ? {} : { contextUsedTokens: bestContext.usage.contextUsedTokens }),
        ...(bestContext?.usage?.contextWindowTokens === undefined ? {} : { contextWindowTokens: bestContext.usage.contextWindowTokens }),
        ...(bestContext?.percent === undefined ? {} : { contextUsagePercent: bestContext.percent }),
        ...(bestContext?.usage?.latestRequestTimeToFirstOutputMs === undefined ? {} : { latestRequestTimeToFirstOutputMs: bestContext.usage.latestRequestTimeToFirstOutputMs }),
        ...(bestContext?.usage?.timeToFirstOutputMs === undefined ? {} : { timeToFirstOutputMs: bestContext.usage.timeToFirstOutputMs }),
      }
    : null;
  return {
    usage,
    memberCount: members.length,
    memberUsageCount: rows.length,
    roomId,
    bestHarnessId: clean(bestContext?.harnessId),
  };
}

export function activateCombinedWorkbench(api, options = {}) {
  const rightSidebar = api?.rightSidebar;
  if (!rightSidebar || typeof rightSidebar.registerTab !== "function") {
    return { open: () => false, dispose: () => {} };
  }

  const getAlthingTab = typeof options.getAlthingTab === "function" ? options.getAlthingTab : () => null;
  const getBoardTab = typeof options.getBoardTab === "function" ? options.getBoardTab : () => null;

  const dispose = rightSidebar.registerTab({
    id: WORKBENCH_TAB_ID,
    title: { en: "Four-in-One Workbench", "zh-CN": "四合一工作台" },
    description: {
      en: "Session usage, The Althing and the group task board in one right-sidebar workspace",
      "zh-CN": "在右侧栏一页查看会话用量、议事厅和原群聊任务板",
    },
    icon: WORKBENCH_ICON_SVG,
    keepMounted: true,
    showInGuide: true,
    pinInStrip: true,
    render(container, context = {}) {
      const doc = container.ownerDocument;
      const uid = Math.random().toString(36).slice(2);
      const shell = element(doc, "section", "fi-wb-shell");
      shell.dataset.fiWorkbench = "";
      shell.setAttribute("aria-label", "四合一工作台");

      const usageSection = element(doc, "section", "fi-wb-usage");
      usageSection.dataset.fiWbSection = "usage";
      const usageHead = element(doc, "header", "fi-wb-section-head");
      const usageHeading = element(doc, "div", "fi-wb-heading-copy");
      const usageTitle = element(doc, "h2", "fi-wb-title", "当前会话 Token 用量");
      usageHeading.append(
        element(doc, "span", "fi-wb-kicker", "会话上下文洞察"),
        usageTitle,
      );
      const usageActions = element(doc, "div", "fi-wb-action-row");
      const usageEnhance = element(doc, "button", "fi-wb-quiet-button", "带进增强");
      usageEnhance.type = "button";
      usageEnhance.setAttribute("aria-label", "把当前范围用量摘要带进 Prompt++ 本地预览");
      const usageCouncil = element(doc, "button", "fi-wb-quiet-button", "带进议会");
      usageCouncil.type = "button";
      usageCouncil.setAttribute("aria-label", "把当前范围用量摘要带进中部议事厅议题");
      const usageRefresh = element(doc, "button", "fi-wb-quiet-button", "刷新");
      usageRefresh.type = "button";
      usageRefresh.setAttribute("aria-label", "刷新当前会话用量");
      usageActions.append(usageEnhance, usageCouncil, usageRefresh);
      usageHead.append(usageHeading, usageActions);
      const usageSession = element(doc, "p", "fi-wb-session", "正在识别当前会话…");
      const usageMeter = element(doc, "div", "fi-wb-meter");
      usageMeter.setAttribute("role", "progressbar");
      usageMeter.setAttribute("aria-label", "上下文窗口占用");
      usageMeter.setAttribute("aria-valuemin", "0");
      usageMeter.setAttribute("aria-valuemax", "100");
      usageMeter.setAttribute("aria-valuenow", "0");
      const usageMeterFill = element(doc, "span", "fi-wb-meter-fill");
      usageMeter.append(usageMeterFill);
      const usageGrid = element(doc, "div", "fi-wb-metric-grid");
      const usageTiles = {
        context: createUsageTile(doc, "context", "上下文"),
        total: createUsageTile(doc, "total", "累计 Token"),
        cache: createUsageTile(doc, "cache", "缓存命中"),
        io: createUsageTile(doc, "io", "输入 / 输出"),
      };
      usageGrid.append(...Object.values(usageTiles).map((tile) => tile.tile));
      const usageStatus = element(doc, "p", "fi-wb-status", "等待当前会话数据");
      usageStatus.setAttribute("role", "status");
      usageStatus.setAttribute("aria-live", "polite");
      const usageActionStatus = element(doc, "p", "fi-wb-status fi-wb-action-status", "可把当前范围摘要带入 Prompt++ 或议事厅。");
      usageActionStatus.setAttribute("role", "status");
      usageActionStatus.setAttribute("aria-live", "polite");
      const usagePreview = element(doc, "pre", "fi-wb-bridge-preview");
      usagePreview.hidden = true;
      usagePreview.dataset.fiWbUsagePreview = "";
      usageSection.append(usageHead, usageSession, usageMeter, usageGrid, usageStatus, usageActionStatus, usagePreview);

      const councilSection = element(doc, "section", "fi-wb-council");
      councilSection.dataset.fiWbSection = "council";
      const councilHead = element(doc, "header", "fi-wb-section-head");
      const councilHeading = element(doc, "div", "fi-wb-heading-copy");
      councilHeading.append(
        element(doc, "span", "fi-wb-kicker", "议事厅"),
        element(doc, "h2", "fi-wb-title", "多 Agent 会议"),
      );
      const councilActions = element(doc, "div", "fi-wb-action-row");
      const councilConvertTask = element(doc, "button", "fi-wb-quiet-button", "结论转任务");
      councilConvertTask.type = "button";
      councilConvertTask.setAttribute("aria-label", "把当前议事厅最终报告摘要创建为任务卡");
      const councilExpand = element(doc, "button", "fi-wb-quiet-button", "放大");
      councilExpand.type = "button";
      councilExpand.setAttribute("aria-expanded", "false");
      councilExpand.setAttribute("aria-controls", `fi-wb-council-${uid}`);
      const councilToggle = element(doc, "button", "fi-wb-quiet-button", "收起");
      councilToggle.type = "button";
      councilToggle.setAttribute("aria-expanded", "true");
      councilToggle.setAttribute("aria-controls", `fi-wb-council-${uid}`);
      councilActions.append(councilConvertTask, councilExpand, councilToggle);
      councilHead.append(councilHeading, councilActions);
      const councilContextLine = element(doc, "p", "fi-wb-context-line", "可直接在下方发起会议，或从任务详情带入议题。");
      const councilActionStatus = element(doc, "p", "fi-wb-status fi-wb-action-status", "报告完成后可把结论转为任务卡。");
      councilActionStatus.setAttribute("role", "status");
      councilActionStatus.setAttribute("aria-live", "polite");
      const councilFrame = element(doc, "div", "fi-wb-council-frame");
      councilFrame.id = `fi-wb-council-${uid}`;
      councilFrame.dataset.fiWbCouncil = "";
      councilSection.append(councilHead, councilContextLine, councilActionStatus, councilFrame);

      const boardSection = element(doc, "section", "fi-wb-board");
      boardSection.dataset.fiWbSection = "board";
      const boardHead = element(doc, "header", "fi-wb-board-head");
      const boardHeading = element(doc, "div", "fi-wb-heading-copy");
      boardHeading.append(
        element(doc, "span", "fi-wb-kicker", "群聊任务板"),
        element(doc, "h2", "fi-wb-title", "任务、派发与产物"),
      );
      boardHead.append(boardHeading);
      const boardFrame = element(doc, "div", "fi-wb-board-frame");
      boardFrame.dataset.fiWbBoard = "";
      boardSection.append(boardHead, boardFrame);

      shell.append(usageSection, councilSection, boardSection);
      container.replaceChildren(shell);

      let disposed = false;
      let contextRoomId = clean(
        context.roomId ??
        context.groupId ??
        context.room?.roomId ??
        context.room?.id ??
        context.session?.roomId ??
        context.session?.groupId,
      );
      if (!ROOM_ID_PATTERN.test(contextRoomId)) contextRoomId = "";
      let activeRoomId = contextRoomId;
      let activeSession = activeRoomId ? null : normalizeSession(context.session, clean(context.sessionId));
      let activeUsageMeta = null;
      let usageAbort = null;
      let usageTicket = 0;
      let activeUsage = normalizeUsageSnapshot(activeSession?.usage);

      function setUsageStatus(kind, message) {
        shell.dataset.fiWbUsage = kind;
        usageStatus.textContent = message;
        usageRefresh.disabled = kind === "loading";
      }

      function clearUsageBridgePreview(message = "可把当前范围摘要带入 Prompt++ 或议事厅。") {
        usagePreview.hidden = true;
        usagePreview.textContent = "";
        shell.dataset.fiWbUsagePreview = "";
        shell.dataset.fiWbUsagePreviewHasSummary = "";
        usageActionStatus.textContent = message;
      }

      function renderUsage() {
        const groupMode = Boolean(activeRoomId);
        const summary = groupMode
          ? `当前群聊 · 已读取 ${activeUsageMeta?.memberUsageCount ?? 0}/${activeUsageMeta?.memberCount ?? 0} 位成员用量`
          : activeSession
            ? [activeSession.title, activeSession.harness].filter(Boolean).join(" · ")
            : "当前没有可用会话";
        usageTitle.textContent = groupMode ? "群聊成员 Token 用量" : "当前会话 Token 用量";
        usageSession.textContent = summary;
        shell.dataset.fiWbScope = groupMode ? "group" : "session";
        shell.dataset.fiWbRoomId = activeRoomId;
        shell.dataset.fiWbSessionId = activeSession?.id ?? "";

        const percent = usagePercent(activeUsage);
        const bounded = percent === undefined ? 0 : Math.max(0, Math.min(100, percent));
        usageMeterFill.style.width = `${bounded}%`;
        usageMeter.setAttribute("aria-valuenow", String(Math.round(bounded)));

        usageTiles.context.label.textContent = groupMode ? "最高上下文" : "上下文";
        usageTiles.context.value.textContent = activeUsage?.contextUsedTokens !== undefined || activeUsage?.contextWindowTokens !== undefined
          ? `${formatInteger(activeUsage?.contextUsedTokens)} / ${formatInteger(activeUsage?.contextWindowTokens)}`
          : "—";
        usageTiles.context.note.textContent = percent === undefined
          ? "上下文窗口"
          : groupMode
            ? `${formatPercent(percent)} · ${activeUsageMeta?.bestHarnessId || "最高占用"}`
            : `${formatPercent(percent)} 已用`;

        usageTiles.total.label.textContent = groupMode ? "累计 Token" : "累计 Token";
        usageTiles.total.value.textContent = formatInteger(activeUsage?.totalTokens);
        usageTiles.total.note.textContent = activeUsage?.totalTokens === undefined
          ? groupMode ? "成员合计" : "本会话累计"
          : groupMode ? `${activeUsageMeta?.memberUsageCount ?? 0} 位成员合计` : "宿主真实读数";

        const cachePercent = activeUsage?.cacheHitRatePercent ?? activeUsage?.sessionCacheHitRatePercent;
        usageTiles.cache.value.textContent = formatPercent(cachePercent);
        usageTiles.cache.note.textContent = activeUsage?.cachedInputTokens === undefined
          ? groupMode ? "成员加权" : "缓存读取"
          : `${groupMode ? "加权 · " : ""}读取 ${formatInteger(activeUsage.cachedInputTokens)}`;

        usageTiles.io.value.textContent = activeUsage?.inputTokens !== undefined || activeUsage?.outputTokens !== undefined
          ? `${formatInteger(activeUsage?.inputTokens)} / ${formatInteger(activeUsage?.outputTokens)}`
          : "—";
        usageTiles.io.note.textContent = groupMode ? "成员合计 Token" : "Token";
        const hasUsage = Boolean(activeUsage && Object.keys(activeUsage).length);
        usageEnhance.disabled = !hasUsage;
        usageCouncil.disabled = !hasUsage;
      }

      function syncUsageScope(value) {
        const scopeId = clean(value);
        const nextRoomId = ROOM_ID_PATTERN.test(scopeId) ? scopeId : "";
        const nextSession = !nextRoomId && scopeId.startsWith("session:")
          ? normalizeSession(null, scopeId.slice("session:".length))
          : null;
        if (nextRoomId === activeRoomId && (nextSession?.id ?? "") === (activeSession?.id ?? "")) return;
        activeRoomId = nextRoomId;
        activeSession = nextSession;
        activeUsageMeta = null;
        activeUsage = null;
        clearUsageBridgePreview();
        void loadUsage();
      }

      async function loadUsage() {
        usageAbort?.abort();
        usageAbort = null;
        const ticket = ++usageTicket;

        if (!activeRoomId && (!activeSession?.id || activeSession.id.startsWith("draft-"))) {
          const visibleRoomId = visibleGroupRoomId(doc);
          if (visibleRoomId) {
            activeRoomId = visibleRoomId;
            activeSession = null;
          }
        }

        activeUsageMeta = null;
        activeUsage = normalizeUsageSnapshot(activeSession?.usage);
        renderUsage();

        if (!activeRoomId && !activeSession?.id) {
          activeUsage = null;
          renderUsage();
          setUsageStatus("idle", "当前没有可用会话。");
          return;
        }

        const controller = new AbortController();
        usageAbort = controller;

        if (activeRoomId) {
          setUsageStatus("loading", "正在从 CodexHost 只读接口读取当前群聊成员用量…");
          try {
            const group = await readGroupUsage(doc, activeRoomId, controller.signal);
            if (disposed || controller.signal.aborted || ticket !== usageTicket) return;
            activeUsageMeta = group;
            activeUsage = group.usage;
            renderUsage();
            if (!group.usage) {
              setUsageStatus(
                "empty",
                group.memberCount
                  ? `宿主暂未返回这 ${group.memberCount} 位成员的 Token 用量快照。`
                  : "当前群聊暂未返回成员用量快照。",
              );
              return;
            }
            setUsageStatus(
              "ready",
              `${group.memberUsageCount}/${group.memberCount} 位成员有用量 · 更新于 ${new Date().toLocaleTimeString("zh-CN", { hour12: false })}`,
            );
          } catch (error) {
            if (disposed || controller.signal.aborted || ticket !== usageTicket) return;
            activeUsage = null;
            renderUsage();
            setUsageStatus("error", `暂不可用：${clean(error?.message, "群聊用量读取失败")}`);
          } finally {
            if (ticket === usageTicket) usageAbort = null;
          }
          return;
        }

        setUsageStatus("loading", "正在从 CodexHost 只读接口读取当前会话用量…");
        try {
          const usage = await readHostUsage(doc, activeSession.id, controller.signal);
          if (disposed || controller.signal.aborted || ticket !== usageTicket) return;
          activeUsage = usage;
          renderUsage();
          if (!usage) {
            setUsageStatus("empty", "宿主暂未返回当前会话的用量快照。");
            return;
          }
          const latency = usage.latestRequestTimeToFirstOutputMs ?? usage.timeToFirstOutputMs;
          const details = [
            latency === undefined ? "" : `首字延迟 ${formatDuration(latency)}`,
            `更新于 ${new Date().toLocaleTimeString("zh-CN", { hour12: false })}`,
          ].filter(Boolean);
          setUsageStatus("ready", details.join(" · "));
        } catch (error) {
          if (disposed || controller.signal.aborted || ticket !== usageTicket) return;
          activeUsage = null;
          renderUsage();
          setUsageStatus("error", `暂不可用：${clean(error?.message, "宿主用量读取失败")}`);
        } finally {
          if (ticket === usageTicket) usageAbort = null;
        }
      }

      function currentUsageSummary() {
        if (!activeUsage) return "";
        const percent = usagePercent(activeUsage);
        const cachePercent = activeUsage.cacheHitRatePercent ?? activeUsage.sessionCacheHitRatePercent;
        const latency = activeUsage.latestRequestTimeToFirstOutputMs ?? activeUsage.timeToFirstOutputMs;
        const scope = activeRoomId
          ? `当前群聊（${activeUsageMeta?.memberUsageCount ?? 0}/${activeUsageMeta?.memberCount ?? 0} 位成员有用量）`
          : `当前会话：${activeSession?.title || activeSession?.id || "未命名"}`;
        return truncateText([
          `范围：${scope}`,
          activeUsage.contextUsedTokens === undefined && activeUsage.contextWindowTokens === undefined
            ? ""
            : `最高上下文 ${formatInteger(activeUsage.contextUsedTokens)} / ${formatInteger(activeUsage.contextWindowTokens)}（${formatPercent(percent)}）`,
          activeUsage.totalTokens === undefined ? "" : `累计 ${formatInteger(activeUsage.totalTokens)} Token`,
          activeUsage.inputTokens === undefined && activeUsage.outputTokens === undefined
            ? ""
            : `输入/输出 ${formatInteger(activeUsage.inputTokens)} / ${formatInteger(activeUsage.outputTokens)} Token`,
          cachePercent === undefined ? "" : `缓存命中 ${formatPercent(cachePercent)}`,
          latency === undefined ? "" : `首字延迟 ${formatDuration(latency)}`,
        ].filter(Boolean).join("；"), 340);
      }

      async function bringUsageToEnhancement() {
        const summary = currentUsageSummary();
        if (!summary) {
          usageActionStatus.textContent = "当前范围暂无可带入的真实用量。";
          return;
        }
        usageEnhance.disabled = true;
        usageActionStatus.textContent = "正在生成 Prompt++ 本地预览…";
        try {
          const result = await api.backend.invoke("previewTrial", {
            draft: "请结合当前会话的真实用量摘要，给出下一步最值得继续或优化的方向。",
            template: { kind: "default" },
            evidence: [{ role: "assistant", text: summary }],
          });
          if (!result?.ok) throw new Error(result?.error || "Prompt++ 未配置或暂不可用");
          const request = result?.request ?? result?.audit?.request;
          if (!request) throw new Error("Prompt++ 未返回预览请求正文");
          usagePreview.textContent = JSON.stringify(request, null, 2);
          usagePreview.hidden = false;
          shell.dataset.fiWbUsagePreview = "ready";
          shell.dataset.fiWbUsagePreviewHasSummary = JSON.stringify(request).includes(summary) ? "true" : "false";
          usageActionStatus.textContent = "已把用量摘要带入 Prompt++ 本地预览；未调用模型。";
        } catch (error) {
          usagePreview.hidden = true;
          shell.dataset.fiWbUsagePreview = "error";
          usageActionStatus.textContent = `带进增强失败：${clean(error?.message, "Prompt++ 暂不可用")}`;
        } finally {
          usageEnhance.disabled = !currentUsageSummary();
        }
      }

      async function bringUsageToCouncil() {
        const summary = currentUsageSummary();
        if (!summary) {
          usageActionStatus.textContent = "当前范围暂无可带入的真实用量。";
          return;
        }
        councilParams = normalizeParams({
          althingMode: true,
          commandTopic: [
            "请围绕当前会话/群聊的真实用量继续议事：",
            summary,
            "请判断接下来最值得继续、收敛或优化的方向。提交前仍由我确认。",
          ].join("\n"),
          fiUsageSummary: summary,
          fiUsageMode: activeRoomId ? "group" : "session",
          ...(activeRoomId ? { fiUsageRoomId: activeRoomId } : {}),
        });
        councilTopicId = "";
        setCouncilCollapsed(false);
        updateCouncilContext();
        mountCouncil();
        councilActionStatus.textContent = "已把用量摘要带入中部议事厅；尚未提交会议。";
        usageActionStatus.textContent = "已把用量摘要带入中部议事厅；尚未提交会议。";
        try {
          await rightSidebar.openTab?.(WORKBENCH_TAB_ID, { params: councilParams });
        } catch {}
      }

      usageEnhance.addEventListener("click", () => void bringUsageToEnhancement(), { signal: context.signal });
      usageCouncil.addEventListener("click", () => void bringUsageToCouncil(), { signal: context.signal });
      usageRefresh.addEventListener("click", () => void loadUsage(), { signal: context.signal });
      const stopSession = typeof context.onSessionChange === "function"
        ? context.onSessionChange((nextSession) => {
            const nextRoomId = clean(
              nextSession?.roomId ??
              nextSession?.groupId ??
              nextSession?.room?.roomId ??
              nextSession?.room?.id,
            );
            if (ROOM_ID_PATTERN.test(nextRoomId)) {
              activeRoomId = nextRoomId;
              activeSession = null;
            } else {
              activeRoomId = "";
              activeSession = normalizeSession(nextSession, clean(context.sessionId));
            }
            activeUsageMeta = null;
            activeUsage = null;
            clearUsageBridgePreview();
            void loadUsage();
          })
        : null;

      let councilParams = normalizeParams(context.params);
      let councilTopicId = topicIdFromParams(councilParams);
      let councilAbort = null;
      let councilCleanup = null;
      let councilCollapsed = false;
      let councilExpanded = false;
      let lastCouncilContextKey = "";

      function setCouncilExpanded(next) {
        councilExpanded = Boolean(next);
        if (councilExpanded) {
          councilCollapsed = false;
          councilSection.classList.remove("is-collapsed");
          councilToggle.textContent = "收起";
          councilToggle.setAttribute("aria-expanded", "true");
        }
        shell.classList.toggle("is-council-expanded", councilExpanded);
        councilExpand.textContent = councilExpanded ? "还原" : "放大";
        councilExpand.setAttribute("aria-expanded", councilExpanded ? "true" : "false");
      }

      function setCouncilCollapsed(next) {
        councilCollapsed = Boolean(next);
        if (councilCollapsed && councilExpanded) {
          councilExpanded = false;
          shell.classList.remove("is-council-expanded");
          councilExpand.textContent = "放大";
          councilExpand.setAttribute("aria-expanded", "false");
        }
        councilSection.classList.toggle("is-collapsed", councilCollapsed);
        councilToggle.textContent = councilCollapsed ? "展开" : "收起";
        councilToggle.setAttribute("aria-expanded", councilCollapsed ? "false" : "true");
      }

      function updateCouncilContext() {
        const line = truncateText(
          councilParams.commandTopic ?? councilParams.convenePrompt ?? councilParams.topic ?? "",
          150,
        );
        councilContextLine.textContent = line
          ? `当前带入：${line}`
          : "可直接在下方发起会议，或从任务详情带入议题。";
        const nextKey = [
          clean(councilParams.fiTaskId),
          clean(councilParams.fiCouncilMarker),
          clean(councilParams.fiUsageSummary).slice(0, 80),
          line,
        ].join("|");
        if (nextKey !== lastCouncilContextKey) {
          lastCouncilContextKey = nextKey;
          shell.dataset.fiWbCouncilTask = "";
          if (clean(councilParams.fiTaskId)) {
            councilActionStatus.textContent = `任务 ${councilParams.fiTaskShortId ? `#${councilParams.fiTaskShortId}` : ""} 已带入中部议事厅；报告完成后可回填记录或转任务。`;
          } else if (clean(councilParams.fiUsageSummary)) {
            councilActionStatus.textContent = "用量摘要已带入中部议事厅；尚未提交会议。";
          } else {
            councilActionStatus.textContent = "报告完成后可把结论转为任务卡。";
          }
        }
      }

      function mountCouncil() {
        councilAbort?.abort();
        councilAbort = null;
        try {
          if (typeof councilCleanup === "function") councilCleanup();
        } catch {}
        councilCleanup = null;
        councilFrame.replaceChildren();
        updateCouncilContext();
        const tab = getAlthingTab();
        if (!tab || typeof tab.render !== "function") {
          councilFrame.append(element(doc, "p", "fi-wb-fallback", "议事厅入口暂未注册；请在完整工作台打开议事厅。"));
          return;
        }
        const controller = new AbortController();
        councilAbort = controller;
        try {
          const cleanup = tab.render(councilFrame, {
            signal: controller.signal,
            params: councilParams,
            onParamsChange(next) {
              if (!disposed) {
                councilParams = { ...councilParams, ...normalizeParams(next) };
                const topicId = topicIdFromParams(councilParams);
                if (topicId) councilTopicId = topicId;
                updateCouncilContext();
              }
              return () => {};
            },
            close() {
              if (typeof context.close === "function") context.close();
            },
          });
          if (typeof cleanup === "function") councilCleanup = cleanup;
        } catch (error) {
          councilFrame.replaceChildren(
            element(doc, "p", "fi-wb-fallback", `议事厅暂不可用：${clean(error?.message, "界面加载失败")}`),
          );
        }
      }

      councilFrame.addEventListener("althing:navigate", (event) => {
        const next = normalizeParams(event?.detail);
        if (!Object.keys(next).length) return;
        councilParams = { ...councilParams, ...next };
        const topicId = topicIdFromParams(next);
        if (topicId) councilTopicId = topicId;
        updateCouncilContext();
      }, { signal: context.signal });
      councilExpand.addEventListener("click", () => {
        setCouncilExpanded(!councilExpanded);
        if (councilExpanded) {
          requestAnimationFrame(() => councilSection.scrollIntoView({ block: "start", behavior: "smooth" }));
        }
      }, { signal: context.signal });
      councilToggle.addEventListener("click", () => setCouncilCollapsed(!councilCollapsed), { signal: context.signal });
      const stopParams = typeof context.onParamsChange === "function"
        ? context.onParamsChange((nextParams) => {
            councilParams = normalizeParams(nextParams);
            const topicId = topicIdFromParams(councilParams);
            if (topicId) councilTopicId = topicId;
            setCouncilCollapsed(false);
            mountCouncil();
          })
        : null;

      function currentBoardScopeId() {
        const selectValue = clean(boardFrame.querySelector("select[data-gtb-scope-select]")?.value);
        return clean(councilParams.fiTaskScopeId) || selectValue || "workspace:default";
      }

      async function resolveCouncilTopic() {
        const topicsRaw = await api.backend.invoke("althing/topics/list", { limit: 500 });
        const topics = Array.isArray(topicsRaw) ? topicsRaw : Array.isArray(topicsRaw?.topics) ? topicsRaw.topics : [];
        const linkedTaskId = clean(councilParams.fiTaskId);
        const marker = clean(councilParams.fiCouncilMarker);
        if (linkedTaskId) {
          const linked = await api.backend.invoke("fi.records.list", { taskId: linkedTaskId });
          const links = Array.isArray(linked?.links) ? linked.links : [];
          const link = links.find((item) => clean(item?.topicId)) || links.find((item) => clean(item?.marker) === marker);
          if (link?.topicId) {
            const found = topics.find((item) => clean(item?.id) === clean(link.topicId));
            if (found) return found;
          }
          throw new Error("这条任务关联的议会还没有产出可转换的最终报告");
        }
        if (councilTopicId) {
          const found = topics.find((item) => clean(item?.id) === councilTopicId);
          if (found) return found;
        }
        if (marker) {
          const found = topics.find((item) => JSON.stringify(item).includes(marker));
          if (found) return found;
        }
        const reported = topics
          .filter((item) => clean(item?.final_report_id) || item?.has_final_report === true)
          .sort((a, b) => topicUpdatedAt(b).localeCompare(topicUpdatedAt(a)));
        if (reported[0]) return reported[0];
        throw new Error("议事厅还没有可转换的最终报告");
      }

      async function readCouncilConclusion(topic) {
        let report = null;
        const reportId = clean(topic?.final_report_id ?? topic?.finalReportId);
        if (reportId) {
          const response = await api.backend.invoke("althing/reports/get", {
            topicId: topic.id,
            reportId,
            locale: "zh-CN",
          });
          report = response?.report ?? response;
        }
        let conclusion = councilConclusionText(topic, report);
        if (!conclusion && topic?.id) {
          try {
            const full = await api.backend.invoke("althing/topics/get", {
              topicId: topic.id,
              includeDispatchContributions: false,
            });
            if (full && !full.downloadId) conclusion = councilConclusionText(full, report);
          } catch {}
        }
        return { report, conclusion };
      }

      async function convertCouncilToTask() {
        if (councilConvertTask.disabled) return;
        councilConvertTask.disabled = true;
        councilActionStatus.textContent = "正在读取当前议会的最终报告…";
        shell.dataset.fiWbCouncilTask = "working";
        try {
          const topic = await resolveCouncilTopic();
          const { conclusion } = await readCouncilConclusion(topic);
          if (!conclusion) throw new Error("当前议会没有最终报告或议程结论");
          const scopeId = currentBoardScopeId();
          const marker = `topicId=${clean(topic.id)}`;
          const boardResult = await api.backend.invoke("board.get", { scopeId });
          const tasks = Array.isArray(boardResult?.board?.tasks)
            ? boardResult.board.tasks
            : Array.isArray(boardResult?.tasks)
              ? boardResult.tasks
              : [];
          const existing = tasks.find((task) => clean(task?.detail).includes(marker));
          if (existing) {
            councilActionStatus.textContent = `该议会结论已经转成任务 #${clean(existing.shortId || existing.id)}，没有重复创建。`;
            shell.dataset.fiWbCouncilTask = "existing";
            shell.dataset.fiWbCreatedTaskId = clean(existing.id);
            return;
          }
          const created = await api.backend.invoke("task.create", {
            scopeId,
            title: truncateText(`议会结论：${clean(topic.title, "未命名议题")}`, 120),
            status: "todo",
            priority: "normal",
            assignee: null,
            detail: `来源：议事厅\n${marker}\n\n${conclusion}`.slice(0, 20_000),
            progressNote: "由议事厅最终报告转建",
            actor: "human",
          });
          const task = created?.task ?? created?.item ?? null;
          councilActionStatus.textContent = task?.shortId
            ? `已创建任务 #${task.shortId}：${clean(task.title, "议会结论")}`
            : "已把议会结论创建为任务，任务板正在刷新。";
          shell.dataset.fiWbCouncilTask = "created";
          shell.dataset.fiWbCreatedTaskId = clean(task?.id);
          boardFrame.querySelector("[data-gtb-refresh]")?.click();
        } catch (error) {
          councilActionStatus.textContent = `结论转任务失败：${clean(error?.message, "无法读取议会报告")}`;
          shell.dataset.fiWbCouncilTask = "error";
        } finally {
          councilConvertTask.disabled = false;
        }
      }

      councilConvertTask.addEventListener("click", () => void convertCouncilToTask(), { signal: context.signal });

      let boardAbort = null;
      let boardCleanup = null;
      let boardScopeTimer = null;
      const boardTab = getBoardTab();
      if (!boardTab || typeof boardTab.render !== "function") {
        boardFrame.append(element(doc, "p", "fi-wb-fallback", "群聊任务板入口暂未注册。"));
      } else {
        boardAbort = new AbortController();
        boardFrame.addEventListener("change", (event) => {
          const select = event.target?.closest?.("select[data-gtb-scope-select]");
          if (select?.value) syncUsageScope(select.value);
        }, { signal: boardAbort.signal, capture: true });
        const boardContext = Object.create(context || {});
        Object.defineProperties(boardContext, {
          signal: { value: boardAbort.signal, enumerable: true },
          setTitle: { value: () => {}, enumerable: true },
          getCurrentUsage: { value: () => activeUsage, enumerable: true },
          onSessionChange: {
            value: (callback) => typeof context.onSessionChange === "function"
              ? context.onSessionChange(callback)
              : () => {},
            enumerable: true,
          },
        });
        try {
          const cleanup = boardTab.render(boardFrame, boardContext);
          if (typeof cleanup === "function") boardCleanup = cleanup;
        } catch (error) {
          boardFrame.replaceChildren(
            element(doc, "p", "fi-wb-fallback", `任务板暂不可用：${clean(error?.message, "界面加载失败")}`),
          );
        }
      }

      renderUsage();
      mountCouncil();
      setCouncilCollapsed(false);
      void loadUsage();
      boardScopeTimer = setTimeout(() => {
        if (disposed || activeRoomId) return;
        const select = boardFrame.querySelector("select[data-gtb-scope-select]");
        if (select?.value) syncUsageScope(select.value);
      }, 1200);

      function cleanup() {
        if (disposed) return;
        disposed = true;
        usageTicket += 1;
        if (boardScopeTimer !== null) clearTimeout(boardScopeTimer);
        boardScopeTimer = null;
        usageAbort?.abort();
        usageAbort = null;
        if (typeof stopSession === "function") stopSession();
        if (typeof stopParams === "function") stopParams();
        councilAbort?.abort();
        councilAbort = null;
        try {
          if (typeof councilCleanup === "function") councilCleanup();
        } catch {}
        boardAbort?.abort();
        boardAbort = null;
        try {
          if (typeof boardCleanup === "function") boardCleanup();
        } catch {}
        context.signal?.removeEventListener?.("abort", cleanup);
        container.replaceChildren();
      }

      context.signal?.addEventListener?.("abort", cleanup, { once: true });
      return cleanup;
    },
  });

  return {
    open(params) {
      if (api.signal?.aborted) return false;
      if (typeof rightSidebar.openTab !== "function") return false;
      return rightSidebar.openTab(WORKBENCH_TAB_ID, { params: normalizeParams(params) });
    },
    dispose,
  };
}
