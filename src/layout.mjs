// How the nodes of a screen are laid out in columns and lines.
//
// A box is a list of lines (`text.mjs`). An element is given the columns and the lines that there
// are for it, and takes no more columns than that. What it gave is kept in `laid` until something
// in it changes, so that one line that changes in a long list does not lay out the list.

import { active, around, isCheckbox, isControl, isDisabled, isField, isPane, listOf } from "./screen.mjs";
import { shownName } from "./keys.mjs";
import { blank, cells, clip, lengthOf, truncate, widthOf, wrap } from "./text.mjs";

const FILL = -1;

const INLINE = new Set(["span", "strong", "em", "code", "a", "button", "input", "label", "img"]);
const isInline = (node) => node.tag === null || INLINE.has(node.tag);

const NONE = {
  fit: false, direction: "", width: 0, height: 0, align: "", alignVertical: "", truncate: false, gap: 0, padding: 0, border: "",
};
const OF_TAG = {
  h1: { bold: true },
  h2: { bold: true },
  h3: { bold: true },
  th: { bold: true },
  strong: { bold: true },
  em: { italic: true },
  a: { underline: true },
  tr: { direction: "horizontal", gap: 2 },
  viewport: { width: FILL, height: FILL },
  // As many lines as it needs, of those that a viewport would take.
  list: { width: FILL, height: FILL, fit: true },
  item: { width: FILL },
};

let focused = new Set(); // what the focus is on or in, while a screen is laid out

const isSelected = (node) => node.tag === "item" && listOf(node)?.cursor === node;

// What the sheet says of an element: how it is laid out, and its looks.
function styleOf(node) {
  const style = { ...NONE, ...OF_TAG[node.tag] };
  const classes = (node.attributes.get("class") ?? "").split(/\s+/);
  for (const [name, rule] of node.ownerDocument.rules) {
    const [of, when] = name.split(":");
    if (!classes.includes(of) || (when === "focus" && !focused.has(node)) || (when === "selected" && !isSelected(node))) continue;
    Object.assign(style, rule);
    if (rule.height !== undefined) style.fit = false;
  }
  return style;
}

const same = (a, b) => {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
};

// The looks inside of an element: those around it and its own. The same object as before when they
// are the same, so that what is in it is known to have the same looks.
function looksOf(node, own, outside) {
  const looks = { ...outside };
  for (const name of Object.keys(own)) if (!(name in NONE)) looks[name] = own[name];
  if (isDisabled(node)) looks.dim = true;
  else if (node.ownerDocument.focus === node && !isPane(node) && !isField(node)) looks.inverse = true;
  // The chosen item can be told from the others when the focus is elsewhere too.
  if (isSelected(node)) looks[focused.has(node) ? "inverse" : "bold"] = true;
  if (node.look !== null && same(node.look, looks)) return node.look;
  return (node.look = looks);
}

// Whether an element takes all the columns or lines that there are, itself or for what is in it.
function fills(node, axis) {
  if (node.tag === null) return false;
  return (node.fills ??= { width: seeFills(node, "width"), height: seeFills(node, "height") })[axis];
}

function seeFills(node, axis) {
  const own = styleOf(node)[axis];
  if (own !== 0) return own === FILL;
  for (const child of node.children()) if (fills(child, axis)) return true;
  return false;
}

// `total` in `n` parts, each at least 1.
const shares = (total, n) =>
  Array.from({ length: n }, (_, k) => Math.max(1, Math.floor(total / n) + (k < total % n ? 1 : 0)));

// Boxes.

function boxOf(node, outside, pre, width, height) {
  if (node.hidden) return [];
  const { laid } = node;
  if (laid !== null && laid.outside === outside && laid.pre === pre && laid.width === width && laid.height === height) {
    return laid.box;
  }
  const box = lay(node, outside, pre, width, height);
  node.laid = { outside, pre, width, height, box };
  return box;
}

function lay(node, outside, pre, width, height) {
  const own = styleOf(node);
  const looks = looksOf(node, own, outside);
  const edge = own.border === "" ? 0 : 1;
  const across = own.width > 0 ? Math.min(own.width, width) : width;
  const down = own.height > 0 ? own.height : height;
  const innerWidth = Math.max(1, across - (edge + own.padding) * 2);
  const innerHeight = Math.max(1, down - edge * 2);

  let box =
    node.tag === "help" ? helpBox(node, looks, innerWidth)
    : node.tag === "viewport" ? viewportBox(node, own, looks, pre, innerWidth, innerHeight)
    : node.tag === "list" ? listBox(node, own, looks, pre, innerWidth, innerHeight)
    : isInline(node) ? runBox([node], own, outside, pre, innerWidth, innerHeight, true)
    : insideBox(node, own, looks, pre || node.tag === "pre", innerWidth, innerHeight);

  const wanted = own.width === 0 ? Math.min(innerWidth, widthOf(box)) : innerWidth;
  if (own.width !== 0 || own.align !== "" || own.padding > 0 || edge > 0 || looks.background) {
    box = box.map((line) => aligned(line, wanted, own.align, looks));
  }
  if (own.height !== 0 && !own.fit) box = inHeight(box, innerHeight, own.alignVertical, wanted, looks);
  if (own.padding > 0 || edge > 0) box = framed(box, wanted, own.padding, own.border, looks);
  if (node.tag === "keys" || (node.listeners.has("click") && !isInline(node))) box = box.map((line) => owned(line, node));
  return box;
}

const owned = (line, node) => line.map((cell) => (cell.node === null ? { ...cell, node } : cell));

function aligned(line, width, align, looks) {
  const cut = clip(line, width);
  const left = width - lengthOf(cut);
  if (left <= 0) return cut;
  const before = align === "center" ? Math.floor(left / 2) : align === "end" ? left : 0;
  return [...blank(before, looks), ...cut, ...blank(left - before, looks)];
}

function inHeight(box, height, align, width, looks) {
  if (box.length >= height) return box.slice(0, height);
  const left = height - box.length;
  const before = align === "center" ? Math.floor(left / 2) : align === "end" ? left : 0;
  const empty = (n) => Array.from({ length: n }, () => blank(width, looks));
  return [...empty(before), ...box, ...empty(left - before)];
}

const BORDERS = { single: "┌─┐│└┘", rounded: "╭─╮│╰╯", double: "╔═╗║╚╝" };

function framed(box, width, padding, border, looks) {
  const side = blank(padding, looks);
  const lines = box.map((line) => [...side, ...line, ...side]);
  if (border === "") return lines;
  const [topLeft, across, topRight, down, bottomLeft, bottomRight] = BORDERS[border];
  const edge = across.repeat(width + padding * 2);
  // The border has the colors of the box and nothing else of its looks.
  const look = { color: looks.color, background: looks.background, dim: looks.dim };
  return [
    cells(topLeft + edge + topRight, look),
    ...lines.map((line) => [...cells(down, look), ...line, ...cells(down, look)]),
    cells(bottomLeft + edge + bottomRight, look),
  ];
}

// The children of an element, as its direction says.
function insideBox(node, own, looks, pre, width, height) {
  const children = [...node.children()].filter((child) => child.tag !== null || child.data !== "");
  if (own.direction === "horizontal") return besideBox(children.map((child) => [child]), own, looks, pre, width, height);
  if (own.direction === "vertical") return stackedBox(children.map((child) => [child]), own, looks, pre, width, height);
  // What is inline goes on one line, and the others below one another.
  const parts = [];
  let run = null;
  for (const child of children) {
    if (!isInline(child)) {
      parts.push([child]);
      run = null;
    } else if (run === null) parts.push((run = [child]));
    else run.push(child);
  }
  return stackedBox(parts, own, looks, pre, width, height);
}

// A part is one element, or what is inline and goes together.
const partFills = (part, axis) => part.some((node) => fills(node, axis));
const partBox = (part, own, looks, pre, width, height) =>
  isInline(part[0]) ? runBox(part, own, looks, pre, width, height, false) : boxOf(part[0], looks, pre, width, height);

function stackedBox(parts, own, looks, pre, width, height) {
  const filling = parts.map((part) => partFills(part, "height"));
  const boxes = parts.map((part, k) => (filling[k] ? null : partBox(part, own, looks, pre, width, height)));
  const n = filling.filter(Boolean).length;
  if (n > 0) {
    const shown = boxes.filter((box) => box === null || box.length > 0).length;
    const used = boxes.reduce((sum, box) => sum + (box?.length ?? 0), 0) + own.gap * (shown - 1);
    const given = shares(Math.max(0, height - used), n);
    parts.forEach((part, k) => {
      if (filling[k]) boxes[k] = partBox(part, own, looks, pre, width, given.shift());
    });
  }
  const lines = [];
  for (const box of boxes) {
    if (box.length === 0) continue;
    if (lines.length > 0) for (let k = 0; k < own.gap; k++) lines.push([]);
    for (const line of box) lines.push(line);
  }
  return lines;
}

function besideBox(parts, own, looks, pre, width, height) {
  const filling = parts.map((part) => partFills(part, "width"));
  let left = width - own.gap * (parts.length - 1);
  const boxes = parts.map((part, k) => {
    if (filling[k]) return null;
    const box = left > 0 ? partBox(part, own, looks, pre, left, height) : [];
    left -= widthOf(box);
    return box;
  });
  const given = shares(Math.max(0, left), filling.filter(Boolean).length);
  parts.forEach((part, k) => {
    if (filling[k]) boxes[k] = partBox(part, own, looks, pre, given.shift(), height);
  });
  return joined(boxes.filter((box) => box.length > 0), () => own.gap, looks).map((line) => clip(line, width));
}

function joined(boxes, gapAt, looks) {
  const lines = Array.from({ length: boxes.reduce((n, box) => Math.max(n, box.length), 0) }, () => []);
  boxes.forEach((box, k) => {
    const gap = k > 0 ? gapAt(k) : 0;
    const width = widthOf(box);
    const last = k === boxes.length - 1;
    lines.forEach((to, y) => {
      const line = box[y] ?? [];
      to.push(...blank(gap, looks), ...line, ...(last ? [] : blank(width - lengthOf(line), looks)));
    });
  });
  return lines;
}

// Lines of text.
//
// What is inline is a list of items: { line } for cells that can be broken, { line, control } for a
// field or a button, which cannot, and { box } for what has a size or a border of its own.

const FIELD = 24;
let units = 0;

function runBox(nodes, own, outside, pre, width, height, alone) {
  const filling = !alone && nodes.length > 1 && nodes.some((node) => fills(node, "width"));
  let items;
  if (filling) {
    // One takes what the others leave of the line.
    items = nodes.map((node) => (fills(node, "width") ? null : itemsOf(node, outside, pre, width, height, false)));
    const edgeOf = (k, at) => items[k]?.at(at) ?? { control: isControl(nodes[k]) };
    const gaps = nodes.reduce((n, _, k) => (k > 0 ? n + apart(edgeOf(k - 1, -1), edgeOf(k, 0)) : n), 0);
    const used = items.reduce((n, all) => n + (all ?? []).reduce((n, item) => n + widthOf(item.box ?? [item.line]), 0), 0);
    const given = shares(Math.max(0, width - used - gaps), items.filter((all) => all === null).length);
    items = items.flatMap((all, k) => all ?? itemsOf(nodes[k], outside, pre, given.shift(), height, false));
  } else items = nodes.flatMap((node) => itemsOf(node, outside, pre, width, height, alone));
  items = items.filter(({ line, box }) => (box ?? line).length > 0);
  if (items.length === 0) return [];
  if (items.some(({ box }) => box !== undefined)) {
    const boxes = items.map(({ line, box }) => box ?? [line]);
    return joined(boxes, (k) => apart(items[k - 1], items[k]), outside).map((line) => clip(line, width));
  }
  const line = items.flatMap((item, k) => [...(k > 0 ? blank(apart(items[k - 1], item), outside) : []), ...item.line]);
  if (own.truncate) return [truncate(line, width)];
  return pre ? [clip(line, width)] : wrap(line, width).map((part) => clip(part, width));
}

// A control keeps a column from what is beside it.
function apart(left, right) {
  if (!left.control && !right.control) return 0;
  if (!left.control && left.line?.at(-1)?.text === " ") return 0;
  if (!right.control && right.line?.[0]?.text === " ") return 0;
  return 1;
}

// `alone` when the size and the border of the element are seen to already.
function itemsOf(node, outside, pre, width, height, alone) {
  if (node.tag === null) {
    const lines = pre ? node.data.split(/\r?\n/) : [node.data];
    return lines.length > 1 ? [{ box: lines.map((line) => cells(line, outside)) }] : [{ line: cells(lines[0], outside) }];
  }
  const own = styleOf(node);
  const control = isControl(node);
  if (!alone) {
    const sized = own.direction !== "" || own.width !== 0 || own.height !== 0;
    const block = own.padding > 0 || own.border !== "" || (sized && !isField(node));
    if (block || [...node.children()].some((child) => !isInline(child))) {
      return [{ box: boxOf(node, outside, pre, width, height), control }];
    }
  }
  const looks = looksOf(node, own, outside);
  if (isField(node)) {
    const placeholder = node.attributes.get("placeholder") ?? "";
    const columns = own.width === FILL || (alone && own.width > 0) ? width : Math.min(width, own.width || FIELD);
    return [{ line: asUnit(fieldLine(node, placeholder, node.ownerDocument.focus === node, looks, columns)), control }];
  }
  if (isCheckbox(node)) return [{ line: asUnit(cells(node.checked ? "[x]" : "[ ]", looks, node)), control }];
  if (node.tag === "img") return [{ line: cells(node.attributes.get("alt") ?? "", looks) }];
  if (alone && [...node.children()].some((child) => !isInline(child))) {
    return [{ box: insideBox(node, own, looks, pre, width, height) }];
  }
  const items = [...node.children()].flatMap((child) => itemsOf(child, looks, pre, width, height, false));
  if (node.tag === "button") {
    if (items.some(({ box }) => box !== undefined)) return items.map((item) => ({ ...item, control }));
    const line = [...cells("[ ", looks), ...items.flatMap(({ line }) => line), ...cells(" ]", looks)];
    return [{ line: asUnit(owned(line, node)), control }];
  }
  if (!node.listeners.has("click")) return items;
  return items.map((item) => (item.line ? { ...item, line: owned(item.line, node) } : { ...item, box: item.box.map((l) => owned(l, node)) }));
}

function asUnit(line) {
  const unit = ++units;
  return line.map((cell) => ({ ...cell, unit }));
}

function fieldLine(node, placeholder, hasCaret, looks, width) {
  const value = node.value ?? "";
  const style = { ...looks, underline: true };
  const shown =
    value === "" ? cells(placeholder, { ...style, dim: true }, node) : cells(value, style, node);
  // The caret can be after the last one.
  const line = [...shown, ...cells(" ", style, node)];
  let from = 0;
  if (hasCaret) {
    const caret = value === "" ? 0 : Math.min(node.caret, line.length - 1);
    line[caret].caret = true;
    // The part of it that has the caret.
    while (from < caret && lengthOf(line.slice(from, caret + 1)) > width) from++;
  }
  const part = clip(line.slice(from), width);
  return [...part, ...cells(" ".repeat(width - lengthOf(part)), style, node)];
}

function helpBox(node, looks, width) {
  const dim = { ...looks, dim: true };
  const shown = active(node.ownerDocument).filter(({ help }) => help !== "");
  const line = shown.flatMap(({ keys, help }, k) => [
    ...asUnit([...cells(keys.map(shownName).join("/"), looks), ...cells(` ${help}`, dim)]),
    ...cells(k < shown.length - 1 ? " • " : "", dim),
  ]);
  return line.length > 0 ? wrap(line, width) : [];
}

// Viewports.

// A list, with what it is filtered by above it.
function listBox(node, own, looks, pre, width, height) {
  const { list } = node;
  const filtered = list.typing || (node.value ?? "") !== "";
  const box = viewportBox(node, own, looks, pre, width, Math.max(1, height - (filtered ? 1 : 0)));
  if (!filtered) return box;
  const hasCaret = list.typing && node.ownerDocument.focus === node;
  const line = [...cells("/", looks), ...fieldLine(node, "", hasCaret, looks, Math.max(1, width - 1))];
  return [clip(line, width).map((cell) => ({ ...cell, view: node })), ...box];
}

// The lines of a viewport that are shown, with a bar at the right when there are more.
function viewportBox(node, own, looks, pre, width, height) {
  const atEnd = node.top + node.height >= node.content.length;
  const lay = (bar) => insideBox(node, own, looks, pre, Math.max(1, width - (bar ? 1 : 0)), height);
  let content = lay(node.bar);
  if (content.length > height !== node.bar) {
    node.bar = !node.bar;
    content = lay(node.bar);
    // What fits only without the bar and needs it with it has it.
    if (!node.bar && content.length > height) content = lay((node.bar = true));
  }
  node.content = content;
  node.height = height;
  if (node.attributes.has("follow") && atEnd) node.top = Infinity;
  const target = node.list?.moved ? node.list.cursor : node.ownerDocument.reveal && focused.has(node) ? node.ownerDocument.focus : null;
  if (node.list !== null) node.list.moved = false;
  if (target !== null) {
    const area = areasOf(content).get(target);
    if (area !== undefined) node.top = Math.min(area.top, Math.max(node.top, area.bottom - height + 1));
  }
  node.top = Math.max(0, Math.min(node.top, content.length - height));

  const inner = Math.max(1, width - (node.bar ? 1 : 0));
  const size = Math.max(1, Math.round((height * height) / content.length));
  const at = Math.round((node.top / Math.max(1, content.length - height)) * (height - size));
  const isRoot = node === node.ownerDocument.root;
  return Array.from({ length: (isRoot || own.fit) && !node.bar ? content.length : height }, (_, y) => {
    let line = clip(content[node.top + y] ?? [], inner);
    if (isRoot && !node.bar) return line;
    line = [...line, ...blank(inner - lengthOf(line), looks)];
    if (node.bar) {
      const thumb = y >= at && y < at + size;
      line.push(...cells(thumb ? "┃" : "│", { background: looks.background, dim: !thumb }));
    }
    return isRoot ? line : line.map((cell) => (cell.view === null ? { ...cell, view: node } : cell));
  });
}

// The screen.

const LOOKS = {}; // around everything

// The lines of the screen. The page is a viewport.
export function layout(document, width, height) {
  const { root } = document;
  focused = new Set(around(document.focus));
  const cursor = document.focus?.list?.cursor;
  if (cursor) focused.add(cursor);
  for (const ref of document.helps) {
    const help = ref.deref();
    if (help === undefined) document.helps.delete(ref);
    else help.touch();
  }
  const lines = viewportBox(root, { ...NONE }, LOOKS, false, width, height);
  document.reveal = false;
  return lines;
}

function cellAt(lines, x, y) {
  let at = 0;
  for (const cell of lines[y] ?? []) if ((at += cell.columns) > x) return cell;
  return null;
}

// The element at a column and a line, both from 0, or null.
export function hit(lines, x, y) {
  const cell = cellAt(lines, x, y);
  return cell?.node ?? cell?.view ?? null;
}

// The viewport at a place: that of the page when there is no other.
export const viewAt = (lines, x, y, root) => cellAt(lines, x, y)?.view ?? root;

// Where the elements and the viewports are.
function areasOf(lines) {
  const areas = new Map();
  const add = (node, y, left, right) => {
    const area = areas.get(node);
    if (area === undefined) areas.set(node, { left, right, top: y, bottom: y });
    else {
      area.left = Math.min(area.left, left);
      area.right = Math.max(area.right, right);
      area.bottom = y;
    }
  };
  lines.forEach((line, y) => {
    let x = 0;
    for (const { node, view, columns } of line) {
      if (node !== null) add(node, y, x, x + columns - 1);
      if (view !== null) add(view, y, x, x + columns - 1);
      x += columns;
    }
  });
  return areas;
}

// What of `stops` is nearest in a direction to the first of `from` that is in `lines`, with its place,
// or null.
export function nearest(lines, from, stops, direction) {
  const areas = areasOf(lines);
  const here = from.map((node) => areas.get(node)).find((area) => area !== undefined);
  if (here === undefined) return null;
  const between = (a, b, c, d) => Math.max(0, c - b, a - d); // of the ranges a..b and c..d
  let best = null;
  for (const node of stops) {
    const there = areas.get(node);
    if (from.includes(node) || there === undefined) continue;
    const along = {
      up: here.top - there.bottom,
      down: there.top - here.bottom,
      left: here.left - there.right,
      right: there.left - here.right,
    }[direction];
    if (along <= 0) continue;
    const upright = direction === "up" || direction === "down";
    const beside = upright
      ? between(here.left, here.right, there.left, there.right)
      : between(here.top, here.bottom, there.top, there.bottom);
    // To the left and to the right, only what is on the same lines.
    if (!upright && beside > 0) continue;
    const distance = [along, beside, Math.abs(here.left - there.left)];
    if (best === null || less(distance, best.distance)) best = { node, distance, top: there.top, bottom: there.bottom };
  }
  return best;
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
