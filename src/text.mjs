// Text in columns.
//
// A line is a list of cells: a grapheme, its columns, its style, the element that a click on it is
// for, and the innermost viewport that it is in. Cells with the same `unit` stay on one line.

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export const graphemes = (text) => Array.from(segmenter.segment(text), (s) => s.segment);

const WIDE =
  /^[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{1f200}-\u{1f2ff}\u{20000}-\u{3fffd}]|\p{Emoji_Presentation}|\ufe0f/u;
export const columns = (grapheme) => (WIDE.test(grapheme) ? 2 : 1);

// Nothing that a text holds may reach the terminal as an instruction to it.
const clean = (text) => text.replace(/[\x00-\x1f\x7f-\x9f]/g, " ");

export const cells = (text, style, node = null) =>
  graphemes(clean(text)).map((g) => ({
    text: g, columns: columns(g), style, node, view: null, unit: undefined, caret: false,
  }));

export const lengthOf = (line) => {
  let n = 0;
  for (const cell of line) n += cell.columns;
  return n;
};
export const widthOf = (box) => {
  let n = 0;
  for (const line of box) n = Math.max(n, lengthOf(line));
  return n;
};
export const blank = (n, style) => (n > 0 ? cells(" ".repeat(n), { background: style.background, inverse: style.inverse }) : []);

export function clip(line, width) {
  let used = 0;
  const end = line.findIndex((cell) => (used += cell.columns) > width);
  return end < 0 ? line : line.slice(0, end);
}

// `line` in `width`, with `…` in place of what does not fit.
export function truncate(line, width) {
  if (lengthOf(line) <= width || width < 1) return clip(line, width);
  const kept = clip(line, width - 1);
  const { style, node } = kept.at(-1) ?? line[0];
  return [...kept, ...cells("…", style, node)];
}

const isSpace = (cell) => cell.text === " " && cell.unit === undefined;

// Japanese and Chinese can be broken between any two characters, except before and after these.
const NOT_FIRST = new Set("、。，．・：；？！ー々…‥）」』】〉》〕］｝ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ,.:;?!)]}%％");
const NOT_LAST = new Set("（「『【〈《〔［｛([{");

function canBreak(before, after) {
  if (before.unit !== after.unit) return true;
  if (before.unit !== undefined) return false;
  if (isSpace(before)) return true;
  if (isSpace(after)) return false;
  if (before.columns < 2 && after.columns < 2) return false;
  return !NOT_FIRST.has(after.text) && !NOT_LAST.has(before.text);
}

// The lines that `line` takes in `width`. What cannot be broken and is wider is broken anywhere.
export function wrap(line, width) {
  if (lengthOf(line) <= width) return [line];
  const lines = [];
  let start = 0;
  let used = 0;
  let last = -1; // the last place where the line can be broken
  for (let k = 0; k < line.length; ) {
    if (k > start && canBreak(line[k - 1], line[k])) last = k;
    if (k > start && used + line[k].columns > width) {
      const end = isSpace(line[k]) || last < 0 ? k : last;
      let to = end;
      while (to > start && isSpace(line[to - 1])) to--;
      lines.push(line.slice(start, to));
      start = end;
      while (start < line.length && isSpace(line[start])) start++;
      k = start;
      used = 0;
      last = -1;
      continue;
    }
    used += line[k].columns;
    k++;
  }
  if (start < line.length) lines.push(line.slice(start));
  return lines;
}
