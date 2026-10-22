// the vendored bundles' globals, typed by their own packages at the vendored versions
// (tools/typescript/package.json, types only, never shipped). a page loads each bundle
// when it first needs it, so each global is absent until then. global, types only

// what the CM6 global carries (app/cm-markdown.js): exactly the names of its export
// map, each from the package the bundle's head says it came from
interface Cm6 {
  Compartment: typeof import("@codemirror/state").Compartment;
  EditorState: typeof import("@codemirror/state").EditorState;
  StateEffect: typeof import("@codemirror/state").StateEffect;
  StateField: typeof import("@codemirror/state").StateField;
  Decoration: typeof import("@codemirror/view").Decoration;
  EditorView: typeof import("@codemirror/view").EditorView;
  ViewPlugin: typeof import("@codemirror/view").ViewPlugin;
  WidgetType: typeof import("@codemirror/view").WidgetType;
  crosshairCursor: typeof import("@codemirror/view").crosshairCursor;
  drawSelection: typeof import("@codemirror/view").drawSelection;
  dropCursor: typeof import("@codemirror/view").dropCursor;
  highlightActiveLine: typeof import("@codemirror/view").highlightActiveLine;
  keymap: typeof import("@codemirror/view").keymap;
  placeholder: typeof import("@codemirror/view").placeholder;
  rectangularSelection: typeof import("@codemirror/view").rectangularSelection;
  defaultKeymap: typeof import("@codemirror/commands").defaultKeymap;
  history: typeof import("@codemirror/commands").history;
  historyKeymap: typeof import("@codemirror/commands").historyKeymap;
  indentWithTab: typeof import("@codemirror/commands").indentWithTab;
  bracketMatching: typeof import("@codemirror/language").bracketMatching;
  defaultHighlightStyle: typeof import("@codemirror/language").defaultHighlightStyle;
  indentOnInput: typeof import("@codemirror/language").indentOnInput;
  syntaxHighlighting: typeof import("@codemirror/language").syntaxHighlighting;
  syntaxTree: typeof import("@codemirror/language").syntaxTree;
  markdown: typeof import("@codemirror/lang-markdown").markdown;
  markdownLanguage: typeof import("@codemirror/lang-markdown").markdownLanguage;
  highlightSelectionMatches: typeof import("@codemirror/search").highlightSelectionMatches;
  searchKeymap: typeof import("@codemirror/search").searchKeymap;
  closeBrackets: typeof import("@codemirror/autocomplete").closeBrackets;
  closeBracketsKeymap: typeof import("@codemirror/autocomplete").closeBracketsKeymap;
  codeBlockField: typeof import("codemirror-live-markdown").codeBlockField;
  collapseOnSelectionFacet: typeof import("codemirror-live-markdown").collapseOnSelectionFacet;
  editorTheme: typeof import("codemirror-live-markdown").editorTheme;
  imageField: typeof import("codemirror-live-markdown").imageField;
  linkPlugin: typeof import("codemirror-live-markdown").linkPlugin;
  livePreviewPlugin: typeof import("codemirror-live-markdown").livePreviewPlugin;
  markdownStylePlugin: typeof import("codemirror-live-markdown").markdownStylePlugin;
  mouseSelectingField: typeof import("codemirror-live-markdown").mouseSelectingField;
  setMouseSelecting: typeof import("codemirror-live-markdown").setMouseSelecting;
  tableField: typeof import("codemirror-live-markdown").tableField;
}

// what the d3 global carries (app/graph-force.js): d3-dispatch, d3-quadtree, d3-timer
// and d3-force, each merged into the one object
type D3 = typeof import("d3-dispatch") & typeof import("d3-quadtree") & typeof import("d3-timer") &
  typeof import("d3-force");

declare var CM6: Cm6 | undefined;
declare var d3: D3 | undefined;
