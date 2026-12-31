// The document of a terminal: the nodes that the kernel makes in it, and how they are laid out in
// columns and lines. It reads no input and writes nothing, so it can be tested by itself.

import { checkName, shownName } from "./keys.mjs";

export class ScreenDocument {
  constructor(changed = () => {}) {
    this.changed = changed; // called when the screen is to be painted again
    this.rules = []; // [class, style] in the order of the sheet
    this.root = this.createElement("div");
    this.focus = null;
  }
  createElement(tag) {
    return new ScreenNode(this, tag, "");
  }
  createElementNS(_, tag) {
    return this.createElement(tag);
  }
  createTextNode(data) {
    return new ScreenNode(this, null, data);
  }
}

class ScreenNode {
  #data;
  #value;
  #checked = false;
  constructor(document, tag, data) {
    this.ownerDocument = document;
    this.tag = tag; // null for a text
    this.#data = data;
    this.attributes = new Map();
    this.listeners = new Map();
    this.parentNode = null;
    this.firstChild = null;
    this.lastChild = null;
    this.previousSibling = null;
    this.nextSibling = null;
    this.bindings = []; // of `keys`: { keys, help }
    this.caret = 0; // in graphemes, for a text field
  }
  get nodeType() {
    return this.tag === null ? 3 : 1;
  }
  get type() {
    return this.attributes.get("type");
  }
  get data() {
    return this.#data;
  }
  set data(data) {
    this.#data = data;
    this.ownerDocument.changed();
  }
  get value() {
    return this.#value;
  }
  // From the program. The caret goes to the end, as the text is another one.
  set value(value) {
    this.type_in(value, graphemes(value).length);
  }
  type_in(value, caret) {
    this.#value = value;
    this.caret = caret;
    this.ownerDocument.changed();
  }
  get checked() {
    return this.#checked;
  }
  set checked(on) {
    this.#checked = on;
    this.ownerDocument.changed();
  }
  *children() {
    for (let n = this.firstChild; n !== null; n = n.nextSibling) yield n;
  }
  set textContent(_) {
    for (let n = this.firstChild; n !== null; ) {
      const next = n.nextSibling;
      n.parentNode = n.previousSibling = n.nextSibling = null;
      n = next;
    }
    this.firstChild = this.lastChild = null;
    this.ownerDocument.changed();
  }
  insertBefore(node, next) {
    if (node === next) return;
    node.remove();
    const previous = next === null ? this.lastChild : next.previousSibling;
    node.parentNode = this;
    node.previousSibling = previous;
    node.nextSibling = next;
    if (previous === null) this.firstChild = node;
    else previous.nextSibling = node;
    if (next === null) this.lastChild = node;
    else next.previousSibling = node;
    this.ownerDocument.changed();
  }
  remove() {
    const parent = this.parentNode;
    if (parent === null) return;
    if (this.previousSibling === null) parent.firstChild = this.nextSibling;
    else this.previousSibling.nextSibling = this.nextSibling;
    if (this.nextSibling === null) parent.lastChild = this.previousSibling;
    else this.nextSibling.previousSibling = this.previousSibling;
    this.parentNode = this.previousSibling = this.nextSibling = null;
    this.ownerDocument.changed();
  }
  setAttribute(name, value) {
    if (this.tag === "keys" && name === "bind") this.bindings = readBindings(value);
    this.attributes.set(name, value);
    this.ownerDocument.changed();
  }
  removeAttribute(name) {
    if (this.tag === "keys" && name === "bind") this.bindings = [];
    this.attributes.delete(name);
    this.ownerDocument.changed();
  }
  addEventListener(name, f) {
    this.listeners.set(name, f);
  }
}

// What can be used.

export const isCheckbox = (node) => node.tag === "input" && node.type === "checkbox";
export const isField = (node) => node.tag === "input" && node.type !== "checkbox";
export const isDisabled = (node) => node.attributes.has("disabled");
const isControl = (node) => node.tag === "input" || node.tag === "button";
export const isUsable = (node) =>
  node.tag !== null && !isDisabled(node) && (isControl(node) || node.listeners.has("click"));

function readBindings(text) {
  return text.split("\n").map((line) => {
    const [names, help] = line.split("\t");
    const keys = names.split(" ").filter((name) => name !== "");
    keys.forEach(checkName);
    return { keys, help };
  });
}

// `node` and the elements around it, from the inside.
export function* around(node) {
  for (let n = node; n !== null; n = n.parentNode) yield n;
}

// What can have the focus, in its order: what can be used, and `keys` with nothing of that in it.
export function stopsOf(document) {
  const found = [];
  const walk = (node) => {
    const before = found.length;
    if (node === document.focus || isUsable(node)) found.push(node);
    for (const child of node.children()) walk(child);
    if (found.length === before && node.tag === "keys" && node.bindings.length > 0) found.push(node);
  };
  walk(document.root);
  return found;
}

// The bindings that work where the focus is, the first to get a key first, without the keys that
// something before them takes.
export function active(document) {
  const taken = new Set();
  const found = [];
  for (const node of around(document.focus)) {
    for (const { keys, help } of node.bindings) {
      const free = keys.filter((name) => !taken.has(name) && !takes(document.focus, name));
      free.forEach((name) => taken.add(name));
      if (free.length > 0) found.push({ keys: free, help });
    }
  }
  return found;
}

const EDITING = new Set(["left", "right", "home", "end", "backspace", "delete", "space", "ctrl+a", "ctrl+e", "ctrl+u"]);

// Whether an element takes a key for itself.
export function takes(node, name) {
  if (isDisabled(node)) return false;
  if (isField(node)) return EDITING.has(name) || graphemes(name).length === 1;
  return isUsable(node) && (name === "enter" || name === "space");
}

// All below `node` for which `test` holds, in their order.
export function all(node, test, found = []) {
  for (const child of node.children()) {
    if (test(child)) found.push(child);
    all(child, test, found);
  }
  return found;
}

// Columns.

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export const graphemes = (text) => Array.from(segmenter.segment(text), (s) => s.segment);

const WIDE =
  /^[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{1f200}-\u{1f2ff}\u{20000}-\u{3fffd}]|\p{Emoji_Presentation}|\ufe0f/u;
export const columns = (grapheme) => (WIDE.test(grapheme) ? 2 : 1);

let focused = new Set(); // what the focus is on or in, while a screen is laid out

// Layout.
//
// A box is a list of lines, and a line a list of cells: a grapheme, its columns, its style and the
// element that a click on it is for.

// Nothing that a text holds may reach the terminal as an instruction to it.
const clean = (text) => text.replace(/[\x00-\x1f\x7f-\x9f]/g, " ");

const cells = (text, style, node = null) =>
  graphemes(clean(text)).map((g) => ({ text: g, columns: columns(g), style, node, caret: false }));
const lengthOf = (line) => line.reduce((n, cell) => n + cell.columns, 0);
const widthOf = (box) => box.reduce((n, line) => Math.max(n, lengthOf(line)), 0);
const blank = (n, style) => (n > 0 ? cells(" ".repeat(n), { background: style.background }) : []);

const INLINE = new Set(["span", "strong", "em", "code", "a", "button", "input", "label", "img"]);
const isInline = (node) => node.tag === null || INLINE.has(node.tag);

const OF_TAG = {
  h1: { bold: true },
  h2: { bold: true },
  h3: { bold: true },
  th: { bold: true },
  strong: { bold: true },
  em: { italic: true },
  a: { underline: true },
  tr: { direction: "horizontal", gap: 2 },
};

function styleOf(node) {
  const style = { direction: "", gap: 0, padding: 0, border: "", ...OF_TAG[node.tag] };
  const classes = (node.attributes.get("class") ?? "").split(/\s+/);
  for (const [name, rule] of node.ownerDocument.rules) {
    const [of, focus] = name.split(":");
    if (classes.includes(of) && (focus === undefined || focused.has(node))) Object.assign(style, rule);
  }
  return style;
}

const FIELD = 24;

function fieldBox(node, style, hasFocus) {
  const value = node.value ?? "";
  const shown =
    value === ""
      ? cells(node.attributes.get("placeholder") ?? "", { ...style, underline: true, dim: true }, node)
      : cells(value, { ...style, underline: true }, node);
  // The caret can be after the last one.
  const line = [...shown, ...cells(" ", { ...style, underline: true }, node)];
  if (hasFocus) line[value === "" ? 0 : Math.min(node.caret, line.length - 1)].caret = true;
  // The part of it that has the caret.
  let from = 0;
  const caret = line.findIndex((cell) => cell.caret);
  while (lengthOf(line.slice(from, caret + 1)) > FIELD) from++;
  const part = clip(line.slice(from), FIELD);
  return [[...part, ...cells(" ".repeat(FIELD - lengthOf(part)), { ...style, underline: true }, node)]];
}

function helpBox(node, style) {
  const shown = active(node.ownerDocument).filter(({ help }) => help !== "");
  const line = shown.flatMap(({ keys, help }, k) => [
    ...cells(k > 0 ? " • " : "", { ...style, dim: true }),
    ...cells(keys.map(shownName).join("/"), style),
    ...cells(` ${help}`, { ...style, dim: true }),
  ]);
  return line.length > 0 ? [line] : [];
}

function boxOf(node, outside, pre) {
  if (node.tag === null) {
    if (node.data === "") return [];
    return (pre ? node.data.split(/\r?\n/) : [node.data]).map((line) => cells(line, outside));
  }
  const { direction, gap, padding, border, ...own } = styleOf(node);
  let style = { ...outside, ...own };
  const hasFocus = node.ownerDocument.focus === node;
  if (isField(node)) return fieldBox(node, style, hasFocus);
  if (isCheckbox(node)) return [cells(node.checked ? "[x]" : "[ ]", { ...style, inverse: hasFocus || style.inverse }, node)];
  if (node.tag === "help") return helpBox(node, style);
  if (node.tag === "img") return [cells(node.attributes.get("alt") ?? "", style)];
  if (isDisabled(node)) style = { ...style, dim: true };
  else if (hasFocus && node.tag !== "keys") style = { ...style, inverse: true };

  const inside = [];
  for (const child of node.children()) {
    const box = boxOf(child, style, pre || node.tag === "pre");
    if (box.length > 0) inside.push({ child, box });
  }
  let box =
    direction === "horizontal" ? beside(inside, () => gap, style)
    : direction === "vertical" ? stacked(inside.map((i) => i.box), gap)
    : flow(inside, gap, style);

  if (node.tag === "button") {
    box = beside([{ box: [cells("[ ", style)] }, { box }, { box: [cells(" ]", style)] }], () => 0, style);
  }
  if (padding > 0 || border !== "") box = framed(box, padding, border, style);
  if (node.tag === "button" || node.tag === "keys" || node.listeners.has("click")) {
    box = box.map((line) => line.map((cell) => ({ ...cell, node: cell.node ?? node })));
  }
  return box;
}

// What is inline goes on one line, and the others below one another. A control keeps a column from
// what is beside it.
function flow(inside, gap, style) {
  const boxes = [];
  let line = [];
  const end = () => {
    if (line.length > 0) boxes.push(beside(line, apart, style));
    line = [];
  };
  for (const item of inside) {
    if (isInline(item.child)) line.push(item);
    else {
      end();
      boxes.push(item.box);
    }
  }
  end();
  return stacked(boxes, gap);
}

function apart(left, right) {
  if (!isControl(left.child) && !isControl(right.child)) return 0;
  return left.box[0].at(-1)?.text === " " && !isControl(left.child) ? 0 : right.box[0][0]?.text === " " && !isControl(right.child) ? 0 : 1;
}

function beside(items, gapOf, style) {
  const height = items.reduce((n, { box }) => Math.max(n, box.length), 0);
  const lines = Array.from({ length: height }, () => []);
  items.forEach((item, k) => {
    const gap = k > 0 ? gapOf(items[k - 1], item) : 0;
    const width = widthOf(item.box);
    const last = k === items.length - 1;
    for (let y = 0; y < height; y++) {
      const line = item.box[y] ?? [];
      lines[y].push(...blank(gap, style), ...line, ...(last ? [] : blank(width - lengthOf(line), style)));
    }
  });
  return lines;
}

const stacked = (boxes, gap) =>
  boxes.flatMap((box, k) => (k > 0 ? [...Array.from({ length: gap }, () => []), ...box] : box));

const BORDERS = { single: "┌─┐│└┘", rounded: "╭─╮│╰╯", double: "╔═╗║╚╝" };

function framed(box, padding, border, style) {
  const width = widthOf(box);
  const side = blank(padding, style);
  const lines = box.map((line) => [...side, ...line, ...blank(width - lengthOf(line), style), ...side]);
  if (border === "") return lines;
  const [topLeft, across, topRight, down, bottomLeft, bottomRight] = BORDERS[border];
  const edge = across.repeat(width + padding * 2);
  // The border has the colors of the box and nothing else of its style.
  const look = { color: style.color, background: style.background, dim: style.dim };
  return [
    cells(topLeft + edge + topRight, look),
    ...lines.map((line) => [...cells(down, look), ...line, ...cells(down, look)]),
    cells(bottomLeft + edge + bottomRight, look),
  ];
}

function clip(line, width) {
  let used = 0;
  const end = line.findIndex((cell) => (used += cell.columns) > width);
  return end < 0 ? line : line.slice(0, end);
}

// The lines of the screen. What does not fit is cut off.
export function layout(document, width, height) {
  focused = new Set(around(document.focus));
  return boxOf(document.root, {}, false).slice(0, height).map((line) => clip(line, width));
}

// The element at a column and a line, both from 0, or null.
export function hit(lines, x, y) {
  let at = 0;
  for (const cell of lines[y] ?? []) if ((at += cell.columns) > x) return cell.node;
  return null;
}

// The element of `stops` that is nearest to `from` in a direction, or null.
export function nearest(lines, from, stops, direction) {
  const areas = new Map();
  lines.forEach((line, y) => {
    let x = 0;
    for (const { node, columns } of line) {
      const area = areas.get(node) ?? { left: x, right: x, top: y, bottom: y };
      area.left = Math.min(area.left, x);
      area.right = Math.max(area.right, x + columns - 1);
      area.bottom = y;
      areas.set(node, area);
      x += columns;
    }
  });
  const here = areas.get(from);
  if (here === undefined) return null;
  const apartBy = (a, b, c, d) => Math.max(0, c - b, a - d); // of the ranges a..b and c..d
  let best = null;
  for (const node of stops) {
    const there = areas.get(node);
    if (node === from || there === undefined) continue;
    const along = {
      up: here.top - there.bottom,
      down: there.top - here.bottom,
      left: here.left - there.right,
      right: there.left - here.right,
    }[direction];
    if (along <= 0) continue;
    const upright = direction === "up" || direction === "down";
    const beside = upright
      ? apartBy(here.left, here.right, there.left, there.right)
      : apartBy(here.top, here.bottom, there.top, there.bottom);
    // To the left and to the right, only what is on the same lines.
    if (!upright && beside > 0) continue;
    const distance = [along, beside, Math.abs(here.left - there.left)];
    if (best === null || less(distance, best.distance)) best = { node, distance };
  }
  return best?.node ?? null;
}

function less(a, b) {
  const k = a.findIndex((n, k) => n !== b[k]);
  return k >= 0 && a[k] < b[k];
}

// Where the caret is, or null.
export function caretOf(lines) {
  for (let y = 0; y < lines.length; y++) {
    const k = lines[y].findIndex((cell) => cell.caret);
    if (k >= 0) return { x: lengthOf(lines[y].slice(0, k)), y };
  }
  return null;
}

export const plain = (line) => line.map((cell) => cell.text).join("");

const CODES = { bold: 1, dim: 2, italic: 3, underline: 4, inverse: 7, strike: 9 };

// A line with its styles, as a terminal reads it.
export function encode(line, colors = true) {
  let out = "";
  let last = "\x1b[0m";
  for (const { text, style } of line) {
    const codes = Object.keys(CODES).filter((name) => style[name]).map((name) => CODES[name]);
    if (colors && style.color) codes.push(`3${style.color}`);
    if (colors && style.background) codes.push(`4${style.background}`);
    const now = `\x1b[${["0", ...codes].join(";")}m`;
    if (now !== last) out += now;
    last = now;
    out += text;
  }
  return `${out}\x1b[0m`;
}
