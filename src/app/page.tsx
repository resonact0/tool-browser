import { redirect } from "next/navigation";

// The Tool Browser lives at /tools.
export default function Home() {
  redirect("/tools");
}
