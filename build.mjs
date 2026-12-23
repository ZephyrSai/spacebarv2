// Joins src/ into one self-contained index.html. No dependencies: node build.mjs
import { readFileSync as rd, writeFileSync as wr } from 'node:fs';
import { createHash } from 'node:crypto';
const ORDER = ['core', 'world', 'sim', 'looks', 'gl', 'view', 'audio', 'meta', 'ui', 'main'];
const read = f => rd(new URL('src/' + f, import.meta.url), 'utf8');
const js = ORDER.map(f => `// ---- ${f}.js\n` + read(f + '.js')
  .replace(/^import[^;]*?from\s*'[^']+';\n/gms, '')
  .replace(/^export \{[^}]*\};?\n/gm, '')
  .replace(/^export (?=const|let|function|class|async)/gm, '')).join('\n');
if (/^\s*(import|export)\s/m.test(js)) throw new Error('a module statement survived the join');
new Function(js.replace(/\bimport\.meta\b/g, '({})')); // names must be unique across files: this throws if not
const html = read('shell.html').replace('{{CSS}}', () => read('style.css').trim()).replace('{{JS}}', () => js.trim());
wr(new URL('index.html', import.meta.url), html);
const id = createHash('sha1').update(html).digest('hex').slice(0, 8);
wr(new URL('sw.js', import.meta.url), read('sw.js').replace('{{ID}}', id));
console.log(`index.html ${(html.length / 1024).toFixed(0)} KB, build ${id}`);
