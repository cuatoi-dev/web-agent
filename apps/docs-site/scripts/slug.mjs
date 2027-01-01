// GitHub-style heading id. Shared by the docs app (browser) and the build
// section-link check (node) so both compute the same id for a heading.
export function slugifyHeading(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\- ]/gu, '')
    .replace(/ /g, '-');
}
