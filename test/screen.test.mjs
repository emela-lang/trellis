// The layout and the keys, without a terminal: `node --test test/screen.test.mjs`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ScreenDocument, caretOf, columns, encode, hit, layout, plain } from "../src/screen.mjs";
import { Keys, checkName, shownName } from "../src/keys.mjs";
import { Input } from "../src/terminal.mjs";

const document = (rules = []) => Object.assign(new ScreenDocument(), { rules });

// h(document, "p", { class: "a", click: f }, "text", child)
function h(d, tag, attributes, ...children) {
  const node = d.createElement(tag);
  for (const child of children) node.insertBefore(typeof child === "string" ? d.createTextNode(child) : child, null);
  for (const [name, value] of Object.entries(attributes)) {
    if (typeof value === "function") node.addEventListener(name, value);
    else if (name === "value" || name === "checked") node[name] = value;
    else node.setAttribute(name, value);
  }
  return node;
}
const show = (d, ...nodes) => nodes.forEach((n) => d.root.insertBefore(n, null));
const lines = (d, width = 80, height = 24) => layout(d, width, height).map((l) => plain(l).trimEnd());

test("texts and what is inside a line go beside one another, and the others below", () => {
  const d = document();
  show(d, h(d, "p", {}, "a", h(d, "strong", {}, "b"), "c"), h(d, "p", {}, "d"));
  assert.deepEqual(lines(d), ["abc", "d"]);
});

test("a control keeps one column from what is beside it", () => {
  const d = document();
  const button = () => h(d, "button", { click() {} }, "x");
  show(d, h(d, "li", {}, button(), h(d, "span", {}, "t"), button()), h(d, "li", {}, "t ", button()));
  assert.deepEqual(lines(d), ["[ x ] t [ x ]", "t [ x ]"]);
});

test("a border goes around wide characters", () => {
  const d = document([["box", { border: "single", padding: 1 }]]);
  show(d, h(d, "div", { class: "box" }, h(d, "p", {}, "牛乳"), h(d, "p", {}, "abc")));
  assert.deepEqual(lines(d), ["┌──────┐", "│ 牛乳 │", "│ abc  │", "└──────┘"]);
});

test("children in a row and in a column keep their gap", () => {
  const d = document([["row", { direction: "horizontal", gap: 2 }], ["column", { direction: "vertical", gap: 1 }]]);
  show(d, h(d, "div", { class: "row" }, h(d, "p", {}, "a"), h(d, "div", {}, h(d, "p", {}, "b"), h(d, "p", {}, "c"))));
  show(d, h(d, "div", { class: "column" }, h(d, "span", {}, "x"), h(d, "span", {}, "y")));
  assert.deepEqual(lines(d), ["a  b", "   c", "x", "", "y"]);
});

test("the later rule of the sheet wins, and leaves what it does not say", () => {
  const d = document([["a", { color: "1", bold: true }], ["b", { color: "2" }]]);
  show(d, h(d, "p", { class: "b a" }, "x"));
  assert.equal(encode(layout(d, 80, 24)[0]), "\x1b[0;1;32mx\x1b[0m");
  assert.equal(encode(layout(d, 80, 24)[0], false), "\x1b[0;1mx\x1b[0m");
});

test("what does not fit is cut off, and not in the middle of a character", () => {
  const d = document();
  show(d, h(d, "p", {}, "a牛乳"), h(d, "p", {}, "b"), h(d, "p", {}, "c"));
  assert.deepEqual(lines(d, 4, 2), ["a牛", "b"]);
});

test("a text cannot send a sequence to the terminal", () => {
  const d = document();
  show(d, h(d, "p", {}, "a\x1b[2Jb\x9bc\nd"), h(d, "pre", {}, "a\nb"));
  assert.deepEqual(lines(d), ["a [2Jb c d", "a", "b"]);
});

test("columns of characters", () => {
  assert.deepEqual(["a", "é", "e\u0301", "牛", "ｱ", "Ａ", "😀", "👨‍👩‍👧", "❤", "❤️", "─"].map(columns), [1, 1, 1, 2, 1, 2, 2, 2, 1, 2, 1]);
});

test("the caret and a click count columns", () => {
  const d = document();
  const field = h(d, "input", { value: "牛a" });
  const button = h(d, "button", { click() {} }, "乳");
  show(d, h(d, "div", {}, field, button));
  d.focus = field;
  const at = layout(d, 80, 24);
  assert.deepEqual(caretOf(at), { x: 3, y: 0 });
  assert.equal(hit(at, 24, 0), null);
  assert.equal(hit(at, 25, 0), button);
  assert.equal(hit(at, 30, 0), button);
  assert.equal(hit(at, 31, 0), null);
  assert.equal(hit(at, 0, 5), null);
});

test("a long field shows the part with the caret", () => {
  const d = document();
  const field = h(d, "input", { value: `${"a".repeat(30)}z` });
  show(d, field);
  d.focus = field;
  const at = layout(d, 80, 24);
  assert.equal(plain(at[0]), `${"a".repeat(22)}z `);
  assert.deepEqual(caretOf(at), { x: 23, y: 0 });
});

function typing(value = "") {
  const d = document();
  const said = [];
  const field = h(d, "input", { value, input: (e) => said.push(e.currentTarget.value) });
  show(d, field);
  const input = new Input(d);
  return { d, field, said, input, keys: new Keys((k) => { for (let rest = k; rest !== undefined; ) rest = input.take(rest); }) };
}

test("a field is edited at the caret, by what a reader sees as a character", () => {
  const { field, said, keys } = typing("ab");
  keys.push("\x1b[D牛👨‍👩‍👧");
  assert.equal(field.value, "a牛👨‍👩‍👧b");
  keys.push("\x7f");
  assert.equal(field.value, "a牛b");
  keys.push("\x01\x1b[3~\x05!");
  assert.equal(field.value, "牛b!");
  keys.push("\x1b[D\x15");
  assert.equal(field.value, "!");
  assert.deepEqual(said, ["a牛👨‍👩‍👧b", "a牛b", "牛b", "牛b!", "!"]);
});

test("a key that changes nothing is not told", () => {
  const { said, keys } = typing("");
  keys.push("\x7f\x1b[3~\x15\x1b[A");
  assert.deepEqual(said, []);
});

test("a sequence can come in pieces, and a paste is one text", async () => {
  const got = [];
  const keys = new Keys((k) => got.push(k.name ?? k.text));
  keys.push("\x1b");
  keys.push("[");
  keys.push("D\x1b[200~a\nb\x1b");
  keys.push("[201~c");
  assert.deepEqual(got, ["left", "a b", "c"]);
  keys.push("\x1b");
  await new Promise((r) => setTimeout(r, 60));
  keys.push("d");
  assert.deepEqual(got.slice(3), ["esc", "d"]);
});

test("Tab goes around, and passes what is disabled", () => {
  const d = document();
  const [a, b, c] = ["a", "b", "c"].map((t) => h(d, "button", { click() {} }, t));
  b.setAttribute("disabled", "");
  show(d, a, b, c);
  const input = new Input(d);
  input.refocus();
  assert.equal(d.focus, a);
  input.key("tab");
  assert.equal(d.focus, c);
  input.key("tab");
  assert.equal(d.focus, a);
  input.key("shift+tab");
  assert.equal(d.focus, c);
});

test("the focus stays on what is disabled, and goes on when it is gone", () => {
  const d = document();
  let clicks = 0;
  const [a, b, c] = ["a", "b", "c"].map((t) => h(d, "button", { click: () => clicks++ }, t));
  show(d, a, b, c);
  const input = new Input(d);
  input.click(b);
  assert.equal(clicks, 1);
  b.setAttribute("disabled", "");
  input.key("enter");
  assert.equal(d.focus, b);
  assert.equal(clicks, 1);
  b.remove();
  input.refocus();
  assert.equal(d.focus, c);
});

test("Enter submits the form, unless its button is disabled", () => {
  const d = document();
  let sent = 0;
  const button = h(d, "button", { type: "submit" }, "Add");
  show(d, h(d, "form", { submit: () => sent++ }, h(d, "input", { value: "" }), button));
  const input = new Input(d);
  input.key("enter");
  input.click(button);
  assert.equal(sent, 2);
  button.setAttribute("disabled", "");
  input.focus(d.root.firstChild.firstChild);
  input.key("enter");
  assert.equal(sent, 2);
});

test("nodes are linked in the order they were put", () => {
  const d = document();
  const [a, b, c] = ["a", "b", "c"].map((t) => d.createTextNode(t));
  const { root } = d;
  const order = () => [...root.children()].map((n) => n.data).join("");
  root.insertBefore(a, null);
  root.insertBefore(c, null);
  root.insertBefore(b, c);
  assert.equal(order(), "abc");
  root.insertBefore(c, a);
  root.insertBefore(c, c);
  assert.equal(order(), "cab");
  assert.equal(root.lastChild, b);
  a.remove();
  assert.equal(c.nextSibling, b);
  assert.equal(b.previousSibling, c);
  root.textContent = "";
  assert.equal(root.firstChild, null);
  assert.equal(b.parentNode, null);
});

test("the names of keys", () => {
  const got = [];
  const keys = new Keys((k) => got.push(k.name ?? k));
  keys.push("\x1b[A\x1bOB\x1b[5~\x1b[1;5C\x1b[1;2A\x1b[Z\x1b[15~\x1bOP\r\t\x7f\x13\x1bx\x1b\r\x1b[<0;3;2M\x1b[<0;3;2m\x1b[I");
  assert.deepEqual(got, [
    "up", "down", "pageup", "ctrl+right", "shift+up", "shift+tab", "f5", "f1", "enter", "tab", "backspace", "ctrl+s", "alt+x",
    "alt+enter", { click: { x: 2, y: 1 } },
  ]);
  assert.deepEqual(["up", "pageup", "ctrl+left", "k"].map(shownName), ["↑", "pageup", "ctrl+←", "k"]);
});

test("a name that no key has is refused", () => {
  for (const name of ["q", "G", "?", "+", "牛", "up", "ctrl+s", "alt+enter", "shift+tab"]) checkName(name);
  for (const name of ["Up", "escape", "ctrl+c", "ctrl+i", "ctrl+m", "ctrl+S", "shift+a", "qq", "ctrl+"]) {
    assert.throws(() => checkName(name), Error, name);
  }
});

// `bind` as `keys` of lib.emel writes it.
const bound = (d, log, bind, ...children) => h(d, "keys", { bind, keydown: (e) => log.push(e.key) }, ...children);
const helpOf = (d) => plain(layout(d, 200, 24).at(-1));

test("a key goes to the focus first, then to the keys around it from the inside", () => {
  const d = document();
  const [inner, outer] = [[], []];
  const field = h(d, "input", { value: "" });
  const button = h(d, "button", { click() {} }, "b");
  show(d, bound(d, outer, "q\tquit\nesc\tback\nenter\t", bound(d, inner, "esc\tclose", field), button), h(d, "help", {}));
  const input = new Input(d);
  input.refocus();
  assert.equal(helpOf(d), "esc close");
  input.take({ text: "q" });
  assert.equal(field.value, "q");
  input.key("esc");
  input.key("enter");
  assert.deepEqual([inner, outer], [["esc"], ["enter"]]);
  input.key("tab");
  assert.equal(helpOf(d), "q quit • esc back");
  // The button takes Enter.
  input.key("enter");
  input.take({ text: "q" });
  input.key("esc");
  assert.deepEqual([inner, outer], [["esc"], ["enter", "q", "esc"]]);
});

test("typed characters are keys one by one, and a paste is none", () => {
  const d = document();
  const log = [];
  show(d, bound(d, log, "j down\tdown\nspace\t", "text"));
  const input = new Input(d);
  let rest = { text: "jj x" };
  while (rest !== undefined) rest = input.take(rest);
  input.take({ text: "jj", pasted: true });
  assert.deepEqual(log, ["j", "j", "space"]);
});

test("keys have the focus themselves when nothing in them can", () => {
  const d = document([["pane:focus", { color: "6" }]]);
  const pane = (t, ...more) => {
    const node = bound(d, [], "x\t", t, ...more);
    node.setAttribute("class", "pane");
    return node;
  };
  const [a, b] = [pane("a"), pane("b")];
  const all = bound(d, [], "q\t", a, b);
  show(d, all);
  const input = new Input(d);
  input.refocus();
  assert.equal(d.focus, a);
  assert.deepEqual(layout(d, 9, 9).map((l) => l[0].style.color), ["6", undefined]);
  input.key("down");
  assert.equal(d.focus, a); // the screen is not known yet
  input.lines = () => layout(d, 80, 24);
  input.key("down");
  assert.equal(d.focus, b);
  input.click(hit(layout(d, 80, 24), 0, 0));
  assert.equal(d.focus, a);
  // What comes into it takes the focus from it.
  const button = h(d, "button", { click() {} }, "c");
  a.insertBefore(button, null);
  input.refocus();
  assert.equal(d.focus, button);
});

test("the arrows go to what is nearest in their direction", () => {
  const d = document([["row", { direction: "horizontal", gap: 1 }]]);
  const b = (t) => h(d, "button", { click() {} }, t);
  const [a1, a2, b1, c1, c2] = ["a1", "a2", "wide one", "c1", "c2"].map(b);
  show(d, h(d, "div", { class: "row" }, a1, a2), h(d, "div", {}, b1), h(d, "div", { class: "row" }, c1, c2));
  const input = new Input(d);
  input.lines = () => layout(d, 80, 24);
  const go = (...names) => {
    names.forEach((n) => input.key(n));
    return d.focus;
  };
  input.focus(a1);
  assert.equal(go("right"), a2);
  assert.equal(go("right"), a2);
  assert.equal(go("down"), b1);
  assert.equal(go("left"), b1);
  assert.equal(go("down"), c1);
  assert.equal(go("right"), c2);
  assert.equal(go("up", "up"), a1);
  assert.equal(go("up"), a1);
});
