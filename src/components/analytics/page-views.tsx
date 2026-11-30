"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { track } from "./track";

/** One `page_view` per route change, path only (the server strips ids and queries). */
export function PageViews() {
  const pathname = usePathname();
  useEffect(() => { if (pathname) track("page_view", { path: pathname }); }, [pathname]);
  return null;
}
