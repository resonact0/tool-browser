import Link from "next/link";
import { Wordmark } from "@/components/brand/wordmark";

export default function ToolNotFound() {
  return (
    <main className="mx-auto max-w-[560px] px-6 pt-[18vh]">
      <Link href="/tools" aria-label="Resonact Tool Browser, home">
        <Wordmark />
      </Link>
      <h1 className="mt-10 font-display text-[36px] leading-tight">We could not read that name.</h1>
      <p className="mt-3 text-[17px] text-ink-2">Try typing it with letters or numbers.</p>
      <Link href="/tools" className="btn-ink mt-8 h-12 px-6 text-[15.5px]">
        Type a tool
      </Link>
    </main>
  );
}
