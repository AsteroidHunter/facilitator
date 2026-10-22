// the eraser: a typescript source in, the javascript it was written from out, by
// deleting type syntax and nothing else, so a file that only gained types comes
// back byte for byte. no rewriting, no reformatting, no "use strict", no source map.
// what cannot be deleted cleanly is refused with its place. every erased file is
// then checked three ways: the output parses as javascript; its tokens equal those
// of amaro's strip-only output (node's own stripper, a second implementation); and
// its syntax tree equals the source's with the types left out, which catches a
// removed line that would join two lines into one statement. an output that goes
// into a page must also hold no "</script"
import ts from "typescript";
import amaro from "amaro";

export class Refused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Refused";
  }
}

type Cut = { start: number; end: number };

// modifiers that only say something to the checker
const TYPE_ONLY_MODIFIERS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.PublicKeyword, ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ProtectedKeyword,
  ts.SyntaxKind.ReadonlyKeyword, ts.SyntaxKind.OverrideKeyword,
]);

const isDeclarationFile = (fileName: string) => /\.d\.(c|m)?ts$/.test(fileName);
const isModuleFile = (fileName: string) => fileName.endsWith(".mts");

// the javascript name an output is parsed under: .ts -> .js, .cts -> .cjs, .mts -> .mjs
export function outputName(fileName: string): string {
  return fileName.replace(/\.mts$/, ".mjs").replace(/\.cts$/, ".cjs").replace(/\.ts$/, ".js");
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some(m => m.kind === kind);
}

function place(sf: ts.SourceFile, pos: number): string {
  const { line, character } = sf.getLineAndCharacterOfPosition(pos);
  return `${sf.fileName}:${line + 1}:${character + 1}`;
}

function syntaxErrors(sf: ts.SourceFile): string[] {
  const found = (sf as unknown as { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics ?? [];
  return found.map(d => `${place(sf, d.start ?? 0)}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
}

function parse(fileName: string, text: string, kind: ts.ScriptKind): ts.SourceFile {
  return ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
}

// the class field written `declare x: T;`, removed with its whole line
function isDeclareField(node: ts.Node): boolean {
  return ts.isPropertyDeclaration(node) && hasModifier(node, ts.SyntaxKind.DeclareKeyword);
}

// the line that ends a commonjs module: `export type Api = ...;`, removed with its whole line
function isApiLine(node: ts.Node, sf: ts.SourceFile): boolean {
  const last = sf.statements[sf.statements.length - 1];
  return node === last && ts.isTypeAliasDeclaration(node) && node.name.text === "Api" &&
         hasModifier(node, ts.SyntaxKind.ExportKeyword) && !node.typeParameters;
}

function isThisParameter(node: ts.ParameterDeclaration): boolean {
  return ts.isIdentifier(node.name) && node.name.text === "this";
}

export function erase(text: string, fileName: string): string {
  if (isDeclarationFile(fileName)) throw new Refused(`${fileName}: a declaration file is never erased`);
  if (!/\.(c|m)?ts$/.test(fileName)) throw new Refused(`${fileName}: only .ts, .cts and .mts files are erased`);
  if (text.includes("\r")) throw new Refused(`${fileName}: carriage returns are refused; use \\n line ends`);
  const sf = parse(fileName, text, ts.ScriptKind.TS);
  const errors = syntaxErrors(sf);
  if (errors.length) throw new Refused(`${fileName}: does not parse as typescript: ${errors.slice(0, 3).join("; ")}`);
  const esm = isModuleFile(fileName);
  const cuts: Cut[] = [];

  const refuse = (node: ts.Node, why: string): never => {
    throw new Refused(`${place(sf, node.getStart(sf))}: ${why}`);
  };
  const cut = (start: number, end: number) => {
    if (end > start) cuts.push({ start, end });
  };
  const oneLine = (node: ts.Node, start: number, end: number, why: string) => {
    if (text.slice(start, end).includes("\n")) refuse(node, why);
  };

  // a member or statement on a line of its own, cut with its line end
  const cutLines = (node: ts.Node, what: string) => {
    const start = node.getStart(sf);
    const lineStart = text.lastIndexOf("\n", start - 1) + 1;
    const lineEnd = text.indexOf("\n", node.getEnd());
    const after = lineEnd < 0 ? text.length : lineEnd + 1;
    if (text.slice(lineStart, start).trim() !== "" || text.slice(node.getEnd(), after).trim() !== "")
      refuse(node, `${what} must have its line to itself`);
    oneLine(node, start, node.getEnd(), `${what} must fit on one line; name a longer type in a declaration file`);
    cut(lineStart, after);
  };

  // ": T" from its colon, with any space before the colon, or from a ? or ! before it
  const cutType = (type: ts.TypeNode, from?: ts.Node) => {
    let start = type.getFullStart() - 1;
    if (text[start] !== ":") refuse(type, "the colon before this type was not found where expected");
    while (start > 0 && (text[start - 1] === " " || text[start - 1] === "\t")) start--;
    if (from) start = Math.min(start, from.getStart(sf));
    oneLine(type, start, type.getEnd(), "an annotation must stay on its line; name a longer type in a declaration file");
    cut(start, type.getEnd());
  };

  // <...> around a list of type parameters or type arguments
  const cutAngles = (list: ts.NodeArray<ts.Node>, node: ts.Node) => {
    const open = list.pos - 1;
    if (text[open] !== "<") refuse(node, "the < of this type list was not found where expected");
    let close = list.end;
    while (close < text.length && text[close] !== ">") {
      if (!/[\s,]/.test(text[close])) refuse(node, "the > of this type list was not found where expected");
      close++;
    }
    oneLine(node, open, close + 1, "a type list must stay on its line");
    cut(open, close + 1);
  };

  const refuseModuleSyntax = (node: ts.Node) =>
    refuse(node, "import and export statements are only for .mts files; a .ts or .cts file is a script or commonjs");

  function visit(node: ts.Node): void {
    switch (node.kind) {
      case ts.SyntaxKind.EnumDeclaration:
        return refuse(node, "an enum is not erasable");
      case ts.SyntaxKind.ModuleDeclaration:
        return refuse(node, "namespaces and declare module belong in a declaration file");
      case ts.SyntaxKind.ImportEqualsDeclaration:
        return refuse(node, "import = require() is not erasable; type the require call with an annotation");
      case ts.SyntaxKind.NamespaceExportDeclaration:
        return refuse(node, "export as namespace belongs in a declaration file");
      case ts.SyntaxKind.TypeAssertionExpression:
        return refuse(node, "<T>x is not allowed; type the variable, or write x as T");
      case ts.SyntaxKind.Decorator:
        return refuse(node, "decorators are not allowed");
      case ts.SyntaxKind.InterfaceDeclaration:
        return refuse(node, "an interface belongs in a declaration file");
      case ts.SyntaxKind.IndexSignature:
        return refuse(node, "an index signature belongs in a declaration file");
      case ts.SyntaxKind.TypeAliasDeclaration:
        if (isApiLine(node, sf)) return cutLines(node, "the closing export type Api line");
        return refuse(node, "a type alias belongs in a declaration file (only a closing `export type Api = ...` line may end a module)");
      case ts.SyntaxKind.ExportAssignment:
        if ((node as ts.ExportAssignment).isExportEquals) return refuse(node, "export = is not erasable; end the module with module.exports = { ... } satisfies Api");
        if (!esm) return refuseModuleSyntax(node);
        break;
      case ts.SyntaxKind.ImportDeclaration: {
        if (!esm) return refuseModuleSyntax(node);
        const clause = (node as ts.ImportDeclaration).importClause;
        if (clause && (clause.isTypeOnly || (clause.namedBindings && ts.isNamedImports(clause.namedBindings) &&
                                            clause.namedBindings.elements.some(e => e.isTypeOnly))))
          return refuse(node, "a type-only import would remove code; use an inline import(\"...\").T type");
        break;
      }
      case ts.SyntaxKind.ExportDeclaration: {
        if (!esm) return refuseModuleSyntax(node);
        const exp = node as ts.ExportDeclaration;
        if (exp.isTypeOnly || (exp.exportClause && ts.isNamedExports(exp.exportClause) && exp.exportClause.elements.some(e => e.isTypeOnly)))
          return refuse(node, "a type-only export belongs in a declaration file");
        break;
      }
    }

    if (ts.canHaveDecorators(node) && (ts.getDecorators(node) ?? []).length) return refuse(node, "decorators are not allowed");
    if (hasModifier(node, ts.SyntaxKind.AbstractKeyword)) return refuse(node, "abstract is not erasable");
    if (isDeclareField(node)) {
      if ((node as ts.PropertyDeclaration).initializer) return refuse(node, "a declare field has no value");
      return cutLines(node, "a declare field");
    }
    if (hasModifier(node, ts.SyntaxKind.DeclareKeyword)) return refuse(node, "a declare statement belongs in a declaration file");
    if (!esm && hasModifier(node, ts.SyntaxKind.ExportKeyword)) return refuseModuleSyntax(node);
    if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node)) && !node.body)
      return refuse(node, "an overload signature belongs in a declaration file");
    if (ts.isParameter(node) && (ts.getModifiers(node) ?? []).length)
      return refuse(node, "a parameter property is not erasable; assign the field in the constructor");

    // public, private, protected, readonly, override, with the space after them
    if (ts.canHaveModifiers(node)) {
      for (const m of ts.getModifiers(node) ?? []) {
        if (!TYPE_ONLY_MODIFIERS.has(m.kind)) continue;
        const space = /^[ \t]+/.exec(text.slice(m.getEnd()));
        cut(m.getStart(sf), m.getEnd() + (space ? space[0].length : 0));
      }
    }

    if (ts.isHeritageClause(node)) {
      if (node.token === ts.SyntaxKind.ImplementsKeyword) {
        let start = node.getStart(sf);
        while (start > 0 && (text[start - 1] === " " || text[start - 1] === "\t")) start--;
        oneLine(node, start, node.getEnd(), "an implements clause must stay on its line");
        return cut(start, node.getEnd());
      }
      for (const t of node.types) visit(t);
      return;
    }

    // x as T, x satisfies T, x!
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) {
      oneLine(node, node.expression.getEnd(), node.getEnd(), "a cast must stay on its line");
      cut(node.expression.getEnd(), node.getEnd());
      return visit(node.expression);
    }
    // f<T> as an expression, and Base<T> after extends
    if (ts.isExpressionWithTypeArguments(node)) {
      if (node.typeArguments) cutAngles(node.typeArguments, node);
      return visit(node.expression);
    }
    if ((ts.isCallExpression(node) || ts.isNewExpression(node) || ts.isTaggedTemplateExpression(node)) && node.typeArguments)
      cutAngles(node.typeArguments, node);
    if ((ts.isFunctionLike(node) || ts.isClassLike(node)) && node.typeParameters && node.typeParameters.length)
      cutAngles(node.typeParameters, node);

    if (ts.isParameter(node)) {
      if (isThisParameter(node)) {
        const params = (node.parent as ts.SignatureDeclaration).parameters;
        const next = params[params.indexOf(node) + 1];
        return cut(node.getStart(sf), next ? next.getStart(sf) : node.getEnd());
      }
      if (node.type) cutType(node.type, node.questionToken);
      else if (node.questionToken) cut(node.questionToken.getStart(sf), node.questionToken.getEnd());
    }
    if (ts.isVariableDeclaration(node)) {
      if (node.type) cutType(node.type, node.exclamationToken);
      else if (node.exclamationToken) refuse(node, "a ! without a type");
    }
    if (ts.isPropertyDeclaration(node)) {
      const mark = node.questionToken ?? node.exclamationToken;
      if (node.type) cutType(node.type, mark);
      else if (mark) cut(mark.getStart(sf), mark.getEnd());
    }
    if (ts.isMethodDeclaration(node) && node.questionToken)
      cut(node.questionToken.getStart(sf), node.questionToken.getEnd());
    // a return type, from the colon after the parameters' )
    if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) ||
         ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) ||
         ts.isConstructorDeclaration(node)) && node.type)
      cutType(node.type);

    // nothing inside a type is javascript
    if (ts.isTypeNode(node) || ts.isTypeParameterDeclaration(node)) return;
    ts.forEachChild(node, visit);
  }
  sf.statements.forEach(visit);

  cuts.sort((a, b) => a.start - b.start || b.end - a.end);
  let out = "", at = 0;
  for (const { start, end } of cuts) {
    if (start < at) {
      if (end <= at) continue;   // inside a cut already made
      throw new Refused(`${place(sf, start)}: two deletions overlap`);
    }
    out += text.slice(at, start);
    at = end;
  }
  return out + text.slice(at);
}

// ---- the checks

// the leaf tokens of a parsed file, comments and jsdoc left out, in order
function leafTokens(sf: ts.SourceFile): string[] {
  const out: string[] = [];
  const walk = (node: ts.Node) => {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const children = node.getChildren(sf);
    if (!children.length) {
      const token = node.getText(sf);
      if (token) out.push(token);
      return;
    }
    for (const child of children) walk(child);
  };
  walk(sf);
  return out;
}

// the program's shape: every syntax node's kind in order, with the text of names and
// literals. for a typescript source, what the eraser deletes is left out, so the
// erased output must have exactly the source's shape. with unwrap, a parenthesized
// expression counts as the expression inside it
function shape(sf: ts.SourceFile, source: boolean, unwrap = false): { label: string; pos: number }[] {
  const out: { label: string; pos: number }[] = [];
  const DECLARATION_MARKS = new Set([ts.SyntaxKind.QuestionToken, ts.SyntaxKind.ExclamationToken]);
  const walk = (node: ts.Node): void => {
    if (unwrap && ts.isParenthesizedExpression(node)) return walk(node.expression);
    if (source) {
      if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
      if (ts.isTypeParameterDeclaration(node) || isDeclareField(node) || isApiLine(node, sf)) return;
      if (ts.isHeritageClause(node) && node.token === ts.SyntaxKind.ImplementsKeyword) return;
      if (TYPE_ONLY_MODIFIERS.has(node.kind) && node.parent && ts.canHaveModifiers(node.parent)) return;
      if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) return walk(node.expression);
      if (ts.isParameter(node) && isThisParameter(node)) return;
      if (ts.isExpressionWithTypeArguments(node) && !ts.isHeritageClause(node.parent)) return walk(node.expression);
      if (DECLARATION_MARKS.has(node.kind) && node.parent &&
          (ts.isParameter(node.parent) || ts.isPropertyDeclaration(node.parent) || ts.isMethodDeclaration(node.parent) ||
           ts.isVariableDeclaration(node.parent))) return;
    }
    const kind = ts.SyntaxKind[node.kind];
    const leaf = ts.isIdentifier(node) || ts.isPrivateIdentifier(node) || ts.isLiteralExpression(node) ||
                 ts.isTemplateLiteralToken(node) || ts.isNoSubstitutionTemplateLiteral(node);
    out.push({ label: leaf ? `${kind} ${node.getText(sf)}` : kind, pos: node.getStart(sf) });
    if (ts.isExpressionWithTypeArguments(node)) return walk(node.expression);
    ts.forEachChild(node, walk);
  };
  sf.statements.forEach(walk);
  return out;
}

function firstDifference(a: string[], b: string[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return a.length === b.length ? -1 : n;
}

// the problems with an erased output, none when it is sound
export function crossCheck(source: string, output: string, fileName: string, { html = false } = {}): string[] {
  const problems: string[] = [];
  const jsName = outputName(fileName);
  const js = parse(jsName, output, ts.ScriptKind.JS);
  const errors = syntaxErrors(js);
  if (errors.length) problems.push(`the output does not parse as javascript: ${errors.slice(0, 3).join("; ")}`);
  let stripped: string | null = null;
  try {
    stripped = amaro.transformSync(source, { mode: "strip-only" }).code;
  } catch (e) {
    problems.push(`amaro refused the source: ${(e as Error).message.split("\n")[0]}`);
  }
  if (stripped !== null) {
    const a = leafTokens(js), b = leafTokens(parse(jsName, stripped, ts.ScriptKind.JS));
    const at = firstDifference(a, b);
    if (at >= 0) problems.push(`its tokens differ from amaro's at token ${at + 1}: ${JSON.stringify(a[at] ?? null)} here, ${JSON.stringify(b[at] ?? null)} in amaro's`);
  }
  const before = shape(parse(fileName, source, ts.ScriptKind.TS), true), after = shape(js, false);
  const at = firstDifference(before.map(s => s.label), after.map(s => s.label));
  if (at >= 0) {
    const was = before[at], now = after[at];
    problems.push(`its syntax tree differs from the source's at ${now ? place(js, now.pos) : "its end"}: ` +
                  `${JSON.stringify(now ? now.label : null)} where the source has ${JSON.stringify(was ? was.label : null)}`);
  }
  if (html && /<\/script/i.test(output)) problems.push("the output holds </script, which would end its element early");
  return problems;
}

// whether two javascript texts are the same program once parentheses are unwrapped
// (a parentheses-only step, plan 6.2): their syntax trees, and the lines that differ
export function sameProgram(a: string, b: string, fileName: string): { same: boolean; at: string | null; lines: number[] } {
  const name = outputName(fileName);
  const x = parse(name, a, ts.ScriptKind.JS), y = parse(name, b, ts.ScriptKind.JS);
  const errors = [...syntaxErrors(x), ...syntaxErrors(y)];
  if (errors.length) throw new Refused(`${fileName}: does not parse as javascript: ${errors.slice(0, 3).join("; ")}`);
  const sx = shape(x, false, true), sy = shape(y, false, true);
  const at = firstDifference(sx.map(s => s.label), sy.map(s => s.label));
  const la = a.split("\n"), lb = b.split("\n");
  const lines: number[] = [];
  for (let i = 0; i < Math.max(la.length, lb.length); i++) if (la[i] !== lb[i]) lines.push(i + 1);
  return { same: at < 0, at: at < 0 ? null : place(x, (sx[at] ?? sx[sx.length - 1]).pos), lines };
}

// erase, then check; refused with every problem found
export function eraseChecked(text: string, fileName: string, options: { html?: boolean } = {}): string {
  const output = erase(text, fileName);
  const problems = crossCheck(text, output, fileName, options);
  if (problems.length) throw new Refused(`${fileName}: ${problems.join("; ")}`);
  return output;
}
