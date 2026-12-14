import { activate as activateContext } from "./ch-context/index.mjs";
import { activate as activateAlthing } from "../althing/web/index.mjs";
import { activate as activateTaskBoard } from "../board/web/index.mjs";
import { activateCombinedWorkbench, WORKBENCH_TAB_ID } from "./workbench-shell.mjs";

function createCaptureApi(api, capturedTabs, getCombinedOpen) {
  const rightSidebar = api.rightSidebar;
  if (!rightSidebar || typeof rightSidebar.registerTab !== "function") return api;

  const sidebarProxy = new Proxy(rightSidebar, {
    get(target, property, receiver) {
      if (property === "registerTab") {
        return (options) => {
          const id = typeof options?.id === "string" ? options.id : "";
          if (!id) return () => {};
          capturedTabs.set(id, options);
          return () => {
            if (capturedTabs.get(id) === options) capturedTabs.delete(id);
          };
        };
      }
      if (property === "openTab") {
        return (id, openOptions) => {
          const openCombined = getCombinedOpen();
          if (id === WORKBENCH_TAB_ID) {
            return typeof target.openTab === "function"
              ? Reflect.apply(target.openTab, target, [id, openOptions])
              : false;
          }
          if (id === "the-althing" || id === "task-board") {
            if (openCombined) return openCombined(openOptions?.params ?? {});
            return typeof target.openTab === "function"
              ? Reflect.apply(target.openTab, target, [WORKBENCH_TAB_ID, openOptions])
              : false;
          }
          return typeof target.openTab === "function"
            ? Reflect.apply(target.openTab, target, [id, openOptions])
            : false;
        };
      }
      if (property === "toggleTab") {
        return (id, toggleOptions) => {
          const openCombined = getCombinedOpen();
          if ((id === "the-althing" || id === "task-board") && openCombined) {
            return openCombined(toggleOptions?.params ?? {});
          }
          return typeof target.toggleTab === "function"
            ? Reflect.apply(target.toggleTab, target, [id, toggleOptions])
            : false;
        };
      }
      const value = Reflect.get(target, property, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

  return new Proxy(api, {
    get(target, property, receiver) {
      if (property === "rightSidebar") return sidebarProxy;
      return Reflect.get(target, property, receiver);
    },
  });
}

export async function activate(api) {
  const cleanups = [];
  const capturedTabs = new Map();
  let combined = null;
  const getCombinedOpen = () => combined?.open ?? null;

  try {
    cleanups.push(await activateContext(api));

    const captureApi = createCaptureApi(api, capturedTabs, getCombinedOpen);
    if (captureApi === api) {
      cleanups.push(await activateAlthing(api));
      activateTaskBoard(api);
    } else {
      cleanups.push(await activateAlthing(captureApi));
      activateTaskBoard(captureApi);
      combined = activateCombinedWorkbench(api, {
        getAlthingTab: () => capturedTabs.get("the-althing") ?? null,
        getBoardTab: () => capturedTabs.get("task-board") ?? null,
      });
      cleanups.push(combined.dispose);
    }
  } catch (error) {
    for (const cleanup of cleanups.reverse()) {
      try {
        if (typeof cleanup === "function") cleanup();
      } catch {}
    }
    capturedTabs.clear();
    throw error;
  }

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    for (const cleanup of cleanups.reverse()) {
      try {
        if (typeof cleanup === "function") cleanup();
      } catch {}
    }
    capturedTabs.clear();
  };
}
