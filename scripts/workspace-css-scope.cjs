'use strict';
// Conservative scope-only preflight for the two removable Workspace sheets.
// Not a general CSS parser: unsupported constructs require manual review.
// The CSS compiler remains responsible for syntax and browser compatibility.
function validateWorkspaceScope(css, name) {
  const stack = [];
  let header = '', members = [], quote = '', parens = 0, brackets = 0, selectors = 0, rules = 0;
  const fail = message => { throw new Error(name + ': ' + message); };
  const inRule = () => stack[stack.length - 1] === 'rule';
  const reset = () => { header = ''; members = []; };
  const add = value => { if (!inRule()) header += value; };
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (quote) {
      add(c);
      if (c === '\\') {
        if (++i >= css.length) fail('unterminated escape');
        add(css[i]);
      } else if (c === quote) quote = '';
      continue;
    }
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end < 0) fail('unterminated comment');
      add(' ');
      i = end + 1;
      continue;
    }
    if (c === '\\') {
      if (++i >= css.length) fail('unterminated escape');
      add('\\' + css[i]);
      continue;
    }
    if (c === '"' || c === "'") { quote = c; add(c); continue; }
    if (c === '(') parens++;
    else if (c === ')') { if (--parens < 0) fail('unbalanced parentheses'); }
    else if (c === '[') brackets++;
    else if (c === ']') { if (--brackets < 0) fail('unbalanced brackets'); }
    if (parens || brackets || c === ')' || c === ']') { add(c); continue; }
    if (c === '{') {
      if (inRule()) fail('nested rule or brace-valued declaration needs review');
      const first = (members[0] ?? header).trim();
      if (/^@media(?=\s|\()/i.test(first) || (!members.length && /^@supports(?=\s|\()/i.test(first))) stack.push('group');
      else {
        for (const selector of [...members, header]) {
          const s = selector.trim();
          if (!/^\.workspace-shell(?=$|[ \t\r\n\f.:#\[>+~])/.test(s))
            fail('unscoped or unsupported selector: ' + s.slice(0, 160));
          selectors++;
        }
        rules++;
        stack.push('rule');
      }
      reset();
    } else if (c === '}') {
      if (!stack.length) fail('unexpected closing brace');
      if (!inRule() && (header.trim() || members.length)) fail('unfinished selector');
      stack.pop();
      reset();
    } else if (c === ';') {
      if (!inRule()) fail('standalone CSS directive needs review');
    } else if (c === ',' && !inRule()) {
      members.push(header);
      header = '';
    } else add(c);
  }
  if (quote || parens || brackets || stack.length || header.trim() || members.length)
    fail('unfinished CSS construct');
  if (!rules) fail('no scoped rules');
  return { rules, selectors };
}
module.exports = { validateWorkspaceScope };
