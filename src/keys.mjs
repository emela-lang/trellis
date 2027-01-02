// What a terminal sends, as keys with a name.

const ESCAPE_WAIT = 30; // ms, for the rest of a sequence

const LETTERS = { A: "up", B: "down", C: "right", D: "left", H: "home", F: "end", P: "f1", Q: "f2", R: "f3", S: "f4", Z: "shift+tab" };
const NUMBERS = {
  1: "home", 2: "insert", 3: "delete", 4: "end", 5: "pageup", 6: "pagedown", 7: "home", 8: "end",
  11: "f1", 12: "f2", 13: "f3", 14: "f4", 15: "f5", 17: "f6", 18: "f7", 19: "f8", 20: "f9", 21: "f10", 23: "f11", 24: "f12",
};
const CONTROLS = { "\t": "tab", "\r": "enter", "\x7f": "backspace", "\b": "backspace", "\x1b": "esc", "\0": "ctrl+space" };
const NAMES = new Set([
  ...Object.values(LETTERS), ...Object.values(NUMBERS), "tab", "enter", "backspace", "esc", "space",
]);

const controlName = (c) => {
  if (CONTROLS[c] !== undefined) return CONTROLS[c];
  const code = c.charCodeAt(0);
  return code >= 1 && code <= 26 ? `ctrl+${String.fromCharCode(96 + code)}` : null;
};

// The name of a sequence, or null for one that is no key.
function sequenceName(sequence) {
  const m = /^\x1b(?:O|\[)(?:(\d+)(?:;(\d+))?)?([A-Za-z~])$/.exec(sequence);
  if (m === null) return null;
  const base = m[3] === "~" ? NUMBERS[m[1]] : LETTERS[m[3]];
  if (base === undefined) return null;
  const held = Number(m[2] ?? 1) - 1;
  return `${held & 4 ? "ctrl+" : ""}${held & 2 ? "alt+" : ""}${held & 1 ? "shift+" : ""}${base}`;
}

// Throws for a name that no key has.
export function checkName(name) {
  const [, ctrl, alt, shift, base] = /^(ctrl\+)?(alt\+)?(shift\+)?(.+)$/su.exec(name);
  if (name === "ctrl+c") throw new Error("the key `ctrl+c` always leaves the page and cannot be bound");
  if (NAMES.has(base)) return;
  if ([..."him"].includes(base) && ctrl) {
    throw new Error(`a terminal cannot tell the key \`${name}\` from ${{ h: "backspace", i: "tab", m: "enter" }[base]}`);
  }
  const one = [...new Intl.Segmenter().segment(base)].length === 1;
  if (one && !shift && (!ctrl || /^[a-z]$/.test(base)) && !/[\s\x00-\x1f\x7f]/.test(base)) return;
  throw new Error(`there is no key \`${name}\``);
}

const SHOWN = { up: "↑", down: "↓", left: "←", right: "→" };
export const shownName = (name) => name.replace(/(up|down|left|right)$/, (base, _, at) => (at === 0 || name[at - 1] === "+" ? SHOWN[base] : base));

// Splits what a terminal sends. A sequence can come in several pieces.
export class Keys {
  constructor(emit) {
    // { name } for a key, { text } for what was typed, with `pasted` if it was, { click } and { wheel } with a place
    this.emit = emit;
    this.rest = "";
    this.timer = null;
  }
  push(data) {
    clearTimeout(this.timer);
    this.rest += data;
    while (this.rest !== "" && this.#one()) {}
    if (this.rest !== "" && !this.rest.startsWith("\x1b[200~")) {
      this.timer = setTimeout(() => {
        // Nothing followed: the key Escape, or a sequence that was cut off.
        const { rest } = this;
        this.rest = "";
        if (rest === "\x1b") this.emit({ name: "esc" });
      }, ESCAPE_WAIT);
    }
  }
  close() {
    clearTimeout(this.timer);
  }
  #one() {
    const { rest } = this;
    const take = (n) => ((this.rest = rest.slice(n)), true);
    const tell = (name) => name !== null && this.emit({ name });
    if (rest.startsWith("\x1b[200~")) {
      const end = rest.indexOf("\x1b[201~");
      if (end < 0) return false;
      const text = rest.slice(6, end).replace(/\r\n?|\n/g, " ").replace(/[\x00-\x1f\x7f-\x9f]/g, "");
      if (text !== "") this.emit({ text, pasted: true });
      return take(end + 6);
    }
    if (rest[0] === "\x1b") {
      const sequence = /^\x1b(?:\[[0-?]*[ -/]*[@-~]|O[@-~])/.exec(rest)?.[0];
      if (sequence !== undefined) {
        const mouse = /^\x1b\[<(0|64|65);(\d+);(\d+)M$/.exec(sequence);
        const at = mouse && { x: mouse[2] - 1, y: mouse[3] - 1 };
        if (mouse?.[1] === "0") this.emit({ click: at });
        else if (mouse !== null) this.emit({ wheel: { ...at, step: mouse[1] === "64" ? -1 : 1 } });
        else tell(sequenceName(sequence));
        return take(sequence.length);
      }
      if (/^\x1b(?:\[[0-?]*[ -/]*|O)?$/.test(rest)) return false;
      if (rest[1] === "\x1b") {
        tell("esc");
        return take(1);
      }
      // A key with Alt.
      const [c] = rest.slice(1);
      const base = c === " " ? "space" : /[\x00-\x1f\x7f]/.test(c) ? controlName(c) : c;
      tell(base === null ? null : base.startsWith("ctrl+") ? `ctrl+alt+${base.slice(5)}` : `alt+${base}`);
      return take(1 + c.length);
    }
    const text = /^[^\x00-\x1f\x7f-\x9f]+/.exec(rest);
    if (text !== null) this.emit({ text: text[0] });
    else tell(controlName(rest[0]));
    return take(text === null ? 1 : text[0].length);
  }
}
