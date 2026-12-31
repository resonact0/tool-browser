/**
 * Tool Browser: the shared contract.
 *
 * A Tool is ONE flat illustration of a thing, cut into layers, one layer per
 * part. Stacked in order the layers show the whole tool; pulled apart, each
 * layer is one part. Server (build pipeline, store) and client (stage,
 * inspector) both read these types. Change them here, nowhere else.
 */

/** One step in how a tool or a part changed over time. */
export type Generation = {
  /** "1973", "2007", "1990s", "c. 3000 BC" */
  year: string;
  /** What that version was called: "Xerox Alto", "Retina display" */
  name: string;
  /** One plain sentence: what changed from the step before, and why it mattered. */
  change: string;
};

export type Box = { x: number; y: number; w: number; h: number };

export type Part = {
  /** kebab-case, unique within the tool */
  id: string;
  name: string;
  /** One plain sentence: what this part does. */
  role: string;
  /** Where the part sits on the canvas when the tool is assembled. */
  box: Box;
  /** Sanitized SVG fragment (no <svg> wrapper), drawn in canvas coordinates. */
  svg: string;
  /** 2 to 5 materials or technologies: "Aluminosilicate glass", "OLED", "V8". */
  madeOf: string[];
  /** One or two plain sentences: how it works, or why it is there. */
  story: string;
  /** 3 to 5 steps: how this part got to where it is today, oldest first. */
  lineage: Generation[];
  /** A standalone name to take this part apart on its own page ("Lithium-ion battery"), or null. */
  openAs: string | null;
};

export type ToolKind = "physical" | "software" | "service";

export type Tool = {
  v: 1;
  slug: string;
  /** What the person typed. */
  query: string;
  name: string;
  /** One plain sentence: what it is for. */
  tagline: string;
  kind: ToolKind;
  view: "front" | "side" | "top";
  /** Drawing canvas. The longest side is 400. */
  canvas: { w: number; h: number };
  /** Ordered BACK to FRONT (paint order). The UI numbers them front to back. */
  parts: Part[];
  /** 4 to 7 steps: how the tool itself got here, oldest first. */
  lineage: Generation[];
  createdAt: string;
  model: string;
  /** How long the first build took, in ms. */
  ms: number;
};

/** A part while a live build is still streaming in. */
export type PartDraft = Pick<Part, "id" | "name" | "role" | "box"> & Partial<Omit<Part, "id" | "name" | "role" | "box">>;

/** A tool while a live build is still streaming in. Everything may be missing. */
export type ToolDraft = {
  slug: string;
  query: string;
  name?: string;
  tagline?: string;
  kind?: ToolKind;
  view?: Tool["view"];
  canvas?: Tool["canvas"];
  parts: PartDraft[];
  /** How many parts there are. Known once the whole list is in; until then more may come. */
  count?: number;
  lineage?: Generation[];
  ms?: number;
};

/**
 * The build stream: GET /api/tools/[slug]?q=<what was typed> answers with
 * newline-delimited JSON, one BuildEvent per line.
 *
 * Order in a normal build:
 *   meta (may repeat as fields fill in) → part × N (back to front) →
 *   meta with `count` (the list is complete) →
 *   lineage / svg × N / details, in any order → done
 * A cache hit is a single `done`. A refusal or failure is a single `error`.
 */
export type BuildEvent =
  | { t: "meta"; name?: string; tagline?: string; kind?: ToolKind; view?: Tool["view"]; canvas?: Tool["canvas"]; count?: number }
  | { t: "part"; index: number; part: Pick<Part, "id" | "name" | "role" | "box"> }
  | { t: "lineage"; lineage: Generation[] }
  | { t: "svg"; id: string; svg: string }
  | { t: "details"; id: string; madeOf: string[]; story: string; lineage: Generation[]; openAs: string | null }
  | { t: "done"; tool: Tool }
  | { t: "error"; code: "not-a-tool" | "failed"; message: string };

/** The only colours a drawing may use. The sanitizer snaps everything else to the nearest one. */
export const PALETTE = {
  ink: "#2f3320",
  white: "#ffffff",
  bone: "#eeecdf",
  stone: "#d5d4c0",
  olive: "#8e926a",
  oliveDeep: "#5c613f",
  lilac: "#d9cbf7",
  lilacDeep: "#a98fe6",
  sage: "#bcd0a4",
  warm: "#e6c79a",
} as const;

/** Front-to-back display number for a part stored back-to-front: "01" is what you see first. */
export function partNumber(index: number, total: number): string {
  return String(total - index).padStart(2, "0");
}
