import { VERSION } from "./version.mjs";

const CAPABILITIES = Object.freeze([
  { id: "council", name: "议事厅", state: "connected" },
  { id: "task-board", name: "群聊任务看板", state: "connected" },
  { id: "context-insights", name: "上下文洞察", state: "connected" },
  { id: "prompt-plus-plus", name: "Prompt++", state: "connected" },
]);

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function cleanText(value, fallback = "") {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") return value.trim() || fallback;
  return String(value);
}

function arrayFrom(value, key) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value[key])) return value[key];
  return [];
}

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

function nonNegativeNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function normalizeUsageSnapshot(value) {
  const source = value?.usage ?? value;
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const usage = {};
  for (const key of USAGE_NUMBER_FIELDS) {
    const number = nonNegativeNumber(source[key]);
    if (number !== undefined) usage[key] = number;
  }
  if (source.costSource === "publicPrice" || source.costSource === "native") usage.costSource = source.costSource;
  if (Array.isArray(source.unpricedModels)) {
    usage.unpricedModels = source.unpricedModels.filter((item) => typeof item === "string").slice(0, 100);
  }
  return Object.keys(usage).length ? usage : null;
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

function truncateCodePoints(value, limit) {
  const text = cleanText(value);
  if (limit <= 0) return "";
  const points = Array.from(text);
  return points.length <= limit ? text : `${points.slice(0, Math.max(0, limit - 1)).join("")}…`;
}

function usagePercent(usage) {
  const explicit = nonNegativeNumber(usage?.contextUsagePercent);
  if (explicit !== undefined) return explicit;
  const used = nonNegativeNumber(usage?.contextUsedTokens);
  const capacity = nonNegativeNumber(usage?.contextWindowTokens);
  return used !== undefined && capacity ? (used / capacity) * 100 : undefined;
}

function normalizeSession(raw) {
  const value = raw?.thread ?? raw ?? {};
  const harness = value.harness ?? raw?.harness ?? {};
  return {
    id: cleanText(value.id ?? value.threadId ?? value.sessionId ?? raw?.threadId ?? raw?.sessionId),
    title: cleanText(value.title ?? value.name ?? raw?.title ?? raw?.name, "未命名会话"),
    cwd: cleanText(value.cwd ?? raw?.cwd),
    harness: cleanText(harness.name ?? value.harnessName ?? value.harnessId ?? raw?.harnessName ?? raw?.harnessId, "宿主会话"),
    status: cleanText(value.status ?? value.state ?? raw?.status ?? raw?.state, "unknown"),
    updatedAt: value.updatedAt ?? raw?.updatedAt ?? null,
    usage: value.usage ?? raw?.usage ?? null,
  };
}

function normalizeCouncil(raw) {
  return {
    id: cleanText(raw?.id ?? raw?.topicId),
    title: cleanText(raw?.title ?? raw?.name ?? raw?.topicTitle, "未命名议会"),
    status: cleanText(raw?.status ?? raw?.state, "draft"),
    subtitle: cleanText(raw?.subtitle ?? raw?.summary),
    raw,
  };
}

function flattenTasks(value) {
  const groups = [];
  if (Array.isArray(value?.allTasks)) groups.push(...value.allTasks);
  else for (const key of ["needsHumanTasks", "queuedTasks", "activeTasks"]) groups.push(...arrayFrom(value?.[key]));
  const seen = new Set();
  const tasks = [];
  for (const raw of groups) {
    const item = raw?.task ?? raw?.item ?? raw;
    const id = cleanText(item?.id ?? item?.taskId ?? raw?.taskId);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    tasks.push({
      id,
      title: cleanText(item?.title ?? item?.name, "未命名任务"),
      status: cleanText(item?.status, "todo"),
      priority: cleanText(item?.priority, "normal"),
      assignee: cleanText(item?.assigneeName ?? item?.assignee ?? item?.owner, "未分配"),
      detail: cleanText(item?.detail ?? item?.description ?? item?.progressNote),
      scopeId: cleanText(raw?.scopeId ?? item?.scopeId ?? item?.roomId ?? item?.room_id),
      roomTitle: cleanText(raw?.roomTitle ?? item?.roomTitle),
      shortId: cleanText(item?.shortId ?? item?.short_id),
      updatedAt: cleanText(item?.updatedAt ?? raw?.updatedAt),
      createdAt: cleanText(item?.createdAt ?? raw?.createdAt),
      dispatchState: cleanText(item?.dispatchState, "none"),
      needsHuman: item?.needsHuman === true,
      raw,
    });
  }
  return tasks;
}

function flattenBoardTasks(value, scopeId = "") {
  return arrayFrom(value?.board?.tasks).map((item) => ({
    id: cleanText(item?.id ?? item?.taskId),
    title: cleanText(item?.title ?? item?.name, "未命名任务"),
    status: cleanText(item?.status, "todo"),
    priority: cleanText(item?.priority, "normal"),
    assignee: cleanText(item?.assigneeName ?? item?.assignee ?? item?.owner, "未分配"),
    detail: cleanText(item?.detail ?? item?.description ?? item?.progressNote),
    scopeId: cleanText(scopeId || item?.scopeId || item?.roomId),
    shortId: cleanText(item?.shortId ?? item?.short_id),
    raw: { task: item, scopeId },
  })).filter((item) => item.id);
}

function formatTaskStatus(value) {
  return ({
    todo: "待办",
    in_progress: "进行中",
    blocked: "阻塞",
    done: "已完成",
    cancelled: "已取消",
  })[value] ?? value;
}

function formatSessionStatus(value) {
  return ({ running: "运行中", waiting: "等待", idle: "空闲", completed: "已完成", cancelled: "已取消", unknown: "未知" })[value] ?? value;
}

function formatCouncilStatus(value) {
  return ({ draft: "草案", planning: "规划中", running: "进行中", completed: "已完成", archived: "已归档" })[value] ?? value;
}

function deepFind(root, predicate) {
  const seen = new Set();
  const visit = (node) => {
    if (!node || seen.has(node)) return null;
    seen.add(node);
    if (node.nodeType === 1 && predicate(node)) return node;
    for (const child of node.children ?? []) {
      const found = visit(child);
      if (found) return found;
    }
    if (node.shadowRoot) return visit(node.shadowRoot);
    return null;
  };
  return visit(root);
}

function deepFindButton(root, labels) {
  const wanted = new Set(labels);
  return deepFind(root, (node) => node.tagName === "BUTTON" &&
    wanted.has(cleanText(node.getAttribute("aria-label") || node.textContent)));
}

function setNativeTextValue(element, value) {
  const view = element.ownerDocument?.defaultView;
  const proto = element.tagName === "TEXTAREA" ? view?.HTMLTextAreaElement?.prototype : view?.HTMLInputElement?.prototype;
  const setter = proto ? Object.getOwnPropertyDescriptor(proto, "value")?.set : null;
  if (setter) setter.call(element, value);
  else element.value = value;
  element.dispatchEvent(new element.ownerDocument.defaultView.Event("input", { bubbles: true }));
  element.dispatchEvent(new element.ownerDocument.defaultView.Event("change", { bubbles: true }));
}

function delay(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", done);
      resolve();
    }
    signal?.addEventListener?.("abort", done, { once: true });
  });
}

function findHostButton(root, label) {
  const seen = new Set();
  const visit = (node) => {
    if (!node || seen.has(node)) return null;
    seen.add(node);
    for (const candidate of node.querySelectorAll?.("button") ?? []) {
      const text = cleanText(candidate.getAttribute("aria-label") || candidate.textContent);
      if (text === label || text.includes(label)) return candidate;
    }
    for (const candidate of node.querySelectorAll?.("*") ?? []) {
      if (candidate.shadowRoot) {
        const found = visit(candidate.shadowRoot);
        if (found) return found;
      }
    }
    return null;
  };
  return visit(root);
}

export function mount(root, api, options = {}) {
  const doc = root.ownerDocument;
  const controller = new AbortController();
  const signal = controller.signal;
  const shell = element(doc, "section", "wf-shell wf-page");
  const header = element(doc, "header", "wf-header");
  const brand = element(doc, "div", "wf-brand");
  brand.append(
    element(doc, "p", "wf-kicker", `CodexHost · ${VERSION}`),
    element(doc, "h1", "wf-title", "四合一工作台"),
    element(doc, "p", "wf-intro", "以任务为中心：让 Prompt++ 写清需求，让议事厅开会，把结论和会话用量自动记回任务。"),
  );
  const overview = element(doc, "div", "wf-overview");
  overview.append(
    element(doc, "strong", "wf-overview-number", `${CAPABILITIES.length}`),
    element(doc, "span", "wf-overview-label", "项能力挂在任务上"),
  );
  header.append(brand, overview);

  const actionbar = element(doc, "nav", "wf-actions");
  actionbar.setAttribute("aria-label", "工作流动作");
  const actionButtons = [
    ["task-new", "新建任务", "wf-action-primary"],
    ["refresh", "刷新任务", ""],
  ].map(([kind, label, className]) => {
    const button = element(doc, "button", `wf-action ${className}`.trim(), label);
    button.type = "button";
    button.dataset.action = kind;
    actionbar.append(button);
    return button;
  });
  const returnTaskButton = element(doc, "button", "wf-action", "← 返回任务");
  returnTaskButton.type = "button";
  returnTaskButton.hidden = true;
  returnTaskButton.addEventListener("click", () => {
    if (state.activeTask) openTask(state.activeTask);
  });
  const actionNote = element(doc, "span", "wf-action-note", "任务底座：所有能力都从任务发起");
  actionbar.append(returnTaskButton, actionNote);

  const layout = element(doc, "div", "wf-layout");
  const left = element(doc, "aside", "wf-left");
  left.setAttribute("aria-label", "工作流导航");
  const center = element(doc, "main", "wf-center");
  center.setAttribute("aria-label", "当前工作区");
  const right = element(doc, "aside", "wf-right");
  right.setAttribute("aria-label", "当前会话上下文");
  layout.append(left, center, right);
  shell.append(header, actionbar, layout);
  root.append(shell);

  const state = {
    sessions: [],
    councils: [],
    tasks: [],
    errors: {},
    loading: true,
    activeSession: null,
    activeTask: null,
    records: [],
    recordLinks: [],
    recordsStatus: "idle",
    recordError: "",
    selectedKind: null,
    selectedId: null,
    mode: "empty",
    contextMessage: "",
    usage: null,
    usageStatus: "idle",
    usageError: "",
    usageUpdatedAt: null,
  };
  let centerCleanup = null;
  let centerTimer = null;
  let centerGeneration = 0;
  let usageAbort = null;
  let usageRequest = 0;
  let disposed = false;

  function disposeCenterCleanup(cleanup) {
    if (!cleanup) return;
    if (typeof cleanup === "function") cleanup();
    else cleanup.dispose?.();
  }

  function clearCenter() {
    centerGeneration += 1;
    if (centerTimer !== null) {
      clearInterval(centerTimer);
      centerTimer = null;
    }
    recordRefresh = null;
    try {
      disposeCenterCleanup(centerCleanup);
    } catch {}
    centerCleanup = null;
    center.replaceChildren();
  }

  let recordRefresh = null;

  function recordKindLabel(kind) {
    return kind === "council" ? "议会结论" : kind === "usage" ? "会话用量" : kind === "prompt-preview" ? "Prompt++ 预览" : "记录";
  }

  function formatRecordTime(value) {
    const date = Date.parse(value);
    return Number.isFinite(date) ? new Date(date).toLocaleString("zh-CN") : "";
  }

  function renderTaskRecords(host) {
    if (!host?.isConnected) return;
    clearNode(host);
    if (state.recordsStatus === "loading" && !state.records.length && !state.recordLinks.length) {
      host.append(element(doc, "p", "wf-status-note", "正在读取任务记录…"));
      return;
    }
    if (state.recordError) host.append(element(doc, "p", "wf-error", state.recordError));
    const records = state.records.filter((record) => record && record.taskId === state.activeTask?.id);
    const links = state.recordLinks.filter((link) => link && link.taskId === state.activeTask?.id && link.status === "pending");
    const issues = state.recordLinks.filter((link) => link && link.taskId === state.activeTask?.id && ["error", "expired"].includes(link.status));
    if (!records.length && !links.length && !issues.length) {
      host.append(element(doc, "p", "wf-status-note", "还没有记录。发起 Prompt++、议会或读取当前会话用量后，记录会自动出现在这里。"));
      return;
    }
    for (const record of records) {
      const card = element(doc, "article", "wf-record-card");
      const head = element(doc, "div", "wf-record-head");
      head.append(
        element(doc, "strong", "wf-record-kind", recordKindLabel(record.kind)),
        element(doc, "span", "wf-record-time", formatRecordTime(record.createdAt)),
      );
      const body = element(doc, "p", "wf-record-text", truncateCodePoints(record.text, 6_000));
      card.append(head, body);
      if (record.topicId) card.append(element(doc, "small", "wf-record-meta", `议会 topicId：${record.topicId}`));
      host.append(card);
    }
    for (const link of links) {
      const card = element(doc, "article", "wf-record-card wf-record-pending");
      card.append(
        element(doc, "strong", "wf-record-kind", "等待议会完成"),
        element(doc, "p", "wf-record-text", `任务已关联议会，后台会在议会完成后自动把结论和会话用量写入这里。关联标记：${link.marker}`),
      );
      host.append(card);
    }
    for (const link of issues) {
      const card = element(doc, "article", "wf-record-card wf-record-pending");
      card.append(
        element(doc, "strong", "wf-record-kind", link.status === "expired" ? "议会关联已过期" : "议会关联失败"),
        element(doc, "p", "wf-record-text", cleanText(link.error, "没有记录到具体错误")),
        element(doc, "small", "wf-record-meta", `关联标记：${link.marker}`),
      );
      host.append(card);
    }
  }

  async function loadTaskRecords(task, host, generation) {
    if (!task?.id || generation !== centerGeneration) return;
    try {
      const result = await invoke("fi.records.list", { taskId: task.id });
      if (generation !== centerGeneration || state.activeTask?.id !== task.id) return;
      state.records = arrayFrom(result, "records");
      state.recordLinks = arrayFrom(result, "links");
      state.recordsStatus = "ready";
      state.recordError = cleanText(result?.pollError) ? `议会自动回写暂未完成：${cleanText(result.pollError)}` : "";
    } catch (error) {
      if (generation !== centerGeneration || state.activeTask?.id !== task.id) return;
      state.recordsStatus = "error";
      state.recordError = `任务记录读取失败：${cleanText(error?.message, "后端不可用")}`;
    }
    renderTaskRecords(host);
  }

  async function captureUsageForActiveTask() {
    const task = state.activeTask;
    if (!task?.id || !state.usage || state.usageStatus !== "ready") return;
    try {
      await invoke("fi.records.captureUsage", {
        taskId: task.id,
        scopeId: task.scopeId,
        session: state.activeSession,
        usage: state.usage,
      });
      recordRefresh?.();
    } catch {}
  }

  function usageSummaryText(usage = state.usage) {
    if (!usage) return "";
    const parts = [];
    const percent = usagePercent(usage);
    if (usage.contextUsedTokens !== undefined || usage.contextWindowTokens !== undefined || percent !== undefined) {
      parts.push(`上下文 ${formatInteger(usage.contextUsedTokens)} / ${formatInteger(usage.contextWindowTokens)} Token（${formatPercent(percent)}）`);
    }
    if (usage.totalTokens !== undefined) {
      parts.push(`累计 ${formatInteger(usage.totalTokens)} Token；输入 ${formatInteger(usage.inputTokens)}，输出 ${formatInteger(usage.outputTokens)}`);
    }
    if (usage.cachedInputTokens !== undefined || usage.cacheHitRatePercent !== undefined) {
      parts.push(`缓存读取 ${formatInteger(usage.cachedInputTokens)} Token，命中率 ${formatPercent(usage.cacheHitRatePercent)}`);
    }
    if (usage.reasoningOutputTokens !== undefined) parts.push(`推理输出 ${formatInteger(usage.reasoningOutputTokens)} Token`);
    const latency = usage.latestRequestTimeToFirstOutputMs ?? usage.timeToFirstOutputMs;
    if (latency !== undefined) parts.push(`首字延迟 ${formatDuration(latency)}`);
    return parts.join("；");
  }

  function currentUsageEvidence() {
    const session = state.activeSession;
    const summary = usageSummaryText();
    if (!session?.id || !summary) return [];
    const text = truncateCodePoints(
      `当前会话真实用量快照（CodexHost 只读接口，${new Date(state.usageUpdatedAt || Date.now()).toLocaleString("zh-CN")}）：${session.title}；${summary}`,
      360,
    );
    return text ? [{ role: "assistant", text }] : [];
  }

  async function readHostUsage(threadId, requestSignal) {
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
      signal: requestSignal,
    });
    let body;
    try {
      body = await response.json();
    } catch {
      throw new Error(response.ok ? "宿主返回的用量数据无法读取" : `宿主用量接口返回 HTTP ${response.status}`);
    }
    if (!response.ok) {
      const reason = cleanText(body?.error?.message ?? body?.error, `HTTP ${response.status}`);
      throw new Error(`宿主用量接口返回 HTTP ${response.status}：${reason}`);
    }
    const result = body?.result ?? body;
    if (cleanText(result?.threadId) !== threadId) throw new Error("宿主返回的会话身份与当前会话不一致");
    return normalizeUsageSnapshot(result?.usage);
  }

  async function loadUsage(session = state.activeSession) {
    usageAbort?.abort();
    usageAbort = null;
    const ticket = ++usageRequest;
    if (!session?.id) {
      state.usage = null;
      state.usageStatus = "idle";
      state.usageError = "";
      state.usageUpdatedAt = null;
      renderRight();
      return;
    }
    const controller = new AbortController();
    usageAbort = controller;
    state.usageStatus = "loading";
    state.usageError = "";
    renderRight();
    try {
      const usage = await readHostUsage(session.id, controller.signal);
      if (disposed || controller.signal.aborted || ticket !== usageRequest) return;
      state.usage = usage;
      state.usageStatus = usage ? "ready" : "empty";
      state.usageUpdatedAt = usage ? Date.now() : null;
    } catch (error) {
      if (disposed || controller.signal.aborted || ticket !== usageRequest) return;
      state.usage = null;
      state.usageStatus = "error";
      state.usageError = cleanText(error?.message, "宿主用量读取失败");
      state.usageUpdatedAt = null;
    } finally {
      if (ticket === usageRequest) {
        usageAbort = null;
        if (state.mode === "session") renderSessionCenter();
        renderRight();
        if (state.activeTask) void captureUsageForActiveTask();
      }
    }
  }

  function renderCenterEmpty(message = "从左栏选择一个任务。") {
    state.mode = "empty";
    clearCenter();
    const empty = element(doc, "section", "wf-empty");
    empty.append(
      element(doc, "span", "wf-empty-mark", "◇"),
      element(doc, "h2", "wf-center-title", "开始一段工作流"),
      element(doc, "p", "wf-muted", message),
    );
    center.append(empty);
  }

  function renderCenterHeader(title, subtitle, badge) {
    const block = element(doc, "header", "wf-center-header");
    const copy = element(doc, "div");
    copy.append(
      element(doc, "p", "wf-kicker", subtitle),
      element(doc, "h2", "wf-center-title", title),
    );
    if (badge) block.append(copy, element(doc, "span", "wf-badge", badge));
    else block.append(copy);
    center.append(block);
  }

  function renderSessionCenter() {
    state.mode = "session";
    clearCenter();
    const session = state.activeSession;
    renderCenterHeader("当前会话", "会话上下文", session ? "已选择" : "未选择");
    const panel = element(doc, "section", "wf-panel wf-session-panel");
    if (!session) {
      panel.append(element(doc, "p", "wf-muted", "左栏还没有可用的宿主会话。"));
    } else {
      const usageNote = state.usage
        ? usageSummaryText()
        : state.usageStatus === "loading"
          ? "正在从 CodexHost 只读用量接口读取当前会话数据…"
          : state.usageStatus === "error"
            ? `当前会话用量暂不可用：${state.usageError}`
            : "宿主暂未返回当前会话的用量快照。";
      panel.append(
        element(doc, "h3", "wf-panel-title", session.title),
        element(doc, "p", "wf-muted", [session.harness, session.cwd, formatSessionStatus(session.status)].filter(Boolean).join(" · ")),
        element(doc, "p", "wf-note", usageNote),
      );
      const actions = element(doc, "div", "wf-inline-actions");
      const prompt = element(doc, "button", "wf-small-action", "打开 Prompt++");
      prompt.type = "button";
      prompt.addEventListener("click", () => openPrompt(), { signal });
      const council = element(doc, "button", "wf-small-action", "带着此会话召集议会");
      council.type = "button";
      council.addEventListener("click", () => openCouncilNew({ commandTopic: sessionCouncilPrompt(), prefillPrompt: sessionCouncilPrompt() }), { signal });
      actions.append(prompt, council);
      panel.append(actions);
    }
    center.append(panel);
  }

  function updateTaskReturnButton() {
    returnTaskButton.hidden = !(state.activeTask && !["task", "task-new"].includes(state.mode));
  }

  function renderTaskReturnBar() {
    if (!state.activeTask) return;
    const bar = element(doc, "div", "wf-view-return");
    const button = element(doc, "button", "wf-small-action", "← 返回任务");
    button.type = "button";
    button.addEventListener("click", () => openTask(state.activeTask), { signal });
    bar.append(button, element(doc, "span", "wf-muted", `#${cleanText(state.activeTask.shortId || state.activeTask.id)} ${state.activeTask.title}`));
    center.append(bar);
  }

  async function openPrompt(initial = {}) {
    state.mode = "prompt";
    updateTaskReturnButton();
    clearCenter();
    const generation = centerGeneration;
    renderCenterHeader("Prompt++", "草稿增强与提示词库", "页面内");
    const evidence = Array.isArray(initial.evidence) ? initial.evidence.filter((item) => item?.text) : currentUsageEvidence();
    if (evidence.length) {
      const context = element(doc, "section", "wf-panel wf-prompt-context");
      context.append(
        element(doc, "strong", "wf-context-label", "已带入当前会话洞察"),
        element(doc, "p", "wf-note", evidence.map((item) => item.text).join("\n\n")),
      );
      center.append(context);
    }
    const host = element(doc, "div", "wf-embedded");
    center.append(host);
    const invokePrompt = (method, params = {}) => {
      if (evidence.length && (method === "previewTrial" || method === "startTrial")) {
        return api.backend.invoke(method, { ...params, evidence });
      }
      return api.backend.invoke(method, params);
    };
    const promptApi = evidence.length
      ? { ...api, backend: { ...api.backend, invoke: invokePrompt } }
      : api;
    try {
      const cleanup = await options.mountPrompt?.(host, promptApi);
      if (generation !== centerGeneration || signal.aborted) {
        if (typeof cleanup === "function") cleanup();
        return;
      }
      centerCleanup = typeof cleanup === "function" ? cleanup : null;
      const draft = host.querySelector("[data-draft]");
      if (draft && initial.draft) {
        draft.value = truncateCodePoints(initial.draft, 32_000);
        draft.dispatchEvent(new doc.defaultView.Event("input", { bubbles: true }));
      }
    } catch {
      host.append(element(doc, "p", "wf-error", "Prompt++ 页面加载失败；请禁用后重新启用插件再试。"));
    }
  }

  async function openCouncil(item = null, initial = null) {
    state.mode = "council";
    updateTaskReturnButton();
    clearCenter();
    const generation = centerGeneration;
    renderCenterHeader(item?.title ?? "议事厅", item ? "议会详情" : "新建议会", item ? formatCouncilStatus(item.status) : "准备中");
    if (item) {
      const bridge = element(doc, "section", "wf-panel wf-bridge-panel");
      const copy = element(doc, "div", "wf-bridge-copy");
      copy.append(
        element(doc, "strong", "wf-context-label", "结论转任务"),
        element(doc, "p", "wf-note", "读取这次议会的最终报告或议程结论，生成一张带来源信息的任务卡；只写本地看板，不调用模型。"),
      );
      const button = element(doc, "button", "wf-small-action wf-bridge-action", "把结论变成任务");
      button.type = "button";
      button.dataset.bridge = "council-to-task";
      const status = element(doc, "p", "wf-bridge-status", "");
      button.addEventListener("click", async () => {
        button.disabled = true;
        status.textContent = "正在读取议会结论并创建任务…";
        try {
          const result = await createTaskFromCouncil(item);
          status.textContent = result?.task?.shortId
            ? `${result.reused ? "已打开现有任务" : "已创建任务"} #${result.task.shortId}：${result.task.title}`
            : result?.reused ? "已打开现有任务。" : "任务已创建，已切换到任务详情。";
        } catch (error) {
          status.textContent = `未创建：${cleanText(error?.message, "议会结论读取失败")}`;
        } finally {
          button.disabled = false;
        }
      }, { signal });
      bridge.append(copy, button, status);
      center.append(bridge);
    }
    const host = element(doc, "div", "wf-embedded");
    center.append(host);
    try {
      const mount = options.mountCouncil;
      if (typeof mount !== "function") throw new Error("council mount unavailable");
      const state = initial ?? (item?.id ? { topicId: item.id, tab: "overview" } : { newCouncil: true });
      const cleanup = await mount(host, api, state, signal);
      if (generation !== centerGeneration || signal.aborted) {
        if (typeof cleanup === "function") cleanup();
        return;
      }
      centerCleanup = typeof cleanup === "function" ? cleanup : null;
      if (initial?.prefillPrompt) void prefillCouncilComposer(host, initial.prefillPrompt, generation);
    } catch {
      host.append(element(doc, "p", "wf-error", "议事厅页面加载失败；请稍后重试。"));
    }
  }

  async function prefillCouncilComposer(host, text, generation) {
    const prompt = cleanText(text);
    if (!prompt) return false;
    let opened = false;
    for (let attempt = 0; attempt < 70; attempt += 1) {
      if (signal.aborted || generation !== centerGeneration) return false;
      const textarea = deepFind(host, (node) =>
        node.tagName === "TEXTAREA" &&
        (node.getAttribute("aria-label") === "标题" ||
          cleanText(node.getAttribute("placeholder")).includes("输入议题或研究问题"))
      );
      if (textarea) {
        setNativeTextValue(textarea, prompt);
        try { textarea.focus({ preventScroll: true }); } catch { textarea.focus(); }
        return true;
      }
      if (!opened) {
        const create = deepFindButton(host, ["新建议题", "新建议会", "New topic", "New council"]);
        if (create) {
          create.click();
          opened = true;
        }
      }
      await delay(80, signal);
    }
    return false;
  }

  function openCouncilNew(initial = {}) {
    state.selectedKind = "council";
    state.selectedId = null;
    renderLeft();
    renderRight();
    void openCouncil(null, { newCouncil: true, ...(initial || {}) });
    actionNote.textContent = initial?.commandTopic ? "当前工作流：会话上下文已带入新议会" : "当前工作流：新建议会";
  }

  async function mountTaskBoardFor(host, item = null) {
    const generation = centerGeneration;
    try {
      if (typeof options.mountTaskBoard !== "function") throw new Error("task board mount unavailable");
      const controller = options.mountTaskBoard({
        root: host,
        invoke: (method, params) => invoke(method, params),
        getLocale: () => api.locale || "zh-CN",
        signal,
        compact: false,
        initialScopeId: item?.scopeId || null,
        initialSessionId: state.activeSession?.id || null,
        allowScopeSwitch: true,
        onNavigateThread: () => {},
        onBoardChanged: () => { void refreshTaskList().catch(() => undefined); },
        onAutoCollabChange: () => {},
      });
      if (generation !== centerGeneration || signal.aborted) {
        disposeCenterCleanup(controller);
        return;
      }
      centerCleanup = controller ?? null;
    } catch {
      host.append(element(doc, "p", "wf-error", "任务看板视图加载失败；请稍后重试。"));
    }
  }

  function openTask(item) {
    state.mode = "task";
    updateTaskReturnButton();
    state.selectedKind = "task";
    state.selectedId = item.id;
    state.activeTask = item;
    state.records = [];
    state.recordLinks = [];
    state.recordsStatus = "loading";
    state.recordError = "";
    renderLeft();
    renderRight();
    clearCenter();
    const generation = centerGeneration;
    renderCenterHeader(item.title, "任务工作区", formatTaskStatus(item.status));
    const panel = element(doc, "section", "wf-panel wf-task-detail");
    panel.append(element(doc, "div", "wf-facts", ""));
    const facts = panel.firstElementChild;
    for (const [label, value] of [
      ["状态", formatTaskStatus(item.status)],
      ["优先级", item.priority],
      ["负责人", item.assignee],
      ["任务 ID", item.shortId || item.id],
      ["房间", item.roomTitle || item.scopeId || "—"],
    ]) {
      const row = element(doc, "div", "wf-fact");
      row.append(element(doc, "span", "wf-fact-label", label), element(doc, "strong", "wf-fact-value", value));
      facts.append(row);
    }
    panel.append(
      element(doc, "h3", "wf-panel-title", "需求说明"),
      element(doc, "p", "wf-note", item.detail || "暂无任务说明。"),
    );
    const actions = element(doc, "section", "wf-task-actions");
    const actionsHead = element(doc, "div", "wf-task-actions-head");
    actionsHead.append(
      element(doc, "strong", "wf-context-label", "任务动作"),
      element(doc, "span", "wf-auto-badge", "结论与用量自动记录"),
    );
    const buttons = element(doc, "div", "wf-inline-actions");
    const prompt = element(doc, "button", "wf-small-action wf-action-primary", "Prompt++ 写清需求");
    prompt.type = "button";
    prompt.dataset.action = "task-prompt";
    prompt.addEventListener("click", () => void openPrompt({ draft: taskDraftText(item) }), { signal });
    const council = element(doc, "button", "wf-small-action", "议事厅开会");
    council.type = "button";
    council.dataset.action = "task-council";
    const actionStatus = element(doc, "p", "wf-bridge-status", "点击后才打开预填表单；真正提交才会调用模型。");
    council.addEventListener("click", async () => {
      council.disabled = true;
      actionStatus.textContent = "正在把任务上下文和当前会话用量交给议会…";
      try {
        const marker = `[[fi-task:${item.id}:${Date.now()}:${Math.random().toString(16).slice(2)}]]`;
        const promptText = `${taskCouncilPrompt(item)}\n\n内部任务关联：${marker}`;
        await invoke("fi.records.armCouncil", {
          taskId: item.id,
          scopeId: item.scopeId,
          marker,
          session: state.activeSession,
          usage: state.usage,
        });
        await openCouncil(null, {
          newCouncil: true,
          commandTopic: promptText,
          prefillPrompt: promptText,
          ...(state.activeSession?.cwd ? { projectCwd: state.activeSession.cwd } : {}),
        });
        actionStatus.textContent = "已打开议会预填表单；后台会自动等待本次议会结论并记回任务。";
      } catch (error) {
        actionStatus.textContent = `议会预填失败：${cleanText(error?.message, "后端记录服务不可用")}`;
      } finally {
        council.disabled = false;
      }
    }, { signal });
    const refreshRecords = element(doc, "button", "wf-small-action", "刷新记录");
    refreshRecords.type = "button";
    refreshRecords.dataset.action = "refresh-records";
    refreshRecords.addEventListener("click", () => recordRefresh?.(), { signal });
    buttons.append(prompt, council, refreshRecords);
    actions.append(actionsHead, buttons, actionStatus);
    panel.append(actions);
    center.append(panel);

    const recordPanel = element(doc, "section", "wf-panel wf-record-panel");
    const recordHead = element(doc, "header", "wf-record-panel-head");
    recordHead.append(
      element(doc, "h3", "wf-panel-title", "任务记录"),
      element(doc, "span", "wf-muted", "议会结论 / 会话用量"),
    );
    const recordHost = element(doc, "div", "wf-record-list");
    recordPanel.append(recordHead, recordHost);
    center.append(recordPanel);
    recordRefresh = () => loadTaskRecords(item, recordHost, generation);
    void recordRefresh();
    centerTimer = setInterval(() => { void recordRefresh?.(); }, 3_000);
    if (state.usage) void captureUsageForActiveTask();

    const boardHost = element(doc, "div", "wf-board-view");
    center.append(boardHost);
    void mountTaskBoardFor(boardHost, item);
  }

  function openTaskNew() {
    state.mode = "task-new";
    updateTaskReturnButton();
    state.selectedKind = "task-new";
    state.selectedId = null;
    state.activeTask = null;
    state.records = [];
    state.recordLinks = [];
    state.recordsStatus = "idle";
    state.recordError = "";
    renderLeft();
    renderRight();
    clearCenter();
    renderCenterHeader("建任务", "群聊任务看板", "准备中");
    const panel = element(doc, "section", "wf-panel");
    panel.append(
      element(doc, "h3", "wf-panel-title", "从任务板创建"),
      element(doc, "p", "wf-note", "任务看板后端已接入；可直接创建任务，也可以从议会结论生成任务。"),
      element(doc, "p", "wf-muted", "左侧会列出全部任务状态，包括普通待办。"),
    );
    center.append(panel);
    const boardHost = element(doc, "div", "wf-board-view");
    center.append(boardHost);
    void mountTaskBoardFor(boardHost);
  }

  function renderLeftTaskGroup(scopeId, items) {
    const group = element(doc, "section", "wf-list-group");
    const heading = element(doc, "div", "wf-list-heading");
    const room = cleanText(items[0]?.roomTitle) || (scopeId.startsWith("session:") ? "会话任务" : scopeId || "未分组");
    heading.append(
      element(doc, "span", "wf-list-title", `房间 · ${room}`),
      element(doc, "span", "wf-list-count", String(items.length)),
    );
    group.append(heading);
    for (const item of items) {
      const button = element(doc, "button", "wf-list-item");
      button.type = "button";
      button.dataset.kind = "task";
      button.dataset.id = item.id ?? "";
      if (state.selectedKind === "task" && state.selectedId === item.id) button.classList.add("is-selected");
      const copy = element(doc, "span", "wf-task-list-copy");
      copy.append(
        element(doc, "span", "wf-list-item-main", `#${cleanText(item.shortId || item.id)} ${item.title}`),
        element(doc, "small", "wf-task-list-detail", [formatTaskStatus(item.status), item.priority, item.assignee].filter(Boolean).join(" · ")),
      );
      button.append(copy, element(doc, "span", "wf-list-item-meta", formatTaskStatus(item.status)));
      button.addEventListener("click", () => selectItem("task", item), { signal });
      group.append(button);
    }
    left.append(group);
  }

  function renderLeft() {
    clearNode(left);
    const heading = element(doc, "div", "wf-left-heading");
    heading.append(
      element(doc, "h2", "wf-column-title", "任务"),
      element(doc, "span", "wf-list-count", String(state.tasks.length)),
    );
    left.append(heading);
    if (state.errors.tasks) left.append(element(doc, "p", "wf-list-error", state.errors.tasks));
    const tasks = [...state.tasks].sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
    if (!tasks.length) {
      left.append(element(doc, "p", "wf-list-empty", "现在没有任务。点上方「新建任务」开始。"));
      return;
    }
    const byScope = new Map();
    for (const task of tasks) {
      const scopeId = cleanText(task.scopeId, "未分组");
      if (!byScope.has(scopeId)) byScope.set(scopeId, []);
      byScope.get(scopeId).push(task);
    }
    const groups = [...byScope.entries()].sort((a, b) => {
      const latest = (items) => items.reduce((value, task) => Math.max(value, Date.parse(task.updatedAt) || 0), 0);
      return latest(b[1]) - latest(a[1]);
    });
    for (const [scopeId, items] of groups) renderLeftTaskGroup(scopeId, items);
  }

  function renderRight() {
    clearNode(right);
    right.append(
      element(doc, "p", "wf-kicker", "当前会话"),
      element(doc, "h2", "wf-column-title", "上下文与用量"),
    );
    if (state.sessions.length) {
      const select = element(doc, "select", "wf-session-select");
      select.dataset.sessionSelect = "true";
      select.setAttribute("aria-label", "选择当前会话");
      for (const item of state.sessions) {
        const option = element(doc, "option", "", item.title);
        option.value = item.id;
        select.append(option);
      }
      select.value = state.activeSession?.id || state.sessions[0].id;
      select.addEventListener("change", () => {
        const next = state.sessions.find((item) => item.id === select.value);
        if (!next) return;
        state.activeSession = next;
        state.usage = null;
        state.usageStatus = "loading";
        state.usageError = "";
        renderRight();
        void loadUsage(next);
      }, { signal });
      right.append(select);
    }
    const session = state.activeSession;
    if (!session) {
      right.append(element(doc, "p", "wf-muted", "宿主暂未提供可用会话。"));
      return;
    }
    right.append(
      element(doc, "h3", "wf-panel-title", session.title),
      element(doc, "p", "wf-muted", [session.harness, session.cwd].filter(Boolean).join(" · ")),
    );
    const card = element(doc, "section", "wf-context-card");
    card.append(element(doc, "strong", "wf-context-label", "CodexHost 真实用量"));
    if (state.usageStatus === "loading") {
      card.append(element(doc, "p", "wf-status-note", "正在从只读接口读取当前会话用量…"));
    } else if (state.usageStatus === "error") {
      card.append(element(doc, "p", "wf-error", state.usageError));
    } else if (state.usageStatus === "empty") {
      card.append(element(doc, "p", "wf-status-note", "宿主暂未返回当前会话的用量快照。"));
    } else if (state.usage) {
      const grid = element(doc, "div", "wf-usage-grid");
      const percent = usagePercent(state.usage);
      const rows = [];
      if (state.usage.contextUsedTokens !== undefined || state.usage.contextWindowTokens !== undefined || percent !== undefined) {
        rows.push(["上下文", `${formatInteger(state.usage.contextUsedTokens)} / ${formatInteger(state.usage.contextWindowTokens)}`, `${formatPercent(percent)} 已用`]);
      }
      if (state.usage.totalTokens !== undefined) rows.push(["累计 Token", formatInteger(state.usage.totalTokens), "本会话累计"]);
      if (state.usage.inputTokens !== undefined || state.usage.outputTokens !== undefined) {
        rows.push(["输入 / 输出", `${formatInteger(state.usage.inputTokens)} / ${formatInteger(state.usage.outputTokens)}`, "Token"]);
      }
      if (state.usage.cachedInputTokens !== undefined || state.usage.cacheHitRatePercent !== undefined) {
        rows.push(["缓存读取", formatInteger(state.usage.cachedInputTokens), `命中率 ${formatPercent(state.usage.cacheHitRatePercent)}`]);
      }
      if (state.usage.reasoningOutputTokens !== undefined) rows.push(["推理输出", formatInteger(state.usage.reasoningOutputTokens), "Token"]);
      if (state.usage.outputTokensPerSecond !== undefined) rows.push(["输出速度", `${state.usage.outputTokensPerSecond.toFixed(1)} tok/s`, "宿主上报"]);
      const latency = state.usage.latestRequestTimeToFirstOutputMs ?? state.usage.timeToFirstOutputMs;
      if (latency !== undefined) rows.push(["首字延迟", formatDuration(latency), "宿主上报"]);
      for (const [label, value, note] of rows) {
        const row = element(doc, "div", "wf-usage-row");
        row.append(
          element(doc, "span", "wf-usage-label", label),
          element(doc, "strong", "wf-usage-value", value),
          element(doc, "small", "wf-usage-note", note),
        );
        grid.append(row);
      }
      if (rows.length) card.append(grid);
      else card.append(element(doc, "p", "wf-status-note", "宿主只返回了会话身份，暂无可展示的用量字段。"));
    } else {
      card.append(element(doc, "p", "wf-status-note", "选择会话后会读取真实用量。"));
    }
    if (state.usageUpdatedAt) {
      card.append(element(doc, "p", "wf-muted", `读取时间：${new Date(state.usageUpdatedAt).toLocaleString("zh-CN")}`));
    }
    const actions = element(doc, "div", "wf-inline-actions");
    const refresh = element(doc, "button", "wf-small-action", state.usageStatus === "loading" ? "正在刷新…" : "刷新用量");
    refresh.type = "button";
    refresh.disabled = state.usageStatus === "loading";
    refresh.addEventListener("click", () => void loadUsage(session), { signal });
    const open = element(doc, "button", "wf-small-action", "打开洞察侧栏");
    open.type = "button";
    open.addEventListener("click", () => {
      const target = findHostButton(doc, "上下文洞察") || findHostButton(doc, "Context Insights");
      if (target) {
        target.click();
        state.contextMessage = "已请求打开宿主上下文洞察侧栏。";
      } else {
        state.contextMessage = "当前页面找不到宿主侧栏按钮；请到对话页左侧打开「上下文洞察」。";
      }
      const message = right.querySelector("[data-wf-context-message]");
      if (message) message.textContent = state.contextMessage;
    }, { signal });
    actions.append(refresh, open);
    card.append(actions, element(doc, "p", "wf-context-message", state.contextMessage));
    right.append(card);
  }

  function selectItem(kind, item) {
    if (kind === "session") {
      state.activeSession = item;
      state.selectedKind = "session";
      state.selectedId = item.id;
      renderLeft();
      renderSessionCenter();
      actionNote.textContent = `当前工作流：${item.title}`;
      void loadUsage(item);
      return;
    }
    if (kind === "council") {
      state.selectedKind = "council";
      state.selectedId = item.id;
      renderLeft();
      renderRight();
      void openCouncil(item);
      actionNote.textContent = `当前工作流：${item.title}`;
      return;
    }
    if (kind === "task") {
      openTask(item);
      actionNote.textContent = `当前工作流：${item.title}`;
    }
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  async function invoke(method, params) {
    if (!api.backend?.invoke) throw new Error("backend unavailable");
    return api.backend.invoke(method, params);
  }

  async function loadTasks() {
    const overview = await invoke("board.overview");
    const merged = new Map();
    for (const item of flattenTasks(overview)) merged.set(item.id, item);
    if (Array.isArray(overview?.allTasks) && overview.allTasks.length) return [...merged.values()];
    // An empty allTasks can mean there are only completed/cancelled tasks.
    // Read the full rooms boards so the task base remains useful instead of showing a false empty state.
    const rooms = arrayFrom(await invoke("rooms.list"), "rooms");
    await Promise.all(rooms.map(async (room) => {
      const scopeId = cleanText(room?.roomId ?? room?.scopeId ?? room?.id);
      if (!scopeId) return;
      try {
        const result = await invoke("board.get", { scopeId });
        for (const item of flattenBoardTasks(result, scopeId)) merged.set(item.id, item);
      } catch {}
    }));
    return [...merged.values()];
  }

  function plainTextFromHtml(value) {
    const text = cleanText(value);
    if (!text) return "";
    try {
      const Parser = doc.defaultView?.DOMParser;
      if (Parser) {
        const parsed = new Parser().parseFromString(text, "text/html");
        return cleanText(parsed.body?.textContent ?? "");
      }
    } catch {}
    return cleanText(text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " "));
  }

  function conclusionFromTopic(topic, report = null) {
    const reportText = cleanText(report?.markdown_content) || plainTextFromHtml(report?.html_content);
    if (reportText) return reportText;
    const sections = [];
    for (const agenda of arrayFrom(topic.agendas)) {
      const summary = cleanText(agenda.conclusion_summary);
      const points = arrayFrom(agenda.conclusion_key_points).map((item) => cleanText(item)).filter(Boolean);
      const disagreements = arrayFrom(agenda.open_disagreements).map((item) => cleanText(item)).filter(Boolean);
      if (!summary && !points.length && !disagreements.length) continue;
      const title = cleanText(agenda.title, "议程结论");
      sections.push([
        `## ${title}`,
        summary ? `结论：${summary}` : "",
        points.length ? `关键点：\n${points.map((item) => `- ${item}`).join("\n")}` : "",
        disagreements.length ? `待决分歧：\n${disagreements.map((item) => `- ${item}`).join("\n")}` : "",
      ].filter(Boolean).join("\n"));
    }
    return sections.join("\n\n");
  }

  async function readCouncilConclusion(item) {
    const topic = await invoke("althing/topics/get", { topicId: item.id, includeDispatchContributions: false });
    const reportId = cleanText(topic.final_report_id);
    let report = null;
    if (reportId) {
      try {
        report = await invoke("althing/reports/get", { topicId: item.id, reportId, locale: api.locale || "zh-CN" });
      } catch {}
    }
    let conclusion = conclusionFromTopic(topic, report);
    if (!conclusion) {
      const latestReport = arrayFrom(topic.reports).at(-1);
      if (latestReport?.id) {
        try {
          report = await invoke("althing/reports/get", { topicId: item.id, reportId: latestReport.id, locale: api.locale || "zh-CN" });
          conclusion = conclusionFromTopic(topic, report);
        } catch {}
      }
    }
    return { topic, report, conclusion };
  }

  async function resolveTaskScopeId() {
    try {
      const resolved = await invoke("context.resolve", {
        sessionId: state.activeSession?.id || undefined,
        locale: api.locale || "zh-CN",
      });
      if (cleanText(resolved?.scopeId)) return cleanText(resolved.scopeId);
    } catch {}
    return state.activeSession?.id ? `session:${state.activeSession.id}` : "workspace:default";
  }

  async function refreshTaskList() {
    state.tasks = await loadTasks();
    state.errors.tasks = "";
    renderLeft();
    return state.tasks;
  }

  async function createTaskFromCouncil(item) {
    const { topic, conclusion } = await readCouncilConclusion(item);
    if (!conclusion) throw new Error("这次议会还没有可转成任务的结论或最终报告");
    const topicId = cleanText(topic.id, item.id);
    const existing = state.tasks.find((task) => cleanText(task.detail).includes(`topicId=${topicId}`));
    if (existing) {
      openTask(existing);
      return { task: existing, reused: true };
    }
    const scopeId = await resolveTaskScopeId();
    const title = truncateCodePoints(`议会结论：${cleanText(topic.title, item.title)}`, 200);
    const source = `来源：四合一工作台 / 议事厅 / ${cleanText(topic.title, item.title)} / topicId=${topicId}`;
    const detail = truncateCodePoints(`${conclusion}\n\n${source}`, 8_000);
    const created = await invoke("task.create", {
      scopeId,
      title,
      detail,
      priority: "normal",
      status: "todo",
      actor: "four-in-one-workbench",
      needsHuman: false,
      dispatchMode: "none",
    });
    await refreshTaskList();
    const createdId = cleanText(created?.task?.id);
    const selected = createdId ? state.tasks.find((task) => task.id === createdId) : null;
    if (selected) openTask(selected);
    return { task: created?.task ?? selected, scopeId };
  }

  function taskDraftText(item) {
    return truncateCodePoints([
      cleanText(item.title),
      cleanText(item.detail),
      `任务状态：${formatTaskStatus(item.status)}`,
      `负责人：${cleanText(item.assignee, "未分配")}`,
    ].filter(Boolean).join("\n\n"), 32_000);
  }

  function taskCouncilPrompt(item) {
    const summary = usageSummaryText();
    return truncateCodePoints([
      "请围绕下面这条任务继续议会工作：",
      `任务：#${cleanText(item.shortId || item.id)} ${cleanText(item.title)}`,
      `状态：${formatTaskStatus(item.status)}；优先级：${cleanText(item.priority, "normal")}；负责人：${cleanText(item.assignee, "未分配")}`,
      cleanText(item.detail) ? `任务说明：${cleanText(item.detail)}` : "任务说明：暂无",
      `来源：四合一工作台 / 群聊任务看板 / ${cleanText(item.scopeId)}`,
      state.activeSession
        ? `当前会话：${cleanText(state.activeSession.title)}`
        : "当前会话：未选择",
      summary ? `当前会话真实用量：${summary}` : "当前会话真实用量：宿主暂未返回",
      "请先核实现状与约束，再决定下一步；不要直接执行任何外部发送或删除。",
    ].join("\n"), 2_000);
  }

  function sessionCouncilPrompt() {
    const summary = usageSummaryText();
    return truncateCodePoints([
      "请基于当前会话继续议会工作：",
      `会话：${cleanText(state.activeSession?.title, "未选择")}`,
      cleanText(state.activeSession?.cwd) ? `工作区：${cleanText(state.activeSession.cwd)}` : "",
      summary ? `当前会话真实用量：${summary}` : "当前会话真实用量：宿主暂未返回",
      "请先核实现状、目标和约束，再决定是否进入正式讨论；不要直接执行任何外部发送或删除。",
    ].filter(Boolean).join("\n"), 2_000);
  }

  async function loadData() {
    const [sessions, tasks] = await Promise.allSettled([
      invoke("althing/codexhost/threads", { limit: 30 })
        .then((value) => arrayFrom(value, "threads").map(normalizeSession))
        .catch((error) => { state.errors.sessions = error?.message || "会话读取失败"; return []; }),
      loadTasks()
        .catch((error) => { state.errors.tasks = error?.message || "任务读取失败"; return []; }),
    ]);
    state.sessions = sessions.status === "fulfilled" ? sessions.value : [];
    state.tasks = tasks.status === "fulfilled" ? tasks.value : [];
    state.loading = false;
    const previousSession = state.sessions.find((item) => item.id === state.activeSession?.id);
    state.activeSession = previousSession || state.sessions[0] || null;
    const previousTask = state.tasks.find((item) => item.id === state.activeTask?.id);
    state.activeTask = previousTask || null;
    renderLeft();
    renderRight();
    if (state.activeSession) void loadUsage(state.activeSession);
    if (state.tasks.length) {
      openTask(previousTask || state.tasks[0]);
    } else {
      state.activeTask = null;
      state.selectedKind = null;
      state.selectedId = null;
      renderCenterEmpty("现在还没有任务。点上方「新建任务」建立第一张任务卡。");
    }
  }

  actionButtons.forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.action === "task-new") openTaskNew();
      else if (button.dataset.action === "refresh") void loadData();
    }, { signal });
  });

  renderLeft();
  renderRight();
  renderCenterEmpty("正在读取会话、议会和任务…");
  void loadData();

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    controller.abort();
    usageAbort?.abort();
    usageAbort = null;
    try {
      disposeCenterCleanup(centerCleanup);
    } catch {}
    centerCleanup = null;
    shell.remove();
    api.signal?.removeEventListener?.("abort", dispose);
  };
  api.signal?.addEventListener?.("abort", dispose, { once: true });
  if (api.signal?.aborted) dispose();
  return dispose;
}
