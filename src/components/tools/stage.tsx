"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { partNumber, type ToolDraft } from "@/lib/tools/types";
import { StageEngine } from "./stage/engine";
import { ASSEMBLED_FILL } from "./stage/geometry";
import { Layer, type Emphasis } from "./stage/layer";
import "./stage.css";

/**
 * The stage: the tool drawn on paper, pulled apart into its layers.
 *
 * THE PROPS ARE THE CONTRACT between the stage and the page around it.
 * Do not change them without changing tool-view.tsx in the same edit.
 */
export type StageProps = {
  /** The tool. During a live build this is a draft: fields and parts fill in over time. */
  tool: ToolDraft;
  /** The part the inspector is showing, or null for the whole tool. */
  selectedId: string | null;
  /** The part under the pointer (on the stage or on a list row elsewhere), or null. */
  hoveredId: string | null;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  /** True while a live build is streaming in: parts without a drawing show as ghosts. */
  building?: boolean;
  /** Play the entrance (assembled, then pulled apart) on mount. For cached tools. */
  intro?: boolean;
  className?: string;
};

const DRAG_THRESHOLD = 4;
const DOUBLE_CLICK = 320;

/** The assembled tool, centred at the size the engine will use, before anything is measured. */
function firstViewBox({ w, h } = { w: 400, h: 300 }) {
  const vw = w / ASSEMBLED_FILL, vh = h / ASSEMBLED_FILL;
  return `${(w - vw) / 2} ${(h - vh) / 2} ${vw} ${vh}`;
}

const HIT = "[data-part], [data-label]";
const idUnder = (t: EventTarget) => {
  const el = (t as Element).closest?.<HTMLElement | SVGElement>(HIT);
  return el?.dataset.part ?? el?.dataset.label ?? null;
};
const partUnder = (t: EventTarget) => (t as Element).closest?.("[data-part]")?.getAttribute("data-part") ?? null;
const onChrome = (t: EventTarget) => !!(t as Element).closest?.("[data-chrome]");

/**
 * React renders the layers, labels and controls; StageEngine moves them. A
 * render happens when the tool, selection or hover changes, never per frame.
 */
export function Stage({ tool, selectedId, hoveredId, onSelect, onHover, building = false, intro = false, className = "" }: StageProps) {
  const root = useRef<HTMLDivElement>(null);
  const engine = useRef<StageEngine | null>(null);
  const press = useRef<{ id: number; x: number; y: number; part: string | null; dragging: boolean } | null>(null);
  const lastClick = useRef<{ at: number; before: string | null }>({ at: 0, before: null });
  // Constant for React's sake: from mount on, the engine owns this attribute.
  const [viewBox] = useState(() => firstViewBox(tool.canvas));
  const uid = useId();

  const first = useRef({ tool, building, intro });
  useLayoutEffect(() => {
    const { tool, building, intro } = first.current;
    const e = new StageEngine(root.current!, tool, building, intro);
    engine.current = e;
    return () => {
      e.dispose();
      engine.current = null;
    };
  }, []);
  // selectedId is here because selecting adds a halo the engine must place.
  useLayoutEffect(() => {
    first.current = { tool, building, intro: first.current.intro };
    engine.current?.sync(tool, building);
  }, [tool, building, selectedId]);
  // Leave no stale hover behind when the stage goes away.
  const hoverOut = useRef(onHover);
  useEffect(() => {
    hoverOut.current = onHover;
  });
  useEffect(() => () => hoverOut.current(null), []);

  const { parts } = tool;
  const n = parts.length;
  // Parts arrive back to front, so a number is only right once the whole list is in.
  const numbered = !building || tool.count != null;
  const selected = parts.some((p) => p.id === selectedId) ? selectedId : null;
  const hovered = parts.some((p) => p.id === hoveredId) ? hoveredId : null;
  const selectedAt = parts.findIndex((p) => p.id === selected);
  const emphasis = (id: string, i: number): Emphasis => {
    if (id === selected) return "selected";
    if (selected) return id === hovered ? "dim" : i > selectedAt ? "veiled" : "ghosted";
    return !hovered ? "rest" : id === hovered ? "lit" : "dim";
  };
  // In the label row a hovered neighbour of the selection should still light up.
  const labelEmphasis = (id: string): Emphasis =>
    id === selected ? "selected" : id === hovered ? "lit" : selected || hovered ? "dim" : "rest";
  const pick = (id: string | null) => {
    if (id || selected) onSelect(id === selected ? null : id);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary || onChrome(e.target)) return;
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, part: partUnder(e.target), dragging: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const p = press.current;
    if (!p) {
      // Hover follows the pointer moving, not things moving under a still pointer:
      // the entrance must not light up whatever happens to slide past the cursor.
      const id = idUnder(e.target);
      if (e.pointerType !== "touch" && id !== hoveredId) onHover(id);
      return;
    }
    if (p.id !== e.pointerId) return;
    if (!p.dragging) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_THRESHOLD) return;
      p.dragging = true;
      root.current!.setPointerCapture(e.pointerId);
      root.current!.dataset.dragging = "";
      if (hoveredId) onHover(null);
      engine.current?.dragStart(e.clientX, e.clientY);
    }
    engine.current?.dragMove(e.clientX, e.clientY);
  };
  const endPress = (e: PointerEvent, cancelled: boolean) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = null;
    if (p.dragging) {
      delete root.current!.dataset.dragging;
      engine.current?.dragEnd();
      return;
    }
    if (cancelled) return;
    const last = lastClick.current;
    if (e.timeStamp - last.at < DOUBLE_CLICK) {
      // A double-click resets the view. Its first click picked a part: put that back as it was.
      lastClick.current = { at: 0, before: null };
      engine.current?.reset();
      if (last.before !== selected) onSelect(last.before);
      return;
    }
    lastClick.current = { at: e.timeStamp, before: selected };
    pick(p.part);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return;
    const turn: Record<string, [number, number]> = {
      ArrowLeft: [-0.14, 0],
      ArrowRight: [0.14, 0],
      ArrowUp: [0, 0.1],
      ArrowDown: [0, -0.1],
    };
    // Plain arrows belong to the page (next and previous part), wherever the focus is. Shift turns the drawing.
    if (e.key === " ") engine.current?.toggle();
    else if (e.shiftKey && turn[e.key]) engine.current?.nudge(...turn[e.key]);
    else return;
    e.preventDefault();
  };

  const name = tool.name ?? tool.query;
  const label = n ? `${name}, pulled apart into ${n} ${n === 1 ? "part" : "parts"}` : `Taking ${name} apart`;

  return (
    <div
      ref={root}
      role="group"
      aria-label={label}
      aria-busy={building || undefined}
      tabIndex={0}
      className={`stage ${className}`}
      data-building={building ? "" : undefined}
      data-wait={intro && !building ? undefined : ""}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endPress(e, false)}
      onPointerCancel={(e) => endPress(e, true)}
      onPointerLeave={(e) => {
        if (e.pointerType !== "touch" && hoveredId) onHover(null);
      }}
      onKeyDown={onKeyDown}
    >
      <svg data-drawing="" viewBox={viewBox} className="stage-drawing" aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id={`${uid}glow`}>
            <stop offset="0" stopColor="#d9cbf7" stopOpacity="0.3" />
            <stop offset="0.55" stopColor="#d9cbf7" stopOpacity="0.12" />
            <stop offset="1" stopColor="#d9cbf7" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${uid}shade`}>
            <stop offset="0" stopColor="#5c613f" stopOpacity="0.13" />
            <stop offset="1" stopColor="#5c613f" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g className="stage-light">
          <g data-glow="">
            <ellipse rx="1" ry="1" fill={`url(#${uid}glow)`} />
          </g>
          {n > 0 && !building && (
            <g data-shade="">
              <ellipse rx="1" ry="1" fill={`url(#${uid}shade)`} />
            </g>
          )}
        </g>
        {parts.map((p, i) => (
          <Layer key={p.id} part={p} order={i} emphasis={emphasis(p.id, i)} />
        ))}
        <g className="stage-leaders">
          {parts.map((p) => (
            <g key={p.id} data-leader={p.id} data-emphasis={labelEmphasis(p.id)} className="stage-leader">
              <path />
              <path />
              <circle r="3" />
            </g>
          ))}
        </g>
      </svg>

      {/* Front to back, the order they are numbered and read in. */}
      {parts
        .map((p, i) => (
          <button
            key={p.id}
            type="button"
            data-chrome=""
            data-label={p.id}
            data-emphasis={labelEmphasis(p.id)}
            aria-pressed={p.id === selected}
            className="stage-label"
            onClick={() => pick(p.id)}
            onFocus={(e) => e.currentTarget.matches(":focus-visible") && onHover(p.id)}
            onBlur={() => onHover(null)}
          >
            <span>{numbered ? partNumber(i, n) : ""}</span>
            <span>{p.name}</span>
          </button>
        ))
        .reverse()}

      <div data-chrome="" className="stage-controls" data-off={n ? undefined : ""}>
        <button type="button" onClick={() => engine.current?.setOpen(0)}>
          Together
        </button>
        <input
          type="range"
          className="stage-slider"
          aria-label="How far apart the parts are"
          min={0}
          max={1}
          step={0.001}
          defaultValue={1}
          onInput={(e) => engine.current?.scrub(Number(e.currentTarget.value))}
          onKeyDown={(e) => {
            // The fine step is for dragging. A key press moves a twentieth of the way.
            const by = e.key === "ArrowRight" || e.key === "ArrowUp" ? 0.05 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -0.05 : 0;
            if (!by) return;
            e.preventDefault();
            const slider = e.currentTarget;
            slider.value = String(Math.min(1, Math.max(0, Number(slider.value) + by)));
            engine.current?.scrub(Number(slider.value));
          }}
        />
        <button type="button" onClick={() => engine.current?.setOpen(1)}>
          Apart
        </button>
        <button type="button" className="stage-reset" onClick={() => engine.current?.reset()}>
          Reset
        </button>
      </div>
    </div>
  );
}
