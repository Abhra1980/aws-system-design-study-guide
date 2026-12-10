#!/usr/bin/env node
// Validate every ```mermaid block in the given Markdown files by actually rendering it
// with Mermaid in headless Chrome. Also flags GitHub-unfriendly patterns.
// Usage: node validate-mermaid.mjs ../docs/*.md ../study-guide/*.md
import fs from 'node:fs';
import path from 'node:path';
import { launch, mermaidPage, renderOne, extractMermaid } from './lib/browser.mjs';

const files = process.argv.slice(2).filter((f) => f.endsWith('.md') && fs.existsSync(f));
if (!files.length) {
  console.error('Usage: node validate-mermaid.mjs <file.md> [...]');
  process.exit(2);
}

const lintRules = [
  { re: /%%\{\s*init/, msg: 'init directive not allowed (theme is applied by the build)' },
];

const browser = await launch();
const page = await mermaidPage(browser);
let total = 0;
let failed = 0;
const typeCounts = {};

for (const file of files) {
  const md = fs.readFileSync(file, 'utf8');
  const blocks = extractMermaid(md);
  let fileFails = 0;
  for (const b of blocks) {
    total++;
    const kind = b.code.trim().split(/\s|\n/)[0];
    typeCounts[kind] = (typeCounts[kind] || 0) + 1;
    for (const r of lintRules) {
      if (r.re.test(b.code)) {
        failed++; fileFails++;
        console.log(`✗ ${path.relative(process.cwd(), file)}:${b.line}  [lint] ${r.msg}`);
      }
    }
    const res = await renderOne(page, b.code);
    if (!res.ok) {
      failed++; fileFails++;
      console.log(`✗ ${path.relative(process.cwd(), file)}:${b.line}  ${res.error.split('\n').slice(0, 6).join(' | ')}`);
    }
  }
  console.log(`${fileFails ? '✗' : '✓'} ${path.relative(process.cwd(), file)} — ${blocks.length} diagram(s)${fileFails ? `, ${fileFails} problem(s)` : ''}`);
}

await browser.close();
console.log(`\n${total} diagrams checked, ${failed} problem(s). Types: ${JSON.stringify(typeCounts)}`);
process.exit(failed ? 1 : 0);
