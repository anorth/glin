export const BEGIN_GLIN = "<!-- BEGIN GLIN -->";
export const END_GLIN = "<!-- END GLIN -->";

export type ManagedBlock =
  | { ok: true; start: number; end: number; block: string }
  | { ok: false; reason: "absent" | "malformed" };

/** Locate the glin-managed block. One marker, or an end before the begin, is malformed. */
export function findManagedBlock(text: string): ManagedBlock {
  const start = text.indexOf(BEGIN_GLIN);
  const endMarker = text.indexOf(END_GLIN);
  if (start === -1 && endMarker === -1) return { ok: false, reason: "absent" };
  if (start === -1 || endMarker === -1 || endMarker < start) return { ok: false, reason: "malformed" };
  const end = endMarker + END_GLIN.length;
  return { ok: true, start, end, block: text.slice(start, end) };
}
