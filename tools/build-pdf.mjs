#!/usr/bin/env node
// Build the colourful PDF edition of the study guide from study-guide/*.md.
//   node build-pdf.mjs
// Pipeline: Markdown -> HTML (marked) -> Mermaid rendered in headless Chrome -> PDF,
// two passes so the table of contents shows real page numbers, then a cover is merged in.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { marked } from 'marked';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { launch, MERMAID_JS, MERMAID_CONFIG, REPO_DIR, TOOLS_DIR, extractMermaid } from './lib/browser.mjs';

const SG_DIR = path.join(REPO_DIR, 'study-guide');
const OUT_DIR = path.join(REPO_DIR, 'pdf');
const OUT_FILE = path.join(OUT_DIR, 'AWS-System-Design-Study-Guide.pdf');
const BUILD = path.join(TOOLS_DIR, '.build');
const REPO_URL = 'https://github.com/Abhra1980/aws-system-design-study-guide';
const EDITION = 'Edition 1.0 · December 2026';
fs.mkdirSync(BUILD, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const PARTS = [
  { n: 1, name: 'Foundations', from: 1, to: 3, c1: '#7C3AED', c2: '#4338CA', icon: '🧱',
    blurb: 'What system design really is, the pillars every good system stands on, and the two ways to grow.' },
  { n: 2, name: 'The AWS Toolbox', from: 4, to: 17, c1: '#0D9488', c2: '#0369A1', icon: '🧰',
    blurb: 'The building blocks: compute, storage, databases, caching, messaging, networking, security and monitoring — one at a time, in plain words.' },
  { n: 3, name: 'Designing Real Systems', from: 18, to: 21, c1: '#F59E0B', c2: '#E11D48', icon: '🏗️',
    blurb: 'Putting the blocks together: a URL shortener, a photo-sharing app, a real-time chat app and an online store.' },
  { n: 4, name: 'Advanced Concepts', from: 22, to: 28, c1: '#DB2777', c2: '#7C3AED', icon: '🚀',
    blurb: 'The ideas that separate a good design from a great one: statelessness, sharding, CAP, resilience, disaster recovery, cost and safe deployments.' },
  { n: 5, name: 'Practice & Revision', from: 29, to: 30, c1: '#16A34A', c2: '#0D9488', icon: '🎯',
    blurb: 'A four-week plan, an interview answer framework, a cheat sheet, a glossary and a self-quiz.' },
];
const partOf = (num) => PARTS.find((p) => num >= p.from && num <= p.to);

// ---------------------------------------------------------------- load chapters
const chapterFiles = fs.readdirSync(SG_DIR).filter((f) => /^\d\d-.+\.md$/.test(f)).sort();
if (!chapterFiles.length) throw new Error('No chapters found in study-guide/');

const allDiagrams = [];
const chapters = chapterFiles.map((file) => {
  let md = fs.readFileSync(path.join(SG_DIR, file), 'utf8');
  const num = parseInt(file.slice(0, 2), 10);
  const h1 = md.match(/^#\s+(.+)$/m);
  let title = h1 ? h1[1].trim() : file;
  title = title.replace(/^Chapter\s+\d+\s*[·:\-–—]\s*/i, '');
  if (h1) md = md.replace(h1[0], '');
  const rt = md.match(/⏱️\s*~?\s*(\d+)\s*min/);
  const readMin = rt ? parseInt(rt[1], 10) : null;
  md = md.replace(/^\*\*Part[^\n]*$/m, ''); // part/read-time line (shown in the hero instead)
  // drop trailing navigation footer
  const lastRule = md.lastIndexOf('\n---');
  if (lastRule > -1 && /Contents|Previous|Next/.test(md.slice(lastRule))) md = md.slice(0, lastRule);
  const words = md.replace(/```[\s\S]*?```/g, '').split(/\s+/).filter(Boolean).length;
  return { file, num, title, readMin, md, words };
});

// ---------------------------------------------------------------- markdown -> html
const CALLOUT = {
  NOTE: ['note', 'ℹ️', 'Note'], TIP: ['tip', '💡', 'Tip'], IMPORTANT: ['important', '⭐', 'Key point'],
  WARNING: ['warning', '⚠️', 'Watch out'], CAUTION: ['caution', '⛔', 'Caution'],
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function fixLinks(html) {
  return html.replace(/href="([^"#][^"]*)"/g, (m, href) => {
    if (/^(https?:|mailto:)/.test(href)) return m;
    const ch = href.match(/^(?:\.\/)?(\d\d)-[^/]+\.md(#.*)?$/);
    if (ch) return `href="#ch-${parseInt(ch[1], 10)}"`;
    if (/^(?:\.\/)?README\.md$/.test(href)) return 'href="#toc"';
    if (/^\.\.\/README\.md$/.test(href)) return `href="${REPO_URL}"`;
    if (href.startsWith('../')) {
      const target = href.replace(/^\.\.\//, '');
      const kind = /\.(md|ya?ml|js|json)$|\/$/.test(target.split('#')[0]) ? 'blob' : 'blob';
      return `href="${REPO_URL}/${kind}/main/${target}"`;
    }
    return m;
  });
}

function mdToHtml(md, chapterNum) {
  // 1) mermaid -> placeholders
  md = md.replace(/^```mermaid\s*\n([\s\S]*?)^```\s*$/gm, (_, code) => {
    const idx = allDiagrams.push({ code: code.trimEnd(), chapter: chapterNum }) - 1;
    return `\n<div class="diagram" data-mmd="${idx}"></div>\n`;
  });
  // 2) <details> answers -> always-visible answer boxes
  md = md.replace(/<details>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g, (_, sum, inner) => {
    const body = marked.parse(inner.trim()).replace(/\n\s*\n/g, '\n').trim();
    const label = sum.replace(/<[^>]+>/g, '').trim() || 'Answer';
    return `\n<div class="answer"><div class="answer-label">✅ ${esc(label)}</div>${body}</div>\n`;
  });
  let html = marked.parse(md, { gfm: true });
  // 3) GitHub alerts -> coloured callouts
  html = html.replace(/<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/g, (_, t) => {
    const [cls, icon, label] = CALLOUT[t];
    return `<blockquote class="callout ${cls}"><div class="callout-label">${icon} ${label}</div><p>`;
  });
  html = html.replace(/<p>\s*<\/p>/g, '');
  // 4) internal links
  html = fixLinks(html);
  // 5) tables: wrap for styling
  html = html.replace(/<table>/g, '<div class="table-wrap"><table>').replace(/<\/table>/g, '</table></div>');
  return html;
}

chapters.forEach((c) => { c.html = mdToHtml(c.md, c.num); });

// ---------------------------------------------------------------- static pages
const stats = {
  chapters: chapters.length,
  diagrams: allDiagrams.length,
  words: chapters.reduce((s, c) => s + c.words, 0),
  minutes: chapters.reduce((s, c) => s + (c.readMin || 0), 0),
};

const LEGEND = [
  ['client', '#FCD34D', '#B45309', 'Users & apps', 'Browsers, mobile apps, people'],
  ['edge', '#C4B5FD', '#6D28D9', 'Edge & entry', 'Route 53, CloudFront, WAF, API Gateway'],
  ['network', '#93C5FD', '#1D4ED8', 'Networking', 'Load balancers, NAT, VPC endpoints'],
  ['compute', '#FDBA74', '#C2410C', 'Compute', 'EC2, ECS, EKS, Fargate, Lambda'],
  ['data', '#86EFAC', '#15803D', 'Databases', 'RDS, DynamoDB, OpenSearch'],
  ['cache', '#FCA5A5', '#B91C1C', 'Caching', 'ElastiCache (Redis / Memcached)'],
  ['storage', '#5EEAD4', '#0F766E', 'Storage', 'S3, EBS, EFS'],
  ['messaging', '#F9A8D4', '#BE185D', 'Messaging', 'SQS, SNS, EventBridge'],
  ['security', '#CBD5E1', '#334155', 'Security', 'IAM, KMS, Secrets Manager, Cognito'],
  ['observe', '#67E8F9', '#0E7490', 'Observability', 'CloudWatch, X-Ray, OpenTelemetry'],
  ['external', '#E5E7EB', '#6B7280', 'Third parties', 'Payment, email, push providers'],
];

function coverHtml() {
  const nodes = [
    // [x, y, label, fill, stroke]
    [70, 60, 'Users', '#FCD34D', '#B45309'],
    [250, 60, 'Route 53', '#C4B5FD', '#6D28D9'],
    [430, 60, 'CloudFront', '#C4B5FD', '#6D28D9'],
    [610, 60, 'AWS WAF', '#CBD5E1', '#334155'],
    [160, 170, 'API Gateway', '#C4B5FD', '#6D28D9'],
    [360, 170, 'Load Balancer', '#93C5FD', '#1D4ED8'],
    [560, 170, 'Cognito', '#CBD5E1', '#334155'],
    [70, 280, 'Lambda', '#FDBA74', '#C2410C'],
    [250, 280, 'ECS Fargate', '#FDBA74', '#C2410C'],
    [430, 280, 'Auto Scaling', '#FDBA74', '#C2410C'],
    [610, 280, 'SQS · SNS', '#F9A8D4', '#BE185D'],
    [70, 390, 'ElastiCache', '#FCA5A5', '#B91C1C'],
    [250, 390, 'DynamoDB', '#86EFAC', '#15803D'],
    [430, 390, 'RDS', '#86EFAC', '#15803D'],
    [610, 390, 'Amazon S3', '#5EEAD4', '#0F766E'],
    [340, 470, 'CloudWatch · X-Ray', '#67E8F9', '#0E7490'],
  ];
  const links = [[0,1],[1,2],[2,3],[2,4],[2,5],[4,6],[4,7],[5,8],[5,9],[8,10],[7,11],[7,12],[8,13],[8,14],[10,14],[9,8],[12,15],[13,15],[14,2]];
  const W = 130, H = 40;
  const lines = links.map(([a, b]) => {
    const [x1, y1] = nodes[a], [x2, y2] = nodes[b];
    return `<line x1="${x1 + W / 2}" y1="${y1 + H / 2}" x2="${x2 + W / 2}" y2="${y2 + H / 2}" stroke="#A78BFA" stroke-opacity=".55" stroke-width="2.2" stroke-dasharray="6 5"/>`;
  }).join('');
  const boxes = nodes.map(([x, y, label, fill, stroke], i) => {
    const w = label.length > 13 ? 170 : W;
    const dx = label.length > 13 ? -20 : 0;
    return `<g><rect x="${x + dx}" y="${y}" rx="20" ry="20" width="${w}" height="${H}" fill="${fill}" stroke="${stroke}" stroke-width="2.5"/>
      <text x="${x + dx + w / 2}" y="${y + 26}" text-anchor="middle" font-size="15" font-weight="700" fill="#1E1B4B">${label}</text></g>`;
  }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  @page { size: A4; margin: 0; }
  html,body{margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
  body{font-family:"Avenir Next","Helvetica Neue",Arial,sans-serif;}
  .cover{width:210mm;height:297mm;position:relative;overflow:hidden;color:#fff;
    background:
      radial-gradient(circle at 12% 8%, rgba(124,58,237,.85) 0, rgba(124,58,237,0) 42%),
      radial-gradient(circle at 92% 30%, rgba(13,148,136,.75) 0, rgba(13,148,136,0) 40%),
      radial-gradient(circle at 85% 92%, rgba(244,63,94,.65) 0, rgba(244,63,94,0) 38%),
      radial-gradient(circle at 8% 88%, rgba(245,158,11,.55) 0, rgba(245,158,11,0) 35%),
      #1E1B4B;}
  .inner{position:absolute;inset:18mm 16mm 16mm 16mm;display:flex;flex-direction:column;}
  .kicker{font-size:12pt;letter-spacing:.32em;color:#FCD34D;font-weight:700;text-transform:uppercase}
  h1{font-size:54pt;line-height:1.0;margin:6mm 0 4mm;font-weight:800;letter-spacing:-.01em}
  h1 span{color:#FCD34D}
  .sub{font-size:16pt;color:#DDD6FE;max-width:160mm;line-height:1.35}
  .art{margin:9mm 0 6mm;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.18);border-radius:18px;padding:5mm}
  .chips{display:flex;gap:3mm;flex-wrap:wrap}
  .chip{padding:2.2mm 4.5mm;border-radius:999px;font-weight:700;font-size:11pt;color:#1E1B4B}
  .foot{margin-top:auto;display:flex;justify-content:space-between;align-items:flex-end}
  .author{font-size:20pt;font-weight:800}
  .role{font-size:11pt;color:#C4B5FD;margin-top:1mm}
  .ed{font-size:11pt;color:#E0E7FF;text-align:right}
  </style></head><body><div class="cover"><div class="inner">
    <div class="kicker">Study Guide · ${EDITION.split(' · ')[0]}</div>
    <h1>AWS<br><span>System Design</span></h1>
    <div class="sub">A plain-English guide to designing scalable, reliable and cost-efficient systems on the cloud — from first principles to real-world architectures.</div>
    <div class="art"><svg viewBox="0 0 800 520" width="100%">${lines}${boxes}</svg></div>
    <div class="chips">
      <span class="chip" style="background:#FCD34D">${stats.chapters} chapters</span>
      <span class="chip" style="background:#C4B5FD">4 real-world designs</span>
      <span class="chip" style="background:#5EEAD4">${stats.diagrams}+ colour diagrams</span>
      <span class="chip" style="background:#F9A8D4">Beginner friendly</span>
      <span class="chip" style="background:#86EFAC">Interview ready</span>
    </div>
    <div class="foot">
      <div class="role">Concepts · AWS services · real-world designs · interview practice</div>
      <div class="ed">${EDITION}</div>
    </div>
  </div></div></body></html>`;
}

function aboutHtml() {
  const legend = LEGEND.map(([k, fill, stroke, name, desc]) =>
    `<div class="lg"><span class="sw" style="background:${fill};border-color:${stroke}${k === 'external' ? ';border-style:dashed' : ''}"></span><div><b>${name}</b><br><small>${desc}</small></div></div>`).join('');
  return `<section class="front" id="about">
  <h1 class="front-title">About this guide</h1>
  <p class="lead">This guide explains how real cloud systems are designed — in everyday language. You do not need a computer-science degree to follow it. Every idea is introduced with a real-life analogy, shown in a colour-coded diagram, and then connected to the AWS service that implements it.</p>
  <div class="stat-row">
    <div class="stat" style="--c:#7C3AED"><div class="big">${stats.chapters}</div><div>chapters</div></div>
    <div class="stat" style="--c:#0D9488"><div class="big">${stats.diagrams}</div><div>diagrams</div></div>
    <div class="stat" style="--c:#F59E0B"><div class="big">4</div><div>complete designs</div></div>
    <div class="stat" style="--c:#F43F5E"><div class="big">~${Math.round(stats.minutes / 60) || 8} h</div><div>reading time</div></div>
  </div>
  <h2>Who it is for</h2>
  <div class="who">
    <div class="card" style="--c:#7C3AED"><b>🎓 Beginners</b><br>Students and career-switchers who want to understand how big apps stay fast and online.</div>
    <div class="card" style="--c:#0D9488"><b>💼 Interview candidates</b><br>Cloud, DevOps, SRE, software and solutions-architect roles.</div>
    <div class="card" style="--c:#F59E0B"><b>🛠️ Builders</b><br>Engineers who want a practical reference for choosing AWS services.</div>
  </div>
  <h2>How every chapter is organised</h2>
  <div class="howto">
    <div class="callout note mini"><div class="callout-label">ℹ️ Note</div>A one-line summary of the chapter.</div>
    <div class="callout tip mini"><div class="callout-label">💡 Tip</div>A real-life analogy to make the idea stick.</div>
    <div class="callout warning mini"><div class="callout-label">⚠️ Watch out</div>Common mistakes people make.</div>
    <div class="callout important mini"><div class="callout-label">⭐ Key point</div>The takeaways worth remembering.</div>
  </div>
  <p>Each chapter ends with an <b>interview tip</b> and a three-question <b>quick check</b> (answers included) so you can test yourself straight away.</p>
  <h2>The diagram colour code</h2>
  <p>A colour always means the same kind of component, in every diagram of this guide:</p>
  <div class="legend">${legend}</div>
  </section>`;
}

function tocHtml(pageMap) {
  const rows = PARTS.map((p) => {
    const chs = chapters.filter((c) => c.num >= p.from && c.num <= p.to).map((c) =>
      `<a class="toc-row" href="#ch-${c.num}"><span class="toc-num" style="background:${p.c1}">${c.num}</span><span class="toc-title">${esc(c.title)}</span><span class="toc-dots"></span><span class="toc-page">${pageMap[`ch${c.num}`] ?? '··'}</span></a>`).join('');
    return `<div class="toc-part"><a class="toc-part-head" href="#part-${p.n}" style="background:linear-gradient(90deg,${p.c1},${p.c2})"><span>${p.icon} Part ${p.n} · ${p.name}</span><span>${pageMap[`part${p.n}`] ?? '··'}</span></a>${chs}</div>`;
  }).join('');
  return `<section class="front" id="toc"><h1 class="front-title">Contents</h1>${rows}
  <div class="toc-extra"><a href="#closing">Before you go — the seven questions to ask about any architecture</a><span>${pageMap.closing ?? '··'}</span></div></section>`;
}

const INFOGRAPHICS = {
  1: `<div class="info-title">The six qualities every good system needs</div>
  <div class="grid3">
    ${[
      ['📈', 'Scalability', '#7C3AED', 'Handles more users by adding resources.', '1,000 users today, 1 lakh (100,000) tomorrow — still works.'],
      ['🟢', 'Availability', '#0D9488', 'Stays reachable when people need it.', 'One server dies, another keeps serving.'],
      ['🛡️', 'Reliability', '#2563EB', 'Does the right thing, every time, without losing data.', 'An order is saved correctly even if a part fails.'],
      ['⚡', 'Performance', '#F59E0B', 'Responds quickly.', 'A product page opens in well under a second.'],
      ['🔐', 'Security', '#334155', 'Only the right people and services get in.', 'Least privilege, encryption, private networks.'],
      ['💰', 'Cost efficiency', '#E11D48', 'Spends only what the workload needs.', 'Scale down at night, right-size servers.'],
    ].map(([i, t, c, d, e]) => `<div class="icard" style="--c:${c}"><div class="iicon">${i}</div><b>${t}</b><p>${d}</p><small>e.g. ${e}</small></div>`).join('')}
  </div>
  <div class="info-title" style="margin-top:7mm">Two ways to grow</div>
  <div class="grid2">
    <div class="icard" style="--c:#F59E0B"><div class="iicon">⬆️</div><b>Scale up (vertical)</b><p>Swap the server for a bigger one.</p><small>Simple — but there is a ceiling, a price jump and still a single point of failure.</small></div>
    <div class="icard" style="--c:#0D9488"><div class="iicon">↔️</div><b>Scale out (horizontal)</b><p>Add more servers behind a load balancer.</p><small>Almost limitless and fault-tolerant — but the app must be stateless and data must be shared.</small></div>
  </div>`,
  2: `<div class="info-title">The AWS toolbox at a glance</div>
  <div class="grid2 tool">
    ${[
      ['Compute — where code runs', '#FDBA74', '#C2410C', [['EC2', 'virtual servers you control'], ['Auto Scaling', 'adds/removes servers automatically'], ['ECS / EKS', 'run containers (EKS = Kubernetes)'], ['Fargate', 'containers without managing servers'], ['Lambda', 'run a function when an event happens']]],
      ['Storage — where files live', '#5EEAD4', '#0F766E', [['S3', 'unlimited object storage for files & media'], ['EBS', 'a virtual hard disk for one server'], ['EFS', 'a shared network drive for many servers']]],
      ['Databases — where records live', '#86EFAC', '#15803D', [['RDS', 'managed SQL (PostgreSQL, MySQL…)'], ['DynamoDB', 'managed NoSQL, fast at any scale'], ['OpenSearch', 'full-text search']]],
      ['Speed — caching & delivery', '#FCA5A5', '#B91C1C', [['ElastiCache', 'in-memory Redis/Memcached cache'], ['CloudFront', 'CDN — content served near the user']]],
      ['Messaging — talk without waiting', '#F9A8D4', '#BE185D', [['SQS', 'a queue: one job, one worker'], ['SNS', 'a broadcast: one event, many listeners'], ['EventBridge', 'an event router with rules']]],
      ['Front door & network', '#C4B5FD', '#6D28D9', [['Route 53', 'DNS — the internet\'s phone book'], ['API Gateway', 'managed front door for APIs'], ['ALB / NLB', 'spread traffic across servers'], ['VPC', 'your private network in the cloud']]],
      ['Security', '#CBD5E1', '#334155', [['IAM', 'who can do what'], ['Secrets Manager', 'passwords & API keys, rotated'], ['KMS', 'encryption keys'], ['WAF / Shield', 'block attacks and floods']]],
      ['Observability', '#67E8F9', '#0E7490', [['CloudWatch', 'metrics, logs, alarms, dashboards'], ['X-Ray', 'follow one request across services']]],
    ].map(([t, fill, stroke, items]) => `<div class="tpanel" style="--f:${fill};--s:${stroke}"><div class="thead">${t}</div>${items.map(([n, d]) => `<div class="titem"><span class="tchip">${n}</span><span>${d}</span></div>`).join('')}</div>`).join('')}
  </div>`,
  3: `<div class="info-title">Four systems, four different hard problems</div>
  <div class="grid2">
    ${[
      ['🔗', 'LinkLite', 'URL shortener', '#7C3AED', ['100 M links · 12,000 redirects/s at peak', 'Read-heavy (100 : 1)'], 'Generating short, unique, unguessable codes and redirecting in milliseconds.', 'CloudFront → API Gateway → Lambda → ElastiCache → DynamoDB'],
      ['📸', 'PicShare', 'Photo-sharing app', '#0D9488', ['20 M daily users · 2 M uploads/day', '10,000 feed loads/s at peak'], 'Building every user\'s feed without melting down when a celebrity posts.', 'Pre-signed S3 uploads → Lambda resizer → CloudFront; hybrid fan-out feed'],
      ['💬', 'ChatPulse', 'Real-time chat', '#F59E0B', ['3 M live connections', '25,000 messages/s at peak'], 'Delivering instantly to online users and reliably to offline ones, in order.', 'API Gateway WebSockets → Lambda → DynamoDB; SQS + push for offline'],
      ['🛒', 'ShopStack', 'Online store', '#E11D48', ['10 M products · 200,000 orders/day', '100 orders/s in a sale'], 'Taking payments safely and never selling the same last item twice.', 'ECS microservices · RDS · OpenSearch · SNS→SQS order workflow'],
    ].map(([i, n, k, c, nums, hard, stack]) => `<div class="sys" style="--c:${c}"><div class="sys-head"><span class="iicon">${i}</span><div><b>${n}</b><br><small>${k}</small></div></div>
      <div class="sys-nums">${nums.map((x) => `<span>${x}</span>`).join('')}</div>
      <p><b>Hard part:</b> ${hard}</p><p class="stack"><b>Core path:</b> ${stack}</p></div>`).join('')}
  </div>`,
  4: `<div class="info-title">Advanced ideas — one line each</div>
  <div class="grid3">
    ${[
      ['🪶', 'Stateless servers', '#7C3AED', 'Keep no user memory on the server, so any server can take any request.'],
      ['🧩', 'Microservices', '#0D9488', 'Small services that deploy and scale on their own — at the price of complexity.'],
      ['📇', 'Indexes', '#2563EB', 'A book\'s index for your table: fast reads, slightly slower writes.'],
      ['🍰', 'Sharding', '#F59E0B', 'Split one huge database into slices by a carefully chosen key.'],
      ['⚖️', 'CAP theorem', '#E11D48', 'When the network splits, choose: correct answers or always answering.'],
      ['🗂️', 'Caching strategies', '#DB2777', 'Cache-aside, write-through, write-behind — and how to stop a stampede.'],
      ['🔌', 'Circuit breaker', '#0891B2', 'Stop calling a failing service for a while, then test it gently.'],
      ['🚦', 'Rate limiting', '#65A30D', 'Token bucket, leaky bucket, fixed and sliding windows.'],
      ['🌪️', 'Disaster recovery', '#9333EA', 'RTO = how long you can be down, RPO = how much data you can lose.'],
      ['💸', 'Cost optimisation', '#EA580C', 'Right-size, commit, use Spot, tier storage, switch off idle things.'],
      ['🚢', 'Safe deployments', '#0F766E', 'Rolling, blue/green and canary releases.'],
      ['🧪', 'Trade-offs', '#475569', 'Every choice costs something — say what you gain and what you give up.'],
    ].map(([i, t, c, d]) => `<div class="icard small" style="--c:${c}"><div class="iicon">${i}</div><b>${t}</b><p>${d}</p></div>`).join('')}
  </div>
  <div class="info-title" style="margin-top:6mm">Disaster-recovery spectrum</div>
  <div class="dr">
    ${[
      ['Backup & restore', 'Hours', 'Lowest', '#16A34A'],
      ['Pilot light', 'Tens of minutes – hours', 'Low', '#65A30D'],
      ['Warm standby', 'Minutes', 'Medium', '#F59E0B'],
      ['Active-active', 'Near zero', 'Highest', '#E11D48'],
    ].map(([n, rto, cost, c]) => `<div class="drstep" style="--c:${c}"><b>${n}</b><span>Recovery: ${rto}</span><span>Cost: ${cost}</span></div>`).join('<div class="drarrow">➜</div>')}
  </div>`,
  5: `<div class="info-title">Your four-week plan</div>
  <div class="weeks">
    ${[
      ['Week 1', 'AWS fundamentals', '#7C3AED', ['EC2 & Auto Scaling', 'S3, EBS, EFS', 'RDS & DynamoDB', 'IAM & VPC', 'Load balancers']],
      ['Week 2', 'Distributed systems', '#0D9488', ['Caching', 'Queues & pub/sub', 'Microservices', 'Database scaling', 'Networking & CDN']],
      ['Week 3', 'Real designs', '#F59E0B', ['URL shortener', 'Photo-sharing app', 'Chat app', 'E-commerce', 'Video streaming']],
      ['Week 4', 'Daily practice', '#E11D48', ['One system a day', 'Set a timer', 'Explain out loud', 'Discuss failures', 'Record & review']],
    ].map(([w, t, c, items]) => `<div class="week" style="--c:${c}"><div class="wk">${w}</div><b>${t}</b><ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul></div>`).join('')}
  </div>
  <div class="info-title" style="margin-top:7mm">How to answer a design question</div>
  <div class="steps">
    ${['Clarify requirements', 'Estimate the scale', 'Sketch the big picture', 'Pick data stores', 'Deep-dive the hard part', 'Plan for failure', 'Talk trade-offs & cost'].map((s, i) => `<div class="step"><span>${i + 1}</span>${s}</div>`).join('')}
  </div>`,
};

function partHtml(p) {
  const list = chapters.filter((c) => c.num >= p.from && c.num <= p.to)
    .map((c) => `<li><span class="pl-num">${c.num}</span>${esc(c.title)}</li>`).join('');
  return `<section class="part-divider" id="part-${p.n}">
    <div class="part-card" style="background:linear-gradient(140deg,${p.c1},${p.c2})">
      <div class="marker">ZZMARKpart${p.n}ZZ</div>
      <div class="part-icon">${p.icon}</div>
      <div class="part-kicker">PART ${p.n}</div>
      <div class="part-name">${p.name}</div>
      <p class="part-blurb">${p.blurb}</p>
      <ol class="part-list">${list}</ol>
      <svg class="part-deco" viewBox="0 0 400 200"><circle cx="330" cy="40" r="90" fill="rgba(255,255,255,.10)"/><circle cx="60" cy="190" r="70" fill="rgba(255,255,255,.08)"/><circle cx="250" cy="170" r="30" fill="rgba(255,255,255,.14)"/></svg>
    </div>
  </section>
  <section class="infographic">${INFOGRAPHICS[p.n] || ''}</section>`;
}

function chapterHtml(c) {
  const p = partOf(c.num);
  return `<section class="chapter" id="ch-${c.num}">
    <div class="chapter-hero" style="background:linear-gradient(120deg,${p.c1},${p.c2})">
      <div class="marker">ZZMARKch${c.num}ZZ</div>
      <div class="hero-kicker">Part ${p.n} · ${p.name}</div>
      <div class="hero-row"><div class="hero-num">${String(c.num).padStart(2, '0')}</div><h1>${esc(c.title)}</h1></div>
      ${c.readMin ? `<div class="hero-meta">⏱️ about ${c.readMin} minutes</div>` : ''}
    </div>
    <div class="chapter-body">${c.html}</div>
  </section>`;
}

function closingHtml() {
  const qs = [
    ['Why is this component here?', 'What problem does it solve that nothing else does?'],
    ['What happens if it fails?', 'Is there a second copy, a retry, a fallback?'],
    ['Can it scale?', 'What breaks first at 10× the traffic?'],
    ['Is it secure?', 'Who can reach it, and with which permissions?'],
    ['Is it fast enough?', 'Where does the time go on the critical path?'],
    ['Is it cost-efficient?', 'Are we paying for capacity we do not use?'],
    ['What is the trade-off?', 'What did we give up to get what we wanted?'],
  ];
  return `<section class="front" id="closing"><div class="marker">ZZMARKclosingZZ</div>
    <h1 class="front-title">Before you go</h1>
    <p class="lead">Do not memorise diagrams. Whenever you look at an architecture — in an interview, at work or in this guide — run through these seven questions. They are the habit that turns knowing services into thinking like a system designer.</p>
    <div class="qgrid">${qs.map(([q, d], i) => `<div class="q" style="--c:${['#7C3AED', '#0D9488', '#F59E0B', '#334155', '#2563EB', '#E11D48', '#DB2777'][i]}"><span>${i + 1}</span><div><b>${q}</b><br><small>${d}</small></div></div>`).join('')}</div>
    <div class="companion">
      <h2>Companion material</h2>
      <p>The full documentation package (PRD, high- and low-level designs, ERDs, API specification, sequence and data-flow diagrams, ADRs), the slide deck and a working LinkLite MVP are available in the project repository:</p>
      <p><a href="${REPO_URL}">${REPO_URL.replace('https://', '')}</a></p>
    </div>
  </section>`;
}

// ---------------------------------------------------------------- css
const CSS = fs.readFileSync(path.join(TOOLS_DIR, 'pdf-theme.css'), 'utf8');

function bodyDocument(pageMap) {
  const body = [aboutHtml(), tocHtml(pageMap),
    ...PARTS.flatMap((p) => [partHtml(p), ...chapters.filter((c) => c.num >= p.from && c.num <= p.to).map(chapterHtml)]),
    closingHtml()].join('\n');
  const data = JSON.stringify(allDiagrams.map((d) => d.code)).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>AWS System Design — A Plain-English Study Guide</title>
  <style>${CSS}</style>
  <script src="file://${MERMAID_JS}"></script></head>
  <body>${body}<script id="mmd-data" type="application/json">${data}</script></body></html>`;
}

// ---------------------------------------------------------------- render
async function renderBody(browser, pageMap, file) {
  const htmlPath = path.join(BUILD, 'body.html');
  fs.writeFileSync(htmlPath, bodyDocument(pageMap));
  const page = await browser.newPage();
  await page.goto('file://' + htmlPath, { waitUntil: 'load' });
  const result = await page.evaluate(async (cfg) => {
    window.mermaid.initialize(cfg);
    const codes = JSON.parse(document.getElementById('mmd-data').textContent);
    const failures = [];
    const scales = [];
    // Portrait page: 680 × 900 px of room. Landscape page (named page "wide"): 960 × 570 px, leaving room for a heading.
    const P = { W: 680, H: 900 }, L = { W: 960, H: 570 };
    const dims = (svgText) => {
      const m = svgText.match(/viewBox="([^"]+)"/);
      const vb = m ? m[1].split(/\s+/).map(Number) : [];
      return vb.length === 4 && vb[2] > 0 ? { w: vb[2], h: vb[3] } : null;
    };
    const kOf = (d, box) => Math.min(box.W / d.w, box.H / d.h, 1.15);
    for (const el of document.querySelectorAll('.diagram[data-mmd]')) {
      const i = +el.dataset.mmd;
      try {
        const cands = [];
        const r1 = await window.mermaid.render('mmd' + i, codes[i]);
        cands.push({ svg: r1.svg, d: dims(r1.svg) });
        // Flowcharts that would shrink a lot: also try the other direction.
        const head = codes[i].match(/^(\s*(?:flowchart|graph)\s+)(LR|RL|TB|TD|BT)\b/m);
        if (head && cands[0].d && kOf(cands[0].d, P) < 0.72) {
          const alt = /LR|RL/.test(head[2]) ? 'TB' : 'LR';
          try {
            const r2 = await window.mermaid.render('mmd' + i + 'alt', codes[i].replace(head[0], head[1] + alt));
            cands.push({ svg: r2.svg, d: dims(r2.svg) });
          } catch (e) { /* keep the original */ }
        }
        let best = { svg: cands[0].svg, d: cands[0].d, k: cands[0].d ? kOf(cands[0].d, P) : 1, wide: false };
        for (const c of cands) if (c.d && kOf(c.d, P) > best.k * 1.1) best = { ...c, k: kOf(c.d, P), wide: false };
        if (best.d && best.k < 0.6) {
          // Too small on a portrait page: give it a landscape page if that is clearly better.
          for (const c of cands) if (c.d && kOf(c.d, L) > best.k * 1.1) best = { ...c, k: kOf(c.d, L), wide: true };
        }
        el.innerHTML = best.svg;
        if (best.wide) {
          // Landscape page; take a heading that sits right above the diagram along with it.
          const wrap = document.createElement('div');
          wrap.className = 'wide-page';
          const prev = el.previousElementSibling;
          el.parentNode.insertBefore(wrap, el);
          if (prev && /^H[2-4]$/.test(prev.tagName)) wrap.appendChild(prev);
          wrap.appendChild(el);
          el.classList.add('diagram-wide');
        }
        scales.push({ i, k: best.k, w: Math.round(best.d ? best.d.w : 0), h: Math.round(best.d ? best.d.h : 0), wide: best.wide });
        const s = el.querySelector('svg');
        if (best.d) {
          s.removeAttribute('style');
          s.setAttribute('width', String(Math.round(best.d.w * best.k)));
          s.setAttribute('height', String(Math.round(best.d.h * best.k)));
        }
      } catch (e) {
        failures.push({ i, error: String(e && e.message || e).slice(0, 300) });
        el.innerHTML = '<pre class="diagram-error">Diagram could not be rendered</pre>';
      }
    }
    await document.fonts.ready;
    return { failures, scales };
  }, PDF_MERMAID);
  // Final pass: blank the page-finding markers (the element keeps its 1px box, so the layout is unchanged).
  if (Object.keys(pageMap).length) await page.evaluate(() => document.querySelectorAll('.marker').forEach((m) => { m.textContent = ''; }));
  const small = result.scales.filter((x) => x.k < 0.62);
  if (small.length && Object.keys(pageMap).length) {
    console.warn(`ℹ ${small.length} diagram(s) shrunk below 62 %:`);
    for (const x of small) console.warn(`  #${x.i} chapter ${allDiagrams[x.i].chapter} · scale ${x.k.toFixed(2)}${x.wide ? ' (landscape)' : ''} · ${x.w}×${x.h} · ${allDiagrams[x.i].code.split('\n').slice(0, 2).join(' | ').slice(0, 90)}`);
  }
  if (result.failures.length) {
    console.warn(`⚠ ${result.failures.length} diagram(s) failed to render:`);
    for (const f of result.failures) console.warn(`  #${f.i} (chapter ${allDiagrams[f.i].chapter}): ${f.error}`);
  }
  await page.pdf({
    path: file, format: 'A4', printBackground: true, preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate: `<div style="width:100%;font-family:'Avenir Next','Helvetica Neue',Arial;font-size:7.5px;color:#6B7280;padding:0 15mm;display:flex;justify-content:space-between;-webkit-print-color-adjust:exact;">
      <span style="color:#7C3AED;font-weight:600">AWS System Design · A Plain-English Study Guide</span>
      <span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    margin: { top: '15mm', bottom: '17mm', left: '15mm', right: '15mm' },
  });
  await page.close();
  return result.failures.length;
}

// Tighter spacing than the on-screen defaults, so big diagrams stay readable on paper.
const PDF_MERMAID = {
  ...MERMAID_CONFIG,
  flowchart: { ...MERMAID_CONFIG.flowchart, nodeSpacing: 34, rankSpacing: 44, padding: 10 },
  sequence: { ...MERMAID_CONFIG.sequence, wrap: true, width: 135, actorMargin: 26, messageMargin: 26, boxMargin: 8, noteMargin: 8 },
  er: { ...MERMAID_CONFIG.er, entityPadding: 10, minEntityWidth: 80 },
};

function pageMapFrom(pdfFile) {
  const text = execFileSync('pdftotext', ['-layout', pdfFile, '-'], { maxBuffer: 64 * 1024 * 1024 }).toString();
  const pages = text.split('\f');
  const map = {};
  pages.forEach((t, i) => {
    for (const m of t.matchAll(/ZZMARK(ch\d+|part\d+|closing)ZZ/g)) if (!(m[1] in map)) map[m[1]] = i + 1;
  });
  return map;
}

const browser = await launch();
try {
  console.log(`Chapters: ${chapters.length} · diagrams: ${allDiagrams.length} · words: ${stats.words}`);
  const pass1 = path.join(BUILD, 'body-pass1.pdf');
  await renderBody(browser, {}, pass1);
  const pageMap = pageMapFrom(pass1);
  allDiagrams.length = 0; // re-collected on the second pass
  chapters.forEach((c) => { c.html = mdToHtml(c.md, c.num); });
  const bodyPdf = path.join(BUILD, 'body.pdf');
  const fails = await renderBody(browser, pageMap, bodyPdf);

  const coverPath = path.join(BUILD, 'cover.html');
  fs.writeFileSync(coverPath, coverHtml());
  const cp = await browser.newPage();
  await cp.goto('file://' + coverPath, { waitUntil: 'load' });
  await cp.evaluate(() => document.fonts.ready);
  const coverPdf = path.join(BUILD, 'cover.pdf');
  await cp.pdf({ path: coverPdf, format: 'A4', printBackground: true, preferCSSPageSize: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  await cp.close();

  const out = await PDFDocument.create({ updateMetadata: false });
  for (const f of [coverPdf, bodyPdf]) {
    const src = await PDFDocument.load(fs.readFileSync(f));
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((pg) => out.addPage(pg));
  }
  // Page labels: the cover is "Cover", then 1, 2, 3 … so the viewer's page numbers match the printed ones.
  const labels = out.context.obj({ Nums: [0, { P: PDFString.of('Cover') }, 1, { S: PDFName.of('D'), St: 1 }] });
  out.catalog.set(PDFName.of('PageLabels'), labels);
  out.setTitle('AWS System Design — A Plain-English Study Guide');
  out.setSubject('A plain-English study guide to designing scalable, reliable and cost-efficient systems on AWS');
  out.setKeywords(['AWS', 'system design', 'cloud architecture', 'study guide', 'interview preparation']);
  out.setCreationDate(new Date());
  out.setModificationDate(new Date());
  fs.writeFileSync(OUT_FILE, await out.save());
  console.log(`✓ ${path.relative(REPO_DIR, OUT_FILE)} — ${out.getPageCount()} pages${fails ? `, ${fails} diagram failure(s)` : ''}`);
} finally {
  await browser.close();
}
