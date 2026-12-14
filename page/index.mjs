import { mount as mountWorkflow } from "../shared/app.mjs";
import { mountWorkspace as mountAlthingWorkspace } from "../althing/page/index.mjs";
import { mount as mountPromptPlus } from "../prompt/page/index.mjs";
import { mountTaskBoardView } from "../board/shared/board-view.mjs";

export function mount(root, api) {
  return mountWorkflow(root, api, {
    mountCouncil: mountAlthingWorkspace,
    mountPrompt: mountPromptPlus,
    mountTaskBoard: mountTaskBoardView,
  });
}
