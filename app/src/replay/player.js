// Plays back what an agent did. One file without imports: the app runs it, and
// an exported replay carries its source. It only ever writes text nodes, since
// everything it shows came from a server or an agent.

const TYPE_MS = 18;

/** Drawn, since many fonts lack these signs. In a 16 by 16 box. */
const ICONS = {
  play: "M4 2.5v11l9-5.5z",
  pause: "M4 3h3v10H4zM9 3h3v10H9z",
  previous: "M3 3h2v10H3zM13 3v10L6 8z",
  next: "M11 3h2v10h-2zM3 3v10l7-5z",
};

function icon(button, name) {
  const svg = "http://www.w3.org/2000/svg";
  const box = document.createElementNS(svg, "svg");
  box.setAttribute("viewBox", "0 0 16 16");
  box.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg, "path");
  path.setAttribute("d", ICONS[name]);
  box.append(path);
  button.replaceChildren(box);
}

/** The lines of two texts as [mark, line], in order. */
export function diffLines(before, after) {
  const split = (t) => {
    const lines = t.split("\n");
    if (lines.at(-1) === "") lines.pop();
    return lines;
  };
  const a = split(before);
  const b = split(after);
  if (a.length * b.length > 250000)
    return [...a.map((l) => ["-", l]), ...b.map((l) => ["+", l])];
  // Longest common subsequence, from the end.
  const len = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      len[i][j] =
        a[i] === b[j]
          ? len[i + 1][j + 1] + 1
          : Math.max(len[i + 1][j], len[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push([" ", a[i]]);
      i++;
      j++;
    } else if (
      i < a.length &&
      (j >= b.length || len[i + 1][j] >= len[i][j + 1])
    )
      out.push(["-", a[i++]]);
    else out.push(["+", b[j++]]);
  }
  return out;
}

/** When each step starts, asks, runs and ends, in milliseconds of playback. */
export function timeline(steps) {
  let at = 0;
  return steps.map((s) => {
    const start = at;
    const typed = start + Math.min(1600, 200 + s.command.length * TYPE_MS);
    const answered = typed + (s.asked ? 1300 : 0);
    const shown = answered + Math.min(1200, 250 + (s.ms ?? 0) / 4);
    const lines = (s.output ?? "").split("\n").length + (s.change ? 8 : 0);
    at = shown + Math.min(3500, 1000 + lines * 90);
    return { start, typed, answered, shown, end: at };
  });
}

/**
 * Shows a replay inside `host`. `data` has `title`, `subtitle`, `steps`,
 * `labels` and, for a shared page, `link`. Returns a function that removes it.
 */
export function mountReplay(host, data, css) {
  const outer = document.createElement("div");
  outer.style.height = "100%";
  host.append(outer);
  const root = outer.attachShadow({ mode: "open" });
  const L = data.labels;

  const el = (parent, tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
  };
  el(root, "style", "", css);
  const app = el(root, "div", "replay");
  app.tabIndex = 0;

  const head = el(app, "header");
  el(head, "h1", "", data.title);
  el(head, "p", "", data.subtitle);

  const list = el(app, "ol", "steps");
  const times = timeline(data.steps);
  const total = times.at(-1)?.end ?? 0;

  const nodes = data.steps.map((s) => {
    const li = el(list, "li", `step ${s.state}`);
    const top = el(li, "div", "top");
    el(top, "span", "host", s.host);
    el(top, "span", "tool", s.tool);
    el(top, "time", "", s.time);
    if (s.reason) el(li, "p", "reason", s.reason);
    const line = el(li, "pre", "command");
    el(line, "span", "prompt", "$ ");
    const command = el(line, "span");
    const ask = s.asked ? el(li, "p", "ask") : null;
    const result = el(li, "div", "result");
    if (s.change) {
      const c = s.change;
      const box = el(result, "pre", "diff");
      el(box, "div", "path", `${c.path}${c.line > 1 ? `:${c.line}` : ""}`);
      if (!c.compared) el(box, "div", "note", L.unknown);
      else if (c.old === null) el(box, "div", "note", L.created);
      const rows =
        c.compared && c.old !== null
          ? diffLines(c.old, c.new)
          : diffLines("", c.new);
      for (const [mark, text] of rows)
        el(
          box,
          "div",
          mark === "+" ? "add" : mark === "-" ? "del" : "",
          `${mark} ${text}`,
        );
      if (c.cut) el(box, "div", "note", "…");
    }
    if (s.output) el(result, "pre", "output", s.output);
    if (s.error) el(result, "p", "error", s.error);
    el(result, "p", "status", s.status);
    return { li, command, ask, result };
  });

  const bar = el(app, "footer");
  const button = (label, text, run) => {
    const b = el(bar, "button", "", text);
    b.type = "button";
    b.title = label;
    b.setAttribute("aria-label", label);
    b.addEventListener("click", run);
    return b;
  };
  icon(
    button(L.previous, "", () => jump(-1)),
    "previous",
  );
  const play = button(L.play, "", () => toggle());
  icon(
    button(L.next, "", () => jump(1)),
    "next",
  );
  const seek = el(bar, "input");
  seek.type = "range";
  seek.min = "0";
  seek.max = String(total);
  seek.step = "10";
  seek.setAttribute("aria-label", L.position);
  seek.addEventListener("input", () => {
    now = Number(seek.value);
    draw();
  });
  const count = el(bar, "span", "count");
  const SPEEDS = [1, 2, 4];
  let speed = 1;
  const rate = button(L.speed, "1×", () => {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    rate.textContent = `${speed}×`;
  });
  if (data.link) {
    const a = el(bar, "a", "", data.link.text);
    a.href = data.link.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }

  let now = 0;
  let playing = false;
  let last = 0;
  let frame = 0;
  let current = -1;
  let drawn = null;

  function draw() {
    let step = 0;
    data.steps.forEach((s, i) => {
      const t = times[i];
      const n = nodes[i];
      n.li.hidden = now < t.start;
      if (now < t.start) return;
      step = i;
      const part = Math.min(1, (now - t.start) / (t.typed - t.start));
      const text = s.command.slice(0, Math.ceil(s.command.length * part));
      if (n.command.textContent !== text) n.command.textContent = text;
      if (n.ask) {
        n.ask.hidden = now < t.typed;
        const waiting = now < t.answered;
        n.ask.className = waiting ? "ask waiting" : "ask";
        n.ask.textContent = waiting ? L.waiting : s.decision;
      }
      n.result.hidden = now < t.shown;
    });
    nodes.forEach((n, i) => n.li.classList.toggle("current", i === step));
    seek.value = String(now);
    count.textContent = `${Math.min(step + 1, nodes.length)} / ${nodes.length}`;
    // Only on a change: a button rebuilt while pressed loses the click.
    if (drawn !== playing) {
      drawn = playing;
      icon(play, playing ? "pause" : "play");
      play.title = playing ? L.pause : L.play;
      play.setAttribute("aria-label", play.title);
    }
    if (playing || step !== current) list.scrollTop = list.scrollHeight;
    current = step;
  }

  function tick(time) {
    if (!playing) return;
    now = Math.min(total, now + Math.min(100, time - last) * speed);
    last = time;
    if (now >= total) playing = false;
    draw();
    if (playing) frame = requestAnimationFrame(tick);
  }

  function toggle() {
    playing = !playing && total > 0;
    if (playing) {
      if (now >= total) now = 0;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
    draw();
  }

  /** To the end of the next step, or of the previous one. */
  function jump(by) {
    const i = times.findIndex((t) => now < t.end);
    const at = (i < 0 ? times.length : i) + (by > 0 ? 0 : -2);
    now = by > 0 ? (times[at]?.end ?? total) : (times[at]?.end ?? 0);
    // `end` is where the next step starts; stay on this one.
    if (now > 0 && now < total) now -= 1;
    draw();
  }

  app.addEventListener("keydown", (e) => {
    if (e.key === " " && e.target === app) toggle();
    else if (e.key === "ArrowRight" && e.target !== seek) jump(1);
    else if (e.key === "ArrowLeft" && e.target !== seek) jump(-1);
    else return;
    e.preventDefault();
  });

  draw();
  toggle();
  return () => {
    playing = false;
    cancelAnimationFrame(frame);
    outer.remove();
  };
}
