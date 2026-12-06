/* Aether runtime animations — motion engine rebuilt from video evidence.
   See ANIMATION-SPEC.md for the measured values driving every animation here. */
"use strict";

/* ---------------- inline SVG glyphs (stroke matched to reference) ---------------- */
const ICON = {
  brain: `<svg viewBox="0 0 24 24" fill="none" stroke="#55504D" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 5.2c-1.2-1.5-3.6-1.6-4.9-.2-1.6-.1-3 1.1-3.1 2.7-1.4.6-2 2.2-1.4 3.6-1 .9-1 2.6.1 3.5-.4 1.5.5 3.1 2 3.5.2 1.7 1.9 2.9 3.6 2.5.7 1.3 2.5 1.8 3.8.9"/>
    <path d="M12 5.2c1.2-1.5 3.6-1.6 4.9-.2 1.6-.1 3 1.1 3.1 2.7 1.4.6 2 2.2 1.4 3.6 1 .9 1 2.6-.1 3.5.4 1.5-.5 3.1-2 3.5-.2 1.7-1.9 2.9-3.6 2.5-.7 1.3-2.5 1.8-3.8.9"/>
    <path d="M12 5.2v14.6M8.4 9.2c.9.3 1.6 1 1.9 1.9M15.6 9.2c-.9.3-1.6 1-1.9 1.9M8.1 14.1c1 .1 1.9.7 2.4 1.5M15.9 14.1c-1 .1-1.9.7-2.4 1.5"/></svg>`,
  tools: `<svg viewBox="0 0 24 24" fill="none" stroke="#2F2E2C" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4.5 4.5l9.5 9.5M15.5 5.5l-1 3 3-1z"/><path d="M19.5 4.5l-9.5 9.5"/>
    <path d="M8.5 15.5l-3 3a1.7 1.7 0 0 0 2.4 2.4l3-3zM15.5 15.5l3 3a1.7 1.7 0 0 1-2.4 2.4l-3-3z"/>
    <path d="M5 8.5l2.5-2.5M16.5 18.5L19 16"/></svg>`,
  terminal: `<svg viewBox="0 0 24 24" fill="none" stroke="#2F2E2C" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M5 7l5 5-5 5M12.5 17h7"/></svg>`,
  bolt: `<svg viewBox="0 0 24 24"><path d="M13.2 2L5 13.4h5.2L9.6 22l8.4-11.6h-5.3z" fill="#3ECF8E"/></svg>`,
  chev: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" fill="none" stroke="#A5A4A2" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>`,
  mark: `<svg viewBox="0 0 24 24" fill="none" stroke="#2F2E2C" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="6"/><path d="M8 12.5l2.5 2.5L16 9"/></svg>`,
  refresh: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#2F2E2C" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/></svg>`,
  panel: `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#2F2E2C" stroke-width="1.7"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg>`,
  folder: `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#2F2E2C" stroke-width="1.7" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`,
  grid: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#2F2E2C" stroke-width="1.7"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M17 14v6M14 17h6"/></svg>`,
  down: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#2F2E2C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>`,
};

/* ---------------- markdown-lite (bold, inline code, bullets) ---------------- */
function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function inlineMd(s) {
  return escapeHtml(s)
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/`([^`]+)`/g, '<span class="code">$1</span>');
}
function blockMd(text) {
  // split into paragraphs on blank lines; "- "/"• " lines become bullets
  return text.split(/\n{2,}/).map(par => {
    const lines = par.split("\n");
    const isBullet = /^\s*[-•]\s/.test(lines[0]);
    const joined = isBullet
      ? lines.map(l => '<div class="bullet-para">' + inlineMd(l.replace(/^\s*[-•]\s/, "")) + "</div>").join("")
      : lines.map(inlineMd).join("<br>");
    return '<div class="para">' + joined + "</div>";
  }).join("");
}

/* ---------------- streaming text with faded tail reveal ---------------- */
class Stream {
  constructor(container, { cps = 150, soft = true } = {}) {
    this.el = container;
    this.cps = cps;      // characters per second (scaled by runtime speed)
    this.soft = soft;
    this.full = "";
    this.shown = 0;
    this.timer = null;
  }
  push(text) { this.full += text; this._schedule(); }
  _schedule() {
    if (this.timer) return;
    const tick = () => {
      const step = Math.max(2, Math.round(this.cps / 33));
      this.shown = Math.min(this.full.length, this.shown + step);
      this._render();
      if (this.shown < this.full.length) {
        this.timer = setTimeout(tick, 30);
      } else {
        this.timer = null;
        // solidify the soft tail once the stream pauses
        if (this.soft) {
          setTimeout(() => {
            this.el.querySelectorAll(".tail-soft").forEach(n => {
              n.classList.remove("tail-soft");
              n.innerHTML = inlineMd(n.dataset.raw || n.textContent);
            });
          }, 260);
        }
      }
    };
    this.timer = setTimeout(tick, 30);
  }
  _render() {
    const shown = this.full.slice(0, this.shown);
    const solid = shown.slice(0, shown.lastIndexOf("\n") + 1);
    const tail = shown.slice(shown.lastIndexOf("\n") + 1);
    this.el.innerHTML = blockMd(solid) +
      (tail ? '<div class="para"><span class="tail-soft">' + inlineMd(tail) + "</span></div>" : "");
    const sc = this.el.closest("#transcript, .cmd-body");
    if (sc) sc.scrollTop = sc.scrollHeight;
  }
  finish() {
    // instantly complete (used on skip)
    while (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.shown = this.full.length;
    this._render();
  }
}

/* ---------------- tool rows: loading → loaded → running → done ---------------- */
function toolRow(parent, { icon = "tools", label, nested = false, meta = "", chev = true }) {
  const row = document.createElement("div");
  row.className = "tool-row loading" + (nested ? " nested" : "");
  row.innerHTML =
    (chev ? `<span class="chev">${ICON.chev}</span>` : `<span class="chev"></span>`) +
    `<span class="glyph">${ICON[icon]}</span>` +
    `<span class="label">${label}</span>` +
    `<span class="meta"></span><span class="grow"></span><span class="dur"></span>`;
  parent.appendChild(row);
  const labelEl = row.querySelector(".label");
  const metaEl = row.querySelector(".meta");
  const durEl = row.querySelector(".dur");
  return {
    row,
    loading(text) { row.classList.add("loading"); labelEl.innerHTML = text; metaEl.textContent = ""; },
    loaded(name, count, tickFrom) {
      row.classList.remove("loading");
      labelEl.innerHTML = inlineMd(name);
      if (count != null) {
        if (tickFrom != null) {
          let n = tickFrom;
          metaEl.textContent = n + " tools";
          const iv = setInterval(() => {
            n += Math.max(1, Math.round((count - n) / 6));
            if (n >= count) { n = count; clearInterval(iv); }
            metaEl.textContent = n + " tools";
          }, 220);
        } else metaEl.textContent = count + " tools";
      }
    },
    running(text) { row.classList.add("running"); row.classList.remove("done"); labelEl.innerHTML = inlineMd(text); },
    done(text, dur) {
      row.classList.remove("running", "loading");
      row.classList.add("done");
      labelEl.innerHTML = inlineMd(text);
      durEl.textContent = dur || "";
    },
    setLabel(html) { labelEl.innerHTML = html; },
  };
}

/* ---------------- the runtime ---------------- */
class AetherRuntime {
  constructor(roots, { speed = 1 } = {}) {
    this.transcript = roots.transcript;
    this.sendBtn = roots.sendBtn;
    this.speed = speed;
    this.busy = false;
  }
  wait(ms) {
    return new Promise(res => {
      const t = Math.max(10, ms / this.speed);
      this._pending = setTimeout(res, t);
    });
  }
  setSpeed(v) { this.speed = v; }
  setRunning(on) {
    this.busy = on;
    this.sendBtn.classList.toggle("idle", !on);
    this.sendBtn.classList.toggle("running", on);
    this.sendBtn.innerHTML = on ? '<span class="stop-glyph"></span>' : '<span class="send-glyph"></span>';
  }
  addUserCard(html) {
    const c = document.createElement("div");
    c.className = "user-card";
    c.innerHTML = html;
    this.transcript.appendChild(c);
    const tools = document.createElement("div");
    tools.className = "block-tools";
    tools.innerHTML = ICON.copy;
    this.transcript.appendChild(tools);
    return c;
  }
  startThinking() {
    const wrap = document.createElement("div");
    wrap.className = "think";
    wrap.innerHTML = `<div class="think-head">${ICON.brain}<span class="hd">Thinking...</span></div>
      <div class="think-body"></div>
      <div class="stream-dot"></div>`;
    this.transcript.appendChild(wrap);
    const head = wrap.querySelector(".think-head");
    const stream = new Stream(wrap.querySelector(".think-body"), { cps: 155 });
    return {
      stream,
      say(t) { stream.push(t); },
      finishThought(seconds) {
        head.classList.add("done");
        head.querySelector(".hd").textContent = `Thought for ${seconds} seconds`;
        stream.finish();
        const dot = wrap.querySelector(".stream-dot");
        if (dot) dot.remove();
      },
    };
  }
  startAnswer() {
    const wrap = document.createElement("div");
    wrap.className = "answer";
    this.transcript.appendChild(wrap);
    const stream = new Stream(wrap, { cps: 130 });
    return { stream, say(t) { stream.push(t); } };
  }
  toolRows() {
    const wrap = document.createElement("div");
    wrap.className = "tool-rows";
    this.transcript.appendChild(wrap);
    return wrap;
  }
  commandCard() {
    const wrap = document.createElement("div");
    wrap.className = "cmd-card";
    wrap.innerHTML = `<div class="cmd-head"><span class="k">Command</span><span class="cp">${ICON.copy}</span></div>
      <div class="cmd-body"></div>
      <button class="scroll-pill">${ICON.down}</button>`;
    this.transcript.appendChild(wrap);
    const body = wrap.querySelector(".cmd-body");
    const pill = wrap.querySelector(".scroll-pill");
    body.addEventListener("scroll", () => {
      const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
      pill.classList.toggle("show", !atBottom);
    });
    pill.addEventListener("click", () => { body.scrollTop = body.scrollHeight; pill.classList.remove("show"); });
    const stream = new Stream(body, { cps: 260, soft: true });
    return {
      say(t) { stream.push(t); },
      prompt(cmd) { stream.push("$ " + cmd + "\n"); },
    };
  }
}

window.AetherRuntime = AetherRuntime;
window.ICON = ICON;
