// The document of a terminal: the nodes that the kernel of Calyx makes in it, what the focus is on,
// and what each key is for. How they look is in `layout.mjs`.

import { checkName } from "./keys.mjs";
import { graphemes } from "./text.mjs";

export class ScreenDocument {
  constructor(changed = () => {}) {
    this.changed = changed; // called when the screen is to be painted again
    this.rules = []; // [class, style] in the order of the sheet
    this.root = this.createElement("div");
    this.helps = new Set(); // the `help` elements, which show what is elsewhere
    this.lists = new Set(); // the `list` elements
    this.reveal = false; // whether the viewports are to be scrolled to the focus
  }
  #focus = null;
  get focus() {
    return this.#focus;
  }
  set focus(node) {
    if (node === this.#focus) return;
    const touch = (n) => {
      n?.touch();
      n?.list?.cursor?.touch();
    };
    touch(this.#focus);
    this.#focus = node;
    touch(node);
  }
  createElement(tag) {
    const node = new ScreenNode(this, tag, "");
    if (tag === "help") this.helps.add(new WeakRef(node));
    if (tag === "list") {
      node.list = new List(node);
      this.lists.add(new WeakRef(node));
    }
    return node;
  }
  createElementNS(_, tag) {
    return this.createElement(tag);
  }
  createTextNode(data) {
    return new ScreenNode(this, null, data);
  }
}

// What a `list` keeps by itself: which item is chosen, and what the items are filtered by, which is
// the `value` of the element.
class List {
  constructor(node) {
    this.node = node;
    this.cursor = null; // an `item`
    this.at = 0; // its place among those that are shown
    this.told = null; // the item that the program was told of last
    this.shown = []; // the items that the filter leaves
    this.typing = false; // whether the filter is being typed
    this.moved = false; // whether the list is to be scrolled to the cursor
  }
  move(item) {
    if (item === this.cursor) return;
    this.cursor?.touch();
    this.cursor = item;
    this.moved = true;
    item?.touch();
    this.node.changed();
  }
  // Looks at the items again. When the one at the cursor is gone, the one in its place is chosen.
  sync() {
    const words = fold(this.node.value ?? "").split(" ").filter((word) => word !== "");
    const items = itemsOf(this.node);
    for (const item of items) {
      const hidden = words.length > 0 && !words.every((word) => fold(textOf(item)).includes(word));
      if (hidden !== item.hidden) {
        item.hidden = hidden;
        item.changed();
      }
    }
    this.shown = items.filter((item) => !item.hidden);
    const at = this.shown.indexOf(this.cursor);
    if (at >= 0) this.at = at;
    else {
      // What the filter took away is not near to anything that it left.
      if (this.cursor?.hidden && items.includes(this.cursor)) this.at = 0;
      this.at = Math.max(0, Math.min(this.at, this.shown.length - 1));
      this.move(this.shown[this.at] ?? null);
    }
  }
}

// So that `ａＢ` is found by `ab`.
const fold = (text) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
const textOf = (node) => (node.tag === null ? node.data : (node.words ??= [...node.children()].map(textOf).join(" ")));

function itemsOf(node, found = []) {
  for (const child of node.children()) {
    if (child.tag === "item") found.push(child);
    else if (child.tag !== null && child.tag !== "list") itemsOf(child, found);
  }
  return found;
}

export const listOf = (item) => {
  for (const node of around(item)) if (node.list !== null) return node.list;
  return null;
};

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
    this.laid = null; // how it was laid out, while nothing in it changed
    this.look = null; // its style then
    this.fills = null; // whether it takes all the columns, and all the lines, that there are
    this.words = null; // the text in it
    this.list = null; // of a `list`
    this.hidden = false; // whether the filter of a list leaves out an `item`
    this.top = 0; // of a viewport: the first line shown,
    this.height = 0; // how many are,
    this.content = []; // all its lines,
    this.bar = false; // and whether there are more than are shown
  }
  // It is to be laid out again, and what is around it.
  touch() {
    for (let n = this; n !== null; n = n.parentNode) n.laid = n.fills = n.words = null;
  }
  changed() {
    this.touch();
    this.ownerDocument.changed();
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
    this.changed();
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
    this.changed();
  }
  get checked() {
    return this.#checked;
  }
  set checked(on) {
    this.#checked = on;
    this.changed();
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
    this.changed();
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
    this.changed();
  }
  remove() {
    const parent = this.parentNode;
    if (parent === null) return;
    if (this.previousSibling === null) parent.firstChild = this.nextSibling;
    else this.previousSibling.nextSibling = this.nextSibling;
    if (this.nextSibling === null) parent.lastChild = this.previousSibling;
    else this.nextSibling.previousSibling = this.previousSibling;
    this.parentNode = this.previousSibling = this.nextSibling = null;
    parent.changed();
  }
  setAttribute(name, value) {
    if (this.tag === "keys" && name === "bind") this.bindings = readBindings(value);
    if (this.tag === "item" && name === "selected") listOf(this)?.move(this);
    this.attributes.set(name, value);
    this.changed();
  }
  removeAttribute(name) {
    if (this.tag === "keys" && name === "bind") this.bindings = [];
    this.attributes.delete(name);
    this.changed();
  }
  addEventListener(name, f) {
    this.listeners.set(name, f);
  }
}

// What can be used.

export const isCheckbox = (node) => node.tag === "input" && node.type === "checkbox";
export const isField = (node) => node.tag === "input" && node.type !== "checkbox";
export const isDisabled = (node) => node.attributes.has("disabled");
export const isControl = (node) => node.tag === "input" || node.tag === "button";
export const isUsable = (node) =>
  node.tag !== null && node.tag !== "item" && !isDisabled(node) && (isControl(node) || node.listeners.has("click"));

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

// What scrolls: a `viewport`, a `list`, and the page.
export const isViewport = (node) => node.tag === "viewport" || node.tag === "list" || node === node.ownerDocument.root;

// What has the focus itself when nothing in it can.
export const isPane = (node) => node.tag === "viewport" || node.tag === "list" || (node.tag === "keys" && node.bindings.length > 0);

// What can have the focus, in its order: what can be used, and panes.
export function stopsOf(document, focus = document.focus) {
  const found = [];
  const walk = (node) => {
    const before = found.length;
    if (node === focus || isUsable(node)) found.push(node);
    if (node.tag === "list") {
      // One stop, whatever is in it. With nothing in it, there is nothing to choose.
      if (node !== focus && itemsOf(node).length > 0) found.push(node);
      return;
    }
    for (const child of node.children()) walk(child);
    if (found.length === before && isPane(node)) found.push(node);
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
    const filter = node.attributes.get("filter") ?? "";
    if (node.tag === "list" && filter !== "" && !node.list.typing) found.push({ keys: ["/"], help: filter });
    for (const { keys, help } of node.bindings) {
      const free = keys.filter((name) => !taken.has(name) && !takes(document.focus, name));
      free.forEach((name) => taken.add(name));
      if (free.length > 0) found.push({ keys: free, help });
    }
    if (isViewport(node)) SCROLLING.forEach((name) => taken.add(name));
  }
  return found;
}

const EDITING = new Set(["left", "right", "home", "end", "backspace", "delete", "space", "ctrl+a", "ctrl+e", "ctrl+u"]);

// The keys that a viewport takes from what is around it.
export const SCROLLING = new Set(["up", "down", "pageup", "pagedown", "home", "end"]);

const CHOOSING = new Set([...SCROLLING, "j", "k", "enter"]);

function listTakes(node, name) {
  const { typing } = node.list;
  if (name === "esc") return typing || (node.value ?? "") !== "";
  if (typing) return CHOOSING.has(name) || EDITING.has(name) || graphemes(name).length === 1;
  return CHOOSING.has(name) || (name === "/" && (node.attributes.get("filter") ?? "") !== "");
}

// Whether an element takes a key for itself.
export function takes(node, name) {
  if (isDisabled(node)) return false;
  if (node.tag === "list") return listTakes(node, name);
  if (isField(node)) return EDITING.has(name) || graphemes(name).length === 1;
  return isUsable(node) && (name === "enter" || name === "space");
}

// Whether a viewport had something more to show by that many lines.
export function scroll(node, lines) {
  const top = Math.max(0, Math.min(node.content.length - node.height, node.top + lines));
  if (top === node.top) return false;
  node.top = top;
  node.changed();
  return true;
}

// All below `node` for which `test` holds, in their order.
export function all(node, test, found = []) {
  for (const child of node.children()) {
    if (test(child)) found.push(child);
    all(child, test, found);
  }
  return found;
}
