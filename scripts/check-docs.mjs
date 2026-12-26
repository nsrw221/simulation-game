import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix as path } from 'node:path';

const files = new Set(execFileSync('git', ['ls-files', '-z'], {encoding:'utf8'}).split('\0').filter(Boolean));
const docs = [...files].filter(file => file.endsWith('.md'));
const index = 'docs/README.md';
const indexed = new Set([index]);
function fail(message) {
  console.error(message);
  process.exitCode = 1;
}
for (const file of docs) {
  let fence;
  const lines = readFileSync(file, 'utf8').split('\n');
  for (const [i,line] of lines.entries()) {
    const mark = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (mark?.startsWith(fence)) fence = undefined;
      continue;
    }
    if (mark) { fence = mark; continue; }
    for (const [,url] of line.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(?:[a-z]+:|\/\/|#)/i.test(url)) continue;
      const target = path.join(path.dirname(file),decodeURIComponent(url.split(/[?#]/)[0]));
      if (!files.has(target) && ![...files].some(f => f.startsWith(target.replace(/\/$/, '') + '/')))
        fail(`${file}:${i+1} 找不到 ${target}`);
      if (file === index) indexed.add(target);
    }
  }
}
for (const file of docs) if (!indexed.has(file)) fail('索引遗漏 ' + file);
if (!process.exitCode) console.log(`已检查 ${docs.length} 份 Markdown 的索引覆盖和行内相对路径。`);
