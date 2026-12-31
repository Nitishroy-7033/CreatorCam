// Run with: npm test
//
// React must meet the same hooks, in the same order, each time it draws a component. A hook below an early `return`,
// or inside an `if` or a loop, breaks that: one drawing has more hooks than the one before, and React stops the app.
// The camera screen did this. Every new install closed at the moment the camera permission was given.
// The project has no ESLint, so this file does the work of its rule "rules-of-hooks" for the two cases above.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import ts from 'typescript';

const isFunction = (node) => ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node);

/** 'useState' for the call of a hook, '' for every other call. */
function hookOf(call) {
  const callee = call.expression;
  const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
  return /^use[A-Z0-9]/.test(name) ? name : '';
}

/** The name of a component or of a hook of ours, '' for every other function. Only these call hooks. */
function ownerOf(fn) {
  let name = fn.name && ts.isIdentifier(fn.name) ? fn.name.text : '';
  const holder = fn.parent;
  if (!name && ts.isVariableDeclaration(holder) && ts.isIdentifier(holder.name)) name = holder.name.text;
  // const Row = memo(function (props) { ... })
  if (!name && ts.isCallExpression(holder) && ts.isVariableDeclaration(holder.parent) && ts.isIdentifier(holder.parent.name)) name = holder.parent.name.text;
  return /^([A-Z]|use[A-Z0-9])/.test(name) ? name : '';
}

/** True for code whose parts do not always run: `if`, `a ? b : c`, `a && b`, `switch`, `try` and the loops. */
const branches = (node) =>
  ts.isIfStatement(node) || ts.isConditionalExpression(node) || ts.isSwitchStatement(node) || ts.isTryStatement(node) || ts.isIterationStatement(node, false) ||
  (ts.isBinaryExpression(node) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind));

/** The part of such code that does always run: the test of an `if`, the left side of `a && b`, the body of a `try`. */
const alwaysRuns = (node, part) =>
  (ts.isIfStatement(node) && part === node.expression) || (ts.isConditionalExpression(node) && part === node.condition) ||
  (ts.isSwitchStatement(node) && part === node.expression) || (ts.isTryStatement(node) && part === node.tryBlock) ||
  (ts.isBinaryExpression(node) && part === node.left);

/** Every hook in `text` that does not run on each drawing, as 'file:line  what is wrong'. */
function wrongHooks(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const line = (node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const found = [];

  // Looks at the code of one component, and not at the functions inside it: those run later, when they are called.
  function look(owner, node, state) {
    if (isFunction(node)) return;
    if (ts.isReturnStatement(node) && state.inside) state.returned ??= node;
    if (ts.isCallExpression(node) && hookOf(node)) {
      if (state.branch) found.push(`${file}:${line(node)}  ${hookOf(node)} in ${owner} is inside a condition or a loop`);
      else if (state.returned) found.push(`${file}:${line(node)}  ${hookOf(node)} in ${owner} is below the early return of line ${line(state.returned)}`);
    }
    ts.forEachChild(node, (part) => {
      const before = { branch: state.branch, inside: state.inside };
      if (branches(node) && !alwaysRuns(node, part)) state.branch = true;
      state.inside = true;
      look(owner, part, state);
      Object.assign(state, before);
    });
  }

  function visit(node) {
    const owner = isFunction(node) && node.body ? ownerOf(node) : '';
    if (owner) {
      // `inside` is false for the statements of the component itself. A `return` there is its end, not an early return.
      const state = { branch: false, inside: false, returned: undefined };
      if (ts.isBlock(node.body)) for (const statement of node.body.statements) look(owner, statement, state);
      else look(owner, node.body, state);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return found;
}

/** Every .ts and .tsx file below a folder. */
function filesOf(folder) {
  return readdirSync(folder).flatMap((name) => {
    const path = `${folder}/${name}`;
    if (statSync(path).isDirectory()) return filesOf(path);
    return /\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

test('the check finds a hook below an early return', () => {
  const wrong = wrongHooks('a.tsx', 'function Screen({ allowed }) {\n  const [n] = useState(0);\n  if (!allowed) return null;\n  useEffect(() => {}, []);\n  return n;\n}');
  assert.deepEqual(wrong, ['a.tsx:4  useEffect in Screen is below the early return of line 3']);
});

test('the check finds a hook inside a condition or a loop', () => {
  assert.equal(wrongHooks('a.tsx', 'const Row = (p) => {\n  if (p.on) useEffect(() => {}, []);\n  return null;\n};').length, 1);
  assert.equal(wrongHooks('a.tsx', 'function useThing(on) {\n  return on && useMemo(() => 1, []);\n}').length, 1);
  assert.equal(wrongHooks('a.tsx', 'function List(p) {\n  for (const row of p.rows) useRow(row);\n  return null;\n}').length, 1);
});

test('the check leaves correct code alone', () => {
  const fine = [
    // A return inside an effect belongs to the effect.
    'function Screen() {\n  useEffect(() => {\n    if (!x) return;\n    go();\n  }, []);\n  return null;\n}',
    // Hooks in the value of the last return always run.
    'function useEditor() {\n  const save = useCallback(() => {}, []);\n  return { save, undo: useCallback(() => {}, []) };\n}',
    // The test of an `if` always runs. So does the left side of `a && b`.
    'function Screen() {\n  if (useOnAir()) go();\n  const on = useOnAir() && ready;\n  return on;\n}',
    // A function that is not a component and not a hook is not drawn by React.
    'function helper(on) {\n  if (!on) return 0;\n  return useless(1);\n}',
    // An early return below every hook is correct.
    'function Screen({ allowed }) {\n  const obs = useObs();\n  if (!allowed) return null;\n  return obs;\n}',
  ];
  for (const text of fine) assert.deepEqual(wrongHooks('a.tsx', text), []);
});

test('every hook of the app runs on each drawing', () => {
  const root = join(import.meta.dirname, '..').replace(/\\/g, '/');
  const files = [...filesOf(`${root}/src`), `${root}/App.tsx`];
  assert.ok(files.length > 100, 'the files of the app were not found');
  const wrong = files.flatMap((path) => wrongHooks(path.slice(root.length + 1), readFileSync(path, 'utf8')));
  assert.deepEqual(wrong, []);
});
