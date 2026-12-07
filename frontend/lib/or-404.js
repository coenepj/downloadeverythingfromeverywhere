import { notFound } from "next/navigation";
import { isBlocked } from "./blocked.js";

export async function or404(p, kind, id) {
  if (kind && isBlocked(kind, id)) notFound();
  let item;
  try {
    item = await p;
  } catch (e) {
    if (String(e?.message || e).includes("404")) notFound();
    throw e;
  }
  if (kind && item?.tmdb_id != null && isBlocked(kind, item.tmdb_id)) notFound();
  return item;
}
