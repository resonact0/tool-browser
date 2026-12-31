"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cleanQuery, toSlug, toolHref } from "@/lib/tools/slug";
import { ArrowRight } from "./icons";
import { useSearchShortcut } from "./search-box";
import "./shell.css";

export type ShelfItem = { slug: string; name: string; tile: ReactNode };

/** Tiles on show before anything is typed: two rows of five on a wide screen. */
const SHELF = 10;

const EXAMPLES = ["Bicycle", "Espresso machine", "Figma", "Wi-Fi router", "Google Search"];

/** The one input on the home page, and the shelf it filters. */
export function HomeSearch({ items }: { items: ShelfItem[] }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  useSearchShortcut(ref);

  useEffect(() => {
    // Keep anything typed before this script loaded.
    if (ref.current?.value) setText(ref.current.value);
    // Phones would open the keyboard over the shelf, so only focus with a mouse around.
    if (window.matchMedia("(pointer: fine)").matches) ref.current?.focus({ preventScroll: true });
  }, []);

  const q = cleanQuery(text);
  const slug = toSlug(q);
  const low = q.toLowerCase();
  const matches = q
    ? items.filter((t) => t.name.toLowerCase().includes(low) || (!!slug && t.slug.includes(slug)))
    : items;
  const exact = items.find((t) => t.slug === slug);
  // At rest the shelf is two calm rows. Typing searches everything saved.
  const shown = new Set((q ? matches : items.slice(0, SHELF)).map((t) => t.slug));

  let note: ReactNode = null;
  if (!q) note = items.length ? "Already taken apart" : "Try one of these";
  else if (!slug) note = "Please type the name with letters or numbers.";
  else if (exact)
    note = (
      <>
        <span className="tb-dot bg-sage" />
        Saved already. Opens instantly.
      </>
    );
  else if (matches.length) note = <>Pick one below, or press Enter to take “{q}” apart.</>;
  else
    note = (
      <span>
        <span className="tb-dot mr-2 bg-lilac-deep align-[1px]" />
        New here. We take it apart live, usually in under a minute, then save it for everyone.
      </span>
    );

  return (
    <>
      <form
        role="search"
        action="/tools"
        className="tb-field mx-auto flex h-[62px] w-full max-w-[580px] items-center rounded-full pl-6 pr-2 sm:h-[68px] sm:pl-7"
        onSubmit={(e) => {
          e.preventDefault();
          if (slug) router.push(toolHref(q));
          else ref.current?.focus();
        }}
      >
        <input
          ref={ref}
          name="q"
          maxLength={80}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          aria-label="Name of any tool"
          aria-describedby="shelf-note"
          placeholder="A bike, an app, a website"
          onChange={(e) => setText(e.target.value)}
          className="min-w-0 flex-1 text-[18px] text-ink sm:text-[19px]"
        />
        <button
          type="submit"
          aria-label="Take it apart"
          className={`grid size-[46px] flex-none place-items-center rounded-full transition-colors duration-300 sm:size-[52px] ${
            slug ? "btn-ink" : "bg-bone text-ink-3"
          }`}
        >
          <ArrowRight size={19} />
        </button>
      </form>

      <p
        id="shelf-note"
        aria-live="polite"
        className="mx-auto mb-4 mt-7 flex min-h-[40px] max-w-[560px] items-center justify-center gap-2 text-balance text-center text-[14.5px] leading-5 text-ink-3"
      >
        {note}
      </p>

      {items.length ? (
        <ul className="flex flex-wrap justify-center gap-3 sm:gap-4">
          {items.map((t) => (
            <li
              key={t.slug}
              hidden={!shown.has(t.slug)}
              className="w-[calc(50%-6px)] max-w-[220px] sm:w-[188px]"
            >
              {t.tile}
            </li>
          ))}
        </ul>
      ) : (
        <ul className="flex flex-wrap justify-center gap-2">
          {EXAMPLES.map((name) => (
            <li key={name}>
              <Link href={toolHref(name)} className="pill h-10 px-4 text-[14.5px]">
                {name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
