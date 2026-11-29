/**
 * The one fold every in-memory search compares through: NFD-decompose, strip
 * combining marks, lowercase, trim, collapse whitespace. Spanish names are full
 * of accents and nobody types them into a search box, so «alcala» has to find
 * «Alcalá» in every box, not in some. Stored keys and slugs (`nameLower`,
 * `slugify`, …) are built separately and must keep their exact output.
 */
export function foldForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/** `haystack` contains `query`, accents, case and spacing aside. A blank query matches everything. */
export function matchesSearch(haystack: string, query: string): boolean {
  return foldForSearch(haystack).includes(foldForSearch(query));
}
