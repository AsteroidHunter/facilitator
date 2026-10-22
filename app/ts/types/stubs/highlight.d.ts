// codemirror-live-markdown's own declarations name one type of highlight.js, an
// optional peer of that package which the vendored bundle does not carry
// (cm-markdown.js) and CM6 never hands out. this stands in for that one type, so the
// page types are checked together with the declarations of the libraries they name
declare module "highlight.js" {
  export type LanguageFn = (hljs?: unknown) => unknown;
}
