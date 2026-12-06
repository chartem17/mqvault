import { redirect } from "next/navigation";

/** Playbook became the Plans section of the Trading system tab (ADR 0033); old links keep working. */
export default function PlaybookPage() {
  redirect("/strategy-control?section=plans");
}
