// A page in a terminal: what is typed and clicked goes to the elements, and what changed is painted.

import { Keys } from "./keys.mjs";
import { caretOf, encode, hit, layout, nearest, viewAt } from "./layout.mjs";
import {
  SCROLLING, ScreenDocument, all, around, isCheckbox, isDisabled, isField, isPane, isUsable, isViewport, listOf, scroll,
  stopsOf, takes,
} from "./screen.mjs";
import { graphemes } from "./text.mjs";

const WHEEL = 3; // lines

// The alternate screen, clicks with their place, and pasted text marked as such.
const ENTER = "\x1b[?1049h\x1b[?1000h\x1b[?1006h\x1b[?2004h\x1b[?25l";
const LEAVE = "\x1b[0m\x1b[?2004l\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l";

// What a key does to the page.
export class Input {
  constructor(document) {
    this.document = document;
    this.at = 0; // where the focus was among what can have it
  }
  // An element that was disabled keeps the focus. When it is gone, what is in its place gets it.
  refocus() {
    const { document } = this;
    this.#lists();
    let stops = stopsOf(document);
    // A pane gives the focus to what came into it.
    const { focus } = document;
    if (focus !== null && isPane(focus)) {
      stops = stopsOf(document, null);
      document.focus = stops.includes(focus) ? focus : (stops.find((n) => [...around(n)].includes(focus)) ?? null);
    }
    if (!stops.includes(document.focus)) document.focus = stops[Math.min(this.at, stops.length - 1)] ?? null;
    this.at = Math.max(0, stops.indexOf(document.focus));
    return stops;
  }
  // The program is told of each item that is chosen, also of the first one.
  #lists() {
    const { lists, root } = this.document;
    for (const ref of lists) {
      const node = ref.deref();
      if (node === undefined) lists.delete(ref);
      else if ([...around(node)].includes(root)) {
        const { list } = node;
        list.sync();
        if (list.cursor === list.told) continue;
        list.told = list.cursor;
        if (list.cursor !== null) fire(list.cursor, "select");
      }
    }
  }
  focus(node) {
    this.document.focus = node;
    this.refocus();
    this.reveal();
  }
  // Scrolls to the focus, when the page is laid out next.
  reveal() {
    this.document.reveal = true;
    this.document.focus?.touch();
    this.document.changed();
  }
  // Takes a key, { name }, or a text that was typed or pasted, { text, pasted }. Gives what is left
  // of the text, for the page as it is after this.
  take({ name, text, pasted }) {
    this.refocus();
    if (text === undefined) return void this.key(name);
    const { focus } = this.document;
    if (focus !== null && (focus.list?.typing || isField(focus)) && !isDisabled(focus)) {
      this.reveal();
      this.#edit(focus, "", text);
      return void this.#lists();
    }
    if (pasted) return;
    const [first, ...rest] = graphemes(text);
    this.key(first === " " ? "space" : first);
    if (rest.length > 0) return { text: rest.join("") };
  }
  key(name) {
    const stops = this.refocus();
    const { focus } = this.document;
    if (focus === null) return;
    if (takes(focus, name)) {
      this.reveal();
      if (focus.list) this.#choose(focus, name);
      else if (isField(focus)) this.#edit(focus, name);
      else this.activate(focus);
      return;
    }
    for (const node of around(focus)) {
      if (node.bindings.some(({ keys }) => keys.includes(name))) return fire(node, "keydown", name);
      if (name === "enter" && node.listeners.has("submit")) return submit(node);
      if (isViewport(node) && SCROLLING.has(name)) return this.#scroll(node, name);
    }
    if (name === "tab" || name === "shift+tab") {
      const step = name === "tab" ? 1 : stops.length - 1;
      this.focus(stops[(this.at + step) % stops.length]);
    } else if (name === "left" || name === "right") this.#move(focus, name);
  }
  // A key in a list.
  #choose(node, name) {
    const { list } = node;
    const { shown, at, typing } = list;
    const page = Math.max(1, Math.floor((node.height * shown.length) / Math.max(1, node.content.length)) - 1);
    const go = (to) => list.move(shown[Math.max(0, Math.min(shown.length - 1, to))] ?? null);
    if (name === "esc") {
      list.typing = false;
      node.type_in("", 0);
    } else if (name === "enter") {
      // The first one ends the filter, so that the keys of the program work on what it left.
      if (typing) list.typing = false;
      else if (list.cursor !== null) fire(list.cursor, "click");
      node.changed();
    } else if (name === "/" && !typing) {
      list.typing = true;
      node.type_in(node.value ?? "", graphemes(node.value ?? "").length);
    } else if (name === "up" || name === "down" || (!typing && (name === "k" || name === "j"))) {
      const step = name === "up" || name === "k" ? -1 : 1;
      if (shown[at + step] !== undefined) go(at + step);
      // Past its end, an arrow leaves the list.
      else if (name.length > 1) this.#move(node.parentNode, name, node);
    } else if (name === "pageup") go(at - page);
    else if (name === "pagedown") go(at + page);
    else if (typing) this.#edit(node, name, graphemes(name).length === 1 ? name : undefined);
    else if (name === "home") go(0);
    else if (name === "end") go(shown.length - 1);
    this.#lists();
  }
  #scroll(from, name) {
    if (name === "up" || name === "down") return this.#move(from, name);
    const by = { pageup: -1, pagedown: 1, home: -Infinity, end: Infinity }[name];
    for (const view of around(from)) {
      // A page keeps one line of the one before it.
      if (isViewport(view) && scroll(view, by * Math.max(1, view.height - 1))) return;
    }
  }
  // Moves the focus to what is nearest in a direction, first in the viewport around `from` and then
  // in those around it. One that has more to show scrolls by a line, until what is next is on the
  // screen.
  #move(from, name, inner = null) {
    const step = { up: -1, down: 1, left: 0, right: 0 }[name];
    for (const view of around(from)) {
      if (!isViewport(view)) continue;
      const next = nearest(view.content, [this.document.focus, inner], stopsOf(this.document), name);
      if (next !== null) {
        const near = step === 0 || (next.top <= view.top + view.height && next.bottom >= view.top - 1);
        if (near) return this.focus(next.node);
      }
      if (step !== 0 && scroll(view, step)) return;
      inner = view;
    }
  }
  wheel(view, step) {
    for (const node of around(view)) if (isViewport(node) && scroll(node, step * WHEEL)) return;
  }
  click(node) {
    // The first click chooses an item, and one on the chosen item is as Enter.
    const list = node?.tag === "item" ? listOf(node) : null;
    if (list !== null) {
      this.refocus();
      const chosen = list.cursor === node && this.document.focus === list.node;
      list.move(node);
      this.focus(list.node);
      if (chosen) fire(node, "click");
      return;
    }
    if (!this.refocus().includes(node) || isDisabled(node)) return;
    this.focus(node);
    if (isUsable(node) && !isField(node)) this.activate(node);
  }
  activate(node) {
    if (isCheckbox(node)) {
      node.checked = !node.checked;
      fire(node, "change");
    } else if (node.type === "submit") submit(node);
    else fire(node, "click");
  }
  #edit(node, name, text) {
    const value = graphemes(node.value ?? "");
    const at = Math.min(node.caret, value.length);
    const move = (to) => node.type_in(value.join(""), Math.max(0, Math.min(value.length, to)));
    const change = (before, after) => {
      const now = before + after;
      if (now === value.join("")) return;
      // Counted again, since what was typed can join with what is before it.
      node.type_in(now, graphemes(before).length);
      fire(node, "input");
    };
    const before = value.slice(0, at).join("");
    const after = value.slice(at).join("");
    if (text !== undefined) return change(before + text, after);
    switch (name) {
      case "left":
        return move(at - 1);
      case "right":
        return move(at + 1);
      case "home":
      case "ctrl+a":
        return move(0);
      case "end":
      case "ctrl+e":
        return move(value.length);
      case "backspace":
        return change(value.slice(0, Math.max(0, at - 1)).join(""), after);
      case "delete":
        return change(before, value.slice(at + 1).join(""));
      case "ctrl+u":
        return change("", after);
    }
  }
}

const fire = (node, name, key) => node.listeners.get(name)?.({ type: name, currentTarget: node, key });

// Submits the form around `node`, unless the button for it is disabled.
function submit(node) {
  let form = node;
  while (form !== null && !form.listeners.has("submit")) form = form.parentNode;
  if (form === null) return;
  const [button] = all(form, (n) => n.tag === "button" && n.type === "submit");
  if (button !== undefined && isDisabled(button)) return;
  fire(form, "submit");
}

let current = null; // a process has one terminal

class Session {
  constructor(document) {
    this.document = document;
    this.input = new Input(document);
    this.keys = new Keys((key) => this.take(key));
    this.waiting = []; // keys, for `press`
    this.wake = null;
    this.lines = [];
    this.shown = [];
    this.painting = null;
    this.over = new Promise((resolve) => (this.exit = resolve));
    this.colors = !process.env.NO_COLOR;
    document.changed = () => (this.painting ??= setTimeout(() => this.paint(), 0));
    this.onData = (data) => this.keys.push(data);
    this.onResize = () => {
      this.shown = null;
      document.changed();
    };
    // Leaves the terminal as it was also when the process ends without `stop`.
    this.onExit = () => this.leave();
    this.onSignal = (signal) => {
      this.stop();
      process.kill(process.pid, signal);
    };
  }
  start() {
    const { stdin, stdout } = process;
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.on("data", this.onData);
    stdin.on("end", this.exit);
    stdin.resume();
    stdout.on("resize", this.onResize);
    process.on("exit", this.onExit);
    for (const signal of ["SIGTERM", "SIGHUP"]) process.on(signal, this.onSignal);
    stdout.write(ENTER);
    this.document.changed();
  }
  leave() {
    try {
      process.stdin.setRawMode(false);
      process.stdout.write(LEAVE);
    } catch {
      // The terminal is gone.
    }
  }
  stop() {
    if (current !== this) return;
    current = null;
    const { stdin, stdout } = process;
    clearTimeout(this.painting);
    this.document.changed = () => {};
    this.keys.close();
    this.waiting = [];
    stdin.off("data", this.onData);
    stdin.off("end", this.exit);
    stdin.pause();
    stdout.off("resize", this.onResize);
    process.off("exit", this.onExit);
    for (const signal of ["SIGTERM", "SIGHUP"]) process.off(signal, this.onSignal);
    this.leave();
  }
  take(key) {
    // Not in its turn, so that a program that is stuck can be left.
    if (key.name === "ctrl+c") return this.exit();
    this.waiting.push(key);
    this.wake?.();
    this.wake = null;
  }
  next(signal) {
    if (this.waiting.length > 0) return undefined;
    signal.addEventListener("abort", () => (this.wake = null), { once: true });
    return new Promise((resolve) => (this.wake = resolve));
  }
  press() {
    const key = this.waiting.shift();
    if (key === undefined) return;
    if (this.painting !== null) this.paint(); // the places of the elements are looked at
    if (key.click !== undefined) return this.input.click(hit(this.lines, key.click.x, key.click.y));
    if (key.wheel !== undefined) return this.input.wheel(viewAt(this.lines, key.wheel.x, key.wheel.y, this.document.root), key.wheel.step);
    const rest = this.input.take(key);
    if (rest !== undefined) this.waiting.unshift(rest);
  }
  paint() {
    clearTimeout(this.painting);
    this.painting = null;
    if (current !== this) return;
    const { stdout } = process;
    this.input.refocus();
    this.lines = layout(this.document, stdout.columns || 80, stdout.rows || 24);
    // That laid out what was changed until now.
    clearTimeout(this.painting);
    this.painting = null;
    const now = this.lines.map((line) => encode(line, this.colors));
    let out = "";
    if (this.shown === null) out += "\x1b[0m\x1b[2J";
    const before = this.shown ?? [];
    for (let y = 0; y < Math.max(now.length, before.length); y++) {
      if (now[y] !== before[y]) out += `\x1b[${y + 1};1H\x1b[2K${now[y] ?? ""}`;
    }
    this.shown = now;
    // The terminal's own cursor, since that is where an input method shows what it converts.
    const caret = caretOf(this.lines);
    out += caret === null ? "\x1b[?25l" : `\x1b[${caret.y + 1};${caret.x + 1}H\x1b[?25h`;
    stdout.write(`\x1b[?2026h\x1b[?25l${out}\x1b[?2026l`);
  }
}

export const sheet = () => new ScreenDocument();

export function rule(
  document, name, direction, width, height, align, alignVertical, truncate, gap, padding, border, color, background, bold, dim,
  italic, underline, inverse, strike,
) {
  const all = {
    direction, width, height, align, alignVertical, truncate, gap, padding, border, color, background, bold, dim, italic, underline,
    inverse, strike,
  };
  // What was left out does not change what another class says.
  document.rules.push([name, Object.fromEntries(Object.entries(all).filter(([, v]) => v))]);
}

export function start(document) {
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) throw new Error("the standard input and output are not a terminal");
  if (current !== null) throw new Error("the terminal shows a page already");
  current = new Session(document);
  current.start();
  return document.root;
}

export const next = (signal) => current?.next(signal);
export const press = () => current?.press();
export const exit = () => current?.exit();
export const exited = () => current?.over;
export const stop = () => current?.stop();
