// A parser for ECMAScript modules that returns an ESTree syntax tree with character offsets and line/column
// locations, so later steps can rewrite the source text in place. It accepts valid modules; it does not try to
// report every early error the specification lists.

const PUNCTUATORS = [
  ">>>=", "...", "===", "!==", ">>>", "<<=", ">>=", "**=", "&&=", "||=", "??=",
  "=>", "==", "!=", "<=", ">=", "&&", "||", "??", "?.", "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<", ">>", "**",
  "{", "}", "(", ")", "[", "]", ";", ",", "<", ">", "+", "-", "*", "/", "%", "&", "|", "^", "!", "~", "?", ":", "=", ".", "@",
];

const BINARY = {
  "??": 1, "||": 1, "&&": 2, "|": 3, "^": 4, "&": 5, "==": 6, "!=": 6, "===": 6, "!==": 6,
  "<": 7, ">": 7, "<=": 7, ">=": 7, instanceof: 7, in: 7, "<<": 8, ">>": 8, ">>>": 8, "+": 9, "-": 9,
  "*": 10, "/": 10, "%": 10, "**": 11,
};

const ASSIGN = new Set(["=", "+=", "-=", "*=", "/=", "%=", "**=", "<<=", ">>=", ">>>=", "&=", "|=", "^=", "&&=", "||=", "??="]);
const PREFIX = new Set(["!", "~", "+", "-", "typeof", "void", "delete"]);
const ESCAPES = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v" };
const ID_START = /[$_\p{ID_Start}]/u;
const ID_PART = /[$_\u200c\u200d\p{ID_Continue}]/u;
const NEWLINE = /[\n\r\u2028\u2029]/;

class Parser {
  constructor(input) {
    this.input = input;
    this.pos = 0;
    this.lines = [0];
    const breaks = /\r\n?|\n|\u2028|\u2029/g;
    for (let m = breaks.exec(input); m; m = breaks.exec(input)) this.lines.push(m.index + m[0].length);
    this.lastEnd = 0;
    this.inAsync = true;
    this.inGenerator = false;
    if (input.startsWith("#!")) this.skipLine();
    this.next();
  }

  position(offset) {
    let low = 0;
    let high = this.lines.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.lines[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return { line: low + 1, column: offset - this.lines[low] };
  }

  fail(message = "Unexpected token", at = this.tok.start) {
    const { line, column } = this.position(at);
    const error = new SyntaxError(`${message} (${line}:${column})`);
    error.pos = at;
    error.loc = { line, column };
    throw error;
  }

  node(type, start, fields, end = this.lastEnd) {
    return { type, start, end, loc: { start: this.position(start), end: this.position(end) }, ...fields };
  }

  skipLine() {
    while (this.pos < this.input.length && !NEWLINE.test(this.input[this.pos])) this.pos += 1;
  }

  skipSpace() {
    let newline = false;
    const { input } = this;
    while (this.pos < input.length) {
      const c = input[this.pos];
      if (c === " " || c === "\t") this.pos += 1;
      else if (NEWLINE.test(c)) {
        newline = true;
        this.pos += 1;
      } else if (c === "/" && input[this.pos + 1] === "/") this.skipLine();
      else if (c === "/" && input[this.pos + 1] === "*") {
        const end = input.indexOf("*/", this.pos + 2);
        if (end < 0) this.fail("Unterminated comment", this.pos);
        if (NEWLINE.test(input.slice(this.pos, end))) newline = true;
        this.pos = end + 2;
      } else if (/\s/.test(c)) this.pos += 1;
      else break;
    }
    return newline;
  }

  codePoint(at) {
    return at < this.input.length ? String.fromCodePoint(this.input.codePointAt(at)) : "";
  }

  word() {
    let value = "";
    let escaped = false;
    for (;;) {
      const c = this.codePoint(this.pos);
      if (c === "\\" && this.input[this.pos + 1] === "u") {
        this.pos += 1;
        value += this.escape();
        escaped = true;
      } else if (c && (value ? ID_PART : ID_START).test(c)) {
        value += c;
        this.pos += c.length;
      } else break;
    }
    return { value, escaped };
  }

  next() {
    if (this.tok) this.lastEnd = this.tok.end;
    const nl = this.skipSpace();
    const start = this.pos;
    const c = this.codePoint(start);
    let type;
    let value;
    if (!c) type = "eof";
    else if (ID_START.test(c) || (c === "\\" && this.input[start + 1] === "u")) {
      const word = this.word();
      type = word.escaped ? "escaped" : "name";
      value = word.value;
    } else if (c === "#") {
      this.pos += 1;
      type = "private";
      value = this.word().value;
    } else if (/\d/.test(c) || (c === "." && /\d/.test(this.input[start + 1] ?? ""))) {
      type = "num";
      const number = /0[xX][\da-fA-F_]+n?|0[oO][0-7_]+n?|0[bB][01_]+n?|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?n?/y;
      number.lastIndex = start;
      value = number.exec(this.input)[0];
      this.pos = start + value.length;
    } else if (c === '"' || c === "'") {
      type = "str";
      value = this.string(c);
    } else if (c === "`") {
      type = "punct";
      value = "`";
      this.pos += 1;
    } else {
      type = "punct";
      value = PUNCTUATORS.find((p) => this.input.startsWith(p, start));
      if (value === "?." && /\d/.test(this.input[start + 2] ?? "")) value = "?";
      if (value === undefined) this.fail("Unexpected character", start);
      this.pos += value.length;
    }
    this.tok = { type, value, start, end: this.pos, nl };
  }

  escape() {
    const c = this.input[this.pos];
    this.pos += 1;
    if (c === "u" || c === "x") {
      let digits;
      if (this.input[this.pos] === "{") {
        const end = this.input.indexOf("}", this.pos);
        digits = this.input.slice(this.pos + 1, end);
        this.pos = end + 1;
      } else {
        const size = c === "x" ? 2 : 4;
        digits = this.input.slice(this.pos, this.pos + size);
        this.pos += size;
      }
      if (!/^[\da-fA-F]+$/.test(digits)) this.fail("Bad escape sequence", this.pos);
      return String.fromCodePoint(parseInt(digits, 16));
    }
    if (c === "\r") {
      if (this.input[this.pos] === "\n") this.pos += 1;
      return "";
    }
    if (c === "\n" || c === "\u2028" || c === "\u2029") return "";
    if (c >= "0" && c <= "7") {
      let digits = c;
      while (digits.length < 3 && /[0-7]/.test(this.input[this.pos] ?? "") && parseInt(digits + this.input[this.pos], 8) < 256) {
        digits += this.input[this.pos];
        this.pos += 1;
      }
      return String.fromCharCode(parseInt(digits, 8));
    }
    return ESCAPES[c] ?? c;
  }

  string(quote) {
    let value = "";
    this.pos += 1;
    for (;;) {
      const c = this.input[this.pos];
      if (c === undefined || c === "\n" || c === "\r") this.fail("Unterminated string", this.pos);
      this.pos += 1;
      if (c === quote) return value;
      value += c === "\\" ? this.escape() : c;
    }
  }

  regex(start) {
    let inClass = false;
    let at = start + 1;
    for (;;) {
      const c = this.input[at];
      if (c === undefined || NEWLINE.test(c)) this.fail("Unterminated regular expression", start);
      if (c === "\\") at += 2;
      else {
        at += 1;
        if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) break;
      }
    }
    const pattern = this.input.slice(start + 1, at - 1);
    this.pos = at;
    const flags = this.word().value;
    let value = null;
    try {
      value = new RegExp(pattern, flags);
    } catch {
      value = null;
    }
    const raw = this.input.slice(start, this.pos);
    this.tok = { type: "regex", value: raw, start, end: this.pos, nl: this.tok.nl };
    this.next();
    return this.node("Literal", start, { value, raw, regex: { pattern, flags } });
  }

  is(value) {
    return (this.tok.type === "punct" || this.tok.type === "name") && this.tok.value === value;
  }

  eat(value) {
    if (!this.is(value)) return false;
    this.next();
    return true;
  }

  expect(value) {
    if (!this.eat(value)) this.fail(`Expected "${value}"`);
  }

  semicolon() {
    if (this.eat(";") || this.is("}") || this.tok.type === "eof" || this.tok.nl) return;
    this.fail("Expected \";\"");
  }

  peek() {
    const { pos, tok, lastEnd } = this;
    this.next();
    const following = this.tok;
    Object.assign(this, { pos, tok, lastEnd });
    return following;
  }

  program() {
    const body = this.statementList(() => this.tok.type === "eof", true);
    return this.node("Program", 0, { body, sourceType: "module" }, this.input.length);
  }

  statementList(done, directives = false) {
    const body = [];
    let prologue = directives;
    while (!done()) {
      const statement = this.statement();
      if (prologue) {
        const { expression } = statement;
        if (statement.type === "ExpressionStatement" && expression.type === "Literal" && typeof expression.value === "string" && this.input[statement.start] !== "(") {
          statement.directive = expression.raw.slice(1, -1);
        } else prologue = false;
      }
      body.push(statement);
    }
    return body;
  }

  block(directives = false) {
    const start = this.tok.start;
    this.expect("{");
    const body = this.statementList(() => this.is("}"), directives);
    this.expect("}");
    return this.node("BlockStatement", start, { body });
  }

  statement() {
    const { type, value, start } = this.tok;
    if (type === "punct") {
      if (value === "{") return this.block();
      if (value === ";") {
        this.next();
        return this.node("EmptyStatement", start, {});
      }
    }
    if (type === "name") {
      switch (value) {
        case "var":
        case "const":
          return this.declaration(start);
        case "let": {
          const after = this.peek();
          if (after.type === "name" || after.value === "[" || after.value === "{") return this.declaration(start);
          break;
        }
        case "function":
          return this.functionNode(start, true, false);
        case "async": {
          const after = this.peek();
          if (after.value === "function" && !after.nl) {
            this.next();
            return this.functionNode(start, true, true);
          }
          break;
        }
        case "class":
          return this.classNode(start, true);
        case "if":
          return this.ifStatement(start);
        case "for":
          return this.forStatement(start);
        case "while": {
          this.next();
          const test = this.parenExpression();
          return this.node("WhileStatement", start, { test, body: this.statement() });
        }
        case "do": {
          this.next();
          const body = this.statement();
          this.expect("while");
          const test = this.parenExpression();
          this.eat(";");
          return this.node("DoWhileStatement", start, { body, test });
        }
        case "return": {
          this.next();
          const argument = this.tok.nl || this.is(";") || this.is("}") || this.tok.type === "eof" ? null : this.expression();
          this.semicolon();
          return this.node("ReturnStatement", start, { argument });
        }
        case "break":
        case "continue": {
          this.next();
          const label = this.tok.type === "name" && !this.tok.nl ? this.identifier() : null;
          this.semicolon();
          return this.node(value === "break" ? "BreakStatement" : "ContinueStatement", start, { label });
        }
        case "throw": {
          this.next();
          const argument = this.expression();
          this.semicolon();
          return this.node("ThrowStatement", start, { argument });
        }
        case "try":
          return this.tryStatement(start);
        case "switch":
          return this.switchStatement(start);
        case "with": {
          this.next();
          const object = this.parenExpression();
          return this.node("WithStatement", start, { object, body: this.statement() });
        }
        case "debugger":
          this.next();
          this.semicolon();
          return this.node("DebuggerStatement", start, {});
        case "import": {
          const after = this.peek().value;
          if (after !== "(" && after !== ".") return this.importDeclaration(start);
          break;
        }
        case "export":
          return this.exportDeclaration(start);
        default:
          break;
      }
    }
    const expression = this.expression();
    if (expression.type === "Identifier" && this.input[start] !== "(" && this.eat(":")) {
      return this.node("LabeledStatement", start, { body: this.statement(), label: expression });
    }
    this.semicolon();
    return this.node("ExpressionStatement", start, { expression });
  }

  parenExpression() {
    this.expect("(");
    const expression = this.expression();
    this.expect(")");
    return expression;
  }

  declaration(start, noIn = false) {
    const kind = this.tok.value;
    this.next();
    const declarations = [];
    do {
      const at = this.tok.start;
      const id = this.bindingAtom();
      const init = this.eat("=") ? this.assignment(noIn) : null;
      declarations.push(this.node("VariableDeclarator", at, { id, init }));
    } while (this.eat(","));
    if (!noIn) this.semicolon();
    return this.node("VariableDeclaration", start, { declarations, kind });
  }

  bindingAtom() {
    const { start } = this.tok;
    if (this.is("[") || this.is("{")) return this.toPattern(this.primary());
    if (this.tok.type !== "name" && this.tok.type !== "escaped") this.fail("Expected a binding", start);
    return this.identifier();
  }

  identifier() {
    const { type, value, start } = this.tok;
    if (type !== "name" && type !== "escaped") this.fail("Expected a name");
    this.next();
    return this.node("Identifier", start, { name: value });
  }

  ifStatement(start) {
    this.next();
    const test = this.parenExpression();
    const consequent = this.statement();
    const alternate = this.eat("else") ? this.statement() : null;
    return this.node("IfStatement", start, { test, consequent, alternate });
  }

  forStatement(start) {
    this.next();
    const isAwait = this.eat("await");
    this.expect("(");
    let init = null;
    if (!this.is(";")) {
      const at = this.tok.start;
      const after = this.peek();
      const letBinding = this.is("let") && (after.type === "name" || after.value === "[" || after.value === "{");
      if (this.is("var") || this.is("const") || letBinding) init = this.declaration(at, true);
      else init = this.expression(true);
      if (this.is("of") || this.is("in")) {
        const of = this.tok.value === "of";
        this.next();
        const left = init.type === "VariableDeclaration" ? init : this.toPattern(init);
        const right = of ? this.assignment() : this.expression();
        this.expect(")");
        const fields = of ? { await: isAwait, left, right } : { left, right };
        fields.body = this.statement();
        return this.node(of ? "ForOfStatement" : "ForInStatement", start, fields);
      }
    }
    this.expect(";");
    const test = this.is(";") ? null : this.expression();
    this.expect(";");
    const update = this.is(")") ? null : this.expression();
    this.expect(")");
    return this.node("ForStatement", start, { init, test, update, body: this.statement() });
  }

  tryStatement(start) {
    this.next();
    const block = this.block();
    let handler = null;
    const at = this.tok.start;
    if (this.eat("catch")) {
      let param = null;
      if (this.eat("(")) {
        param = this.bindingAtom();
        this.expect(")");
      }
      const body = this.block();
      handler = this.node("CatchClause", at, { param, body });
    }
    const finalizer = this.eat("finally") ? this.block() : null;
    return this.node("TryStatement", start, { block, handler, finalizer });
  }

  switchStatement(start) {
    this.next();
    const discriminant = this.parenExpression();
    this.expect("{");
    const cases = [];
    while (!this.eat("}")) {
      const at = this.tok.start;
      let test = null;
      if (this.eat("case")) test = this.expression();
      else this.expect("default");
      this.expect(":");
      const consequent = this.statementList(() => this.is("case") || this.is("default") || this.is("}"));
      cases.push(this.node("SwitchCase", at, { consequent, test }));
    }
    return this.node("SwitchStatement", start, { discriminant, cases });
  }

  moduleName() {
    if (this.tok.type !== "str") return this.identifier();
    return this.primary();
  }

  attributes() {
    const attributes = [];
    if (this.eat("with")) {
      this.expect("{");
      while (!this.eat("}")) {
        const at = this.tok.start;
        const key = this.moduleName();
        this.expect(":");
        const value = this.primary();
        attributes.push(this.node("ImportAttribute", at, { key, value }));
        if (!this.is("}")) this.expect(",");
      }
    }
    return attributes;
  }

  source() {
    if (this.tok.type !== "str") this.fail("Expected a module path");
    return this.primary();
  }

  importDeclaration(start) {
    this.next();
    const specifiers = [];
    if (this.tok.type !== "str") {
      if (this.tok.type === "name" && !this.is("from")) {
        const at = this.tok.start;
        const local = this.identifier();
        specifiers.push(this.node("ImportDefaultSpecifier", at, { local }));
        this.eat(",");
      } else if (this.is("from") && this.peek().value === "from") {
        const at = this.tok.start;
        specifiers.push(this.node("ImportDefaultSpecifier", at, { local: this.identifier() }));
      }
      const at = this.tok.start;
      if (this.eat("*")) {
        this.expect("as");
        const local = this.identifier();
        specifiers.push(this.node("ImportNamespaceSpecifier", at, { local }));
      } else if (this.eat("{")) {
        while (!this.eat("}")) {
          const from = this.tok.start;
          const imported = this.moduleName();
          const local = this.eat("as") ? this.identifier() : imported;
          specifiers.push(this.node("ImportSpecifier", from, { imported, local }));
          if (!this.is("}")) this.expect(",");
        }
      }
      this.expect("from");
    }
    const source = this.source();
    const attributes = this.attributes();
    this.semicolon();
    return this.node("ImportDeclaration", start, { specifiers, source, attributes });
  }

  exportDeclaration(start) {
    this.next();
    if (this.eat("*")) {
      const exported = this.eat("as") ? this.moduleName() : null;
      this.expect("from");
      const source = this.source();
      const attributes = this.attributes();
      this.semicolon();
      return this.node("ExportAllDeclaration", start, { exported, source, attributes });
    }
    if (this.eat("default")) {
      const at = this.tok.start;
      let declaration;
      if (this.is("function")) declaration = this.functionNode(at, true, false, true);
      else if (this.is("async") && this.peek().value === "function" && !this.peek().nl) {
        this.next();
        declaration = this.functionNode(at, true, true, true);
      } else if (this.is("class")) declaration = this.classNode(at, true, true);
      else {
        declaration = this.assignment();
        this.semicolon();
      }
      return this.node("ExportDefaultDeclaration", start, { declaration });
    }
    if (this.eat("{")) {
      const specifiers = [];
      while (!this.eat("}")) {
        const at = this.tok.start;
        const local = this.moduleName();
        const exported = this.eat("as") ? this.moduleName() : local;
        specifiers.push(this.node("ExportSpecifier", at, { local, exported }));
        if (!this.is("}")) this.expect(",");
      }
      const source = this.eat("from") ? this.source() : null;
      const attributes = source ? this.attributes() : [];
      this.semicolon();
      return this.node("ExportNamedDeclaration", start, { declaration: null, specifiers, source, attributes });
    }
    const declaration = this.statement();
    return this.node("ExportNamedDeclaration", start, { declaration, specifiers: [], source: null, attributes: [] });
  }

  functionNode(start, isDeclaration, isAsync, anonymousAllowed = false) {
    this.expect("function");
    const generator = this.eat("*");
    let id = null;
    if (!this.is("(")) id = this.identifier();
    else if (isDeclaration && !anonymousAllowed) this.fail("Function needs a name");
    const rest = this.functionRest(isAsync, generator);
    return this.node(isDeclaration ? "FunctionDeclaration" : "FunctionExpression", start, { id, expression: false, generator, async: isAsync, ...rest });
  }

  within(isAsync, generator, parse) {
    const { inAsync, inGenerator } = this;
    this.inAsync = isAsync;
    this.inGenerator = generator;
    const result = parse();
    this.inAsync = inAsync;
    this.inGenerator = inGenerator;
    return result;
  }

  functionRest(isAsync, generator) {
    return this.within(isAsync, generator, () => {
      this.expect("(");
      const params = [];
      while (!this.eat(")")) {
        const at = this.tok.start;
        if (this.eat("...")) {
          const argument = this.bindingAtom();
          params.push(this.node("RestElement", at, { argument }));
        } else {
          const id = this.bindingAtom();
          params.push(this.eat("=") ? this.node("AssignmentPattern", at, { left: id, right: this.assignment() }) : id);
        }
        if (!this.is(")")) this.expect(",");
      }
      return { params, body: this.block(true) };
    });
  }

  classNode(start, isDeclaration, anonymousAllowed = false) {
    this.next();
    let id = null;
    if (!this.is("{") && !this.is("extends")) id = this.identifier();
    else if (isDeclaration && !anonymousAllowed) this.fail("Class needs a name");
    const superClass = this.eat("extends") ? this.heritage() : null;
    const at = this.tok.start;
    this.expect("{");
    const members = [];
    while (!this.eat("}")) {
      if (!this.eat(";")) members.push(this.classMember());
    }
    const body = this.node("ClassBody", at, { body: members });
    return this.node(isDeclaration ? "ClassDeclaration" : "ClassExpression", start, { id, superClass, body });
  }

  heritage() {
    const start = this.tok.start;
    return this.subscripts(this.primary(), start);
  }

  modifier(word) {
    if (!this.is(word)) return false;
    const after = this.peek();
    const isName = after.value === "(" || after.value === "=" || after.value === ";" || after.value === "}";
    if (isName || after.type === "eof" || (after.nl && (word === "async" || word === "static" && after.value === undefined))) return false;
    this.next();
    return true;
  }

  classMember() {
    const start = this.tok.start;
    const isStatic = this.modifier("static");
    if (isStatic && this.is("{")) {
      const block = this.within(false, false, () => this.block());
      return this.node("StaticBlock", start, { body: block.body });
    }
    const isAsync = this.modifier("async");
    let generator = this.eat("*");
    let kind = "method";
    if (!isAsync && !generator) {
      if (this.modifier("get")) kind = "get";
      else if (this.modifier("set")) kind = "set";
    }
    const { key, computed } = this.propertyKey();
    if (this.is("(") || kind !== "method" || isAsync || generator) {
      const at = this.tok.start;
      const rest = this.functionRest(isAsync, generator);
      const value = this.node("FunctionExpression", at, { id: null, expression: false, generator, async: isAsync, ...rest });
      const plain = !computed && (key.name === "constructor" || key.value === "constructor");
      if (kind === "method" && plain && !isStatic) kind = "constructor";
      return this.node("MethodDefinition", start, { static: isStatic, computed, key, kind, value });
    }
    const value = this.eat("=") ? this.within(false, false, () => this.assignment()) : null;
    this.semicolon();
    return this.node("PropertyDefinition", start, { static: isStatic, computed, key, value });
  }

  propertyKey() {
    const { type, value, start } = this.tok;
    if (this.eat("[")) {
      const key = this.assignment();
      this.expect("]");
      return { key, computed: true };
    }
    if (type === "str" || type === "num") return { key: this.primary(), computed: false };
    if (type === "private") {
      this.next();
      return { key: this.node("PrivateIdentifier", start, { name: value }), computed: false };
    }
    return { key: this.identifier(), computed: false };
  }

  expression(noIn = false) {
    const start = this.tok.start;
    const first = this.assignment(noIn);
    if (!this.is(",")) return first;
    const expressions = [first];
    while (this.eat(",")) expressions.push(this.assignment(noIn));
    return this.node("SequenceExpression", start, { expressions });
  }

  assignment(noIn = false) {
    const start = this.tok.start;
    if (this.inGenerator && this.is("yield")) return this.yieldExpression(start, noIn);
    if (this.tok.type === "name") {
      const after = this.peek();
      if (after.value === "=>" && !after.nl) {
        const param = this.identifier();
        return this.arrow(start, [param], false, noIn);
      }
      if (this.tok.value === "async" && !after.nl && after.type === "name" && after.value !== "function") {
        this.next();
        if (this.peek().value === "=>") {
          const param = this.identifier();
          return this.arrow(start, [param], true, noIn);
        }
        this.fail("Unexpected token after async");
      }
    }
    const left = this.conditional(noIn);
    if (this.tok.type !== "punct" || !ASSIGN.has(this.tok.value)) return left;
    const operator = this.tok.value;
    const target = operator === "=" ? this.toPattern(left) : left;
    this.next();
    const right = this.assignment(noIn);
    return this.node("AssignmentExpression", start, { operator, left: target, right });
  }

  yieldExpression(start, noIn) {
    this.next();
    let argument = null;
    let delegate = false;
    if (!this.tok.nl && this.tok.type !== "eof" && !(this.tok.type === "punct" && [")", "]", "}", ",", ";", ":", "?"].includes(this.tok.value))) {
      delegate = this.eat("*");
      argument = this.assignment(noIn);
    }
    return this.node("YieldExpression", start, { delegate, argument });
  }

  arrow(start, params, isAsync, noIn) {
    this.expect("=>");
    return this.within(isAsync, false, () => {
      const expression = !this.is("{");
      const body = expression ? this.assignment(noIn) : this.block(true);
      return this.node("ArrowFunctionExpression", start, { id: null, expression, generator: false, async: isAsync, params, body });
    });
  }

  conditional(noIn) {
    const start = this.tok.start;
    const test = this.binary(0, noIn);
    if (test.type === "ArrowFunctionExpression" && this.input[start] !== "(") return test;
    if (!this.eat("?")) return test;
    const consequent = this.assignment();
    this.expect(":");
    const alternate = this.assignment(noIn);
    return this.node("ConditionalExpression", start, { test, consequent, alternate });
  }

  binary(minimum, noIn) {
    const start = this.tok.start;
    let left = this.unary();
    if (left.type === "ArrowFunctionExpression") return left;
    for (;;) {
      const operator = this.tok.value;
      const known = (this.tok.type === "punct" || this.tok.type === "name") && Object.hasOwn(BINARY, operator);
      if (!known || (noIn && operator === "in")) return left;
      const precedence = BINARY[operator];
      if (precedence <= minimum && !(operator === "**" && precedence === minimum)) return left;
      this.next();
      const right = this.binary(precedence, noIn);
      const type = operator === "&&" || operator === "||" || operator === "??" ? "LogicalExpression" : "BinaryExpression";
      left = this.node(type, start, { left, operator, right });
    }
  }

  unary() {
    const { type, value, start } = this.tok;
    if (type === "name" && value === "await" && this.inAsync) {
      this.next();
      const argument = this.unary();
      return this.node("AwaitExpression", start, { argument });
    }
    if ((type === "punct" || type === "name") && PREFIX.has(value)) {
      this.next();
      const argument = this.unary();
      return this.node("UnaryExpression", start, { operator: value, prefix: true, argument });
    }
    if (type === "punct" && (value === "++" || value === "--")) {
      this.next();
      const argument = this.unary();
      return this.node("UpdateExpression", start, { operator: value, prefix: true, argument });
    }
    const argument = this.subscripts(this.primary(), start);
    if (!this.tok.nl && this.tok.type === "punct" && (this.tok.value === "++" || this.tok.value === "--")) {
      const operator = this.tok.value;
      this.next();
      return this.node("UpdateExpression", start, { operator, prefix: false, argument });
    }
    return argument;
  }

  arguments() {
    const list = [];
    while (!this.eat(")")) {
      list.push(this.spreadable());
      if (!this.is(")")) this.expect(",");
    }
    return list;
  }

  spreadable() {
    const start = this.tok.start;
    if (!this.eat("...")) return this.assignment();
    const argument = this.assignment();
    return this.node("SpreadElement", start, { argument });
  }

  subscripts(base, start, noCalls = false) {
    if (base.type === "ArrowFunctionExpression" && this.input[start] !== "(") return base;
    let chained = false;
    let result = base;
    for (;;) {
      const optional = !noCalls && this.eat("?.");
      chained ||= optional;
      if (this.eat("[")) {
        const property = this.expression();
        this.expect("]");
        result = this.node("MemberExpression", start, { object: result, property, computed: true, optional });
      } else if (!noCalls && this.eat("(")) {
        const list = this.arguments();
        result = this.node("CallExpression", start, { callee: result, arguments: list, optional });
      } else if (this.is("`")) {
        result = this.node("TaggedTemplateExpression", start, { tag: result, quasi: this.template(true) });
      } else if (optional || this.eat(".")) {
        const { type, value, start: at } = this.tok;
        let property;
        if (type === "private") {
          this.next();
          property = this.node("PrivateIdentifier", at, { name: value });
        } else property = this.identifier();
        result = this.node("MemberExpression", start, { object: result, property, computed: false, optional });
      } else break;
    }
    return chained ? this.node("ChainExpression", start, { expression: result }) : result;
  }

  template(tagged = false) {
    const start = this.tok.start;
    const quasis = [];
    const expressions = [];
    for (;;) {
      const from = this.pos;
      let cooked = "";
      let c = this.input[this.pos];
      while (c !== "`" && !(c === "$" && this.input[this.pos + 1] === "{")) {
        if (c === undefined) this.fail("Unterminated template", start);
        this.pos += 1;
        if (c === "\\") {
          try {
            const escaped = this.escape();
            if (cooked !== null) cooked += escaped;
          } catch (error) {
            if (!tagged) throw error;
            cooked = null;
          }
        } else if (cooked !== null) {
          if (c === "\r") {
            if (this.input[this.pos] === "\n") this.pos += 1;
            cooked += "\n";
          } else cooked += c;
        }
        c = this.input[this.pos];
      }
      const tail = c === "`";
      const raw = this.input.slice(from, this.pos).replace(/\r\n?/g, "\n");
      quasis.push(this.node("TemplateElement", from, { value: { raw, cooked }, tail }, this.pos));
      this.pos += tail ? 1 : 2;
      this.tok = { type: "punct", value: "`", start: this.pos - 1, end: this.pos, nl: false };
      this.next();
      if (tail) break;
      expressions.push(this.expression());
      if (!this.is("}")) this.fail("Expected \"}\"");
    }
    return this.node("TemplateLiteral", start, { expressions, quasis });
  }

  primary() {
    const { type, value, start } = this.tok;
    if (type === "num") {
      this.next();
      const raw = value;
      const digits = raw.replace(/_/g, "");
      if (digits.endsWith("n")) {
        const big = BigInt(digits.slice(0, -1));
        return this.node("Literal", start, { value: big, raw, bigint: String(big) });
      }
      const legacy = /^0[0-7]+$/.test(digits);
      return this.node("Literal", start, { value: legacy ? parseInt(digits, 8) : Number(digits), raw });
    }
    if (type === "str") {
      const raw = this.input.slice(start, this.tok.end);
      this.next();
      return this.node("Literal", start, { value, raw });
    }
    if (type === "private") {
      this.next();
      return this.node("PrivateIdentifier", start, { name: value });
    }
    if (type === "punct") {
      if (value === "/" || value === "/=") return this.regex(start);
      if (value === "`") return this.template();
      if (value === "[") return this.arrayLiteral();
      if (value === "{") return this.objectLiteral();
      if (value === "(") return this.parenthesized();
      this.fail();
    }
    if (type === "name") {
      switch (value) {
        case "this":
          this.next();
          return this.node("ThisExpression", start, {});
        case "super":
          this.next();
          return this.node("Super", start, {});
        case "null":
        case "true":
        case "false":
          this.next();
          return this.node("Literal", start, { value: JSON.parse(value), raw: value });
        case "function":
          return this.functionNode(start, false, false);
        case "async": {
          const after = this.peek();
          if (!after.nl && after.value === "function") {
            this.next();
            return this.functionNode(start, false, true);
          }
          if (!after.nl && after.value === "(") return this.asyncCall(start);
          break;
        }
        case "class":
          return this.classNode(start, false);
        case "new":
          return this.newExpression(start);
        case "import":
          return this.importExpression(start);
        default:
          break;
      }
    }
    return this.identifier();
  }

  asyncCall(start) {
    const callee = this.identifier();
    this.next();
    const list = this.within(true, this.inGenerator, () => this.arguments());
    if (this.is("=>") && !this.tok.nl) return this.arrow(start, list.map((item) => this.toPattern(item)), true, false);
    return this.node("CallExpression", start, { callee, arguments: list, optional: false });
  }

  newExpression(start) {
    const meta = this.identifier();
    if (this.eat(".")) {
      const property = this.identifier();
      return this.node("MetaProperty", start, { meta, property });
    }
    const at = this.tok.start;
    const callee = this.subscripts(this.primary(), at, true);
    const list = this.eat("(") ? this.arguments() : [];
    return this.node("NewExpression", start, { callee, arguments: list });
  }

  importExpression(start) {
    const meta = this.identifier();
    if (this.eat(".")) {
      const property = this.identifier();
      return this.node("MetaProperty", start, { meta, property });
    }
    this.expect("(");
    const source = this.assignment();
    let options = null;
    if (this.eat(",") && !this.is(")")) {
      options = this.assignment();
      this.eat(",");
    }
    this.expect(")");
    return this.node("ImportExpression", start, { source, options });
  }

  parenthesized() {
    const start = this.tok.start;
    this.next();
    const list = [];
    const from = this.tok.start;
    let trailing = false;
    let rest = false;
    let to = from;
    while (!this.eat(")")) {
      const at = this.tok.start;
      if (this.eat("...")) {
        const argument = this.bindingAtom();
        list.push(this.node("RestElement", at, { argument }));
        rest = true;
      } else list.push(this.assignment());
      to = this.lastEnd;
      trailing = false;
      if (!this.is(")")) {
        this.expect(",");
        trailing = true;
      }
    }
    if (this.is("=>") && !this.tok.nl) return this.arrow(start, list.map((item) => this.toPattern(item)), false, false);
    if (!list.length || rest || trailing) this.fail("Expected \"=>\"");
    if (list.length === 1) return list[0];
    return this.node("SequenceExpression", from, { expressions: list }, to);
  }

  arrayLiteral() {
    const start = this.tok.start;
    this.next();
    const elements = [];
    while (!this.eat("]")) {
      if (this.eat(",")) {
        elements.push(null);
        continue;
      }
      elements.push(this.spreadable());
      if (!this.is("]")) this.expect(",");
    }
    return this.node("ArrayExpression", start, { elements });
  }

  objectLiteral() {
    const start = this.tok.start;
    this.next();
    const properties = [];
    while (!this.eat("}")) {
      properties.push(this.property());
      if (!this.is("}")) this.expect(",");
    }
    return this.node("ObjectExpression", start, { properties });
  }

  property() {
    const start = this.tok.start;
    if (this.eat("...")) {
      const argument = this.assignment();
      return this.node("SpreadElement", start, { argument });
    }
    const isAsync = this.is("async") && !["(", ":", ",", "}", "="].includes(this.peek().value) && this.eat("async");
    let generator = this.eat("*");
    let kind = "init";
    if (!isAsync && !generator && (this.is("get") || this.is("set")) && !["(", ":", ",", "}", "="].includes(this.peek().value)) {
      kind = this.tok.value;
      this.next();
    }
    const plain = this.tok.type === "name";
    const { key, computed } = this.propertyKey();
    let value;
    let method = false;
    let shorthand = false;
    if (kind !== "init" || this.is("(")) {
      method = kind === "init";
      const at = this.tok.start;
      const rest = this.functionRest(isAsync, generator);
      value = this.node("FunctionExpression", at, { id: null, expression: false, generator, async: isAsync, ...rest });
    } else if (this.eat(":")) value = this.assignment();
    else {
      if (!plain || computed) this.fail("Expected \":\"");
      shorthand = true;
      value = { ...key };
      if (this.eat("=")) value = this.node("AssignmentPattern", start, { left: value, right: this.assignment() });
    }
    return this.node("Property", start, { method, shorthand, computed, key, kind, value });
  }

  toPattern(node) {
    switch (node.type) {
      case "ObjectExpression":
        node.type = "ObjectPattern";
        for (const property of node.properties) {
          if (property.type === "SpreadElement") this.toPattern(property);
          else property.value = this.toPattern(property.value);
        }
        break;
      case "ArrayExpression":
        node.type = "ArrayPattern";
        node.elements = node.elements.map((item) => item && this.toPattern(item));
        break;
      case "SpreadElement":
        node.type = "RestElement";
        node.argument = this.toPattern(node.argument);
        break;
      case "AssignmentExpression":
        node.type = "AssignmentPattern";
        delete node.operator;
        node.left = this.toPattern(node.left);
        break;
      default:
        break;
    }
    return node;
  }
}

export function parseSource(input) {
  return new Parser(input).program();
}
