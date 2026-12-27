// The little figures of subagents: a Claude or a Codex body, dressed for the job. Each letter below is one square of color.
import { html } from "/ui.js";

const COLORS = {
  k: "#22242a", w: "#ffffff", g: "#c9ced6", s: "#8b93a0", y: "#f2c14e", o: "#d98e2b", r: "#d9574a", n: "#4f9d69", t: "#8fd3f4", v: "#8a6fd1", b: "#9a6a43", p: "#f4b6a2",
};
const BODIES = {
  claude: {
    /** The hat sits lower, between the ears. */
    drop: 1,
    colors: { a: "#d97757", d: "#b95a3c" },
    at: [2, 5],
    rows: [
      ".aa.......aa.",
      ".aaa.....aaa.",
      ".aaaaaaaaaaa.",
      ".aaaaaaaaaaa.",
      ".aaaaaaaaaaa.",
      ".aaaaaaaaaaa.",
      "aapaaaaaaapaa",
      "aaaaaaaaaaaaa",
      ".aaaaaaaaaaa.",
      ".ddddddddddd.",
      "..aaa...aaa..",
      "..ddd...ddd..",
    ],
    eyes: { open: [[6, 9, "k", 1, 2], [10, 9, "k", 1, 2]], shut: [[5, 10, "k", 2, 1], [10, 10, "k", 2, 1]] },
  },
  codex: {
    colors: { a: "#4a8fc2", d: "#2f6c9b" },
    at: [2, 5],
    rows: [
      "...aaaaaaa...",
      "..aaaaaaaaa..",
      ".aaaaaaaaaaa.",
      ".akkkkkkkkka.",
      ".akkkkkkkkka.",
      ".akkkkkkkkka.",
      ".akkkkkkkkka.",
      "aaaaaaaaaaaaa",
      "aaaaaaaaaaaaa",
      ".addddddddda.",
      "..aa.....aa..",
      "..dd.....dd..",
    ],
    eyes: { open: [[5, 9, "t", 1, 1], [6, 10, "t", 1, 1], [5, 11, "t", 1, 1], [9, 11, "t", 3, 1]], shut: [[5, 10, "s", 2, 1], [9, 10, "s", 2, 1]] },
  },
};
/** What sits on the head, and what is in the hand. */
const HATS = {
  hard: [3, 2, ["...yyyyy...", "..yywyyyyy.", ".yyywyyyyy.", "ooooooooooo"]],
  beret: [3, 2, ["......r....", "..rrrrrrr..", ".rrrrrrrrr.", "..rrrrrr..."]],
  cap: [3, 2, ["...nnnnn...", "..nnnnnnn..", ".nnnnnnnnn.", "..nnnnnnnnnnn"]],
  helmet: [3, 2, ["...ggggg...", "..ggwggggg.", ".gggwggggg.", ".sssssssss."]],
  band: [3, 7, ["rrrrrrrrrrr"]],
  crown: [4, 2, ["y..y..y..", "yy.y.yy..", "yyyyyyy..", "yryyyry.."]],
  leaf: [7, 2, [".nn.", "nnn.", ".n..", ".n.."]],
};
const HANDS = {
  glass: [14, 7, [".sss..", "sttws.", "sttts.", "sttts.", ".sss..", "...bb.", "....bb"]],
  board: [14, 8, ["..ss..", "bbbbbb", "bwwwwb", "bwnnwb", "bwwwwb", "bwnnwb", "bbbbbb"]],
  wrench: [15, 7, ["s.s..", "sss..", ".s...", ".s...", ".s...", ".r...", ".r...", ".r..."]],
  flask: [14, 8, [".ssss.", "..gg..", "..gg..", ".gggg.", ".nnnn.", "nnwnnn", "nnnnnn"]],
  paper: [14, 8, ["ssssss", "swwwws", "swwwns", "snwnws", "swnwws", "swwwws", "ssssss"]],
  shield: [14, 8, ["vvvvvv", "vvwwvv", "vwwwwv", "vvwwvv", "vvwwvv", ".vvvv.", "..vv.."]],
  pencil: [14, 7, ["....rr", "...yyr", "...yy.", "..yy..", "..yy..", ".by...", ".kb..."]],
  globe: [14, 8, [".tttt.", "tnnttt", "tnnntt", "ttntnt", "tttnnt", ".tntt."]],
  brush: [15, 7, ["..vv", "..vv", "..ss", "..b.", ".b..", ".b..", "b..."]],
  chart: [14, 8, ["....nn", "....nn", "..yynn", "..yynn", "rryynn", "rryynn", "ssssss"]],
};
export const JOBS = {
  boss: { name: "Your thread", about: "Splits up the work and sends helpers", hat: "crown" },
  scout: { name: "Scout", about: "Finds things and reads", hat: "cap", hand: "glass" },
  planner: { name: "Planner", about: "Works out the steps", hand: "board" },
  builder: { name: "Builder", about: "Makes and fixes things", hat: "hard", hand: "wrench" },
  tester: { name: "Tester", about: "Tries if it works", hat: "band", hand: "flask" },
  reviewer: { name: "Reviewer", about: "Checks the work", hand: "paper" },
  guard: { name: "Guard", about: "Looks for security problems", hat: "helmet", hand: "shield" },
  writer: { name: "Writer", about: "Writes words", hand: "pencil" },
  designer: { name: "Designer", about: "Works on how it looks", hat: "beret", hand: "brush" },
  analyst: { name: "Analyst", about: "Works with numbers and data", hand: "chart" },
  surfer: { name: "Web reader", about: "Reads websites", hand: "globe" },
  helper: { name: "Helper", about: "Any other job", hat: "leaf" },
};

const pixels = ([left, top, rows], colors) => rows.flatMap((row, y) => [...row.matchAll(/([a-z])\1*/g)].map((run) =>
  html`<rect x=${left + run.index} y=${top + y} width=${run[0].length} height="1" fill=${colors[run[1]]} />`));

/** `state` working moves, and anything else has its eyes shut. */
export function Figure({ provider, job, state = "working", size = 88 }) {
  const { colors, at, rows, eyes, drop = 0 } = BODIES[provider] ?? BODIES.claude;
  const { hat, hand } = JOBS[job] ?? JOBS.helper;
  const all = { ...COLORS, ...colors };
  return html`<svg class="figure" data-state=${state} width=${size} height=${size * 0.9} viewBox="0 0 20 18" shape-rendering="crispEdges" aria-hidden="true">
    <g class="self">${pixels([...at, rows], all)}
      <g class="eyes">${eyes[state === "working" ? "open" : "shut"].map(([x, y, color, width, height]) => html`<rect x=${x} y=${y} width=${width} height=${height} fill=${all[color]} />`)}</g>
      ${hat && pixels([HATS[hat][0], HATS[hat][1] + (hat === "band" ? 0 : drop), HATS[hat][2]], all)}
      ${hand && html`<g class="hand">${pixels(HANDS[hand], all)}</g>`}</g></svg>`;
}
