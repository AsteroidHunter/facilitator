// the editor bundle's entry file: codemirror 6 plus the live-preview pack, flattened
// by cm-markdown.mts into one global, CM6, so a page can load a whole editor
// (app/cm-markdown.js) from a plain script tag. it does nothing but re-export, and
// every name exported here is a name of that global (app/ts/types/vendored.d.ts).
//
// Decoration, StateEffect, StateField, ViewPlugin, WidgetType and syntaxTree are the
// primitives any codemirror extension is written out of. the board needs them for
// the layer it draws over the pack: the frontmatter block, the reflowed paragraph,
// the list's hanging indent
import { EditorState, Compartment, StateEffect, StateField } from "@codemirror/state";
import {
  EditorView, keymap, drawSelection, dropCursor, rectangularSelection,
  crosshairCursor, highlightActiveLine, placeholder,
  Decoration, ViewPlugin, WidgetType,
} from "@codemirror/view";
import { history, historyKeymap, defaultKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  syntaxHighlighting, defaultHighlightStyle, indentOnInput, bracketMatching,
  syntaxTree,
} from "@codemirror/language";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import {
  livePreviewPlugin, markdownStylePlugin, editorTheme, linkPlugin,
  mouseSelectingField, collapseOnSelectionFacet, setMouseSelecting,
  imageField, tableField, codeBlockField,
} from "codemirror-live-markdown";

export {
  EditorState, EditorView, Compartment, keymap, history, historyKeymap,
  defaultKeymap, indentWithTab, markdown, markdownLanguage, syntaxHighlighting,
  defaultHighlightStyle, indentOnInput, bracketMatching, drawSelection,
  dropCursor, rectangularSelection, crosshairCursor, highlightActiveLine,
  placeholder, searchKeymap, highlightSelectionMatches, closeBrackets,
  closeBracketsKeymap,
  livePreviewPlugin, markdownStylePlugin, editorTheme, linkPlugin,
  mouseSelectingField, collapseOnSelectionFacet, setMouseSelecting,
  imageField, tableField, codeBlockField,
  Decoration, StateEffect, StateField, ViewPlugin, WidgetType, syntaxTree,
};
