import type { Box } from "@/lib/tools/types";

/**
 * The stage's maths. No DOM, no React.
 *
 * Layers are parallel planes seen by an orthographic camera, so each one is a
 * plain affine transform. Angles are radians. X, Y are canvas units measured
 * from the canvas centre; Z is depth, larger is nearer the viewer.
 */

export type Canvas = { w: number; h: number };
export type Rect = { l: number; r: number; t: number; b: number };
export type Slab = { box: Box; z: number };

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Slab thickness: depth offsets of the edge copies behind each face, furthest first. */
export const EDGE_DEPTHS = [-6, -4, -2] as const;
/** The assembled tool fills this share of the stage. The server render uses it too, so nothing jumps on hydration. */
export const ASSEMBLED_FILL = 0.6;
export const RAIL = { label: 28, gap: 24, minGap: 6 };
/** Below this width there is no room for labels. */
export const WIDE_MIN = 640;

export type View = {
  yaw: number;
  pitch: number;
  maxYaw: number;
  maxPitch: number;
  /** The range of layer spacing worth trying, in canvas units. */
  spread: [number, number];
  /** How much daylight between layers is worth against drawing size. */
  airy: number;
  /** Cap on layer spacing, as a share of the canvas height. */
  reach: number;
  pad: { x: number; top: number; bottom: number };
};

/** Wide stages: a fan, front-most layer on the left. */
const FAN: View = {
  yaw: rad(-38),
  pitch: rad(-12),
  maxYaw: rad(70),
  maxPitch: rad(40),
  spread: [56, 136],
  airy: 0.42,
  reach: 0.36,
  pad: { x: 40, top: 16 + RAIL.label + RAIL.gap, bottom: 60 + RAIL.label + RAIL.gap },
};

/** Narrow or tall stages: the tool lies face up and lifts apart, front-most layer on top. */
const STACK: View = {
  yaw: rad(-15),
  pitch: rad(56),
  maxYaw: rad(70),
  maxPitch: rad(76),
  spread: [30, 130],
  airy: 0.36,
  reach: 0.3,
  pad: { x: 22, top: 20, bottom: 68 },
};

/** Too narrow, or clearly taller than wide, for the fan and its labels. A little taller is fine: the versions rail takes some width. */
export const isTall = (W: number, H: number) => W < WIDE_MIN || H > W * 1.2;
export const viewFor = (W: number, H: number): View => (isTall(W, H) ? STACK : FAN);

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (lo: number, hi: number, v: number) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

export type Camera = { a: number; b: number; c: number; d: number; zx: number; zy: number };

/** x' = a·X + zx·Z,  y' = b·X + d·Y + zy·Z  (c is always 0) */
export function camera(yaw: number, pitch: number): Camera {
  const sb = Math.sin(yaw), cb = Math.cos(yaw), sa = Math.sin(pitch), ca = Math.cos(pitch);
  return { a: cb, b: sa * sb, c: 0, d: ca, zx: sb, zy: -cb * sa };
}

export function bounds(cam: Camera, canvas: Canvas, slabs: Slab[]): Rect {
  const out: Rect = { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity };
  for (const { box, z } of slabs) {
    for (let k = 0; k < 4; k++) {
      const X = box.x + (k & 1 ? box.w : 0) - canvas.w / 2;
      const Y = box.y + (k & 2 ? box.h : 0) - canvas.h / 2;
      const x = cam.a * X + cam.zx * z;
      const y = cam.b * X + cam.d * Y + cam.zy * z;
      if (x < out.l) out.l = x;
      if (x > out.r) out.r = x;
      if (y < out.t) out.t = y;
      if (y > out.b) out.b = y;
    }
  }
  return slabs.length ? out : { l: -canvas.w / 2, r: canvas.w / 2, t: -canvas.h / 2, b: canvas.h / 2 };
}

export const fitScale = (r: Rect, w: number, h: number) =>
  Math.min(Math.max(w, 40) / Math.max(1, r.r - r.l), Math.max(h, 40) / Math.max(1, r.b - r.t));

/**
 * Layer spacing and scale for the pulled-apart pose. A tall phone on a wide
 * screen has width to spare, so it opens further; a wide browser window stays
 * tighter and larger. The score trades drawing size against daylight between layers.
 */
export function fitApart(view: View, canvas: Canvas, boxes: Box[], W: number, H: number) {
  const n = boxes.length;
  const cam = camera(view.yaw, view.pitch);
  const w = W - view.pad.x * 2, h = H - view.pad.top - view.pad.bottom;
  const lo = view.spread[0];
  // Flat, wide tools fall to pieces when opened as far as tall ones.
  const hi = Math.max(lo, Math.min(view.spread[1], canvas.h * view.reach));
  let best = { spread: lo, scale: 1 }, bestScore = -1;
  for (let spread = lo; spread <= hi; spread += 2) {
    const slabs = boxes.map((box, i) => ({ box, z: (i - (n - 1) / 2) * spread }));
    const scale = Math.min(fitScale(bounds(cam, canvas, slabs), w, h), 2.4);
    const score = scale * Math.pow(spread, view.airy);
    if (score > bestScore) {
      bestScore = score;
      best = { spread, scale };
    }
  }
  return best;
}

/**
 * Which rail each label sits on: 0 above, 1 below. Parts near the top of the
 * tool go up, parts near the bottom go down, the rest alternate; then the two
 * rails are evened out so neither gets crowded.
 */
export function assignRails(boxes: Box[], canvas: Canvas): number[] {
  const lean = boxes.map((b) => (b.y + b.h / 2) / canvas.h - 0.5);
  const free = lean.map((v) => Math.abs(v) < 0.14);
  const rails: number[] = [];
  lean.forEach((v, i) => rails.push(free[i] ? (i ? 1 - rails[i - 1] : 0) : v < 0 ? 0 : 1));
  for (let guard = 0; guard < boxes.length; guard++) {
    const below = rails.reduce((s, r) => s + r, 0);
    const above = rails.length - below;
    if (Math.abs(above - below) <= 1) break;
    const crowded = above > below ? 0 : 1;
    let pick = -1, pickScore = -Infinity;
    rails.forEach((r, i) => {
      if (r !== crowded) return;
      const twins = Number(rails[i - 1] === r) + Number(rails[i + 1] === r);
      const score = (free[i] ? 10 : 0) + twins - Math.abs(lean[i]) * 4;
      if (score > pickScore) {
        pickScore = score;
        pick = i;
      }
    });
    rails[pick] = 1 - crowded;
  }
  return rails;
}

/**
 * Centres for labels on one rail: as close to where they want to be as they can
 * get without touching. Items must be sorted by `want`.
 */
export function spaceOut(items: { want: number; width: number }[], gap: number, lo: number, hi: number): number[] {
  // Touching labels merge into a group; each group sits at its members' mean.
  type Group = { sum: number; count: number; start: number; span: number };
  const groups: Group[] = [];
  const left = (g: Group) => clamp(g.sum / g.count, lo, Math.max(lo, hi - g.span));
  items.forEach((it, i) => {
    let g: Group = { sum: it.want - it.width / 2, count: 1, start: i, span: it.width };
    while (groups.length) {
      const prev = groups[groups.length - 1];
      if (left(prev) + prev.span + gap <= left(g)) break;
      groups.pop();
      const shift = prev.span + gap;
      g = { sum: prev.sum + g.sum - g.count * shift, count: prev.count + g.count, start: prev.start, span: shift + g.span };
    }
    groups.push(g);
  });
  const out: number[] = [];
  for (const g of groups) {
    let x = left(g);
    for (let k = 0; k < g.count; k++) {
      const width = items[g.start + k].width;
      out.push(x + width / 2);
      x += width + gap;
    }
  }
  return out;
}

/** A critically damped spring, solved exactly, so any frame time is stable and any target change is smooth. */
export class Spring {
  v = 0;
  to: number;
  constructor(public x: number, public omega = 8, private eps = 0.0005) {
    this.to = x;
  }
  jump(x: number) {
    this.x = this.to = x;
    this.v = 0;
  }
  /** Advance by dt seconds. Returns true while still moving. */
  step(dt: number): boolean {
    const d = this.x - this.to;
    if (d === 0 && this.v === 0) return false;
    const k = this.v + this.omega * d;
    const e = Math.exp(-this.omega * dt);
    this.x = this.to + (d + k * dt) * e;
    this.v = (this.v - this.omega * k * dt) * e;
    if (Math.abs(this.x - this.to) < this.eps && Math.abs(this.v) < this.eps * 10) {
      this.x = this.to;
      this.v = 0;
    }
    return true;
  }
}
