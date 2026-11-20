// A stable 0..1 hash of a string or number (FNV-1a): per-building and per-sign variety that survives reloads and
// comes out the same at build time (bake.ts) and in the game.
export function hash(s: string | number) {
  let h = 2166136261
  const str = String(s)
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}
