"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type RefObject } from "react";
import { cleanQuery, toSlug, toolHref } from "@/lib/tools/slug";
import { SearchIcon } from "./icons";
import "./shell.css";

/** "/" or Cmd/Ctrl+K jumps to the search input, from anywhere on the page. */
export function useSearchShortcut(ref: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t?.closest?.("input, textarea, select, [contenteditable='true']");
      const slash = e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey;
      const cmdK = e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey);
      if (!slash && !cmdK) return;
      e.preventDefault();
      ref.current?.focus();
      ref.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ref]);
}

/** The compact search pill in the top bar. */
export function SearchBox({ name, focusNow = false }: { name: string; focusNow?: boolean }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const typed = useRef(false);

  // Show the tool's real name once it is known, unless the person is typing.
  useEffect(() => {
    if (ref.current && !typed.current) ref.current.value = name;
  }, [name]);

  useEffect(() => {
    if (!focusNow) return;
    ref.current?.focus();
    ref.current?.select();
  }, [focusNow]);

  useSearchShortcut(ref);

  return (
    <form
      role="search"
      action="/tools"
      className="tb-field tb-field-quiet flex h-10 w-full max-w-[360px] items-center gap-2.5 rounded-full pl-4 pr-2"
      onSubmit={(e) => {
        e.preventDefault();
        const q = cleanQuery(ref.current?.value ?? "");
        if (!toSlug(q)) return;
        ref.current?.blur();
        router.push(toolHref(q));
      }}
    >
      <span className="text-ink-3">
        <SearchIcon />
      </span>
      <input
        ref={ref}
        name="q"
        defaultValue={name}
        maxLength={80}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="go"
        aria-label="Type any tool"
        placeholder="Type any tool"
        className="min-w-0 flex-1 text-base text-ink sm:text-[14.5px]"
        onFocus={(e) => e.currentTarget.select()}
        onInput={() => (typed.current = true)}
        onBlur={(e) => {
          typed.current = false;
          if (!e.currentTarget.value.trim()) e.currentTarget.value = name;
        }}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          e.currentTarget.value = name;
          e.currentTarget.blur();
        }}
      />
      <kbd
        aria-hidden
        className="hidden h-6 min-w-6 place-items-center rounded-full bg-bone px-2 font-mono text-[11px] text-ink-2 lg:grid"
      >
        /
      </kbd>
    </form>
  );
}
