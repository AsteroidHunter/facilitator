// explicit any in product code is allowed only where any-allowlist.json names it, with
// its reason. an entry names a file and a piece of the line that holds the any, so it
// follows its line as the file changes around it. an any no entry names, an entry no
// any matches any more and an entry with no reason are each a problem, so the list stays
// exact. check.mts reads eslint's no-explicit-any findings through this
export type AllowedAny = { file: string; text: string; why: string };
export type FoundAny = { file: string; line: number; text: string };

export function checkAny(found: FoundAny[], allowed: AllowedAny[]){
  const used = new Set<AllowedAny>();
  const notAllowed: string[] = [];
  for (const any of found) {
    const entry = allowed.find(a => a.file === any.file && a.text !== "" && any.text.includes(a.text));
    if (entry) used.add(entry);
    else notAllowed.push(`${any.file}:${any.line} ${any.text.trim()}`);
  }
  return {
    allowed: found.length - notAllowed.length,
    notAllowed,
    unused: allowed.filter(a => !used.has(a)).map(a => `${a.file}: ${a.text}`),
    noReason: allowed.filter(a => !a.why || !a.why.trim()).map(a => `${a.file}: ${a.text}`),
  };
}
