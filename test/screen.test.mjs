// The layout and the keys, without a terminal: `node --test test/screen.test.mjs`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { caretOf, encode, hit, layout, plain } from "../src/layout.mjs";
import { ScreenDocument } from "../src/screen.mjs";
import { columns } from "../src/text.mjs";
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
  assert.ok(hit(at, 24, 0) === null);
  assert.ok(hit(at, 25, 0) === button);
  assert.ok(hit(at, 30, 0) === button);
  assert.ok(hit(at, 31, 0) === null);
  assert.ok(hit(at, 0, 5) === null);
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
  assert.ok(d.focus === a);
  input.key("tab");
  assert.ok(d.focus === c);
  input.key("tab");
  assert.ok(d.focus === a);
  input.key("shift+tab");
  assert.ok(d.focus === c);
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
  assert.ok(d.focus === b);
  assert.equal(clicks, 1);
  b.remove();
  input.refocus();
  assert.ok(d.focus === c);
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
  assert.ok(root.lastChild === b);
  a.remove();
  assert.ok(c.nextSibling === b);
  assert.ok(b.previousSibling === c);
  root.textContent = "";
  assert.ok(root.firstChild === null);
  assert.ok(b.parentNode === null);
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
  assert.ok(d.focus === a);
  assert.deepEqual(layout(d, 9, 9).map((l) => l[0].style.color), ["6", undefined]);
  input.key("down");
  assert.ok(d.focus === b);
  input.click(hit(layout(d, 80, 24), 0, 0));
  assert.ok(d.focus === a);
  // What comes into it takes the focus from it.
  const button = h(d, "button", { click() {} }, "c");
  a.insertBefore(button, null);
  input.refocus();
  assert.ok(d.focus === button);
});

test("the arrows go to what is nearest in their direction", () => {
  const d = document([["row", { direction: "horizontal", gap: 1 }]]);
  const b = (t) => h(d, "button", { click() {} }, t);
  const [a1, a2, b1, c1, c2] = ["a1", "a2", "wide one", "c1", "c2"].map(b);
  show(d, h(d, "div", { class: "row" }, a1, a2), h(d, "div", {}, b1), h(d, "div", { class: "row" }, c1, c2));
  const input = new Input(d);
  const go = (...names) => {
    names.forEach((n) => (layout(d, 80, 24), input.key(n)));
    return d.focus;
  };
  input.focus(a1);
  assert.ok(go("right") === a2);
  assert.ok(go("right") === a2);
  assert.ok(go("down") === b1);
  assert.ok(go("left") === b1);
  assert.ok(go("down") === c1);
  assert.ok(go("right") === c2);
  assert.ok(go("up", "up") === a1);
  assert.ok(go("up") === a1);
});

// Widths, heights and lines.

const p = (d, ...children) => h(d, "p", {}, ...children);

test("a long text goes on in the next line", () => {
  const d = document();
  show(d, p(d, "one two ", h(d, "strong", {}, "three"), " four"), p(d, "abcdefghij"));
  assert.deepEqual(lines(d, 8), ["one two", "three", "four", "abcdefgh", "ij"]);
});

test("Japanese is broken between characters, but not before a full stop", () => {
  const d = document();
  show(d, p(d, "今日は晴れ．「明日」も"));
  assert.deepEqual(lines(d, 10), ["今日は晴", "れ．「明", "日」も"]);
});

test("a button is not broken", () => {
  const d = document();
  const b = (t) => h(d, "button", { click() {} }, t);
  show(d, h(d, "div", {}, b("one two"), b("three")));
  assert.deepEqual(lines(d, 14), ["[ one two ]", "[ three ]"]);
});

test("no line is wider than the screen, whatever is in it", () => {
  const rules = [["row", { direction: "horizontal", gap: 1 }], ["box", { border: "single", padding: 1 }], ["fill", { width: -1 }]];
  for (let width = 1; width < 40; width++) {
    const d = document(rules);
    const b = () => h(d, "button", { click() {} }, "牛乳 b");
    show(
      d,
      h(d, "div", { class: "row" }, h(d, "div", { class: "box" }, p(d, "a 牛乳 c"), b()), h(d, "div", { class: "box fill" }, b(), "x")),
      h(d, "div", {}, h(d, "input", { value: "牛乳".repeat(9) }), b(), "text", h(d, "span", { class: "box" }, "y")),
      h(d, "help", {}),
      h(d, "pre", {}, "a long line\nb"),
    );
    for (const line of layout(d, width, 50)) {
      assert.ok(line.reduce((n, c) => n + c.columns, 0) <= width, `${width}: ${plain(line)}`);
    }
  }
});

test("a width, a height and where the text is in it", () => {
  const box = { border: "single", width: 9, height: 5 };
  const d = document([["a", { ...box, align: "center", alignVertical: "center" }], ["b", { width: 6, align: "end" }]]);
  show(d, h(d, "div", { class: "a" }, p(d, "abc")), h(d, "p", { class: "b" }, "x"));
  assert.deepEqual(lines(d), ["┌───────┐", "│       │", "│  abc  │", "│       │", "└───────┘", "     x"]);
});

test("what fills takes what the others leave", () => {
  const d = document([
    ["row", { direction: "horizontal", gap: 1 }], ["side", { width: 4 }], ["fill", { width: -1, border: "single" }],
    ["tall", { height: -1 }],
  ]);
  // The height goes through an element that says nothing of its own.
  show(
    d,
    p(d, "top"),
    h(d, "div", {}, h(d, "div", { class: "row" }, h(d, "div", { class: "side" }, "a"), h(d, "div", { class: "fill tall" }, "b"), h(d, "div", { class: "fill" }, "c"))),
    p(d, "end"),
  );
  assert.deepEqual(lines(d, 16, 6), ["top", "a    ┌───┐ ┌───┐", "     │b  │ │c  │", "     │   │ └───┘", "     └───┘", "end"]);
});

test("a field takes the rest of its line, or a border", () => {
  const d = document([["fill", { width: -1 }], ["box", { border: "single", width: 8 }]]);
  show(d, h(d, "div", {}, "Name ", h(d, "input", { class: "fill", value: "a" }), h(d, "button", { click() {} }, "x")));
  show(d, h(d, "input", { class: "box", value: "b" }));
  assert.deepEqual(lines(d, 20), ["Name a         [ x ]", "┌──────┐", "│b     │", "└──────┘"]);
});

test("a text is cut off with a sign", () => {
  const d = document([["cut", { truncate: true }]]);
  show(d, h(d, "p", { class: "cut" }, "one two"), h(d, "p", { class: "cut" }, "牛乳牛乳"), h(d, "p", { class: "cut" }, "short"));
  assert.deepEqual(lines(d, 6), ["one t…", "牛乳…", "short"]);
});

// Scrolling.

const numbered = (d, n, make = (k) => p(d, `line ${k}`)) => Array.from({ length: n }, (_, k) => make(k));

function scrolling(d, height = 5) {
  const input = new Input(d);
  input.refocus();
  const see = () => lines(d, 12, height);
  see();
  return { input, see, go: (...names) => (names.forEach((n) => (input.key(n), see())), see()) };
}

test("a page that is longer than the screen scrolls", () => {
  const d = document();
  show(d, ...numbered(d, 9), h(d, "button", { click() {} }, "end"));
  const { go, see } = scrolling(d);
  assert.deepEqual(see(), ["line 0     ┃", "line 1     ┃", "line 2     ┃", "line 3     │", "line 4     │"]);
  assert.equal(go("pagedown")[0], "line 4     │");
  assert.equal(go("end").at(-1), "[ end ]    ┃");
  assert.equal(go("home")[0], "line 0     ┃");
  // The only thing to use has the focus, and Tab shows it.
  assert.equal(go("tab").at(-1), "[ end ]    ┃");
});

test("a viewport scrolls in what the others leave", () => {
  const d = document();
  const view = h(d, "viewport", {}, ...numbered(d, 6));
  show(d, p(d, "top"), view, h(d, "button", { click() {} }, "x"));
  const { input, go, see } = scrolling(d);
  assert.ok(d.focus === view);
  assert.deepEqual(see(), ["top", "line 0     ┃", "line 1     ┃", "line 2     │", "[ x ]"]);
  assert.deepEqual(go("down").slice(1, 3), ["line 1     ┃", "line 2     ┃"]);
  assert.deepEqual(go("down", "down").slice(1, 4), ["line 3     │", "line 4     ┃", "line 5     ┃"]);
  // At its end, the next one leaves it.
  go("down");
  assert.equal(d.focus.tag, "button");
  go("up");
  assert.ok(d.focus === view);
  input.wheel(view, -1);
  assert.equal(see()[1], "line 0     ┃");
});

test("Down goes to what is on the screen, and scrolls to what is not", () => {
  const d = document();
  const button = (t) => h(d, "button", { click() {} }, t);
  const line = (node) => h(d, "div", {}, node);
  const [a, b, c] = ["a", "b", "c"].map(button);
  show(d, line(a), line(b), ...numbered(d, 6), line(c));
  const { go } = scrolling(d);
  go("down");
  assert.ok(d.focus === b);
  assert.equal(go("down")[0], "[ b ]      │");
  assert.ok(d.focus === b);
  go("down", "down");
  assert.ok(d.focus === b);
  assert.equal(go("down").at(-1), "[ c ]      ┃");
  assert.ok(d.focus === c);
});

test("a viewport follows its end until it is scrolled up", () => {
  const d = document();
  const view = h(d, "viewport", { follow: "" }, ...numbered(d, 6));
  show(d, view);
  const { go, see } = scrolling(d);
  const more = (k) => view.insertBefore(p(d, `line ${k}`), null);
  assert.equal(see().at(-1), "line 5     ┃");
  more(6);
  assert.equal(see().at(-1), "line 6     ┃");
  go("up");
  more(7);
  assert.equal(see().at(-1), "line 5     │");
  go("end");
  more(8);
  assert.equal(see().at(-1), "line 8     ┃");
});

test("the keys that scroll do not go to what is around the viewport", () => {
  const d = document();
  const [inner, outer] = [[], []];
  const pane = bound(d, inner, "up\tprevious", "a");
  show(d, bound(d, outer, "up down x\tall", h(d, "viewport", {}, pane)), h(d, "help", {}));
  const input = new Input(d);
  input.refocus();
  assert.equal(helpOf(d).trimEnd(), "↑ previous • x all");
  for (const name of ["up", "down", "x"]) input.key(name);
  assert.deepEqual([inner, outer], [["up"], ["x"]]);
});

test("what was laid out before is what is laid out anew", () => {
  // Changes at random, each against the same nodes with nothing kept.
  const rules = [
    ["a", { border: "rounded", width: -1 }], ["b", { direction: "horizontal", gap: 1 }], ["c", { height: 3, align: "center" }],
    ["d", { color: "1" }], ["d:focus", { padding: 2, color: "2" }], ["a:selected", { color: "3" }],
  ];
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const d = document(rules);
  const forget = (node) => {
    node.laid = node.fills = node.look = null;
    for (const child of node.children()) forget(child);
  };
  const elements = [d.root];
  for (let k = 0; k < 600; k++) {
    const node = elements[random(elements.length)];
    const what = random(8);
    if (what < 3) {
      const tag = ["div", "p", "span", "button", "keys", "viewport", "help", "list", "item"][random(9)];
      const made = h(d, tag, tag === "keys" ? { bind: `${"xyz"[random(3)]}\tdo` } : tag === "button" || tag === "item" ? { click() {} } : {}, `t${k} 牛乳`);
      node.insertBefore(made, node.firstChild);
      if (tag !== "button" && tag !== "help") elements.push(made);
    } else if (what === 3) node.setAttribute("class", "abcd"[random(4)]);
    else if (what === 4 && node !== d.root && random(3) === 0) node.remove();
    else if (what === 5 && node.firstChild?.tag === null) node.firstChild.data = `u${k}`;
    else new Input(d).focus(elements[random(elements.length)]);
    if (![...function* () { for (let n = d.focus; n; n = n.parentNode) yield n; }()].includes(d.root)) d.focus = null;
    new Input(d).refocus();
    if (d.focus?.list && random(2) === 0) new Input(d).key(["down", "up", "end"][random(3)]);
    const look = () => layout(d, 30, 12).map((l) => encode(l));
    const kept = look();
    forget(d.root);
    assert.deepEqual(kept, look(), `after ${k} changes`);
  }
});

// Lists.

function listing(names, attributes = {}, height = 9) {
  const d = document();
  const said = [];
  const make = (name) => h(d, "item", { click: () => said.push(`choose ${name}`), select: () => said.push(`select ${name}`) }, name);
  const list = h(d, "list", attributes, ...names.map(make));
  show(d, h(d, "button", { click() {} }, "top"), list, h(d, "button", { click() {} }, "end"), h(d, "help", {}));
  const input = new Input(d);
  const see = () => (input.refocus(), lines(d, 20, height).slice(1, -1).filter((l) => !l.startsWith("[ end")));
  input.focus(list);
  see();
  const go = (...names) => (names.forEach((n) => (n.length > 1 ? input.key(n) : input.take({ text: n }), see())), see());
  const told = () => said.splice(0);
  return { d, list, make, input, see, go, told, at: () => plain(list.list.cursor ? [...layout(d, 20, 99).flat()].filter((c) => c.style.inverse) : []).trim() };
}

test("a list takes the lines that it needs, and tells what is chosen", () => {
  const { d, see, go, told, at } = listing(["a", "b", "c"]);
  assert.deepEqual(see(), ["a", "b", "c"]);
  assert.deepEqual(told(), ["select a"]);
  go("down", "j", "k", "enter");
  assert.deepEqual(told(), ["select b", "select c", "select b", "choose b"]);
  assert.equal(at(), "b");
  // An arrow leaves it at its end, and what is chosen stays.
  go("end", "j", "down");
  assert.ok(d.focus.tag === "button");
  go("up");
  assert.ok(d.focus.tag === "list");
  assert.equal(at(), "c");
  assert.deepEqual(told(), ["select c"]);
  go("home", "up");
  assert.equal(d.focus.firstChild.data, "top");
});

test("a list scrolls to what is chosen", () => {
  const { see, go } = listing(["a", "b", "c", "d", "e", "f"], {}, 5);
  const bare = (all) => all.map((l) => l[0]).join("");
  assert.equal(bare(see()), "abc");
  assert.equal(bare(go("down", "down", "down")), "bcd");
  assert.equal(bare(go("end")), "def");
  assert.equal(bare(go("pageup")), "def");
  assert.equal(bare(go("pageup")), "bcd");
  assert.equal(bare(go("home")), "abc");
});

test("when an item is gone, the one in its place is chosen", () => {
  const { list, make, see, go, told, at } = listing(["a", "b", "c"]);
  go("down");
  told();
  list.list.cursor.remove();
  see();
  assert.equal(at(), "c");
  list.list.cursor.remove();
  see();
  assert.equal(at(), "a");
  assert.deepEqual(told(), ["select c", "select a"]);
  // It stays on the item, and not on the place.
  list.insertBefore(make("new"), list.firstChild);
  see();
  assert.equal(at(), "a");
  list.textContent = "";
  see();
  list.insertBefore(make("z"), null);
  see();
  assert.deepEqual(told(), ["select z"]);
});

test("a list is filtered by words, in any case and width", () => {
  const { d, input, see, go, told } = listing(["Green Apple", "かりん quince", "red apple", "ＡＢ"], { filter: "search" });
  const helps = () => (see(), plain(layout(d, 40, 20).at(-1)).trimEnd());
  assert.equal(helps(), "/ search");
  told();
  go("/");
  assert.equal(helps(), "[ end ]");
  input.take({ text: "apple" });
  assert.deepEqual(see(), ["/apple", "Green Apple", "red apple"]);
  // `j` and `q` are typed, and the arrows choose.
  go("down");
  input.take({ text: " g" });
  assert.deepEqual(see(), ["/apple g", "Green Apple"]);
  assert.deepEqual(told(), ["select red apple", "select Green Apple"]);
  go("enter");
  assert.deepEqual(told(), []);
  go("enter");
  assert.deepEqual(told(), ["choose Green Apple"]);
  go("esc");
  assert.equal(see().length, 4);
  go("/");
  input.take({ text: "ab" });
  assert.deepEqual(see(), ["/ab", "ＡＢ"]);
  input.take({ text: "x" });
  assert.deepEqual(see(), ["/abx"]);
  assert.ok(d.focus.tag === "list");
  go("backspace", "enter", "esc");
  assert.equal(see().length, 4);
});

test("a filter looks at an item again when its text is another one", () => {
  const { list, input, see, go } = listing(["one", "two"], { filter: "search" });
  go("/");
  input.take({ text: "one" });
  list.lastChild.firstChild.data = "one more";
  assert.deepEqual(see(), ["/one", "one", "one more"]);
});

test("a click chooses, and a second one is Enter", () => {
  const { d, list, input, see, told } = listing(["a", "b"]);
  input.focus(d.root.firstChild);
  told();
  const click = () => (input.click(hit(layout(d, 20, 9), 0, 2)), see());
  click();
  assert.ok(d.focus === list);
  assert.deepEqual(told(), ["select b"]);
  click();
  assert.deepEqual(told(), ["choose b"]);
});

test("the program can choose an item", () => {
  const { list, see, told, at } = listing(["a", "b"]);
  told();
  list.lastChild.setAttribute("selected", "");
  see();
  assert.equal(at(), "b");
  assert.deepEqual(told(), ["select b"]);
});

test("the keys around a list work, but for those that it takes", () => {
  const d = document();
  const log = [];
  const list = h(d, "list", { filter: "search" }, h(d, "item", { click() {} }, "a"), h(d, "item", { click() {} }, "b"));
  show(d, bound(d, log, "d\tdelete\nj\tnever\nesc\tback", list), h(d, "help", {}));
  const input = new Input(d);
  input.refocus();
  assert.equal(helpOf(d).trimEnd(), "/ search • d delete • esc back");
  input.take({ text: "d" });
  input.take({ text: "/" });
  input.take({ text: "d" });
  input.key("esc");
  input.key("esc");
  assert.deepEqual(log, ["d", "esc"]);
});
