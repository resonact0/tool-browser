# Tool browser (prototype)

Type any tool: a bicycle, an iPhone, Notion, a website. The page takes it apart
into its main parts, drawn as layers you can turn and pull apart. Click a part to
read what it does, what it is made of, and how it changed from one version to
the next.

A tool is taken apart by AI once. After that it is saved, so the next person
gets it at once and no AI runs.

This is a standalone prototype of a feature meant for resonact.ai. Routes,
names and styles are chosen so it can move into the Resonact app later.

## Run it

```bash
npm install
npm run dev          # http://localhost:3411
```

You need the `claude` command (Claude Code) installed and signed in. That is all:
in development every AI call runs on your own Claude Code login. No API key is
used and nothing is billed to an API account.

Other commands:

```bash
npm test             # sanitizer tests + build pipeline tests (no AI)
npm run test:local   # safety check of local mode against the real Claude Code (three tiny calls)
npm run check        # checks every saved tool in data/tools
npm run seed -- "Record player" "Figma"   # build tools through the running dev server
npm run typecheck
```

## Who plays the model

One file decides: `src/lib/tools/model.ts`.

| Mode | When | What runs |
| --- | --- | --- |
| `local` | default in development | Headless Claude Code (`claude -p`) on this machine, same model (`claude-opus-5-6`). Uses your Claude Code plan's limits. |
| `gateway` | `TOOL_AI=gateway`, and always when deployed | The paid API through the Vercel AI Gateway. Needs `AI_GATEWAY_API_KEY`. |
| `console` | next step, not built yet | The Claude API with a Claude Console key. Goes in as one more branch in `model.ts`. |

Local mode is `src/lib/tools/local-model.ts`. It is an AI SDK language model, so
the rest of the code is the same in every mode. Each call starts one
`claude -p` with our system prompt, no tools, no settings, no MCP servers, in an
empty temp folder, and with only the env vars Claude Code needs to sign in. The
answer streams in piece by piece, so the page fills in live.

A new tool takes about 40 seconds in local mode. Settings are in `.env.example`.

### What keeps local mode safe

The words a visitor types reach a program running on your machine, so:

- **No files.** Claude Code attaches a file to a prompt that names it with `@`
  (`@~/notes.txt`), even with tools off. Three locks stop that, each enough
  alone: attachments are off in the env, Read is denied in the settings, and
  every `@` in a prompt is broken with an invisible space. `npm run test:local`
  proves it with a canary file. Run it after updating Claude Code.
- **This machine only.** The dev server listens on 127.0.0.1, not on your
  network. The build API refuses requests that come from another website.
- **Bounded.** At most four builds run at once, and a stopped call frees its
  slot and its process.

## How a tool is built

1. **Outline** (streamed): the tool's name, one line about it, and about 8 parts
   ordered back to front, each with a place on a shared canvas.
2. **Drawings** (one call per part, all at once): each part as a small SVG on
   that shared canvas. Stacked, the parts are the assembled tool. Spread along
   one axis, they are the exploded view.
3. **Details** and **history** (alongside the drawings): what each part is made
   of, how it works, and the steps that led to it.

Every drawing goes through `sanitize.ts` before it is saved or shown. Only plain
shapes and checked attributes survive, colours are snapped to the palette, and
nothing may reach far outside the canvas.

A build only ever saves a tool under its own address, and that address holds
every word the model was shown as the name. When the model says the tool goes
by another name ("fridge" is "Refrigerator"), the build hands over to a fresh
build of that name and saves itself as a shortcut to it. So a crafted name can
only write the page at its own crafted address, never the page for "iPhone".

A build where most drawings or part notes failed is not saved, so an outage
cannot leave a blank tool in the cache for good.

The page reads the build as a stream of events (`BuildEvent` in `types.ts`), so
part names show first, then drawings land one by one.

### Earlier versions

The "earlier versions" line at the top left of a tool page is closed until
someone clicks it. It opens the steps of the tool's history, newest first. Each opens taken apart at its own address (`/tools/bicycle/1817-draisine`).
It is built the first time someone opens it, by the same steps as above but told
to draw the tool as it was then, and saved as
`data/tools/bicycle--1817-draisine.json`. Only steps in the tool's saved history
can be built this way, so nothing in the address reaches the model.

## Where things are

```
src/lib/tools/
  types.ts        the Tool shape and the stream events (the contract)
  model.ts        picks local or gateway
  local-model.ts  headless Claude Code as an AI SDK model
  ask.ts          one question, one typed answer; timeouts and usage limits
  prompts.ts      the four prompts and their schemas
  build.ts        the pipeline: one build per tool, shared by everyone asking
  sanitize.ts     allowlist cleaner for model-drawn SVG
  store.ts        the cache: data/tools/<slug>.json
  slug.ts         names to addresses, and the keys of earlier versions
  page-data.ts    what the tool and version pages look up
  http.ts         who may ask for a build, and the stream response
src/app/tools/              home, tool and version pages
src/app/api/tools/[slug]/   the stream
src/components/tools/       stage (3D view), inspector, search, shelf
data/tools/                 saved tools
```

## Before this goes into the Resonact app

- **Metering and sign-in.** There is no login and no rate limit here, so anyone
  who can reach the server can start a build, and so can any link to a tool that
  is not saved yet (a crawler following links would build each one). Resonact's
  rule is that no AI call runs free: route builds through its metered calls.
- **Storage.** `store.ts` writes JSON files. Keep its four functions and swap
  the body for a database table (slug as key, one JSON column).
- **Model seam.** Delete `model.ts` and call the app's `getLanguageModel()`,
  which already makes the same local/API choice.
- **Background work.** A build keeps going if the visitor leaves. On a
  serverless host that needs `after()` or `waitUntil`.
- **Data retention.** Opus 5.6 needs 30-day data retention on the API account.
