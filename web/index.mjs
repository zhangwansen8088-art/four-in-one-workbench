import { activate as activateContext } from "./ch-context/index.mjs";
import { activate as activateAlthing } from "../althing/web/index.mjs";
import { activate as activateTaskBoard } from "../board/web/index.mjs";

export async function activate(api) {
  const cleanups = [];
  try {
    cleanups.push(await activateContext(api));
    cleanups.push(await activateAlthing(api));
    cleanups.push(activateTaskBoard(api));
  } catch (error) {
    for (const cleanup of cleanups.reverse()) {
      try {
        if (typeof cleanup === "function") cleanup();
      } catch {}
    }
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
  };
}
