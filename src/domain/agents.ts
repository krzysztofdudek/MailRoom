const WORDS =
  "The person sits at another computer, their laptop, and Mail Room reaches it. A page or a sign-in: `mailroom open <url>`; links that tools open go there by themselves. What runs here on a port: `mailroom show <port>`, and give the person the link it prints, never a localhost one. A file or folder for them: `mailroom give <path>`, and tell them where it lies. One from them: `mailroom take`. More: the skill mail-room.";

const context = (event: string) => ({ hookSpecificOutput: { hookEventName: event, additionalContext: WORDS } });

const FORMS: Record<string, (event: string) => object> = {
  claude: context,
  codex: context,
  copilot: () => ({ additionalContext: WORDS }),
  cursor: () => ({ additional_context: WORDS }),
  antigravity: () => ({ injectSteps: [{ systemMessage: { systemMessage: WORDS } }] }),
};

/** What the hook of an agent program hands on, in the form of that program. */
export const agentHears = (program: string, event: string) =>
  Object.hasOwn(FORMS, program) ? JSON.stringify(FORMS[program](event)) : undefined;
