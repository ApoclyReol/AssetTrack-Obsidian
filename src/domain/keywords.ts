import type { Transaction } from "../types/transactions";

type Fields = Pick<Transaction, "product" | "counterparty" | "unified_product_name">;
type Scope = "product" | "counterparty" | "project";
type Word = { scope?: Scope; value: string; exclude: boolean };
type Expression =
  | { kind: "word"; word: Word }
  | { kind: "and" | "or"; parts: Expression[] };

export type KeywordIssue = "required" | "term" | "operator" | "parenthesis" | "depth" | "limit";

export type KeywordExpression =
  | { issue: KeywordIssue }
  | { text: string; key: string; score: (row: Fields) => number | null; branches: Word[][] };

const SCOPE_LABELS = { product: "商品", counterparty: "交易对方", project: "项目" } as const;
const SCOPES = new Map<string, Scope>([["商品:", "product"], ["交易对方:", "counterparty"], ["项目:", "project"]]);
const RESERVED = new Set(["AND", "OR", "NOT", "(", ")"]);

function folded(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase("zh-CN").replace(/\s+/gu, " ");
}

function literal(value: string): string {
  return /[()"|]|(?:^|\s)(?:AND|OR|NOT)(?=\s|$)|^(?:商品|交易对方|项目):/iu.test(value)
    ? JSON.stringify(value) : value;
}

function displayWord(word: Word): string {
  if (word.scope) return `${SCOPE_LABELS[word.scope]}:${JSON.stringify(word.value)}`;
  return literal(word.value);
}

class KeywordSyntaxError extends Error {
  constructor(readonly issue: KeywordIssue) { super(issue); }
}

function parse(input: string): Expression {
  const tokens = input.normalize("NFKC").match(/"(?:[^"\\]|\\.)*"|[()]|(?:商品|交易对方|项目):|[^\s()"]+|"/gu) ?? [];
  let index = 0;
  let terms = 0;
  const peek = () => tokens[index]?.toUpperCase();
  const fail = (issue: KeywordIssue): never => { throw new KeywordSyntaxError(issue); };
  const take = (token: string) => {
    if (peek() !== token) return false;
    index++;
    return true;
  };
  const scopeOf = (token: string | undefined) => SCOPES.get(token ?? "");

  function word(exclude: boolean): Expression {
    const scope = scopeOf(tokens[index]);
    if (scope) index++;
    const first = tokens[index];
    if (!first || RESERVED.has(peek()) || scopeOf(first)) return fail("term");
    let parts: string[];
    if (first.startsWith('"')) {
      if (first.length < 2) return fail("term");
      try {
        parts = [JSON.parse(first) as string];
      } catch {
        return fail("term");
      }
      index++;
    } else {
      parts = [];
      while (tokens[index] && !RESERVED.has(peek()) && !scopeOf(tokens[index]) && !tokens[index].startsWith('"')) {
        parts.push(tokens[index++]);
      }
    }
    const value = folded(parts.join(" "));
    if (!value) return fail("term");
    if (++terms > 8) return fail("limit");
    return { kind: "word", word: { scope, value, exclude } };
  }

  function atom(depth: number): Expression {
    if (!take("(")) return word(false);
    if (depth > 0) return fail("depth");
    const enclosed = clauses(depth + 1);
    if (!take(")")) return fail("parenthesis");
    return enclosed;
  }

  function chain(depth: number): Expression {
    const parts = [atom(depth)];
    while (take("AND")) parts.push(take("NOT") ? word(true) : atom(depth));
    return parts.length === 1 ? parts[0] : { kind: "and", parts };
  }

  function clauses(depth: number): Expression {
    const parts = [chain(depth)];
    while (take("OR")) parts.push(chain(depth));
    return parts.length === 1 ? parts[0] : { kind: "or", parts };
  }

  if (!tokens.length) return fail("required");
  const tree = clauses(0);
  if (index !== tokens.length) return fail(peek() === ")" ? "parenthesis" : "operator");
  return tree;
}

function format(tree: Expression): string {
  if (tree.kind === "word") return (tree.word.exclude ? "NOT " : "") + displayWord(tree.word);
  return tree.parts.map(part => tree.kind === "and" && part.kind === "or"
    ? `(${format(part)})` : format(part)).join(tree.kind === "and" ? " AND " : " OR ");
}

function routes(tree: Expression): Word[][] {
  if (tree.kind === "word") return [[tree.word]];
  if (tree.kind === "or") return tree.parts.flatMap(routes);
  return tree.parts.map(routes).reduce<Word[][]>(
    (current, next) => current.flatMap(left => next.map(right => [...left, ...right])), [[]]
  );
}

function wordKey(word: Word): string {
  return JSON.stringify([word.scope ?? "", word.value, word.exclude]);
}

export function compileKeyword(input: string): KeywordExpression {
  let tree: Expression;
  try {
    tree = parse(input);
  } catch (error) {
    if (error instanceof KeywordSyntaxError) return { issue: error.issue };
    throw error;
  }
  const branches = routes(tree).map(branch => [...new Map(branch.map(word => [wordKey(word), word])).values()]);
  const weights = branches.map(branch => branch.reduce((length, word) => length + (word.exclude ? 0 : Array.from(word.value).length), 0));
  const keys = [...new Set(branches.map(branch => JSON.stringify(branch.map(wordKey).sort())))].sort();
  return {
    text: format(tree), key: JSON.stringify(keys), branches,
    score: (row) => {
      const fields = {
        product: folded(row.product), counterparty: folded(row.counterparty ?? ""), project: folded(row.unified_product_name ?? "")
      };
      let score: number | null = null;
      for (const [index, branch] of branches.entries()) {
        if (!branch.every(word => {
          const found = word.scope ? fields[word.scope].includes(word.value)
            : fields.product.includes(word.value) || fields.counterparty.includes(word.value);
          return found !== word.exclude;
        })) continue;
        score = Math.max(score ?? 0, weights[index]);
      }
      return score;
    }
  };
}

export function keywordKey(value: string): string {
  const compiled = compileKeyword(value);
  return "key" in compiled ? compiled.key : "";
}

export function keywordFields(value: string): { product: string; counterparty: string; match_scope: "product" | "merchant_product" } {
  const compiled = compileKeyword(value);
  const words = "branches" in compiled && compiled.branches.length === 1 ? compiled.branches[0] : [];
  const product = words.find(word => word.scope === "product" && !word.exclude);
  const counterparty = words.find(word => word.scope === "counterparty" && !word.exclude);
  return words.length === 2 && product && counterparty
    ? { product: product.value, counterparty: counterparty.value, match_scope: "merchant_product" }
    : { product: value, counterparty: "", match_scope: "product" };
}

export function composeKeyword(product: string, counterparty: string): string {
  const item = folded(product);
  const party = folded(counterparty);
  if (item && party) return `${displayWord({ scope: "product", value: item, exclude: false })} AND ${displayWord({ scope: "counterparty", value: party, exclude: false })}`;
  return literal(item || party);
}

export function convertLegacyKeyword(value: string): string {
  const [product = "", counterparty = ""] = value.split(/[｜|]/u);
  return composeKeyword(product, counterparty);
}

/** Rename whole terms only, preserving scopes, operators and grouping. */
export function keywordRenameImpact(
  input: string,
  scope: "product" | "counterparty",
  names: readonly string[],
  target: string
): { replacement: string | null; shared: boolean } | null {
  const normalizedTarget = folded(target);
  const sources = [...new Set(names.map(folded).filter(name => name && name !== normalizedTarget))];
  if (!sources.length || !normalizedTarget) return null;
  let tree: Expression;
  try {
    tree = parse(input);
  } catch (error) {
    if (error instanceof KeywordSyntaxError) return null;
    throw error;
  }
  let exact = false;
  let partial = false;
  let shared = false;
  function transform(node: Expression): Expression {
    if (node.kind !== "word") return { ...node, parts: node.parts.map(transform) };
    const { word } = node;
    if (word.scope && word.scope !== scope) return node;
    if (sources.includes(word.value)) {
      exact = true;
      shared ||= !word.scope;
      return { kind: "word", word: { ...word, value: normalizedTarget } };
    }
    if (sources.some(name => name.includes(word.value) || word.value.includes(name))) partial = true;
    return node;
  }
  const transformed = transform(tree);
  if (!exact && !partial) return null;
  return { replacement: partial ? null : format(transformed), shared };
}
