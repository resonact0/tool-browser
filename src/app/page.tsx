import { redirect } from "next/navigation";

// The Tool Browser lives at /tools, the path it will have inside resonact.ai.
export default function Home() {
  redirect("/tools");
}
