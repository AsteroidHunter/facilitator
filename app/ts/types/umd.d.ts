// a page module that node's tests also require (card-markdown.js, compose-format.js,
// board-settings.js, folder-picker.js, hover-labels.js, dictation.js) asks which it runs in:
// module is node's, and no page has one. pages only, never the tests, whose module is
// node's own. global, types only
declare var module: { exports: unknown } | undefined;
