// The chat box on Home: ask your own assistant, and the answer shows right there. It is an ordinary Claude thread.
import { api, attempt, Button, html, Icon, useEffect, useRef, useState } from "/ui.js";
import { Ask, Row, useConversation } from "/thread.js";

const KEY = "assistant";

export function Assistant({ app }) {
  const [id, setId] = useState(localStorage.getItem(KEY));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const log = useRef(null);
  const host = app.me.id;
  const thread = app.allThreads.find((item) => item.id === id) ?? null;
  const { items, live, problem } = useConversation(app, { host, id, provider: "claude", thread });
  const running = live.state === "working" || live.state === "needs";
  const open = (next) => { if (next) localStorage.setItem(KEY, next); else localStorage.removeItem(KEY); setId(next); };
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [items, live]);
  const send = async (event) => {
    event.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    // A chat that is gone starts over.
    const answer = await attempt(() => api("/api/ask", { id: problem ? null : id, text }));
    setBusy(false);
    if (!answer) return;
    setText("");
    open(answer.id);
  };
  const shown = (items ?? []).filter((item) => item.kind !== "tool" && item.text);
  return html`<div class="assistant">
    ${id && !problem && html`<div class="talk"><header><small>Your assistant</small><span class="space"></span>
        <a class="button quiet" href=${`#/thread/${host}/${id}/claude`}><span>Open</span></a><${Button} quiet onClick=${() => open(null)}>New chat<//></header>
      <div class="log" ref=${log} role="log" aria-live="polite">
        ${shown.slice(-20).map((item) => html`<${Row} key=${item.id} item=${item} />`)}
        ${live.request && html`<${Ask} thread=${{ id, host }} request=${live.request} />`}
        ${live.state === "working" && html`<p class="working"><i class="dot"></i>${items?.at(-1)?.kind === "tool" ? "Looking it up" : "Thinking"}</p>`}</div></div>`}
    <form onSubmit=${send}><input value=${text} aria-label="Ask your assistant" placeholder=${id && !problem ? "Ask something else" : "Ask about your day, your apps or anything else"} maxlength="8000" onInput=${(event) => setText(event.target.value)} />
      ${running && html`<${Button} type="button" icon="stop" label="Stop" onClick=${() => attempt(() => api("/api/stop", { id }))} />`}
      <button class="button primary square" aria-label="Ask" title="Ask" disabled=${busy || !text.trim()}><${Icon} name="send" /></button></form>
  </div>`;
}
