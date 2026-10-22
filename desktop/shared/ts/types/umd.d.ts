// a script shared by a page and by node (terminal/keys.js) asks which it runs in:
// module is node's, and no page has one. global, types only
declare var module: { exports: unknown } | undefined;
