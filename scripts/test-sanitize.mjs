// Hostile-input test for the SVG sanitizer. Usage: node scripts/test-sanitize.mjs
import { readFileSync } from "node:fs";
import { sanitizeSvg, SANITIZE_PALETTE } from "../src/lib/tools/sanitize.ts";
import { PALETTE } from "../src/lib/tools/types.ts";

const P = '<path d="M0 0L10 10" fill="#ffffff"/>';
const cases = {
  "script tag": `<script>alert(1)</script>${P}`,
  "script around a shape": `<script>${P}alert(1)</script><rect width="5" height="5" fill="#eeecdf"/>`,
  "unclosed script": `<script>alert(1)//${P}`,
  "onload=": `<svg onload="alert(1)">${P}</svg>`,
  "onclick on a shape": `<path onclick="alert(1)" onload=alert(1) d="M0 0L1 1" fill="#fff"/>`,
  "javascript: link": `<a href="javascript:alert(1)">${P}</a>`,
  "foreignObject": `<foreignObject><img src=x onerror=alert(1)></foreignObject>${P}`,
  "use href": `<use href="data:image/svg+xml,<svg onload=alert(1)>"/><use xlink:href="#x"/>${P}`,
  "image": `<image href="https://evil.example/x.png"/><img src=x onerror=alert(1)>${P}`,
  "animate": `<path d="M0 0L1 1" fill="#fff"><animate attributeName="href" to="javascript:alert(1)"/></path>`,
  "set": `<g><set attributeName="onload" to="alert(1)"/>${P}</g>`,
  "style, class, id": `<rect style="background:url(//evil)" class="fixed inset-0" id="root" width="5" height="5" fill="#eeecdf"/>`,
  "style tag": `<style>*{display:none}</style>${P}`,
  "unbalanced: stray closers": `</g></svg></g>${P}</div></g>`,
  "unbalanced: open g": `<g><g fill="#d9cbf7">${P}`,
  "> and quotes inside a value": `<path data-x='"><script>alert(1)</script>' d="M0 0L1 1" fill='#fff'/>`,
  "breakout in an allowed value": `<path d='M0 0"/><script>alert(1)</script>' fill="#fff"/>${P}`,
  "breakout in fill": `<rect width="5" height="5" fill='#fff" onload="alert(1)'/>`,
  "uppercase": `<SCRIPT>alert(1)</SCRIPT><PATH D="M0 0L1 1" FILL="#FFF" ONLOAD="alert(1)"/>`,
  "entities": `&#x3C;script&#x3E;alert(1)&#x3C;/script&#x3E;${P}<path d="M0 0&#x22;" fill="#fff"/>`,
  "comment, CDATA, doctype": `<!DOCTYPE svg [<!ENTITY x "<script>">]><!-- <script> --><![CDATA[<script>alert(1)</script>]]>${P}`,
  "unterminated tag": `${P}<path d="M0 0`,
  "split tag": `<scr<script>ipt>alert(1)</scr</script>ipt>${P}`,
  "slash separators": `<path/onload=alert(1)/d="M0 0L1 1"/fill="#fff"/>`,
  "prototype names": `<rect constructor="x" __proto__="y" toString="z" width="5" height="5" fill="#fff"/>`,
  "url() fill": `<defs><linearGradient id="g"><stop/></linearGradient></defs><rect width="5" height="5" fill="url(#g)" stroke="url(//evil)"/>`,
  "transform": `<g transform="translate(5, 5) rotate(45)">${P}</g><g transform="url(x)">${P}</g>`,
  "colours snap": `<rect width="5" height="5" fill="#fefefe" stroke="#ff0000"/><rect width="5" height="5" fill="#a98fe6"/>`,
  "numbers": `<rect x="1.23456" y="1e9" width="50%" height="-4" stroke-width="99" opacity="7" fill="#fff"/>`,
  "packed arc flags": `<path d="M1.23456 2a5 5 0 01.55555.5" stroke="#000"/>`,
};

const TAG = /<(?:g|path|rect|circle|ellipse|line|polyline|polygon)(?: [a-z][a-z0-9-]*="[A-Za-z0-9#\s,.()+-]*")*\/?>|<\/g>/g;
const SAFE_ATTR = new Set("d points x y width height rx ry cx cy r x1 y1 x2 y2 fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-miterlimit opacity fill-opacity stroke-opacity fill-rule clip-rule transform".split(" "));

/** Independent check: the output is nothing but plain tags, safe names, palette colours, balanced groups. */
function problems(out) {
  const p = [];
  if (out.replace(TAG, "") !== "") p.push(`leftover: ${out.replace(TAG, "").slice(0, 60)}`);
  for (const [, n] of out.matchAll(/ ([a-z0-9-]+)="/g)) if (!SAFE_ATTR.has(n)) p.push(`attribute ${n}`);
  for (const [, c] of out.matchAll(/(?:fill|stroke)="([^"]*)"/g)) if (c !== "none" && !SANITIZE_PALETTE.includes(c)) p.push(`colour ${c}`);
  if ((out.match(/<g[ >]/g) ?? []).length !== (out.match(/<\/g>/g) ?? []).length) p.push("unbalanced g");
  if ((out.match(/<[a-z]/g) ?? []).length > 90 || out.length > 14000) p.push("over cap");
  return p;
}

let failed = 0;
const report = (name, out, extra = [], show = true) => {
  const bad = [...problems(out), ...extra];
  if (bad.length) failed++;
  console.log(`${bad.length ? "FAIL" : "ok  "} ${name}${show ? `\n       ${out || "(empty)"}` : ""}${bad.length ? `\n       ${bad.join("; ")}` : ""}`);
};
for (const [name, input] of Object.entries(cases)) report(name, sanitizeSvg(input));

report("90-element cap", sanitizeSvg(P.repeat(500)), [], false);
report("14,000-character cap", sanitizeSvg(`<g>${`<path d="M0 0${"L1 1".repeat(400)}" fill="#fff"/>`.repeat(20)}`), [], false);
for (const evil of ["<", "<a ", '<a "', "<g>", "<script>", "<!--", "&#x3C;"]) {
  const t = performance.now();
  const out = sanitizeSvg(evil.repeat(200_000));
  const ms = performance.now() - t;
  report(`flood of ${JSON.stringify(evil)} (${ms.toFixed(0)}ms)`, out, ms > 500 ? ["slow"] : [], false);
}
const same = Object.values(PALETTE).join() === SANITIZE_PALETTE.join();
if (!same) failed++;
console.log(`${same ? "ok  " : "FAIL"} palette matches types.ts`);

// Real drawings must come through with every shape intact.
for (const slug of ["iphone", "bicycle", "web-browser"]) {
  const tool = JSON.parse(readFileSync(new URL(`../data/tools/${slug}.json`, import.meta.url), "utf8"));
  const count = (s) => (s.match(/<(path|rect|circle|ellipse|line|polyline|polygon)\b/g) ?? []).length;
  const lost = tool.parts.filter((p) => count(p.svg) !== count(sanitizeSvg(p.svg))).map((p) => `${p.id} lost shapes`);
  const bad = tool.parts.flatMap((p) => problems(sanitizeSvg(p.svg)).map((x) => `${p.id}: ${x}`));
  report(`real drawing ${slug} (${tool.parts.length} parts)`, "", [...lost, ...bad], false);
}
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
