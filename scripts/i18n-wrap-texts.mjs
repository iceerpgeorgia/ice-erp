#!/usr/bin/env node
// Wraps the English UI texts of client components in lt() (lib/i18n/client.tsx) so they follow the
// app language, and lists the texts that have no Georgian yet in lib/i18n/ui-texts.ts.
//
//   node scripts/i18n-wrap-texts.mjs [--write] [--missing out.json] [paths…]   (default paths: app components)
//
// What it wraps (only in client files: 'use client', or using React hooks / onClick):
//   - JSX text:                      <Button>Save changes</Button>      -> {lt('Save changes')}
//   - text attributes:               placeholder / title / aria-label / alt / searchPlaceholder / emptyText …
//   - string literals shown in JSX:  {busy ? 'Saving...' : 'Save'}
//   - messages:                      alert / confirm / appAlert / appConfirm / toast(...) and window.alert …
//     a template literal becomes lt('Failed: {v0}', { v0: x }).
//   - texts kept in data, where they are shown: {opt.label} / {item.title} / {description} ->
//     {ltx(…)}; the texts of `label|title|description: '…'` in object literals are listed for
//     translation (the data itself stays English).
// Server components (no 'use client', no hooks) cannot call lt(): their JSX text becomes <LT en="…" />.
// A text counts as UI text when it has a Latin word of 2+ letters with a lower-case letter, and
// does not look like code, a URL or a CSS class. Texts already inside lt()/t()/tx() are left alone.

import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const args = process.argv.slice(2);
const write = args.includes('--write');
const missingIdx = args.indexOf('--missing');
const missingOut = missingIdx >= 0 ? args[missingIdx + 1] : null;
const roots = args.filter((a, i) => !a.startsWith('--') && (missingIdx < 0 || i !== missingIdx + 1));
if (roots.length === 0) roots.push('app', 'components');

const TEXT_ATTRS = new Set([
  'placeholder', 'title', 'aria-label', 'alt', 'searchPlaceholder', 'emptyText', 'emptyMessage',
  'noResultsText', 'loadingText', 'confirmText', 'cancelText', 'helperText', 'tooltip',
]);
const MESSAGE_CALLS = new Set(['alert', 'confirm', 'appAlert', 'appConfirm', 'prompt']);
const TOAST_METHODS = new Set(['success', 'error', 'info', 'warning', 'message', 'loading']);
// single lower-case words between values in JSX text ("{a} to {b} of {n} records"): isUiText skips
// them as identifiers, so these are wrapped explicitly (JSX text only).
const JSX_WORDS = new Set(('of records to payment users empty payments waybill job manual lift modules attachments term ' +
  'filtered transactions transaction selected batches columns rules result entries more and project deactivate delete ' +
  'ledger unbind bank member total but income subtotal shares inactive members sent rows ticked').split(' '));
// data fields shown as text: {opt.label} / {item.title} / {description} -> ltx(...)
const DATA_TEXT_PROPS = new Set(['label', 'title', 'description']);
const SKIP_ELEMENTS = new Set(['code', 'pre', 'ColumnName', 'T', 'style', 'script']);

function isUiText(s) {
  const t = s.trim();
  if (t.length < 2) return false;
  if (!/[a-z]/.test(t)) return false; // needs a lower-case Latin letter (skips "USD", "N/A", "#")
  if (!/[A-Za-z]{2,}/.test(t)) return false;
  if (/[Ⴀ-ჿ]/.test(t)) return false; // already Georgian
  if (/^(https?:|\/|\.\/|#|@|\w+:\/\/)/.test(t)) return false;
  if (/^[\w-]+(\.[\w-]+)+$/.test(t)) return false; // file.ext, a.b.c keys
  if (/^[a-z0-9_]+$/.test(t)) return false; // identifiers
  if (/^[a-z][a-zA-Z0-9]*$/.test(t) && /[A-Z]/.test(t)) return false; // camelCase
  if (/^(?:[a-z0-9-]+:)?[a-z]+-[a-z0-9-[\]/.]+(\s+(?:[a-z0-9-]+:)?[a-z]+-[a-z0-9-[\]/.]+)*$/.test(t)) return false; // css classes
  if (/[{}<>=;]/.test(t)) return false;
  return true;
}

const norm = (s) => s.replace(/\s+/g, ' ').trim();
const q = (s) =>
  "'" +
  s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t') +
  "'";

function walk(dir, out) {
  const st = fs.statSync(dir);
  if (st.isFile()) {
    if (/\.tsx$/.test(dir) && !/backup/i.test(dir)) out.push(dir);
    return out;
  }
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = path.join(dir, name);
    if (p.split(path.sep).includes('ui')) continue; // shadcn primitives
    walk(p, out);
  }
  return out;
}

function insideLt(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (ts.isCallExpression(p)) {
      const callee = p.expression.getText();
      if (['lt', 'ltx', 't', 'tx', 'tStatic', 'colLabel', 'useColumnLabel'].includes(callee)) return true;
    }
    if (ts.isJsxElement(p) || ts.isJsxSelfClosingElement(p)) {
      const tag = (ts.isJsxElement(p) ? p.openingElement.tagName : p.tagName).getText();
      if (SKIP_ELEMENTS.has(tag)) return true;
    }
  }
  return false;
}

/** lt(...) source for a string or no-substitution template; for templates with ${} builds vars. */
function ltFor(node, sf) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    if (!isUiText(node.text)) return null;
    return { code: `lt(${q(node.text)})`, text: node.text };
  }
  if (ts.isTemplateExpression(node)) {
    let text = node.head.text;
    const vars = [];
    node.templateSpans.forEach((span, i) => {
      text += `{v${i}}` + span.literal.text;
      vars.push(`v${i}: ${span.expression.getText(sf)}`);
    });
    const plain = text.replace(/\{v\d+\}/g, '');
    // a count phrase ("{v0} job{v1}", "{v0} payments") is UI text even with one lower-case word
    const countPhrase = /\{v\d+\} [a-z]/.test(text) && /^[a-z]{3,}( [a-z]+)*$/.test(plain.trim());
    if (!isUiText(plain) && !countPhrase) return null;
    return { code: `lt(${q(text)}, { ${vars.join(', ')} })`, text };
  }
  return null;
}

function processFile(file, found) {
  const src = fs.readFileSync(file, 'utf8');
  // Client modules only: 'use client', or a component that uses React hooks /
  // click handlers (imported by a client file, so it runs in the browser).
  const isClient = /^\s*(['"])use client\1/.test(src) || /\buse(State|Effect|Memo|Callback|Ref)\(|\bonClick=/.test(src);
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const edits = [];
  const used = new Set();
  if (!isClient) return processServerFile(file, src, sf, found);
  const add = (start, end, code, text) => {
    used.add(code.includes('ltx(') ? 'ltx' : 'lt');
    if (process.env.I18N_TRACE && text === process.env.I18N_TRACE) console.log('TRACE', file, sf.getLineAndCharacterOfPosition(start).line + 1);
    edits.push({ start, end, code });
    found.add(text);
  };

  const visit = (node) => {
    // JSX text
    if (ts.isJsxText(node) && !insideLt(node)) {
      const raw = node.getFullText(sf);
      const text = norm(raw);
      if (text && (isUiText(text) || JSX_WORDS.has(text)) && !raw.includes('&')) {
        const lead = raw.match(/^\s*/)[0].length;
        const trail = raw.match(/\s*$/)[0].length;
        const start = node.getFullStart() + lead;
        const end = node.getEnd() - trail;
        // keep a single space where the text touched an expression on the same line
        const before = /[ \t]$/.test(raw.slice(0, lead)) && !raw.slice(0, lead).includes('\n') ? "{' '}" : '';
        const after = /^[ \t]/.test(raw.slice(raw.length - trail)) && !raw.slice(raw.length - trail).includes('\n') ? "{' '}" : '';
        add(start - (before ? 1 : 0), end + (after ? 1 : 0), `${before}{lt(${q(text)})}${after}`, text);
      }
    }
    // text attributes
    if (ts.isJsxAttribute(node) && TEXT_ATTRS.has(node.name.getText(sf)) && node.initializer && !insideLt(node)) {
      const init = node.initializer;
      if (ts.isStringLiteral(init) && isUiText(init.text)) {
        add(init.getStart(sf), init.getEnd(), `{lt(${q(init.text)})}`, init.text);
      } else if (ts.isJsxExpression(init) && init.expression) {
        wrapExpr(init.expression);
      }
    }
    // {cond ? 'A' : 'B'} / {'Text'} as JSX children
    if (ts.isJsxExpression(node) && node.expression && ts.isJsxElement(node.parent) && !insideLt(node)) {
      wrapExpr(node.expression);
    }
    // {opt.label} shown as a JSX child -> {ltx(opt.label)}
    if (
      ts.isJsxExpression(node) && node.expression && ts.isJsxElement(node.parent) && !insideLt(node) &&
      ((ts.isPropertyAccessExpression(node.expression) && DATA_TEXT_PROPS.has(node.expression.name.text)) ||
        (ts.isIdentifier(node.expression) && DATA_TEXT_PROPS.has(node.expression.text)))
    ) {
      const e = node.expression;
      edits.push({ start: e.getStart(sf), end: e.getEnd(), code: `ltx(${e.getText(sf)})` });
      used.add('ltx');
    }
    // label: 'Text' in data: list the text for translation (only the strings, no edit)
    if (ts.isPropertyAssignment(node) && DATA_TEXT_PROPS.has(node.name.getText(sf)) && ts.isStringLiteralLike(node.initializer) && isUiText(node.initializer.text)) {
      labels.add(node.initializer.text);
    }
    // texts already wrapped count for the missing list
    if (ts.isCallExpression(node) && node.expression.getText(sf) === 'lt' && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
      found.add(node.arguments[0].text);
    }
    // messages
    if (ts.isCallExpression(node) && !insideLt(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? `${callee.expression.getText(sf)}.${callee.name.text}`
          : '';
      const isMessage =
        MESSAGE_CALLS.has(name) ||
        ['window.alert', 'window.confirm', 'window.prompt'].includes(name) ||
        name === 'toast' ||
        (name.startsWith('toast.') && TOAST_METHODS.has(name.slice(6)));
      if (isMessage && node.arguments.length > 0) {
        const arg = node.arguments[0];
        if (ts.isObjectLiteralExpression(arg)) {
          for (const prop of arg.properties) {
            if (ts.isPropertyAssignment(prop) && ['title', 'message', 'description', 'confirmText', 'cancelText', 'confirmLabel', 'cancelLabel'].includes(prop.name.getText(sf))) {
              wrapExpr(prop.initializer);
            }
          }
        } else {
          wrapExpr(arg);
        }
        if (name.startsWith('toast') && node.arguments[1] && ts.isObjectLiteralExpression(node.arguments[1])) {
          for (const prop of node.arguments[1].properties) {
            if (ts.isPropertyAssignment(prop) && prop.name.getText(sf) === 'description') wrapExpr(prop.initializer);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };

  const wrapExpr = (expr) => {
    if (ts.isParenthesizedExpression(expr)) return wrapExpr(expr.expression);
    if (ts.isConditionalExpression(expr)) {
      wrapExpr(expr.whenTrue);
      wrapExpr(expr.whenFalse);
      return;
    }
    if (ts.isBinaryExpression(expr) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(expr.operatorToken.kind)) {
      wrapExpr(expr.right);
      return;
    }
    if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      wrapExpr(expr.left);
      wrapExpr(expr.right);
      return;
    }
    const r = ltFor(expr, sf);
    if (r) add(expr.getStart(sf), expr.getEnd(), r.code, r.text);
  };

  visit(sf);
  if (edits.length === 0) return { file, count: 0 };

  // apply from the end, dropping overlaps
  edits.sort((a, b) => b.start - a.start);
  let out = src;
  let lastStart = Infinity;
  let count = 0;
  for (const e of edits) {
    if (e.end > lastStart) continue;
    out = out.slice(0, e.start) + e.code + out.slice(e.end);
    lastStart = e.start;
    count += 1;
  }

  // import lt / ltx
  const importRe = /import\s*\{([^}]*)\}\s*from\s*['"]@\/lib\/i18n\/client['"];?/;
  const m = out.match(importRe);
  const names = [...used].sort();
  if (m) {
    const missingNames = names.filter((n) => !new RegExp(`\\b${n}\\b`).test(m[1]));
    if (missingNames.length) out = out.replace(importRe, `import {${m[1].replace(/\s*$/, '')}, ${missingNames.join(', ')} } from '@/lib/i18n/client';`);
  } else {
    const lines = out.split('\n');
    let idx = -1;
    let inImport = false;
    for (let i = 0; i < lines.length; i += 1) {
      if (/^import\s/.test(lines[i])) inImport = true;
      if (inImport && /;\s*$|from\s+['"][^'"]+['"]\s*$/.test(lines[i])) {
        idx = i;
        inImport = false;
      }
      if (!inImport && i > idx + 1 && idx >= 0 && lines[i].trim() && !/^import\s/.test(lines[i])) break;
    }
    if (idx < 0) idx = lines.findIndex((l) => /^\s*(['"])use (client|server)/.test(l)); // no imports: after the directive
    lines.splice(idx + 1, 0, `import { ${names.join(', ')} } from '@/lib/i18n/client';`);
    out = lines.join('\n');
  }
  if (write) fs.writeFileSync(file, out);
  return { file, count };
}

/** Server components cannot call lt(): their JSX text becomes <LT en="…" /> (a client component). */
function processServerFile(file, src, sf, found) {
  if (!/\.tsx$/.test(file) || /route\.tsx$/.test(file)) return null;
  const edits = [];
  const visit = (node) => {
    if (ts.isJsxText(node) && !insideLt(node)) {
      const raw = node.getFullText(sf);
      const text = norm(raw);
      if (text && (isUiText(text) || JSX_WORDS.has(text)) && !raw.includes('&')) {
        const lead = raw.match(/^\s*/)[0].length;
        const trail = raw.match(/\s*$/)[0].length;
        const start = node.getFullStart() + lead;
        const end = node.getEnd() - trail;
        const before = /[ \t]$/.test(raw.slice(0, lead)) && !raw.slice(0, lead).includes('\n') ? "{' '}" : '';
        const after = /^[ \t]/.test(raw.slice(raw.length - trail)) && !raw.slice(raw.length - trail).includes('\n') ? "{' '}" : '';
        edits.push({ start: start - (before ? 1 : 0), end: end + (after ? 1 : 0), code: `${before}<LT en={${q(text)}} />${after}` });
        found.add(text);
      }
    }
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(sf) === 'LT') {
      const a = node.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === 'en');
      const init = a && a.initializer;
      const lit = init && (ts.isStringLiteral(init) ? init : ts.isJsxExpression(init) && init.expression && ts.isStringLiteralLike(init.expression) ? init.expression : null);
      if (lit) found.add(lit.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (edits.length === 0) return { file, count: 0 };
  edits.sort((a, b) => b.start - a.start);
  let out = src;
  for (const e of edits) out = out.slice(0, e.start) + e.code + out.slice(e.end);
  const importRe = /import\s*\{([^}]*)\}\s*from\s*['"]@\/lib\/i18n\/client['"];?/;
  const m = out.match(importRe);
  if (m) {
    if (!/\bLT\b/.test(m[1])) out = out.replace(importRe, `import {${m[1].replace(/\s*$/, '')}, LT } from '@/lib/i18n/client';`);
  } else {
    const lines = out.split('\n');
    let idx = -1;
    for (let i = 0; i < lines.length; i += 1) if (/^import\s/.test(lines[i]) || /from\s+['"][^'"]+['"];?\s*$/.test(lines[i])) idx = i;
    if (idx < 0) idx = lines.findIndex((l) => /^\s*(['"])use (client|server)/.test(l)); // no imports: after the directive
    lines.splice(idx + 1, 0, "import { LT } from '@/lib/i18n/client';");
    out = lines.join('\n');
  }
  if (write) fs.writeFileSync(file, out);
  return { file, count: edits.length };
}

const files = roots.flatMap((r) => walk(r, []));
const found = new Set();
const labels = new Set();
let total = 0;
for (const f of files) {
  const res = processFile(f, found);
  if (res && res.count) {
    total += res.count;
    console.log(`${String(res.count).padStart(4)}  ${f}`);
  }
}

// texts still without Georgian
const uiSrc = fs.readFileSync('lib/i18n/ui-texts.ts', 'utf8');
const known = new Set();
for (const m of uiSrc.matchAll(/^\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\s*:/gm)) known.add(eval(m[1]));
// data labels that are grid column names already have Georgian (lib/i18n/columns.ts, via ltx)
const colSrc = fs.readFileSync('lib/i18n/columns.ts', 'utf8');
for (const m of colSrc.matchAll(/^\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\s*:/gm)) known.add(eval(m[1]));
for (const l of labels) found.add(l);
const missing = [...found].filter((t) => !known.has(t)).sort();
console.log(`\n${total} texts wrapped${write ? '' : ' (dry run)'}; ${found.size} distinct; ${missing.length} without Georgian.`);
if (missingOut) fs.writeFileSync(missingOut, JSON.stringify(missing, null, 1));
