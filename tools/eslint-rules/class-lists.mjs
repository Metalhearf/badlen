/**
 * Reading Tailwind class lists off the syntax tree.
 *
 * The rules beside this file used to be vitest files that read `src/` as text. Text cannot
 * tell a class list from a comment quoting one, nor `'x'` from `"x"`, and both cost this
 * repo a green run over a broken product. A visitor over string literals has neither
 * problem: a comment is not a node, and a quote is not part of a value.
 */

/** Every literal string inside a node: plain strings and the fixed parts of a template. */
export function literals(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  const t = node.type;
  if (t === 'Literal' && typeof node.value === 'string') out.push(node);
  else if (t === 'TemplateLiteral') out.push(...node.quasis);
  else if (t === 'JSXExpressionContainer') literals(node.expression, out);
  else if (t === 'CallExpression') for (const a of node.arguments) literals(a, out);
  else if (t === 'ArrayExpression') for (const e of node.elements) literals(e, out);
  else if (t === 'ObjectExpression') for (const p of node.properties) literals(p.key, out);
  else if (t === 'ConditionalExpression') {
    literals(node.consequent, out);
    literals(node.alternate, out);
  } else if (t === 'LogicalExpression' || t === 'BinaryExpression') {
    literals(node.left, out);
    literals(node.right, out);
  }
  return out;
}

/** The text a literal node carries, whichever of the two shapes it is. */
export function text(node) {
  return node.type === 'TemplateElement' ? (node.value.cooked ?? node.value.raw) : node.value;
}

/**
 * A utility split into its variant run and its base, on the colons Tailwind reads as
 * separators. A colon inside brackets is part of an arbitrary value (`supports-[display:grid]:`,
 * `bg-[url(a:b)]`) and never a separator, which is why this is not a `split(':')`.
 */
export function split(utility) {
  let depth = 0;
  let last = -1;
  for (let i = 0; i < utility.length; i += 1) {
    const c = utility[i];
    if (c === '[' || c === '(') depth += 1;
    else if (c === ']' || c === ')') depth -= 1;
    else if (c === ':' && depth === 0) last = i;
  }
  return last < 0
    ? { variants: '', base: utility }
    : { variants: utility.slice(0, last + 1), base: utility.slice(last + 1) };
}

/** A class list split into its utilities, each one still carrying its variant run. */
export function utilities(value) {
  return value.split(/\s+/).filter(Boolean);
}
