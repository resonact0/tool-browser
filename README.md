# Resonact Tool Browser

Type any tool: a bicycle, an iPhone, Notion, a website. The page takes it apart
into its main parts, drawn as layers you can turn and pull apart. Click a part to
read what it does, what it is made of, and how it changed from one version to
the next.

It runs on your own computer and uses your own Claude Code login. A tool is
taken apart by AI once. After that it is saved, so it opens at once and no AI
runs. A set of saved tools comes with the repo.

[![Watch: Take Anything Apart, a 70-second tour of the Tool Browser](https://img.youtube.com/vi/xGH_pbacTG8/maxresdefault.jpg)](https://youtu.be/xGH_pbacTG8)

[Watch the 70-second video on YouTube](https://youtu.be/xGH_pbacTG8).

## Run it

You need:

- [Node.js](https://nodejs.org) 22 or newer
- [Claude Code](https://claude.com/claude-code), installed and signed in (the
  `claude` command must work in your terminal)

```bash
git clone https://github.com/resonact0/tool-browser.git
cd tool-browser
npm install
npm run dev
```

Open http://localhost:3411. For a faster, built version, use
`npm run build && npm start` instead of `npm run dev`.

It has been tested on macOS. Windows and Linux have not been tested.

## What it costs

No API key is needed. Every AI call runs through your Claude Code login and
counts against its usage limits. Taking apart one new tool makes about 11 calls,
on Claude Opus by default, and takes about 40 seconds. Opening a saved tool
costs nothing.

To stretch your limits, copy `.env.example` to `.env.local` and set
`LOCAL_AI_MAX_MODEL=sonnet`. The other settings are explained in that file.

## Do not put it on the public internet

This is made for one person on their own machine. It has no sign-in and no rate
limit, so anyone who can reach the server can spend your usage. It listens on
127.0.0.1 only; keep it that way unless you add your own protection.

## Commands

```bash
npm test             # sanitizer tests + build pipeline tests (no AI)
npm run test:local   # safety check against your real Claude Code (three tiny calls)
npm run check        # checks every saved tool in data/tools
npm run seed -- "Record player" "Figma"   # build tools through the running server
npm run typecheck
```

## Using another model

Claude Code is the only provider built in. `src/lib/tools/model.ts` is the one
place that picks the model: return any
[AI SDK](https://ai-sdk.dev) language model from `toolModel()` to use something
else.

`src/lib/tools/local-model.ts` is the Claude Code provider. Each call starts one
`claude -p` with our system prompt, no tools, no settings, no MCP servers, in an
empty temp folder, and with only the env vars Claude Code needs to sign in. The
answer streams in piece by piece, so the page fills in live.

## What keeps it safe

The words a visitor types reach a program running on your machine, so:

- **No files.** Claude Code attaches a file to a prompt that names it with `@`
  (`@~/notes.txt`), even with tools off. Three locks stop that, each enough
  alone: attachments are off in the env, Read is denied in the settings, and
  every `@` in a prompt is broken with an invisible space. `npm run test:local`
  proves it with a canary file. Run it after updating Claude Code.
- **This machine only.** The server listens on 127.0.0.1, not on your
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
  model.ts        picks the model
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

## License

The code is under the [MIT License](LICENSE). The license does not cover the
Resonact name and logo: if you publish a changed version, use your own.
