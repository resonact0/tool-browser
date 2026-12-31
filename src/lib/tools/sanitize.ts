/**
 * Model-written SVG is cached and later put into other people's pages with
 * innerHTML, so nothing here is ever passed through. We scan the tags, and
 * write a NEW fragment made only of allowlisted elements and attributes whose
 * values match a strict pattern. Text, comments, entities, links, styles,
 * scripts and event handlers have no way to reach the output.
 *
 * No runtime imports on purpose: scripts/test-sanitize.mjs runs this file
 * directly in Node.
 */

const MAX_INPUT = 40_000;
const MAX_ELEMENTS = 90;
const MAX_CHARS = 14_000;

/** Same values as PALETTE in types.ts (the test script checks that they match). */
export const SANITIZE_PALETTE: readonly string[] = [
  "#2f3320", // ink
  "#ffffff", // white
  "#eeecdf", // bone
  "#d5d4c0", // stone
  "#8e926a", // olive
  "#5c613f", // oliveDeep
  "#d9cbf7", // lilac
  "#a98fe6", // lilacDeep
  "#bcd0a4", // sage
  "#e6c79a", // warm
];
const INK = "#2f3320";
const BONE = "#eeecdf";

const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]);

/** Elements whose children were never meant to be seen as drawing. Dropped with everything inside. */
const DROP_WITH_CONTENT = new Set([
  "script", "style", "defs", "clippath", "mask", "symbol", "pattern", "marker", "filter",
  "lineargradient", "radialgradient", "foreignobject", "text", "title", "desc", "metadata",
]);

const NUM = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d{1,2})?";
const RE_NUM = new RegExp(`^${NUM}$`);
const RE_NUM_LIST = new RegExp(`^${NUM}(?:[\\s,]+${NUM})*$`);
const RE_PATH = /^\s*[Mm][MmLlHhVvCcSsQqTtAaZz0-9eE\s,.+-]*$/;
const RE_POINTS = /^[0-9eE\s,.+-]+$/;

/** Cut long decimals by dropping digits. Never re-parses numbers, so packed arc flags ("0 01.5") survive. */
const trimDecimals = (s: string) => s.replace(/(\.\d{2})\d+/g, "$1").replace(/\s+/g, " ").trim();

/**
 * A canvas is 400 units at most. Nothing may reach far outside it: a shape
 * thousands of units wide would cover the page around the drawing.
 */
const LIMIT = 1000;
/** A whole number of four or more digits, or a number written with a positive exponent. */
const RE_FAR = /(?<![\d.])\d{4,}|[eE]\+?[1-9]/;

function num(v: string, min = -LIMIT, max = LIMIT): string | null {
  const s = v.trim();
  if (!RE_NUM.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return String(Math.round(Math.min(max, Math.max(min, n)) * 100) / 100);
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function colour(v: string): string | null {
  let s = v.trim().toLowerCase();
  if (s === "none") return "none";
  if (s === "currentcolor" || s === "black") return INK;
  if (s === "white") return "#ffffff";
  if (/^#[0-9a-f]{3}$/.test(s)) s = "#" + [...s.slice(1)].map((c) => c + c).join("");
  if (!/^#[0-9a-f]{6}$/.test(s)) return null;
  const [r, g, b] = rgb(s);
  let best = INK;
  let bestD = Infinity;
  for (const p of SANITIZE_PALETTE) {
    const [pr, pg, pb] = rgb(p);
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < bestD) [best, bestD] = [p, d];
  }
  return best;
}

const oneOf = (...allowed: string[]) => (v: string) => (allowed.includes(v.trim()) ? v.trim() : null);
const coord = (v: string) => num(v);
const size = (v: string) => num(v, 0);
const unit = (v: string) => num(v, 0, 1);

/** Attribute name → check. A check returns the value to write, or null to drop the attribute. */
const ATTRS: Record<string, (v: string) => string | null> = {
  d: (v) => (RE_PATH.test(v) && !RE_FAR.test(v) ? trimDecimals(v) : null),
  points: (v) => (RE_POINTS.test(v) && !RE_FAR.test(v) ? trimDecimals(v) : null),
  x: coord, y: coord, cx: coord, cy: coord, x1: coord, y1: coord, x2: coord, y2: coord,
  width: size, height: size, rx: size, ry: size, r: size,
  fill: colour,
  stroke: colour,
  "stroke-width": (v) => num(v, 0.5, 4),
  "stroke-linecap": oneOf("butt", "round", "square"),
  "stroke-linejoin": oneOf("miter", "round", "bevel"),
  "stroke-dasharray": (v) => (v.trim() === "none" || (v.length <= 80 && RE_NUM_LIST.test(v.trim())) ? trimDecimals(v) : null),
  "stroke-miterlimit": (v) => num(v, 1, 20),
  opacity: unit,
  "fill-opacity": unit,
  "stroke-opacity": unit,
  "fill-rule": oneOf("nonzero", "evenodd"),
  "clip-rule": oneOf("nonzero", "evenodd"),
  // No transform: the illustrator is told not to use one, and a scale would undo the size limit above.
};

function attributes(source: string): Map<string, string> {
  const out = new Map<string, string>();
  // Names are short. Without the cap, a long run of letters with no "=" is read again from every position.
  for (const m of source.matchAll(/([^\s=/"'<>]{1,40})\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/g)) {
    const name = m[1].toLowerCase();
    if (!Object.hasOwn(ATTRS, name) || out.has(name)) continue;
    let value = ATTRS[name](m[2] ?? m[3] ?? m[4] ?? "");
    // An unusable fill (a gradient, rgb(), a colour name) would render black. Use paper instead.
    if (value === null && name === "fill") value = BONE;
    if (value !== null) out.set(name, value);
  }
  return out;
}

/** Index of the ">" that ends the tag opened before `from`, skipping quoted values. -1 when there is none. */
function tagEnd(s: string, from: number): number {
  let quote = "";
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === ">") return i;
  }
  return -1;
}

/** Rebuild an SVG fragment from the allowlist. Returns "" when nothing drawable is left. */
export function sanitizeSvg(raw: string): string {
  const s = String(raw ?? "").slice(0, MAX_INPUT);
  const lower = s.toLowerCase();
  let out = "";
  let elements = 0;
  let shapes = 0;
  /** One entry per open <g>: does it, or a parent, set a fill? */
  const groups: boolean[] = [];

  let i = 0;
  while ((i = s.indexOf("<", i)) !== -1) {
    if (s.startsWith("<!--", i) || lower.startsWith("<![cdata[", i)) {
      const close = s[i + 2] === "-" ? "-->" : "]]>";
      const end = s.indexOf(close, i + 4);
      if (end === -1) break;
      i = end + close.length;
      continue;
    }
    const head = /^<(\/?)([a-z][a-z0-9:_-]*)/.exec(lower.slice(i, i + 48));
    if (!head) {
      i += 1; // doctype, processing instruction or a stray "<"
      continue;
    }
    const [opener, slash, tag] = head;
    const end = tagEnd(s, i + opener.length);
    if (end === -1) break; // unterminated tag: nothing after it can be trusted
    const body = s.slice(i + opener.length, end);
    const selfClosed = body.trimEnd().endsWith("/");
    i = end + 1;

    if (slash) {
      if (tag === "g" && groups.length) {
        groups.pop();
        out += "</g>";
      }
      continue;
    }
    if (DROP_WITH_CONTENT.has(tag)) {
      if (!selfClosed) {
        const close = lower.indexOf(`</${tag}`, i);
        if (close !== -1) i = close;
      }
      continue;
    }
    const isShape = SHAPES.has(tag);
    if (tag !== "g" && !isShape) continue;
    if (tag === "g" && selfClosed) continue;
    if (elements >= MAX_ELEMENTS) break;

    const attrs = attributes(body);
    if (tag === "path" && !attrs.has("d")) continue;
    if ((tag === "polyline" || tag === "polygon") && !attrs.has("points")) continue;
    const fillAbove = groups.at(-1) ?? false;
    // No fill means black in SVG, which is off palette. An outlined shape gets none, a bare one gets ink.
    if (isShape && tag !== "line" && !fillAbove && !attrs.has("fill")) {
      attrs.set("fill", attrs.has("stroke") ? "none" : INK);
    }

    const text = [...attrs].map(([k, v]) => ` ${k}="${v}"`).join("");
    const piece = isShape ? `<${tag}${text}/>` : `<g${text}>`;
    const closers = (groups.length + (isShape ? 0 : 1)) * 4;
    if (out.length + piece.length + closers > MAX_CHARS) break;
    out += piece;
    elements += 1;
    if (isShape) shapes += 1;
    else groups.push(fillAbove || attrs.has("fill"));
  }
  out += "</g>".repeat(groups.length);
  return shapes ? out : "";
}
