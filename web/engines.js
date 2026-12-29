// The AI sites a tab can open. The desktop window reads this list too, so a new one only has to be added here.

/** `also` are other sites its own sign-in and pages use. */
export const ENGINES = {
  claude: { name: "Claude", url: "https://claude.ai/" },
  codex: { name: "Codex", url: "https://chatgpt.com/codex" },
  chatgpt: { name: "ChatGPT", url: "https://chatgpt.com/" },
  gemini: { name: "Gemini", url: "https://gemini.google.com/app", also: ["accounts.youtube.com"] },
  grok: { name: "Grok", url: "https://grok.com/", also: ["x.ai", "x.com"] },
  perplexity: { name: "Perplexity", url: "https://www.perplexity.ai/" },
  copilot: { name: "Copilot", url: "https://copilot.microsoft.com/", also: ["microsoft.com"] },
  deepseek: { name: "DeepSeek", url: "https://chat.deepseek.com/", also: ["deepseek.com"] },
  mistral: { name: "Mistral", url: "https://chat.mistral.ai/", also: ["mistral.ai"] },
};

export const isWeb = (name) => ["claude", "codex", "ai"].includes(name);

/** Which site a page of ours stands for, or null. `own` are the ones you added yourself. */
export function engineAt({ name, args }, own = []) {
  if (!isWeb(name)) return null;
  const [id, url] = name === "ai" ? args : [name, args[0]];
  const engine = (Object.hasOwn(ENGINES, id) && ENGINES[id]) || own.find((item) => item.id === id);
  return engine ? { id, name: engine.name, home: engine.url, url: url || engine.url } : null;
}
export const engineHash = (id) => (id === "claude" || id === "codex" ? `#/${id}` : `#/ai/${encodeURIComponent(id)}`);
