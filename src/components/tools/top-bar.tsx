import Link from "next/link";
import { Wordmark } from "@/components/brand/wordmark";
import { SearchBox } from "./search-box";

export function TopBar({ name, focusSearch }: { name: string; focusSearch?: boolean }) {
  return (
    <header className="relative z-20 flex h-16 flex-none items-center gap-5 px-5 lg:px-7">
      <Link href="/tools" aria-label="Resonact Tool Browser, home" className="flex-none rounded-md">
        <Wordmark className="text-[21px] lg:text-[23px]" tagClassName="max-sm:hidden" />
      </Link>
      <div className="flex min-w-0 flex-1 justify-end lg:justify-center lg:pr-[110px]">
        <SearchBox name={name} focusNow={focusSearch} />
      </div>
    </header>
  );
}
