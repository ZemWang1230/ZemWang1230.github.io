export function artUrl(path: string) {
  const revision = process.env.NEXT_PUBLIC_ORBIT_ART_REVISION;
  return revision ? path + "?v=" + revision : path;
}

export function artSet(base: string, variants: readonly (readonly [string, number])[]) {
  return variants.map(([name, width]) => artUrl(base + name) + " " + width + "w").join(", ");
}
