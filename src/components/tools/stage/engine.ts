import type { ToolDraft } from "@/lib/tools/types";
import { findAnchors, type Anchors, type Point } from "./anchors";
import {
  ASSEMBLED_FILL,
  RAIL,
  Spring,
  isTall,
  assignRails,
  bounds,
  camera,
  clamp,
  fitApart,
  fitScale,
  lerp,
  smoothstep,
  spaceOut,
  viewFor,
  type Camera,
  type Canvas,
  type Rect,
  type View,
} from "./geometry";

/** How fast things settle (rad/s). Higher is snappier. */
const PACE = { glide: 6.5, reflow: 7, settle: 9, scrub: 24, drag: 34, land: 8.5 };
const INTRO_HOLD = 450;
const DROP = 110;
/** Pixels two leaders must cross by before their labels trade places. */
const SWAP = 16;
/** While parts are still arriving, size the drawing as if at least this many were there. */
const EXPECTED_PARTS = 7;

type Layer = {
  id: string;
  box: { x: number; y: number; w: number; h: number };
  drawn: boolean;
  /** Slot in the stack, centred on 0, in layer spacings. */
  slot: Spring;
  /** 1 = lifted off toward the viewer, 0 = landed. */
  drop: Spring;
  planes: { el: SVGGElement; dz: number }[];
  /** 0 = label above, 1 = label below. */
  rail: Spring;
  anchors: Anchors | null;
  at: Point | null;
  shift: number;
  /** Left-to-right place on its rail last frame, -1 before the first. */
  place: number;
  /** Label opacity; drops to 0 and returns when two labels trade places. */
  ink: Spring;
  label: HTMLElement | null;
  labelW: number;
  leader: SVGGElement | null;
};

/**
 * Owns every moving thing on the stage. React renders the elements once; from
 * then on this writes transforms straight to them, only while something moves.
 */
export class StageEngine {
  private layers: Layer[] = [];
  private canvas: Canvas = { w: 400, h: 300 };
  private W = 0;
  private H = 0;
  private view: View = viewFor(1200, 800);
  private building = false;

  /** 0 = assembled, 1 = pulled apart. */
  private open = new Spring(0, PACE.glide);
  /** The person's own rotation, added on top of the pose. */
  private turnX = new Spring(0, PACE.settle);
  private turnY = new Spring(0, PACE.settle);
  private spread = new Spring(80, PACE.reflow, 0.01);
  private scale = new Spring(1, PACE.reflow);
  /** Eases out the jump in the drawing's bounds when a part joins. */
  private slack = [0, 0, 0, 0].map(() => new Spring(0, PACE.reflow, 0.01));
  /** Which top corner is clear of the fan: 0 left, 1 right. */
  private side = new Spring(0, PACE.settle);

  private frame = 0;
  private last = 0;
  private introTimer = 0;
  private resizer: ResizeObserver;
  private drag: { x: number; y: number; tx: number; ty: number } | null = null;
  private svg: SVGSVGElement;
  private glow: SVGElement | null;
  private shade: SVGElement | null;
  private slider: HTMLInputElement | null;
  private dead = false;
  private calm: MediaQueryList;

  constructor(private root: HTMLElement, tool: ToolDraft, building: boolean, intro: boolean) {
    this.svg = root.querySelector<SVGSVGElement>("svg[data-drawing]")!;
    this.glow = root.querySelector("[data-glow]");
    this.shade = root.querySelector("[data-shade]");
    this.slider = root.querySelector("input[type=range]");
    this.calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const r = root.getBoundingClientRect();
    this.W = r.width;
    this.H = r.height;
    this.sync(tool, building);
    this.fit(true);

    if (intro && !building && !this.calm.matches) {
      this.introTimer = window.setTimeout(() => this.setOpen(1, PACE.glide), INTRO_HOLD);
    } else {
      this.open.jump(1);
    }
    this.draw(0);
    root.dataset.ready = "";

    this.resizer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (Math.abs(width - this.W) < 0.5 && Math.abs(height - this.H) < 0.5) return;
      const first = !this.W || !this.H;
      this.W = width;
      this.H = height;
      this.fit(first);
      this.draw(0);
      this.wake();
    });
    this.resizer.observe(root);
    document.fonts?.ready.then(() => {
      if (this.dead) return;
      this.measureLabels();
      this.wake();
    });
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.introTimer);
    this.resizer.disconnect();
  }

  /** Call after every React commit: picks up new parts, landed drawings and new elements. */
  sync(tool: ToolDraft, building: boolean) {
    const before = this.layers.length && this.W ? this.rawBounds() : null;
    const canvas = tool.canvas ?? { w: 400, h: 300 };
    const n = tool.parts.length;
    const known = new Map(this.layers.map((l) => [l.id, l]));
    const rails = assignRails(tool.parts.map((p) => p.box), canvas);
    let changed = canvas.w !== this.canvas.w || canvas.h !== this.canvas.h || building !== this.building || n !== this.layers.length;
    this.canvas = canvas;
    this.building = building;

    const groups = new Map([...this.svg.querySelectorAll<SVGGElement>("[data-part]")].map((el) => [el.dataset.part, el]));
    const labels = new Map([...this.root.querySelectorAll<HTMLElement>("[data-label]")].map((el) => [el.dataset.label, el]));
    const leaders = new Map([...this.svg.querySelectorAll<SVGGElement>("[data-leader]")].map((el) => [el.dataset.leader, el]));

    this.layers = tool.parts.map((p, i) => {
      const slot = i - (n - 1) / 2;
      const drawn = !!p.svg;
      let l = known.get(p.id);
      if (!l) {
        changed = true;
        l = {
          id: p.id,
          box: p.box,
          drawn,
          slot: new Spring(slot, PACE.reflow),
          drop: new Spring(building && !this.calm.matches ? 0.5 : 0, PACE.land),
          planes: [],
          rail: new Spring(rails[i], PACE.settle),
          anchors: null,
          at: null,
          shift: NaN,
          place: -1,
          ink: new Spring(1, 10, 0.01),
          label: null,
          labelW: 0,
          leader: null,
        };
      } else if (drawn && !l.drawn) {
        // The drawing for this ghost just arrived: lift it, then let it settle.
        if (!this.calm.matches) l.drop.x = 1;
        l.anchors = null;
      }
      if (l.rail.to !== rails[i]) l.place = -1;
      if (l.box !== p.box) {
        l.box = p.box;
        l.anchors = null;
      }
      l.drawn = drawn;
      l.slot.to = slot;
      l.drop.to = 0;
      l.rail.to = rails[i];
      l.planes = [...(groups.get(p.id)?.querySelectorAll<SVGGElement>("[data-dz]") ?? [])].map((el) => ({
        el,
        dz: Number(el.dataset.dz),
      }));
      l.label = labels.get(p.id) ?? null;
      l.leader = leaders.get(p.id) ?? null;
      return l;
    });

    if (!this.resizer) return; // still in the constructor
    if (changed) {
      this.measureLabels();
      this.fit(false);
      if (before && n) {
        const after = this.rawBounds();
        (["l", "r", "t", "b"] as const).forEach((k, i) => (this.slack[i].x += before[k] - after[k]));
      }
    }
    if (this.calm.matches) {
      for (const l of this.layers) l.slot.jump(l.slot.to), l.rail.jump(l.rail.to);
      for (const k of this.slack) k.jump(0);
    }
    this.draw(0);
    this.wake();
  }

  // ── Controls ──────────────────────────────────────────────────────────────

  setOpen(to: number, pace = PACE.glide) {
    clearTimeout(this.introTimer);
    this.open.to = clamp(to, 0, 1);
    this.open.omega = pace;
    if (to < 0.02) this.turnX.to = this.turnY.to = 0;
    this.turnX.omega = this.turnY.omega = PACE.settle;
    if (this.calm.matches) this.open.jump(this.open.to), this.turnX.jump(this.turnX.to), this.turnY.jump(this.turnY.to);
    this.wake();
  }
  scrub(to: number) {
    this.setOpen(to, PACE.scrub);
  }
  toggle() {
    this.setOpen(this.open.to > 0.5 ? 0 : 1);
  }
  reset() {
    this.turnX.to = this.turnY.to = 0;
    this.setOpen(1);
  }
  nudge(yaw: number, pitch: number) {
    this.turnTo(this.turnX.to + yaw, this.turnY.to + pitch, PACE.settle);
  }

  dragStart(x: number, y: number) {
    this.drag = { x, y, tx: this.turnX.x, ty: this.turnY.x };
  }
  dragMove(x: number, y: number) {
    if (!this.drag) return;
    const k = Math.PI / 180 / 3.2;
    this.turnTo(this.drag.tx + (x - this.drag.x) * k, this.drag.ty - (y - this.drag.y) * k, PACE.drag);
  }
  dragEnd() {
    if (!this.drag) return;
    this.drag = null;
    // Coast a little on the way out.
    if (!this.calm.matches) this.turnTo(this.turnX.x + this.turnX.v * 0.09, this.turnY.x + this.turnY.v * 0.09, PACE.settle);
  }

  private turnTo(yaw: number, pitch: number, pace: number) {
    const o = this.open.to;
    const { maxYaw, maxPitch } = this.view;
    this.turnX.to = clamp(yaw, -maxYaw - this.view.yaw * o, maxYaw - this.view.yaw * o);
    this.turnY.to = clamp(pitch, -maxPitch - this.view.pitch * o, maxPitch - this.view.pitch * o);
    this.turnX.omega = this.turnY.omega = pace;
    this.wake();
  }

  // ── Layout ────────────────────────────────────────────────────────────────

  private fit(jump: boolean) {
    if (!this.W || !this.H) return;
    const view = viewFor(this.W, this.H);
    if (view !== this.view) {
      this.view = view;
      this.turnX.to = this.turnY.to = 0;
    }
    const boxes = this.layers.map((l) => l.box);
    if (this.building) {
      const full = { x: 12, y: 12, w: this.canvas.w - 24, h: this.canvas.h - 24 };
      while (boxes.length < EXPECTED_PARTS) boxes.push(full);
    }
    const f = fitApart(view, this.canvas, boxes, this.W, this.H);
    this.spread.to = f.spread;
    this.scale.to = f.scale;
    if (jump || this.calm.matches) {
      this.spread.jump(f.spread);
      this.scale.jump(f.scale);
    }
    this.measureLabels();
  }

  private measureLabels() {
    const above: number[] = [], below: number[] = [];
    this.root.dataset.labels = "full"; // measure at full length
    for (const l of this.layers) {
      l.labelW = l.label?.offsetWidth ?? 0;
      (l.rail.to ? below : above).push(l.labelW);
    }
    const width = (ws: number[]) => ws.reduce((s, w) => s + w + RAIL.minGap, 0);
    const room = this.W - 24;
    const mode = isTall(this.W, this.H) ? "off" : Math.max(width(above), width(below)) > room ? "compact" : "full";
    this.root.dataset.labels = mode;
    if (mode === "compact") for (const l of this.layers) l.labelW = 34;
  }

  private pose() {
    const o = this.open.x;
    return { cam: camera(this.view.yaw * o + this.turnX.x, this.view.pitch * o + this.turnY.x), gap: this.spread.x * o };
  }
  private rawBounds(): Rect {
    const { cam, gap } = this.pose();
    return bounds(cam, this.canvas, this.layers.map((l) => ({ box: l.box, z: l.slot.x * gap })));
  }

  // ── Frame loop ────────────────────────────────────────────────────────────

  private wake() {
    if (this.frame || this.dead) return;
    this.last = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.05) : 1 / 60;
    this.last = now;
    let moving = false;
    const step = (s: Spring) => {
      if (s.step(dt)) moving = true;
    };
    [this.open, this.turnX, this.turnY, this.spread, this.scale, this.side, ...this.slack].forEach(step);
    for (const l of this.layers) step(l.slot), step(l.drop), step(l.rail), step(l.ink);
    if (this.draw(dt)) moving = true;
    this.frame = moving ? requestAnimationFrame(this.tick) : 0;
  };

  /** Write one frame. Returns true if labels are still catching up. */
  private draw(dt: number): boolean {
    const { W, H, canvas, view } = this;
    if (!W || !H) return false;
    const { cam, gap } = this.pose();
    const o = this.open.x;

    const raw = this.rawBounds();
    const ext: Rect = {
      l: raw.l + this.slack[0].x,
      r: raw.r + this.slack[1].x,
      t: raw.t + this.slack[2].x,
      b: raw.b + this.slack[3].x,
    };
    const together = Math.min((W * ASSEMBLED_FILL) / canvas.w, (H * ASSEMBLED_FILL) / canvas.h);
    // Steady while turning; only an extreme angle that would leave the stage pulls the camera back.
    const s = Math.min(lerp(together, this.scale.x, o), fitScale(ext, W - 32, H - 24 - Math.min(view.pad.top + view.pad.bottom, 130)));
    const midY = lerp(H / 2, (view.pad.top + H - view.pad.bottom) / 2, clamp(o, 0, 1));
    // Assembled, the canvas centre is the middle (as the server drew it); apart, the drawing's own bounds are.
    const ox = W / 2 - s * ((ext.l + ext.r) / 2) * o;
    const oy = midY - s * ((ext.t + ext.b) / 2) * o;

    this.svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const flat = Math.abs(cam.zx) + Math.abs(cam.zy) < 0.004;
    const A = s * cam.a, B = s * cam.b, D = s * cam.d;
    const bx = ox - (A * canvas.w) / 2, by = oy - (B * canvas.w + D * canvas.h) / 2;
    // A slab is about 7px thick on screen, whatever the drawing's scale.
    const thin = Math.min(1, 1.15 / s);
    const zOf = (l: Layer) => l.slot.x * gap + l.drop.x * DROP;
    for (const l of this.layers) {
      const z = zOf(l);
      for (const p of l.planes) {
        const Z = z + p.dz * thin;
        p.el.setAttribute(
          "transform",
          `matrix(${A.toFixed(5)} ${B.toFixed(5)} 0 ${D.toFixed(5)} ${(bx + s * cam.zx * Z).toFixed(2)} ${(by + s * cam.zy * Z).toFixed(2)})`,
        );
        if (p.dz) p.el.style.visibility = flat ? "hidden" : "";
      }
    }

    const box = { l: ox + s * ext.l, r: ox + s * ext.r, t: oy + s * ext.t, b: oy + s * ext.b };
    const cx = (box.l + box.r) / 2, cy = (box.t + box.b) / 2;
    const bw = box.r - box.l, bh = box.b - box.t;
    this.glow?.setAttribute("transform", `translate(${cx.toFixed(1)} ${cy.toFixed(1)}) scale(${(bw * 0.5 + 40).toFixed(1)} ${(bh * 0.5 + 40).toFixed(1)})`);
    this.shade?.setAttribute("transform", `translate(${cx.toFixed(1)} ${(box.b + 4).toFixed(1)}) scale(${(bw * 0.42).toFixed(1)} ${Math.min(20, bh * 0.045).toFixed(1)})`);

    if (this.slider && document.activeElement !== this.slider) this.slider.value = o.toFixed(3);
    else if (this.slider && Math.abs(this.open.to - Number(this.slider.value)) > 0.02) this.slider.value = this.open.to.toFixed(3);
    const turned = Math.abs(this.turnX.to) > 0.03 || Math.abs(this.turnY.to) > 0.03;
    this.root.toggleAttribute("data-turned", turned);

    return this.drawLabels(dt, cam, box, s, bx, by, zOf);
  }

  private drawLabels(dt: number, cam: Camera, box: Rect, s: number, bx: number, by: number, zOf: (l: Layer) => number): boolean {
    const show = this.root.dataset.labels === "off" ? 0 : smoothstep(0.72, 0.98, this.open.x);
    this.root.style.setProperty("--labels", show.toFixed(3));
    this.root.toggleAttribute("data-quiet", show === 0);
    if (!show) {
      for (const l of this.layers) (l.shift = NaN), (l.place = -1);
      return false;
    }

    // The fan leaves one top corner and the opposite bottom corner of every layer
    // clear, so leaders that start there never cross the layers beside it.
    const want = cam.zx * cam.zy > 0 ? 1 : 0;
    const flips = cam.zx * cam.zy;
    if (Math.abs(flips) > 0.01 && this.side.to !== want) {
      this.side.to = want;
      if (dt === 0) this.side.jump(want);
    }

    const ease = dt ? 1 - Math.exp(-dt * 13) : 0;
    let moving = this.side.x !== this.side.to;
    const spots = this.layers.map((l) => {
      l.anchors ??= findAnchors(l.drawn ? (l.planes.find((p) => p.dz === 0 && "face" in p.el.dataset)?.el ?? null) : null, l.box);
      const [tl, tr, bl, br] = l.anchors;
      const k = this.side.x, v = l.rail.x;
      const tx = lerp(lerp(tl.x, tr.x, k), lerp(br.x, bl.x, k), v);
      const ty = lerp(lerp(tl.y, tr.y, k), lerp(br.y, bl.y, k), v);
      if (!l.at) l.at = { x: tx, y: ty };
      else {
        // Ease when the ghost's box gives way to the real drawing.
        l.at.x += (tx - l.at.x) * ease;
        l.at.y += (ty - l.at.y) * ease;
        if (Math.abs(tx - l.at.x) + Math.abs(ty - l.at.y) > 0.1) moving = true;
      }
      const z = zOf(l);
      return {
        l,
        x: bx + s * (cam.a * l.at.x + cam.zx * z),
        y: by + s * (cam.b * l.at.x + cam.d * l.at.y + cam.zy * z),
        to: 0,
      };
    });

    for (const rail of [0, 1]) {
      const row = spots.filter((p) => p.l.rail.to === rail);
      if (row.some((p) => p.l.place < 0)) row.sort((p, q) => p.x - q.x);
      else {
        // Keep last frame's order until a pair has clearly crossed, then trade
        // places with a fade: two names sliding through each other is unreadable.
        row.sort((p, q) => p.l.place - q.l.place);
        for (let i = 1; i < row.length; i++) {
          for (let j = i; j > 0 && row[j - 1].x > row[j].x + SWAP; j--) {
            [row[j - 1], row[j]] = [row[j], row[j - 1]];
            for (const { l } of [row[j - 1], row[j]]) {
              l.shift = NaN;
              l.ink.x = l.ink.v = 0;
              moving = true;
            }
          }
        }
      }
      row.forEach((p, i) => (p.l.place = i));
      spaceOut(row.map((p) => ({ want: p.x, width: p.l.labelW })), RAIL.minGap, 12, this.W - 12).forEach((x, i) => (row[i].to = x));
    }

    const topY = Math.max(12, box.t - RAIL.gap - RAIL.label);
    const botY = Math.min(this.H - 58 - RAIL.label, box.b + RAIL.gap);
    for (const { l, x, y, to } of spots) {
      const shift = to - x;
      if (Number.isNaN(l.shift)) l.shift = shift;
      else {
        l.shift += (shift - l.shift) * ease;
        if (Math.abs(shift - l.shift) > 0.2) moving = true;
      }
      const lx = x + l.shift;
      const v = l.rail.x;
      const ly = lerp(topY, botY, v);
      const dip = Math.abs(v * 2 - 1) * l.ink.x; // a label changing rails fades through the middle
      if (l.label) {
        l.label.style.transform = `translate(${(lx - l.labelW / 2).toFixed(1)}px, ${ly.toFixed(1)}px)`;
        l.label.style.setProperty("--dip", dip.toFixed(2));
      }
      if (l.leader) {
        const end = v < 0.5 ? ly + RAIL.label : ly;
        const knee = v < 0.5 ? Math.min(end + 13, y) : Math.max(end - 13, y);
        const d = `M${x.toFixed(1)} ${y.toFixed(1)}V${knee.toFixed(1)}L${lx.toFixed(1)} ${end.toFixed(1)}`;
        const [casing, line, dot] = l.leader.children;
        casing.setAttribute("d", d);
        line.setAttribute("d", d);
        dot.setAttribute("cx", x.toFixed(1));
        dot.setAttribute("cy", y.toFixed(1));
        l.leader.style.setProperty("--dip", dip.toFixed(2));
      }
    }
    return moving;
  }
}
