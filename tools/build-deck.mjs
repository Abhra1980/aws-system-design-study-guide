#!/usr/bin/env node
// Build the slide deck "AWS System Design — A Plain-English Guide".
//   node build-deck.mjs   ->  presentation/AWS-System-Design-Deck.pptx
// All diagrams are native PowerPoint shapes, so they stay sharp and editable.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import * as fa from 'react-icons/fa6';
import pptxgen from 'pptxgenjs';
import JSZip from 'jszip';
import { REPO_DIR } from './lib/browser.mjs';

const OUT = path.join(REPO_DIR, 'presentation', 'AWS-System-Design-Deck.pptx');
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const FOOTER = 'AWS System Design · A plain-English guide';

// ------------------------------------------------------------------ palette
const THEME = {
  name: 'AWS System Design',
  headFontFace: 'Arial',
  bodyFontFace: 'Calibri',
  colors: {
    dk1: '1E1B4B', lt1: 'FFFFFF', dk2: '312E81', lt2: 'F5F3FF',
    accent1: '7C3AED', accent2: '0D9488', accent3: 'F59E0B', accent4: 'F43F5E', accent5: '2563EB', accent6: '16A34A',
    hlink: '7C3AED', folHlink: '6D28D9',
  },
};
const INK = '1E1B4B', VIOLET = '7C3AED', TEAL = '0D9488', AMBER = 'F59E0B', CORAL = 'F43F5E', BLUE = '2563EB',
  GREEN = '16A34A', PINK = 'DB2777', GRAY = '6B7280', DARK = '111827', LAV = 'DDD6FE';
const KIND = {
  client: ['FCD34D', 'B45309', '451A03'], edge: ['C4B5FD', '6D28D9', '2E1065'], network: ['93C5FD', '1D4ED8', '172554'],
  compute: ['FDBA74', 'C2410C', '431407'], data: ['86EFAC', '15803D', '052E16'], cache: ['FCA5A5', 'B91C1C', '450A0A'],
  storage: ['5EEAD4', '0F766E', '042F2E'], messaging: ['F9A8D4', 'BE185D', '500724'], security: ['CBD5E1', '334155', '0F172A'],
  observe: ['67E8F9', '0E7490', '083344'], external: ['E5E7EB', '6B7280', '111827'], good: ['BEF264', '4D7C0F', '1A2E05'],
  bad: ['FDA4AF', 'BE123C', '4C0519'], warn: ['FDE68A', 'B45309', '451A03'],
};
const tint = (hex, k = 0.88) => {
  const n = parseInt(hex, 16); const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const m = (c) => Math.round(c + (255 - c) * k).toString(16).padStart(2, '0');
  return (m(r) + m(g) + m(b)).toUpperCase();
};

// ------------------------------------------------------------------ icons
const iconCache = new Map();
async function icon(name, color = 'FFFFFF') {
  const key = name + color;
  if (!iconCache.has(key)) {
    const Cmp = fa[name] || fa.FaCircle;
    const svg = renderToStaticMarkup(React.createElement(Cmp, { color: '#' + color, size: 256 }));
    const buf = await sharp(Buffer.from(svg)).png().toBuffer();
    iconCache.set(key, 'image/png;base64,' + buf.toString('base64'));
  }
  return iconCache.get(key);
}

// ------------------------------------------------------------------ presentation + layouts
const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
pres.title = 'AWS System Design — A Plain-English Guide';
pres.subject = 'Designing scalable, reliable and cost-efficient systems on AWS';
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const S = pres.shapes;
const W = 13.333, MX = 0.6;

pres.defineSlideMaster({
  title: 'TITLE_DARK',
  background: { color: INK },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: 0.8, y: 2.05, w: 6.9, h: 1.9, fontFace: 'Arial', fontSize: 54, bold: true, color: 'FFFFFF', valign: 'bottom', align: 'left', margin: 0 }, text: '' } },
    { placeholder: { options: { name: 'body', type: 'body', x: 0.8, y: 4.1, w: 6.6, h: 1.1, fontSize: 20, color: LAV, valign: 'top', align: 'left', margin: 0 }, text: '' } },
  ],
});
pres.defineSlideMaster({
  title: 'SECTION_DARK',
  background: { color: INK },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: 0.8, y: 2.9, w: 7.7, h: 1.5, fontFace: 'Arial', fontSize: 40, bold: true, color: 'FFFFFF', valign: 'bottom', align: 'left', margin: 0 }, text: '' } },
    { placeholder: { options: { name: 'body', type: 'body', x: 0.8, y: 4.55, w: 7.2, h: 1.4, fontSize: 18, color: LAV, valign: 'top', align: 'left', margin: 0 }, text: '' } },
    { text: { text: FOOTER, options: { x: 0.8, y: 6.95, w: 6, h: 0.3, fontSize: 10, color: 'A5B4FC', margin: 0 } } },
  ],
  slideNumber: { x: 12.3, y: 6.95, w: 0.5, h: 0.3, fontSize: 10, color: 'A5B4FC', align: 'right' },
});
pres.defineSlideMaster({
  title: 'CONTENT',
  background: { color: 'FFFFFF' },
  objects: [
    { placeholder: { options: { name: 'kicker', type: 'body', x: MX, y: 0.3, w: 12.1, h: 0.32, fontSize: 12, bold: true, color: VIOLET, charSpacing: 2, margin: 0, valign: 'middle', align: 'left' }, text: '' } },
    { placeholder: { options: { name: 'title', type: 'title', x: MX, y: 0.62, w: 12.1, h: 0.78, fontFace: 'Arial', fontSize: 32, bold: true, color: INK, margin: 0, valign: 'middle', align: 'left' }, text: '' } },
    { text: { text: FOOTER, options: { x: MX, y: 7.0, w: 6, h: 0.3, fontSize: 10, color: GRAY, margin: 0 } } },
  ],
  slideNumber: { x: 12.2, y: 7.0, w: 0.53, h: 0.3, fontSize: 10, color: GRAY, align: 'right' },
});
pres.defineSlideMaster({
  title: 'CLOSING_DARK',
  background: { color: INK },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: MX, y: 0.45, w: 12.1, h: 0.9, fontFace: 'Arial', fontSize: 34, bold: true, color: 'FFFFFF', margin: 0, valign: 'middle', align: 'left' }, text: '' } },
  ],
});

// ------------------------------------------------------------------ helpers
let section = '';
function content(kicker, title, notes) {
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: section });
  s.addText(kicker.toUpperCase(), { placeholder: 'kicker' });
  s.addText(title, { placeholder: 'title' });
  if (notes) s.addNotes(notes);
  return s;
}
function txt(s, text, x, y, w, h, o = {}) {
  s.addText(text, { x, y, w, h, fontSize: 14, color: DARK, margin: 0, valign: 'top', isTextBox: true, ...o });
}
function card(s, x, y, w, h, fill = 'F5F3FF', o = {}) {
  s.addShape(S.ROUNDED_RECTANGLE, {
    x, y, w, h, rectRadius: 0.12, fill: { color: fill }, line: o.line ? { color: o.line, width: o.lineW || 1.25, dashType: o.dash || 'solid' } : { type: 'none' },
    shadow: o.noShadow ? undefined : { type: 'outer', color: INK, opacity: 0.12, blur: 6, offset: 2, angle: 90 },
    objectName: o.name,
  });
}
function box(s, label, x, y, w, h, kind, o = {}) {
  const [fill, stroke, text] = KIND[kind];
  s.addText(label, {
    shape: S.ROUNDED_RECTANGLE, x, y, w, h, rectRadius: 0.1, fill: { color: fill },
    line: { color: stroke, width: 1.75, dashType: kind === 'external' ? 'dash' : 'solid' },
    color: text, fontSize: o.fontSize || 12, bold: o.bold !== false, align: 'center', valign: 'middle', margin: 3,
    objectName: o.name || `node-${label.split('\n')[0]}`,
  });
}
function arrow(s, x1, y1, x2, y2, o = {}) {
  s.addShape(S.LINE, {
    x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1),
    flipH: x2 < x1, flipV: y2 < y1,
    line: { color: o.color || '4C1D95', width: o.width || 1.75, dashType: o.dash || 'solid', endArrowType: o.noHead ? undefined : 'triangle', beginArrowType: o.both ? 'triangle' : undefined },
  });
  if (o.label) {
    const lw = o.lw || 1.8;
    const lx = o.lx ?? ((x1 + x2) / 2 - lw / 2 + (o.dx || 0));
    const ly = o.ly ?? ((y1 + y2) / 2 - 0.3 + (o.dy || 0));
    txt(s, o.label, lx, ly, lw, 0.26, { fontSize: 11, color: o.labelColor || '4C1D95', align: o.align || 'center', italic: true });
  }
}
async function iconCircle(s, name, x, y, d, fill, color = 'FFFFFF') {
  s.addShape(S.OVAL, { x, y, w: d, h: d, fill: { color: fill }, line: { type: 'none' } });
  s.addImage({ data: await icon(name, color), x: x + d * 0.23, y: y + d * 0.23, w: d * 0.54, h: d * 0.54, altText: name.replace(/^Fa/, '') + ' icon' });
}
function chips(s, items, y, colors) {
  const gap = 0.18, total = 12.13;
  const w = (total - gap * (items.length - 1)) / items.length;
  items.forEach((t, i) => {
    const c = colors[i % colors.length];
    s.addText(t, { shape: S.ROUNDED_RECTANGLE, x: MX + i * (w + gap), y, w, h: 0.55, rectRadius: 0.27, fill: { color: tint(c, 0.85) }, line: { color: c, width: 1.25 }, color: DARK, fontSize: 12, bold: true, align: 'center', valign: 'middle', margin: 2 });
  });
}
async function sectionSlide(num, title, sub, color, topics, iconName, notes) {
  section = title;
  pres.addSection({ title });
  const s = pres.addSlide({ masterName: 'SECTION_DARK', sectionTitle: title });
  s.addShape(S.OVAL, { x: 8.6, y: -1.4, w: 6.2, h: 6.2, fill: { color, transparency: 30 }, line: { type: 'none' } });
  s.addShape(S.OVAL, { x: 10.9, y: 4.3, w: 3.4, h: 3.4, fill: { color: 'FFFFFF', transparency: 88 }, line: { type: 'none' } });
  txt(s, `PART ${num}`, 0.8, 1.2, 4, 0.4, { fontSize: 16, bold: true, color, charSpacing: 6 });
  await iconCircle(s, iconName, 0.8, 1.8, 1.0, color);
  s.addText(title, { placeholder: 'title' });
  s.addText(sub, { placeholder: 'body' });
  s.addShape(S.ROUNDED_RECTANGLE, { x: 8.75, y: 1.6, w: 3.95, h: 0.45 + topics.length * 0.48, rectRadius: 0.15, fill: { color: 'FFFFFF', transparency: 88 }, line: { color: 'FFFFFF', width: 1, transparency: 60 } });
  s.addText(topics.map((t, i) => ({ text: t, options: { bullet: { code: '25CF' }, color: 'FFFFFF', breakLine: i < topics.length - 1 } })),
    { x: 9.0, y: 1.8, w: 3.6, h: topics.length * 0.48, fontSize: 16, margin: 0, paraSpaceAfter: 6, valign: 'top', isTextBox: true });
  if (notes) s.addNotes(notes);
}

// ================================================================== SLIDES
// 1 · Title
section = 'Welcome';
pres.addSection({ title: 'Welcome' });
{
  const s = pres.addSlide({ masterName: 'TITLE_DARK', sectionTitle: section });
  s.addShape(S.OVAL, { x: -1.6, y: -2.2, w: 5.5, h: 5.5, fill: { color: VIOLET, transparency: 55 }, line: { type: 'none' } });
  s.addShape(S.OVAL, { x: 5.2, y: 5.6, w: 3.2, h: 3.2, fill: { color: TEAL, transparency: 55 }, line: { type: 'none' } });
  txt(s, 'STUDY DECK · EDITION 1.0', 0.8, 1.45, 6, 0.4, { fontSize: 14, bold: true, color: 'FCD34D', charSpacing: 5 });
  s.addText([{ text: 'AWS', options: { color: 'FFFFFF', breakLine: true } }, { text: 'System Design', options: { color: 'FCD34D' } }], { placeholder: 'title' });
  s.addText('A plain-English guide to building systems that scale, stay online and stay affordable', { placeholder: 'body' });
  txt(s, 'December 2026', 0.8, 5.85, 5, 0.4, { fontSize: 16, bold: true, color: 'C4B5FD' });
  // constellation of services (right)
  s.addShape(S.ROUNDED_RECTANGLE, { x: 7.75, y: 0.9, w: 5.0, h: 5.7, rectRadius: 0.2, fill: { color: 'FFFFFF', transparency: 92 }, line: { color: 'A78BFA', width: 1, transparency: 50 } });
  const nodes = [
    ['Users', 8.1, 1.3, 'client'], ['Route 53', 10.55, 1.3, 'edge'], ['CloudFront', 8.1, 2.3, 'edge'], ['API Gateway', 10.55, 2.3, 'edge'],
    ['Lambda', 8.1, 3.3, 'compute'], ['ECS Fargate', 10.55, 3.3, 'compute'], ['ElastiCache', 8.1, 4.3, 'cache'], ['SQS · SNS', 10.55, 4.3, 'messaging'],
    ['DynamoDB', 8.1, 5.3, 'data'], ['Amazon S3', 10.55, 5.3, 'storage'],
  ];
  const links = [[0, 1], [1, 2], [2, 3], [2, 4], [3, 5], [4, 6], [5, 7], [6, 8], [7, 9], [4, 8], [5, 9]];
  for (const [a, b] of links) {
    const [, x1, y1] = nodes[a], [, x2, y2] = nodes[b];
    arrow(s, x1 + 1.0, y1 + 0.3, x2 + 1.0, y2 + 0.3, { color: 'A78BFA', dash: 'dash', width: 1.5, noHead: true });
  }
  nodes.forEach(([l, x, y, k]) => box(s, l, x, y, 2.0, 0.6, k, { fontSize: 13 }));
  s.addNotes('Welcome. This deck walks through AWS system design in plain English: the foundations, the AWS building blocks, four complete real-world designs, the advanced ideas that make designs robust, and a plan to practise. Every diagram uses the same colour code — yellow for users, violet for the front door, orange for compute, green for databases, red for caches, teal for storage and pink for messaging.');
}

// 2 · Agenda
{
  const s = content('Overview', 'What you will learn', 'Five parts. We start with how to think, then learn the tools, then build four real systems, then go deeper, and finish with a practice plan.');
  const parts = [
    ['01', 'Foundations', 'What system design is, the four pillars, scaling up vs out', VIOLET, 'FaLayerGroup'],
    ['02', 'The AWS Toolbox', 'Compute, storage, databases, caching, messaging, network, security, monitoring', TEAL, 'FaScrewdriverWrench'],
    ['03', 'Real Systems', 'URL shortener, photo app, chat app, online store', AMBER, 'FaSitemap'],
    ['04', 'Advanced Concepts', 'Sharding, CAP, resilience, disaster recovery, cost, deployments', PINK, 'FaRocket'],
    ['05', 'Practice', 'A four-week plan and an interview answer framework', GREEN, 'FaBullseye'],
  ];
  const w = 2.25, gap = 0.22;
  for (let i = 0; i < parts.length; i++) {
    const [n, t, d, c, ic] = parts[i];
    const x = MX + i * (w + gap);
    card(s, x, 1.7, w, 4.6, tint(c, 0.9));
    await iconCircle(s, ic, x + 0.3, 2.0, 0.85, c);
    txt(s, n, x + 1.3, 2.1, 0.8, 0.6, { fontSize: 28, bold: true, color: c, fontFace: 'Arial' });
    txt(s, t, x + 0.3, 3.1, w - 0.5, 0.75, { fontSize: 18, bold: true, color: INK, fontFace: 'Arial' });
    txt(s, d, x + 0.3, 3.9, w - 0.5, 2.2, { fontSize: 14, color: '374151' });
  }
}

// ---------------------------------------------------------------- PART 1
await sectionSlide(1, 'Foundations', 'How to think about a system before choosing any service', VIOLET,
  ['What is system design?', 'The four pillars', 'Scale up vs scale out'], 'FaLayerGroup',
  'Part one is about thinking, not tools. If you understand these three ideas, every AWS service later in the deck will have a clear purpose.');

{
  const s = content('Foundations', 'System design is a way of thinking', 'Tell the college-website story. Day one, one small server is enough. Day one hundred, a viral post sends ten lakh — one million — people. Nothing in the code changed, but the design could not grow. System design is the skill of planning for that moment.');
  card(s, MX, 1.65, 5.6, 4.35, 'ECFDF5');
  await iconCircle(s, 'FaServer', MX + 0.35, 1.95, 0.9, GREEN);
  txt(s, 'Day 1 · 100 students', MX + 1.45, 2.05, 4, 0.5, { fontSize: 22, bold: true, color: '166534', fontFace: 'Arial' });
  txt(s, [
    { text: 'One small server runs the website and the database', options: { bullet: true, breakLine: true } },
    { text: 'Pages load instantly', options: { bullet: true, breakLine: true } },
    { text: 'Nobody complains — the design is "good enough"', options: { bullet: true } },
  ], MX + 0.4, 3.15, 4.9, 2.5, { fontSize: 16, paraSpaceAfter: 8 });
  s.addShape(S.RIGHT_ARROW, { x: 6.42, y: 3.4, w: 0.6, h: 0.75, fill: { color: AMBER }, line: { type: 'none' } });
  card(s, 7.15, 1.65, 5.58, 4.35, 'FFF1F2');
  await iconCircle(s, 'FaFire', 7.5, 1.95, 0.9, CORAL);
  txt(s, 'Day 100 · 10 lakh (1 M) visitors', 8.6, 2.05, 4.1, 0.5, { fontSize: 22, bold: true, color: '9F1239', fontFace: 'Arial' });
  txt(s, [
    { text: 'CPU and memory run out', options: { bullet: true, breakLine: true } },
    { text: 'The database is flooded with queries', options: { bullet: true, breakLine: true } },
    { text: 'Pages take 20 seconds, then time out', options: { bullet: true, breakLine: true } },
    { text: 'The site goes down at the worst possible moment', options: { bullet: true } },
  ], 7.55, 3.15, 4.9, 2.6, { fontSize: 16, paraSpaceAfter: 8 });
  txt(s, 'The code never changed — the design simply was not built to grow.', MX, 6.25, 12.1, 0.5, { fontSize: 18, italic: true, bold: true, color: VIOLET, align: 'center' });
}

{
  const s = content('Foundations', 'Every good system stands on four pillars', 'Learn these four words by heart; interviewers expect them. Scalability is growth, availability is being reachable, reliability is being correct, performance is being fast. Security and cost sit underneath all four.');
  const pillars = [
    ['Scalability', 'FaChartLine', VIOLET, 'Handles more work by adding resources', '1,000 users today, 1 lakh (100,000) tomorrow'],
    ['Availability', 'FaHeartPulse', TEAL, 'Stays reachable whenever users need it', 'One server fails, another keeps serving'],
    ['Reliability', 'FaCircleCheck', BLUE, 'Does the right thing every time, without losing data', 'An order is saved even if a part fails'],
    ['Performance', 'FaGaugeHigh', AMBER, 'Responds quickly and efficiently', 'A product page opens in well under a second'],
  ];
  const w = 2.83, gap = 0.27;
  for (let i = 0; i < 4; i++) {
    const [t, ic, c, d, e] = pillars[i];
    const x = MX + i * (w + gap);
    card(s, x, 1.65, w, 4.3, tint(c, 0.9));
    await iconCircle(s, ic, x + 0.35, 1.95, 0.95, c);
    txt(s, t, x + 0.35, 3.05, w - 0.6, 0.5, { fontSize: 21, bold: true, color: c, fontFace: 'Arial' });
    txt(s, d, x + 0.35, 3.6, w - 0.6, 1.1, { fontSize: 15, color: DARK });
    txt(s, 'e.g. ' + e, x + 0.35, 4.75, w - 0.6, 1.0, { fontSize: 13, italic: true, color: '4B5563' });
  }
  await iconCircle(s, 'FaShieldHalved', MX, 6.2, 0.5, '334155');
  await iconCircle(s, 'FaPiggyBank', MX + 0.6, 6.2, 0.5, CORAL);
  txt(s, 'Underneath every pillar: security (only the right people get in) and cost (pay only for what you need).', MX + 1.3, 6.27, 11, 0.4, { fontSize: 15, color: '374151' });
}

{
  const s = content('Foundations', 'Two ways to grow: scale up or scale out', 'Vertical scaling is buying a bigger machine — easy but limited, and still one machine that can fail. Horizontal scaling is adding more machines behind a load balancer — almost unlimited and fault tolerant, but the application must be stateless and share its data.');
  // left: scale up
  card(s, MX, 1.6, 5.9, 4.9, 'FFFBEB');
  txt(s, 'Scale up (vertical)', MX + 0.35, 1.8, 5, 0.5, { fontSize: 22, bold: true, color: 'B45309', fontFace: 'Arial' });
  txt(s, 'Replace the server with a bigger one', MX + 0.35, 2.3, 5.3, 0.4, { fontSize: 15, color: '374151' });
  box(s, 'small', MX + 0.5, 3.55, 0.9, 0.7, 'compute');
  arrow(s, MX + 1.45, 3.9, MX + 1.9, 3.9);
  box(s, 'large', MX + 1.95, 3.3, 1.3, 1.2, 'compute', { fontSize: 13 });
  arrow(s, MX + 3.3, 3.9, MX + 3.75, 3.9);
  box(s, 'extra-large', MX + 3.8, 2.9, 1.8, 2.0, 'compute', { fontSize: 14 });
  txt(s, [
    { text: '+ Simple — no code changes', options: { breakLine: true, color: '166534' } },
    { text: '– Hard ceiling and big price jumps', options: { breakLine: true, color: '9F1239' } },
    { text: '– Still a single point of failure', options: { color: '9F1239' } },
  ], MX + 0.35, 5.15, 5.3, 1.2, { fontSize: 15, bold: true, paraSpaceAfter: 4 });
  // right: scale out
  const X = 6.83;
  card(s, X, 1.6, 5.9, 4.9, 'ECFDF5');
  txt(s, 'Scale out (horizontal)', X + 0.35, 1.8, 5, 0.5, { fontSize: 22, bold: true, color: '0F766E', fontFace: 'Arial' });
  txt(s, 'Add more servers behind a load balancer', X + 0.35, 2.3, 5.3, 0.4, { fontSize: 15, color: '374151' });
  box(s, 'Load\nbalancer', X + 0.4, 3.45, 1.35, 0.9, 'network');
  for (let i = 0; i < 4; i++) {
    const y = 2.85 + i * 0.55;
    box(s, `server ${i + 1}`, X + 3.6, y, 1.4, 0.45, 'compute', { fontSize: 11 });
    arrow(s, X + 1.75, 3.9, X + 3.6, y + 0.22, { width: 1.25 });
  }
  txt(s, [
    { text: '+ Nearly unlimited growth', options: { breakLine: true, color: '166534' } },
    { text: '+ Survives a server failure', options: { breakLine: true, color: '166534' } },
    { text: '– Needs stateless apps and shared data', options: { color: '9F1239' } },
  ], X + 0.35, 5.15, 5.3, 1.2, { fontSize: 15, bold: true, paraSpaceAfter: 4 });
}

// ---------------------------------------------------------------- PART 2
await sectionSlide(2, 'The AWS Toolbox', 'The building blocks — what each one does and when to reach for it', TEAL,
  ['Compute & scaling', 'Storage & databases', 'Caching & messaging', 'Network & front door', 'Security & observability'], 'FaScrewdriverWrench',
  'Part two is a tour of the AWS services that every design in this deck is built from. For each one: what it is in plain words, and when to use it.');

{
  const s = content('AWS Toolbox · Compute', 'Compute: where your code actually runs', 'Four ways to run code. EC2 gives full control. Auto Scaling keeps the right number of servers. Containers package an app with everything it needs — ECS is the AWS-native orchestrator, EKS is managed Kubernetes, and Fargate removes the servers underneath. Lambda runs a function only when an event happens. Lambda is not automatically cheapest: for steady, predictable load, containers or EC2 can cost less.');
  const items = [
    ['Amazon EC2', 'FaServer', 'C2410C', 'A virtual server you rent by the second. You pick the OS, CPU, memory and disk.', 'You need full control or long-running apps'],
    ['Auto Scaling', 'FaArrowsLeftRight', 'EA580C', 'Keeps the right number of servers running — e.g. min 2, desired 2, max 10.', 'Traffic rises and falls during the day'],
    ['Containers', 'FaCubes', 'D97706', 'ECS, EKS or Fargate: package app + dependencies once. Fargate means no servers to manage.', 'You run many microservices'],
    ['AWS Lambda', 'FaBolt', 'B45309', 'Runs a function when something happens — an upload, a sign-up, an API call.', 'Work is event-driven or spiky'],
  ];
  const w = 2.83, gap = 0.27;
  for (let i = 0; i < 4; i++) {
    const [t, ic, c, d, u] = items[i];
    const x = MX + i * (w + gap);
    card(s, x, 1.65, w, 4.95, 'FFF7ED');
    await iconCircle(s, ic, x + 0.35, 1.95, 0.9, c);
    txt(s, t, x + 0.35, 3.0, w - 0.55, 0.4, { fontSize: 18, bold: true, color: '7C2D12', fontFace: 'Arial' });
    txt(s, d, x + 0.35, 3.5, w - 0.55, 1.6, { fontSize: 14 });
    s.addShape(S.ROUNDED_RECTANGLE, { x: x + 0.25, y: 5.2, w: w - 0.5, h: 1.15, rectRadius: 0.1, fill: { color: 'FFFFFF' }, line: { color: 'FDBA74', width: 1 } });
    txt(s, [{ text: 'Use when: ', options: { bold: true, color: c } }, { text: u }], x + 0.4, 5.3, w - 0.8, 0.95, { fontSize: 13, valign: 'middle' });
  }
}

{
  const s = content('AWS Toolbox · Compute', 'Auto Scaling and load balancers keep you online', 'Walk the diagram left to right. The load balancer is the traffic controller. Health checks spot the sick server and stop sending it traffic. A CloudWatch alarm tells the Auto Scaling group to add servers when CPU — or a better metric such as requests per target or queue depth — stays above target, and to remove them when demand falls, never going below the minimum.');
  box(s, 'Users', MX, 3.35, 1.3, 0.75, 'client', { fontSize: 14 });
  arrow(s, MX + 1.3, 3.72, 2.5, 3.72);
  box(s, 'Application\nLoad Balancer', 2.5, 3.25, 1.75, 0.95, 'network', { fontSize: 13 });
  card(s, 4.95, 1.75, 3.05, 4.25, 'FFF7ED', { line: 'C2410C', dash: 'dash', noShadow: true });
  txt(s, 'Auto Scaling group\nmin 2 · desired 3 · max 10', 5.05, 1.85, 2.85, 0.6, { fontSize: 12, bold: true, color: '9A3412', align: 'center' });
  const ys = [2.6, 3.65, 4.7];
  ys.forEach((y, i) => {
    const sick = i === 2;
    box(s, sick ? 'EC2 · unhealthy' : `EC2 · healthy`, 5.3, y, 2.35, 0.7, sick ? 'bad' : 'compute', { fontSize: 13 });
    arrow(s, 4.25, 3.72, 5.3, y + 0.35, { dash: sick ? 'dash' : 'solid', color: sick ? 'BE123C' : '4C1D95' });
  });
  txt(s, '✕ failed health check → no traffic', 4.95, 5.5, 3.05, 0.4, { fontSize: 11, color: 'BE123C', italic: true, align: 'center' });
  box(s, 'CloudWatch alarm\nCPU > 60 % → add', 2.35, 5.15, 2.05, 0.85, 'observe', { fontSize: 12 });
  arrow(s, 4.4, 5.55, 4.95, 5.0, { color: '0E7490' });
  const lbs = [
    ['ALB · layer 7', 'HTTP/HTTPS. Routes by path or host: /api/orders → order service', '1D4ED8'],
    ['NLB · layer 4', 'TCP/UDP/TLS. Very high throughput, low latency, static IPs', '2563EB'],
    ['GWLB · layer 3', 'Puts firewalls and inspection appliances in the traffic path', '3B82F6'],
  ];
  lbs.forEach(([t, d, c], i) => {
    const y = 1.75 + i * 1.45;
    card(s, 8.45, y, 4.28, 1.27, tint(c, 0.9));
    txt(s, t, 8.7, y + 0.15, 3.9, 0.35, { fontSize: 16, bold: true, color: c, fontFace: 'Arial' });
    txt(s, d, 8.7, y + 0.52, 3.9, 0.7, { fontSize: 13 });
  });
}

{
  const s = content('AWS Toolbox · Storage', 'Three kinds of storage for three kinds of jobs', 'S3 is object storage for files and media — keep the photo in S3 and only its key in the database. EBS is a block disk attached to one server; it survives a stop, and on terminate it depends on the delete-on-termination setting. EFS is a shared file system many servers mount at once. Remember the difference between durability — not losing data — and availability — being able to reach it.');
  const items = [
    ['Amazon S3', 'Object storage', 'FaBoxArchive', '0F766E', 'A giant warehouse of labelled boxes', 'Photos, videos, backups, logs, static websites. Versioning, lifecycle rules, encryption, replication.'],
    ['Amazon EBS', 'Block storage', 'FaHardDrive', '0E7490', 'A hard disk plugged into one server', 'Operating system, app data and database files for a single EC2 instance.'],
    ['Amazon EFS', 'Shared file storage', 'FaFolderOpen', '0369A1', 'A shared network drive for many servers', 'Files that several app servers must read and write at the same time.'],
  ];
  const w = 3.9, gap = 0.21;
  for (let i = 0; i < 3; i++) {
    const [t, k, ic, c, a, d] = items[i];
    const x = MX + i * (w + gap);
    card(s, x, 1.6, w, 3.75, tint(c, 0.9));
    await iconCircle(s, ic, x + 0.35, 1.9, 0.9, c);
    txt(s, t, x + 1.45, 1.95, 2.4, 0.45, { fontSize: 20, bold: true, color: c, fontFace: 'Arial' });
    txt(s, k, x + 1.45, 2.4, 2.4, 0.35, { fontSize: 13, bold: true, color: '374151' });
    txt(s, `"${a}"`, x + 0.35, 3.05, w - 0.6, 0.45, { fontSize: 15, italic: true, color: c });
    txt(s, d, x + 0.35, 3.6, w - 0.6, 1.6, { fontSize: 14 });
  }
  card(s, MX, 5.6, 12.13, 1.15, INK);
  txt(s, '11 nines', MX + 0.35, 5.68, 2.6, 0.95, { fontSize: 36, bold: true, color: 'FCD34D', fontFace: 'Arial', valign: 'middle' });
  txt(s, 'S3 Standard is designed for 99.999999999 % durability (data is not lost) and 99.99 % availability (data can be reached). Durable and available are different promises.', MX + 3.0, 5.72, 8.9, 0.9, { fontSize: 15, color: 'FFFFFF', valign: 'middle' });
}

{
  const s = content('AWS Toolbox · Databases', 'Databases: choose by how you read and write', 'Left: RDS, the managed relational database. Multi-AZ keeps a synchronous standby in another Availability Zone for automatic failover — it is for availability and does not serve normal reads. Read replicas copy data asynchronously and do serve reads — they are for read scaling and can lag. Right: DynamoDB spreads data by partition key; a poor key concentrates traffic on one hot partition.');
  card(s, MX, 1.6, 6.05, 5.15, 'F0FDF4');
  txt(s, 'Amazon RDS · relational, managed', MX + 0.3, 1.75, 5.6, 0.4, { fontSize: 18, bold: true, color: '166534', fontFace: 'Arial' });
  box(s, 'App', MX + 0.3, 3.6, 1.0, 0.7, 'compute');
  box(s, 'Primary\nAZ a', 2.55, 2.45, 1.4, 0.85, 'data');
  box(s, 'Standby\nAZ b', 4.75, 2.45, 1.4, 0.85, 'data');
  arrow(s, 3.95, 2.87, 4.75, 2.87, { label: 'sync copy', lw: 1.2, dy: -0.05 });
  box(s, 'Read\nreplica 1', 2.55, 4.45, 1.4, 0.85, 'data');
  box(s, 'Read\nreplica 2', 4.75, 4.45, 1.4, 0.85, 'data');
  arrow(s, 1.9, 3.75, 2.55, 2.9, { label: 'writes', lw: 0.8, dx: -0.35 });
  arrow(s, 1.9, 4.15, 2.55, 4.85, { label: 'reads', lw: 0.8, dx: -0.35, dy: 0.25 });
  arrow(s, 3.25, 3.3, 3.25, 4.45, { dash: 'dash', label: 'async', lw: 0.8, dx: 0.45 });
  arrow(s, 3.6, 3.3, 5.2, 4.45, { dash: 'dash' });
  txt(s, [{ text: 'Multi-AZ', options: { bold: true, color: '166534' } }, { text: ' = availability (automatic failover)', options: { breakLine: true } },
    { text: 'Read replicas', options: { bold: true, color: '166534' } }, { text: ' = read scaling (may lag)' }], MX + 0.3, 5.6, 5.6, 0.95, { fontSize: 14 });
  const X = 6.9;
  card(s, X, 1.6, 5.83, 5.15, 'F5F3FF');
  txt(s, 'Amazon DynamoDB · NoSQL at any scale', X + 0.3, 1.75, 5.4, 0.4, { fontSize: 18, bold: true, color: '5B21B6', fontFace: 'Arial' });
  txt(s, 'Data is spread across partitions by the partition key.', X + 0.3, 2.2, 5.4, 0.35, { fontSize: 14 });
  txt(s, 'Good key: user_id', X + 0.3, 2.75, 3, 0.3, { fontSize: 13, bold: true, color: '166534' });
  for (let i = 0; i < 4; i++) box(s, 'P' + (i + 1), X + 0.3 + i * 1.32, 3.1, 1.15, 0.7, 'good', { fontSize: 13 });
  txt(s, 'Bad key: today\'s date', X + 0.3, 4.0, 3, 0.3, { fontSize: 13, bold: true, color: '9F1239' });
  for (let i = 0; i < 4; i++) box(s, i === 0 ? 'P1 🔥 hot' : 'P' + (i + 1) + ' idle', X + 0.3 + i * 1.32, 4.35, 1.15, 0.7, i === 0 ? 'bad' : 'external', { fontSize: 12 });
  txt(s, 'Start from your access patterns, then pick the key. Reads can be eventually or strongly consistent.', X + 0.3, 5.6, 5.3, 0.95, { fontSize: 14 });
}

{
  const s = content('AWS Toolbox · Caching', 'Caching: remember the answers you give often', 'Cache-aside in five steps. The app asks the cache first. A hit returns immediately from memory. A miss goes to the database, then the answer is saved in the cache with a time to live so the next thousand requests are hits. The hard part is invalidation — when the product changes, the old cached copy must expire or be deleted.');
  box(s, 'Application', MX, 3.3, 1.9, 0.9, 'compute', { fontSize: 14 });
  box(s, 'ElastiCache\n(Redis)', 4.6, 1.75, 2.1, 0.95, 'cache', { fontSize: 14 });
  box(s, 'Database', 4.6, 4.95, 2.1, 0.95, 'data', { fontSize: 14 });
  arrow(s, 2.5, 3.45, 4.6, 2.0, { label: '1 · check cache first', lw: 2.0, lx: 1.2, ly: 2.25, align: 'left' });
  arrow(s, 4.6, 2.45, 2.5, 3.6, { color: '15803D', label: '2 · HIT → return in < 1 ms', lw: 2.3, lx: 3.05, ly: 3.2, align: 'left', labelColor: '15803D' });
  arrow(s, 2.5, 4.05, 4.6, 5.4, { color: 'BE123C', label: '3 · MISS → read the database', lw: 2.5, lx: 1.0, ly: 4.95, align: 'left', labelColor: 'BE123C' });
  arrow(s, 5.65, 4.95, 5.65, 2.7, { color: 'B45309', label: '4 · save it with a TTL', lw: 1.9, lx: 5.8, ly: 3.7, align: 'left', labelColor: 'B45309' });
  txt(s, '5 · the next thousand requests are fast hits', 6.95, 1.85, 1.9, 0.85, { fontSize: 13, italic: true, bold: true, color: VIOLET });
  const facts = [
    ['TTL — time to live', 'How long a cached answer stays valid before it is fetched again.', 'B91C1C', 'FaClock'],
    ['Invalidation', 'When data changes, delete or update the cached copy so users never see stale data for long.', 'DC2626', 'FaBroom'],
    ['Other strategies', 'Write-through (write cache and DB together), write-behind (write cache now, DB later).', 'EF4444', 'FaLayerGroup'],
  ];
  for (let i = 0; i < facts.length; i++) {
    const [t, d, c, ic] = facts[i];
    const y = 1.65 + i * 1.7;
    card(s, 9.05, y, 3.68, 1.5, tint(c, 0.9));
    await iconCircle(s, ic, 9.25, y + 0.2, 0.55, c);
    txt(s, t, 9.95, y + 0.22, 2.7, 0.4, { fontSize: 15, bold: true, color: c, fontFace: 'Arial' });
    txt(s, d, 9.25, y + 0.8, 3.35, 0.7, { fontSize: 12 });
  }
}

{
  const s = content('AWS Toolbox · Messaging', 'Messaging: stop making users wait', 'When a customer clicks Place order, payment, stock, email and analytics should not all happen while they wait. Put the work on a queue. SQS is a to-do list where each job goes to one worker. SNS is a loudspeaker: one event, many listeners. EventBridge is a router that sends events to targets based on rules. Standard SQS delivers at least once, so every consumer must be idempotent.');
  const cols = [
    ['Amazon SQS', 'A queue · one job, one worker', 'BE185D'],
    ['Amazon SNS', 'A broadcast · one event, many listeners', 'DB2777'],
    ['Amazon EventBridge', 'A router · rules send events to targets', 'A21CAF'],
  ];
  const w = 3.9, gap = 0.21;
  cols.forEach(([t, d, c], i) => {
    const x = MX + i * (w + gap);
    card(s, x, 1.6, w, 3.95, tint(c, 0.92));
    txt(s, t, x + 0.3, 1.75, w - 0.5, 0.4, { fontSize: 19, bold: true, color: c, fontFace: 'Arial' });
    txt(s, d, x + 0.3, 2.15, w - 0.5, 0.35, { fontSize: 14, color: '374151' });
  });
  // SQS mini
  box(s, 'Order API', MX + 0.25, 3.25, 1.05, 0.65, 'compute', { fontSize: 11 });
  box(s, 'queue', MX + 1.55, 3.25, 0.95, 0.65, 'messaging', { fontSize: 11 });
  box(s, 'Worker', MX + 2.75, 3.25, 0.95, 0.65, 'compute', { fontSize: 11 });
  arrow(s, MX + 1.3, 3.57, MX + 1.55, 3.57); arrow(s, MX + 2.5, 3.57, MX + 2.75, 3.57);
  box(s, 'DLQ after 5 failures', MX + 1.2, 4.35, 1.7, 0.55, 'bad', { fontSize: 11 });
  arrow(s, MX + 2.02, 3.9, MX + 2.02, 4.35, { dash: 'dash', color: 'BE123C' });
  // SNS mini
  const X2 = MX + w + gap;
  box(s, 'order\nplaced', X2 + 0.25, 3.45, 0.95, 0.75, 'compute', { fontSize: 11 });
  box(s, 'topic', X2 + 1.5, 3.5, 0.85, 0.65, 'messaging', { fontSize: 11 });
  ['email', 'analytics', 'inventory'].forEach((l, j) => {
    box(s, l, X2 + 2.75, 2.75 + j * 0.75, 0.95, 0.55, 'compute', { fontSize: 11 });
    arrow(s, X2 + 2.35, 3.82, X2 + 2.75, 3.02 + j * 0.75, { width: 1.25 });
  });
  arrow(s, X2 + 1.2, 3.82, X2 + 1.5, 3.82);
  // EventBridge mini
  const X3 = MX + 2 * (w + gap);
  box(s, 'S3 upload\nevent', X3 + 0.25, 3.45, 0.95, 0.75, 'storage', { fontSize: 11 });
  box(s, 'event\nbus', X3 + 1.5, 3.45, 0.85, 0.75, 'messaging', { fontSize: 11 });
  box(s, 'rule → Lambda', X3 + 2.6, 2.95, 1.15, 0.6, 'compute', { fontSize: 11 });
  box(s, 'rule → search', X3 + 2.6, 4.1, 1.15, 0.6, 'compute', { fontSize: 11 });
  arrow(s, X3 + 1.2, 3.82, X3 + 1.5, 3.82);
  arrow(s, X3 + 2.35, 3.7, X3 + 2.6, 3.25, { width: 1.25 }); arrow(s, X3 + 2.35, 3.95, X3 + 2.6, 4.4, { width: 1.25 });
  card(s, MX, 5.8, 12.13, 0.95, 'FDF2F8', { line: 'F9A8D4' });
  await iconCircle(s, 'FaRotate', MX + 0.25, 5.98, 0.6, 'BE185D');
  txt(s, [{ text: 'Idempotency: ', options: { bold: true, color: 'BE185D' } }, { text: 'SQS standard may deliver a message twice — processing it twice must give the same result (never charge a card twice). Use FIFO queues when order matters.' }], MX + 1.05, 5.9, 10.9, 0.75, { fontSize: 14, valign: 'middle' });
}

{
  const s = content('AWS Toolbox · Networking', 'The network: a private, layered fortress', 'A VPC is your own private network. Public subnets hold only the load balancer and NAT gateways. App servers live in private subnets; databases live in isolated subnets with no internet route. Security groups chain the tiers: the load balancer accepts HTTPS from the internet, the app accepts traffic only from the load balancer, and the database only from the app. Every tier spans three Availability Zones.');
  box(s, 'Internet\nusers', MX, 3.45, 1.2, 0.85, 'client', { fontSize: 13 });
  arrow(s, MX + 1.2, 3.87, 2.25, 3.87, { label: 'HTTPS', lw: 0.8 });
  card(s, 2.25, 1.55, 7.75, 5.25, 'FAF5FF', { line: VIOLET, noShadow: true });
  txt(s, 'VPC 10.0.0.0/16 · ap-south-1 (Mumbai)', 2.45, 1.62, 6, 0.3, { fontSize: 12, bold: true, color: '5B21B6' });
  const tiers = [
    ['Public subnets', 'ECFDF5', '059669', 2.0],
    ['Private app subnets', 'EFF6FF', '2563EB', 3.55],
    ['Isolated data subnets', 'FFF7ED', 'EA580C', 5.1],
  ];
  tiers.forEach(([t, f, c, y]) => {
    card(s, 2.45, y, 7.35, 1.4, f, { line: c, dash: 'dash', noShadow: true });
    txt(s, t, 2.6, y + 0.07, 3, 0.28, { fontSize: 11, bold: true, color: c });
  });
  ['AZ a', 'AZ b', 'AZ c'].forEach((az, i) => txt(s, az, 4.0 + i * 1.95, 6.52, 1.2, 0.24, { fontSize: 11, bold: true, color: GRAY, align: 'center' }));
  box(s, 'Application Load Balancer', 4.0, 2.45, 3.4, 0.75, 'network', { fontSize: 13 });
  box(s, 'NAT', 8.0, 2.45, 1.1, 0.75, 'network', { fontSize: 12 });
  [0, 1, 2].forEach((i) => {
    box(s, 'App', 3.95 + i * 1.95, 4.0, 1.3, 0.72, 'compute', { fontSize: 13 });
    arrow(s, 5.7, 3.2, 4.6 + i * 1.95, 4.0, { width: 1.25 });
  });
  box(s, 'RDS primary', 3.85, 5.55, 1.5, 0.72, 'data', { fontSize: 12 });
  box(s, 'RDS standby', 5.8, 5.55, 1.5, 0.72, 'data', { fontSize: 12 });
  box(s, 'ElastiCache', 7.75, 5.55, 1.5, 0.72, 'cache', { fontSize: 12 });
  arrow(s, 4.6, 4.72, 4.6, 5.55, { width: 1.25 });
  arrow(s, 8.5, 4.72, 8.5, 5.55, { width: 1.25 });
  arrow(s, 5.35, 5.9, 5.8, 5.9, { dash: 'dash', width: 1.25 });
  arrow(s, 8.5, 4.0, 8.5, 3.2, { dash: 'dash', width: 1.25, color: '1D4ED8' });
  const sgs = [['sg-alb', '443 from the internet', '059669'], ['sg-app', 'only from sg-alb', '2563EB'], ['sg-db', 'only from sg-app', 'EA580C']];
  sgs.forEach(([n, d, c], i) => {
    const y = 2.0 + i * 1.55;
    card(s, 10.3, y, 2.43, 1.4, tint(c, 0.88));
    txt(s, n, 10.5, y + 0.15, 2.1, 0.4, { fontSize: 16, bold: true, color: c, fontFace: 'Arial' });
    txt(s, d, 10.5, y + 0.6, 2.1, 0.7, { fontSize: 13 });
  });
}

{
  const s = content('AWS Toolbox · Front door', 'From a domain name to your code', 'Follow one request. Route 53 answers "where is this name?" and can route by latency, weight, failover or geography. CloudFront serves cached files from an edge location near the user — a visitor far from Mumbai gets images from nearby. API Gateway is the managed front door for APIs: authentication, throttling, validation and WebSockets. Then your code runs on Lambda, ECS or EC2.');
  const steps = [
    ['User', 'client', 'Types lnk.example or opens the app', 'FaUser'],
    ['Route 53', 'edge', 'DNS — the internet\'s phone book. Simple, weighted, latency, failover and geolocation routing.', 'FaRoute'],
    ['CloudFront + WAF', 'edge', 'CDN — caches content at edge locations close to users. WAF filters attacks.', 'FaGlobe'],
    ['API Gateway', 'edge', 'Managed API front door: auth, throttling, request validation, WebSockets.', 'FaPlug'],
    ['Your code', 'compute', 'Lambda, ECS containers or EC2 servers behind it.', 'FaMicrochip'],
  ];
  const w = 2.25, gap = 0.22;
  for (let i = 0; i < steps.length; i++) {
    const [t, k, d, ic] = steps[i];
    const x = MX + i * (w + gap);
    box(s, t, x, 1.75, w, 0.85, k, { fontSize: 15 });
    if (i < steps.length - 1) arrow(s, x + w, 2.17, x + w + gap, 2.17, { width: 2 });
    card(s, x, 2.95, w, 3.0, tint(KIND[k][1], 0.92));
    await iconCircle(s, ic, x + 0.25, 3.15, 0.6, KIND[k][1]);
    txt(s, d, x + 0.25, 3.9, w - 0.45, 1.95, { fontSize: 14 });
  }
  chips(s, ['Latency routing → nearest healthy region', 'Failover routing → backup region', 'Static files: S3 + CloudFront'], 6.2, [VIOLET, TEAL, AMBER]);
}

{
  const s = content('AWS Toolbox · Security', 'Security is designed in from day one', 'Least privilege is the golden rule: give each person and each service only the permissions it needs. Use roles with temporary credentials instead of keys — an instance role for EC2, Pod Identity or IRSA on EKS, and OIDC for GitHub Actions. Never hard-code secrets; keep them in Secrets Manager or Parameter Store. Encrypt at rest with KMS and in transit with ACM certificates. WAF and Shield protect the edge.');
  const items = [
    ['IAM least privilege', 'Each user and service gets only the actions it needs — never "admin" for convenience.', 'FaUserShield', '334155'],
    ['Roles, not keys', 'EC2 instance roles, EKS Pod Identity, GitHub OIDC — short-lived credentials only.', 'FaIdCard', '475569'],
    ['Secrets Manager', 'Database passwords and API keys stored, retrieved at runtime and rotated.', 'FaKey', '7C3AED'],
    ['Encrypt everything', 'KMS keys for data at rest; TLS certificates from ACM for data in transit.', 'FaLock', '0D9488'],
    ['WAF + Shield', 'Block common web exploits and bad bots; absorb DDoS floods at the edge.', 'FaShieldHalved', 'E11D48'],
    ['Private networks', 'Apps and databases in private subnets; security groups allow only the tier above.', 'FaNetworkWired', '2563EB'],
  ];
  const w = 3.9, h = 2.4, gx = 0.21, gy = 0.25;
  for (let i = 0; i < items.length; i++) {
    const [t, d, ic, c] = items[i];
    const x = MX + (i % 3) * (w + gx), y = 1.6 + Math.floor(i / 3) * (h + gy);
    card(s, x, y, w, h, tint(c, 0.9));
    await iconCircle(s, ic, x + 0.3, y + 0.3, 0.75, c);
    txt(s, t, x + 1.25, y + 0.45, w - 1.45, 0.45, { fontSize: 18, bold: true, color: c, fontFace: 'Arial' });
    txt(s, d, x + 0.3, y + 1.25, w - 0.55, 1.05, { fontSize: 14 });
  }
}

{
  const s = content('AWS Toolbox · Observability', 'Observability: see problems before users do', 'Three signals. Metrics tell you what is happening right now. Logs tell you what happened. Traces follow one request across services and show where the time went — that is how you find the slow database call hiding behind a fast API. SLI is the measurement, SLO is the target, SLA is the promise to customers with consequences. A 99.9 percent SLO over 30 days leaves about 43 minutes of error budget.');
  const sig = [
    ['Metrics', 'What is happening now', 'CPU, request count, errors, latency — graphed and alarmed in CloudWatch.', 'FaChartLine', '0E7490'],
    ['Logs', 'What happened', 'Detailed records of each event, searchable in CloudWatch Logs.', 'FaFileLines', '0891B2'],
    ['Traces', 'Where the time went', 'X-Ray / OpenTelemetry follow one request through every service.', 'FaRoute', '0369A1'],
  ];
  const w = 3.9, gap = 0.21;
  for (let i = 0; i < 3; i++) {
    const [t, q, d, ic, c] = sig[i];
    const x = MX + i * (w + gap);
    card(s, x, 1.6, w, 2.75, tint(c, 0.9));
    await iconCircle(s, ic, x + 0.3, 1.85, 0.75, c);
    txt(s, t, x + 1.25, 1.88, 2.5, 0.42, { fontSize: 20, bold: true, color: c, fontFace: 'Arial' });
    txt(s, q, x + 1.25, 2.3, 2.5, 0.35, { fontSize: 14, italic: true, color: '374151' });
    txt(s, d, x + 0.3, 2.85, w - 0.55, 1.35, { fontSize: 14 });
  }
  const chain = [['SLI', 'the measurement', 'success rate of requests'], ['SLO', 'the target', '99.9 % over 30 days'], ['SLA', 'the promise', 'contract with consequences']];
  chain.forEach(([t, k, e], i) => {
    const x = MX + i * 2.75;
    s.addText([{ text: t, options: { fontSize: 22, bold: true, color: 'FFFFFF', breakLine: true } }, { text: k, options: { fontSize: 13, color: 'E0E7FF', breakLine: true } }, { text: e, options: { fontSize: 12, italic: true, color: 'FFFFFF' } }],
      { shape: S.ROUNDED_RECTANGLE, x, y: 4.7, w: 2.4, h: 1.65, rectRadius: 0.12, fill: { color: ['0E7490', '7C3AED', '1E1B4B'][i] }, line: { type: 'none' }, align: 'center', valign: 'middle', margin: 4 });
    if (i < 2) arrow(s, x + 2.4, 5.52, x + 2.75, 5.52, { width: 2 });
  });
  card(s, 8.95, 4.7, 3.78, 1.65, 'FEF3C7', { line: AMBER });
  txt(s, '≈ 43 min', 9.15, 4.8, 3.4, 0.7, { fontSize: 32, bold: true, color: 'B45309', fontFace: 'Arial' });
  txt(s, 'of allowed downtime per 30 days at a 99.9 % SLO — your error budget.', 9.15, 5.5, 3.45, 0.8, { fontSize: 13 });
}

// ---------------------------------------------------------------- PART 3
await sectionSlide(3, 'Designing Real Systems', 'Four complete designs, each stressing a different part of the cloud', AMBER,
  ['LinkLite — URL shortener', 'PicShare — photo sharing', 'ChatPulse — real-time chat', 'ShopStack — online store'], 'FaSitemap',
  'Now we put the blocks together. Each design starts from requirements and numbers, then the architecture, then the one hard problem that makes it interesting.');

{
  const s = content('Design 1 · LinkLite', 'LinkLite: a URL shortener built for reads', 'Reads beat writes one hundred to one, so the design is optimised for the redirect. CloudFront and API Gateway in front, a Lambda function that checks Redis first and DynamoDB on a miss. Short codes come from ID blocks of one thousand reserved in DynamoDB, shuffled by a reversible permutation and Base62-encoded to seven characters — 3.5 trillion possible codes. Redirects are 302 so every click is counted; click events go to SQS and are aggregated in the background.');
  const y = 3.05, h = 0.9, w = 1.85;
  box(s, 'User', MX, y, 1.4, h, 'client', { fontSize: 14 });
  box(s, 'CloudFront\n+ WAF', 2.4, y, w, h, 'edge', { fontSize: 13 });
  box(s, 'API Gateway', 4.65, y, w, h, 'edge', { fontSize: 13 });
  box(s, 'Lambda\nredirect + create', 6.9, y, w, h, 'compute', { fontSize: 13 });
  arrow(s, MX + 1.4, y + 0.45, 2.4, y + 0.45);
  arrow(s, 4.25, y + 0.45, 4.65, y + 0.45);
  arrow(s, 6.5, y + 0.45, 6.9, y + 0.45);
  box(s, 'ElastiCache Redis\nhot mappings', 9.7, 1.65, 2.9, 0.85, 'cache', { fontSize: 13 });
  box(s, 'DynamoDB · links', 9.7, 3.08, 2.9, 0.85, 'data', { fontSize: 13 });
  box(s, 'DynamoDB · id_ranges', 9.7, 4.5, 2.9, 0.85, 'data', { fontSize: 13 });
  arrow(s, 8.75, y + 0.3, 9.7, 2.08, { label: '1 · check cache', lw: 1.5, lx: 7.6, ly: 2.2, align: 'left' });
  arrow(s, 8.75, y + 0.45, 9.7, y + 0.48, { label: '2 · on a miss', lw: 1.0, lx: 8.75, ly: 3.08, align: 'left' });
  arrow(s, 8.75, y + 0.65, 9.7, 4.92, { label: 'reserve 1,000 IDs', lw: 1.6, lx: 8.0, ly: 4.95, align: 'left' });
  box(s, 'SQS\nclick events', 6.9, 4.7, w, 0.8, 'messaging', { fontSize: 12 });
  box(s, 'Lambda\naggregator', 4.65, 4.7, w, 0.8, 'compute', { fontSize: 12 });
  box(s, 'DynamoDB\ndaily stats', 2.4, 4.7, w, 0.8, 'data', { fontSize: 12 });
  arrow(s, 7.82, y + h, 7.82, 4.7, { dash: 'dash', label: 'link.clicked', lw: 1.1, lx: 6.65, ly: 4.15, align: 'left' });
  arrow(s, 6.9, 5.1, 6.5, 5.1);
  arrow(s, 4.65, 5.1, 4.25, 5.1);
  chips(s, ['100 M redirects / day', '12,000 req/s at peak', 'Reads : writes = 100 : 1', '7-char Base62 = 3.5 trillion codes', '302 redirect counts every click'], 6.05, [VIOLET, TEAL, AMBER, CORAL, BLUE]);
}

{
  const s = content('Design 2 · PicShare', 'PicShare: photo uploads and a fast feed', 'Two pipelines. Uploads: the app gets a pre-signed URL and sends the photo straight to S3 — no servers in the middle, no AWS credentials on the phone. An S3 event triggers a Lambda that makes three sizes, and CloudFront serves them worldwide. Feed: normal authors push new posts into their followers\' feeds; celebrities with over one hundred thousand followers are pulled at read time, so one celebrity post does not create millions of writes.');
  txt(s, 'UPLOAD PIPELINE', MX, 1.6, 4, 0.3, { fontSize: 12, bold: true, color: '0F766E', charSpacing: 2 });
  const up = [['App', 'client'], ['post-service\npre-signed URL', 'compute'], ['S3 originals', 'storage'], ['Lambda\nimage-resizer', 'compute'], ['S3 · 3 sizes', 'storage'], ['CloudFront', 'edge']];
  const w = 1.72, g = 0.36;
  up.forEach(([l, k], i) => {
    const x = MX + i * (w + g);
    box(s, l, x, 2.0, w, 0.85, k, { fontSize: 12 });
    if (i < up.length - 1) arrow(s, x + w, 2.42, x + w + g, 2.42);
  });
  txt(s, '150 · 640 · 1080 px', MX + 4 * (w + g), 2.92, w, 0.3, { fontSize: 11, italic: true, color: '0F766E', align: 'center' });
  txt(s, 'FEED PIPELINE', MX, 3.45, 4, 0.3, { fontSize: 12, bold: true, color: 'BE185D', charSpacing: 2 });
  const feed = [['SNS\npost events', 'messaging'], ['SQS\nfeed-fanout', 'messaging'], ['fan-out\nworkers', 'compute'], ['DynamoDB\nfeed_items', 'data'], ['feed-service\n+ Redis cache', 'compute'], ['App', 'client']];
  feed.forEach(([l, k], i) => {
    const x = MX + i * (w + g);
    box(s, l, x, 3.85, w, 0.85, k, { fontSize: 12 });
    if (i < feed.length - 1) arrow(s, x + w, 4.27, x + w + g, 4.27);
  });
  box(s, 'DynamoDB posts\n(celebrity posts)', MX + 4 * (w + g) - 0.1, 5.05, w + 0.2, 0.8, 'data', { fontSize: 11 });
  arrow(s, MX + 4 * (w + g) + w / 2, 5.05, MX + 4 * (w + g) + w / 2, 4.7, { label: 'pull', lw: 0.6, dx: 0.45 });
  card(s, MX, 5.0, 6.1, 0.85, 'FDF2F8', { line: 'F9A8D4', noShadow: true });
  txt(s, [{ text: 'Hybrid fan-out: ', options: { bold: true, color: 'BE185D' } }, { text: 'push for authors with ≤ 100,000 followers, pull for celebrities above that.' }], MX + 0.2, 5.07, 5.8, 0.72, { fontSize: 13, valign: 'middle' });
  chips(s, ['20 M daily users', '2 M uploads / day', '10,000 feed loads/s peak', 'Media in S3, never in the DB'], 6.15, [TEAL, AMBER, PINK, VIOLET]);
}

{
  const s = content('Design 3 · ChatPulse', 'ChatPulse: messages in real time', 'Users hold a WebSocket open to API Gateway, so the server can push without being asked. Every message is saved to DynamoDB first — once acknowledged, it is never lost. Then: if the recipient is online, push through their connection; if offline, record a pending delivery and send a push notification. When they reconnect, the app calls sync and fetches what it missed. Messages are ordered by time-sortable IDs and de-duplicated by message ID.');
  box(s, 'Alice', MX, 3.15, 1.3, 0.85, 'client', { fontSize: 14 });
  box(s, 'API Gateway\nWebSocket API', 2.3, 3.15, 2.0, 0.85, 'edge', { fontSize: 13 });
  box(s, 'Lambda\nsendMessage', 4.75, 3.15, 1.85, 0.85, 'compute', { fontSize: 13 });
  arrow(s, MX + 1.3, 3.57, 2.3, 3.57, { both: true });
  arrow(s, 4.3, 3.57, 4.75, 3.57);
  box(s, 'DynamoDB · messages', 4.45, 1.65, 2.45, 0.75, 'data', { fontSize: 12 });
  arrow(s, 5.67, 3.15, 5.67, 2.4, { label: '1 · save first', lw: 1.3, dx: 0.8 });
  box(s, 'DynamoDB · connections', 4.45, 4.75, 2.45, 0.75, 'data', { fontSize: 12 });
  arrow(s, 5.67, 4.0, 5.67, 4.75, { label: 'who is online?', lw: 1.4, dx: 0.85 });
  s.addText('Recipient\nonline?', { shape: S.DIAMOND, x: 7.1, y: 2.85, w: 1.9, h: 1.45, fill: { color: 'FEF3C7' }, line: { color: 'B45309', width: 1.75 }, color: '451A03', fontSize: 13, bold: true, align: 'center', valign: 'middle' });
  arrow(s, 6.6, 3.57, 7.1, 3.57, { label: '2', lw: 0.3 });
  box(s, 'Push over\nWebSocket', 9.55, 1.6, 1.6, 0.85, 'edge', { fontSize: 12 });
  box(s, 'Bob\n(online)', 11.45, 1.6, 1.28, 0.85, 'client', { fontSize: 12 });
  arrow(s, 8.05, 2.85, 9.55, 2.02, { label: 'yes', lw: 0.5, color: '15803D', labelColor: '15803D', dx: -0.2 });
  arrow(s, 11.15, 2.02, 11.45, 2.02);
  box(s, 'pending + SQS\n→ SNS push', 9.55, 4.65, 1.6, 0.85, 'messaging', { fontSize: 12 });
  box(s, 'Carol\n(offline)', 11.45, 4.65, 1.28, 0.85, 'client', { fontSize: 12 });
  arrow(s, 8.05, 4.3, 9.55, 5.07, { label: 'no', lw: 0.5, color: 'BE123C', labelColor: 'BE123C', dx: -0.2, dy: 0.3 });
  arrow(s, 11.15, 5.07, 11.45, 5.07);
  txt(s, 'reconnects → GET /v1/sync', 10.6, 5.55, 2.2, 0.3, { fontSize: 11, italic: true, color: GRAY, align: 'right' });
  chips(s, ['3 M live connections', '25,000 messages/s peak', 'Ordered by ULID per chat', 'At-least-once + de-dupe by ID'], 6.15, [AMBER, VIOLET, TEAL, CORAL]);
}

{
  const s = content('Design 4 · ShopStack', 'ShopStack: an online store that never oversells', 'Microservices on ECS behind one load balancer. Placing an order writes the order and an outbox event in one database transaction, so the event can never be lost. SNS fans it out to inventory, payment and notification queues. Inventory reserves stock with a conditional update — it only succeeds if enough stock is available, so two buyers can never both get the last item. Payment uses an idempotency key, and only a verified provider webhook confirms the order.');
  box(s, 'Shopper', MX, 1.6, 1.35, 0.75, 'client', { fontSize: 13 });
  box(s, 'CloudFront · WAF', 2.35, 1.6, 2.0, 0.75, 'edge', { fontSize: 12 });
  box(s, 'ALB', 4.75, 1.6, 1.05, 0.75, 'network', { fontSize: 12 });
  box(s, 'search · catalog · cart · order · payment · inventory · notification · recommendation\nECS Fargate microservices', 6.2, 1.6, 6.53, 0.75, 'compute', { fontSize: 12 });
  arrow(s, MX + 1.35, 1.97, 2.35, 1.97); arrow(s, 4.35, 1.97, 4.75, 1.97); arrow(s, 5.8, 1.97, 6.2, 1.97);
  const y = 3.3;
  box(s, 'order-service', MX, y, 1.7, 0.8, 'compute', { fontSize: 12 });
  box(s, 'RDS orders\n+ outbox (1 txn)', 2.7, y, 2.05, 0.8, 'data', { fontSize: 12 });
  box(s, 'SNS\norder events', 5.15, y, 1.55, 0.8, 'messaging', { fontSize: 12 });
  arrow(s, MX + 1.7, y + 0.4, 2.7, y + 0.4);
  arrow(s, 4.75, y + 0.4, 5.15, y + 0.4, { dash: 'dash' });
  const qs = [['SQS inventory', 'inventory-service', 'reserve if available ≥ qty'], ['SQS payment', 'payment-service', 'idempotency key'], ['SQS notification', 'notification-service', 'email / SMS']];
  qs.forEach(([q, svc, note], i) => {
    const yy = 2.65 + i * 0.75;
    box(s, q, 7.1, yy, 1.75, 0.6, 'messaging', { fontSize: 11 });
    box(s, svc, 9.2, yy, 1.85, 0.6, 'compute', { fontSize: 11 });
    arrow(s, 6.7, y + 0.4, 7.1, yy + 0.3, { width: 1.25 });
    arrow(s, 8.85, yy + 0.3, 9.2, yy + 0.3, { width: 1.25 });
    if (i !== 1) txt(s, note, 11.15, yy + 0.15, 1.6, 0.3, { fontSize: 11, italic: true, color: GRAY });
  });
  box(s, 'Payment provider', 11.2, 3.4, 1.53, 0.6, 'external', { fontSize: 11 });
  arrow(s, 11.05, 3.7, 11.2, 3.7, { both: true });
  txt(s, 'ORDER STATES', MX, 4.95, 3, 0.3, { fontSize: 12, bold: true, color: '9F1239', charSpacing: 2 });
  const states = [['PENDING', 'warn', 1.55], ['PAYMENT_PROCESSING', 'warn', 2.55], ['CONFIRMED', 'good', 1.75], ['SHIPPED', 'good', 1.45], ['DELIVERED', 'good', 1.65]];
  let x = MX;
  const pos = [];
  states.forEach(([l, k, w], i) => {
    box(s, l, x, 5.3, w, 0.6, k, { fontSize: 12 });
    pos.push([x, w]);
    if (i < states.length - 1) arrow(s, x + w, 5.6, x + w + 0.4, 5.6);
    x += w + 0.4;
  });
  box(s, 'CANCELLED', 3.4, 6.2, 2.0, 0.55, 'bad', { fontSize: 12 });
  [0, 1, 2].forEach((i) => arrow(s, pos[i][0] + pos[i][1] / 2, 5.9, 3.4 + 0.5 + i * 0.5, 6.2, { dash: 'dash', color: 'BE123C', width: 1.25 }));
  txt(s, 'payment failed, or cancelled before shipping', 5.6, 6.33, 4.5, 0.3, { fontSize: 12, italic: true, color: '9F1239' });
}

{
  const s = content('Design comparison', 'Four designs, side by side', 'Use this table as a revision sheet: each system has one hard problem, and the architecture is shaped around it.');
  const hdr = (t, c) => ({ text: t, options: { bold: true, color: 'FFFFFF', fill: { color: c }, fontSize: 15, align: 'center', valign: 'middle' } });
  const rowHead = (t) => ({ text: t, options: { bold: true, color: INK, fill: { color: 'EDE9FE' }, fontSize: 14, valign: 'middle' } });
  const cell = (t) => ({ text: t, options: { fontSize: 13, color: DARK, valign: 'middle' } });
  const rows = [
    [{ text: '', options: { fill: { color: 'FFFFFF' } } }, hdr('LinkLite', VIOLET), hdr('PicShare', TEAL), hdr('ChatPulse', 'D97706'), hdr('ShopStack', CORAL)],
    [rowHead('Hard problem'), cell('Unique short codes, millisecond redirects'), cell('Feeds when a celebrity posts'), cell('Instant + offline delivery, in order'), cell('Safe payments, no overselling')],
    [rowHead('Compute'), cell('API Gateway + Lambda'), cell('ECS Fargate + Lambda resizer'), cell('API Gateway WebSockets + Lambda'), cell('ECS Fargate microservices')],
    [rowHead('Main data'), cell('DynamoDB + Redis'), cell('RDS (graph) + DynamoDB (posts, feeds) + S3'), cell('DynamoDB (messages, connections)'), cell('RDS + OpenSearch + DynamoDB (carts)')],
    [rowHead('Key trick'), cell('ID blocks + Base62, 302 + async clicks'), cell('Pre-signed uploads, hybrid fan-out'), cell('Store first, then push or notify'), cell('Outbox, conditional update, idempotency keys')],
    [rowHead('Disaster recovery'), cell('Active-active · RTO 5 min'), cell('Pilot light · RTO 2 h'), cell('Warm standby · RTO 15 min'), cell('Warm standby · RTO 30 min')],
  ];
  s.addTable(rows, { x: MX, y: 1.65, w: 12.13, colW: [2.05, 2.52, 2.52, 2.52, 2.52], rowH: [0.6, 0.85, 0.75, 0.85, 0.85, 0.75], border: { type: 'solid', pt: 1, color: 'DDD6FE' }, fontFace: 'Calibri', margin: 0.08 });
}

// ---------------------------------------------------------------- PART 4
await sectionSlide(4, 'Advanced Concepts', 'The ideas that turn a working design into a robust one', PINK,
  ['Stateless & microservices', 'Scaling databases & CAP', 'Designing for failure', 'Disaster recovery & cost', 'Safe deployments'], 'FaRocket',
  'Part four covers the concepts interviewers use to separate good answers from great ones.');

{
  const s = content('Advanced · Architecture', 'Stateless servers and microservices', 'A stateless server keeps no user memory between requests, so any server can serve any request — the key to scaling out. Keep sessions in a signed token or a shared store such as Redis. A monolith is one deployable unit: simple to start. Microservices split the app by business capability so each part deploys and scales on its own — at the cost of networking, monitoring, security and data-consistency complexity. Match the architecture to the problem and the team.');
  card(s, MX, 1.6, 5.4, 5.15, 'F5F3FF');
  txt(s, 'Stateless app tier', MX + 0.3, 1.75, 5, 0.4, { fontSize: 19, bold: true, color: '5B21B6', fontFace: 'Arial' });
  box(s, 'Load\nbalancer', MX + 0.3, 3.35, 1.2, 0.9, 'network', { fontSize: 12 });
  [0, 1, 2].forEach((i) => {
    box(s, `server ${i + 1}`, MX + 2.05, 2.5 + i * 0.85, 1.35, 0.6, 'compute', { fontSize: 12 });
    arrow(s, MX + 1.5, 3.8, MX + 2.05, 2.8 + i * 0.85, { width: 1.25 });
    arrow(s, MX + 3.4, 2.8 + i * 0.85, MX + 3.95, 3.8, { width: 1.25, dash: 'dash' });
  });
  box(s, 'Session in\nRedis or token', MX + 3.95, 3.35, 1.25, 0.9, 'cache', { fontSize: 11 });
  txt(s, 'Any server can answer any request — add or remove servers freely.', MX + 0.3, 5.3, 4.8, 1.1, { fontSize: 15 });
  const X = 6.25;
  card(s, X, 1.6, 6.48, 5.15, 'FFF7ED');
  txt(s, 'Monolith vs microservices', X + 0.3, 1.75, 6, 0.4, { fontSize: 19, bold: true, color: '9A3412', fontFace: 'Arial' });
  s.addShape(S.ROUNDED_RECTANGLE, { x: X + 0.35, y: 2.4, w: 2.4, h: 1.9, rectRadius: 0.1, fill: { color: 'FDBA74' }, line: { color: 'C2410C', width: 1.75 } });
  ['users', 'products', 'orders', 'payments'].forEach((m, i) => txt(s, m, X + 0.5, 2.5 + i * 0.43, 2.1, 0.38, { fontSize: 13, bold: true, color: '431407', align: 'center' }));
  txt(s, 'one codebase, one deploy', X + 0.35, 4.35, 2.4, 0.3, { fontSize: 11, italic: true, align: 'center', color: GRAY });
  ['users', 'products', 'orders', 'payments'].forEach((m, i) => box(s, m, X + 3.45 + (i % 2) * 1.45, 2.4 + Math.floor(i / 2) * 1.05, 1.3, 0.8, 'compute', { fontSize: 12 }));
  txt(s, 'deploy and scale each one', X + 3.45, 4.35, 2.75, 0.3, { fontSize: 11, italic: true, align: 'center', color: GRAY });
  txt(s, [
    { text: 'Monolith: ', options: { bold: true, color: '9A3412' } }, { text: 'easiest to build and run at first.', options: { breakLine: true } },
    { text: 'Microservices: ', options: { bold: true, color: '9A3412' } }, { text: 'independent deploys, but harder to monitor, secure and keep consistent.' },
  ], X + 0.35, 4.85, 5.9, 1.4, { fontSize: 14, paraSpaceAfter: 6 });
}

{
  const s = content('Advanced · Data', 'Scaling the database, one step at a time', 'Climb the ladder in order. Fix slow queries, add indexes for real query patterns, cache hot reads, add read replicas, then buy a bigger instance. Sharding — splitting data across databases by a shard key — comes last because it brings hot shards, cross-shard queries and rebalancing. On the right, CAP: during a network partition a distributed system must choose consistency or availability. A bank picks consistency; a social feed can show slightly old data.');
  const steps = [['Optimise queries', '16A34A'], ['Add indexes', '0D9488'], ['Cache hot reads', '0891B2'], ['Read replicas', '2563EB'], ['Bigger instance', '7C3AED'], ['Shard the data', 'DB2777']];
  steps.forEach(([t, c], i) => {
    const x = MX + i * 1.27, h = 0.9 + i * 0.6, y = 6.55 - h;
    s.addText([{ text: String(i + 1), options: { fontSize: 22, bold: true, color: 'FFFFFF', breakLine: true } }, { text: t, options: { fontSize: 12, bold: true, color: 'FFFFFF' } }],
      { shape: S.ROUNDED_RECTANGLE, x, y, w: 1.17, h, rectRadius: 0.08, fill: { color: c }, line: { type: 'none' }, align: 'center', valign: 'top', margin: 4 });
  });
  txt(s, 'Each step adds capacity — and complexity. Take the cheapest step that solves today\'s problem.', MX, 1.7, 7.4, 0.9, { fontSize: 15, italic: true, color: '374151' });
  card(s, 8.55, 1.6, 4.18, 5.15, 'FFF1F2');
  await iconCircle(s, 'FaScaleBalanced', 8.8, 1.85, 0.8, 'E11D48');
  txt(s, 'CAP theorem', 9.75, 1.95, 2.9, 0.5, { fontSize: 21, bold: true, color: '9F1239', fontFace: 'Arial' });
  txt(s, 'When the network splits, a distributed system must choose:', 8.8, 2.85, 3.75, 0.75, { fontSize: 14 });
  box(s, 'Consistency\nbank balance', 8.8, 3.75, 1.75, 1.0, 'data', { fontSize: 12 });
  box(s, 'Availability\nsocial feed', 10.75, 3.75, 1.75, 1.0, 'cache', { fontSize: 12 });
  txt(s, 'Correct answer or always an answer — you cannot guarantee both during a partition.', 8.8, 5.0, 3.75, 1.4, { fontSize: 14, italic: true, color: '374151' });
}

{
  const s = content('Advanced · Resilience', 'Design for failure — because failure is normal', 'Failures are normal in distributed systems. A circuit breaker stops calling a failing service, waits, then lets a few test calls through. Add timeouts on every call, retries with exponential backoff and jitter, bulkheads to isolate resources, graceful degradation and dead-letter queues. Rate limiting protects the back end from overload and abuse — with WAF rate-based rules, API Gateway throttling or application logic, using token bucket, leaky bucket, fixed-window or sliding-window algorithms.');
  card(s, MX, 1.6, 5.7, 3.95, 'F8FAFC', { line: 'CBD5E1' });
  txt(s, 'Circuit breaker', MX + 0.3, 1.75, 5, 0.4, { fontSize: 19, bold: true, color: INK, fontFace: 'Arial' });
  const cb = [['CLOSED\ncalls flow', 'good', MX + 0.3, 2.55], ['OPEN\nfail fast', 'bad', MX + 3.85, 2.55], ['HALF-OPEN\ntest calls', 'warn', MX + 2.07, 4.15]];
  cb.forEach(([l, k, x, y]) => s.addText(l, { shape: S.OVAL, x, y, w: 1.55, h: 1.05, fill: { color: KIND[k][0] }, line: { color: KIND[k][1], width: 1.75 }, color: KIND[k][2], fontSize: 12, bold: true, align: 'center', valign: 'middle' }));
  arrow(s, MX + 1.85, 2.9, MX + 3.85, 2.9, { label: 'too many failures', lw: 1.8 });
  arrow(s, MX + 4.4, 3.6, MX + 3.55, 4.35, { label: 'after cool-down', lw: 1.5, dx: 0.85, dy: 0.1 });
  arrow(s, MX + 2.15, 4.4, MX + 1.15, 3.6, { label: 'test call OK', lw: 1.3, dx: -0.8, dy: 0.1 });
  const pats = [['Timeouts', 'never wait forever', 'FaClock'], ['Retries + backoff + jitter', 'wait longer between tries, at random', 'FaRotate'], ['Bulkheads', 'one failing part cannot sink the ship', 'FaLayerGroup'], ['Graceful degradation', 'show cached or partial results', 'FaUmbrella'], ['Dead-letter queues', 'park poison messages for review', 'FaInbox']];
  for (let i = 0; i < pats.length; i++) {
    const [t, d, ic] = pats[i];
    const y = 1.65 + i * 0.79;
    await iconCircle(s, ic, 6.65, y, 0.55, ['0D9488', '7C3AED', '2563EB', 'F59E0B', 'E11D48'][i]);
    txt(s, [{ text: t, options: { bold: true, color: INK, breakLine: true } }, { text: d, options: { color: '4B5563', fontSize: 13 } }], 7.35, y - 0.04, 5.35, 0.7, { fontSize: 15 });
  }
  txt(s, 'RATE LIMITING · e.g. 100 requests per minute per user', MX, 5.8, 8, 0.3, { fontSize: 12, bold: true, color: '65A30D', charSpacing: 1 });
  chips(s, ['Token bucket', 'Leaky bucket', 'Fixed window', 'Sliding window'], 6.15, ['65A30D', '0D9488', 'F59E0B', '7C3AED']);
}

{
  const s = content('Advanced · Disaster recovery', 'Disaster recovery: how long, how much', 'RTO is how long the business can be down. RPO is how much data, measured in time, it can afford to lose. Pick the cheapest strategy that meets both. Backup and restore is cheapest and slowest; pilot light keeps data replicated and core pieces ready; warm standby runs a small working copy; active-active serves from both regions. Copying data is not a DR plan on its own — test failover, DNS, IAM, networking and configuration too.');
  card(s, MX, 1.6, 5.95, 1.55, 'EFF6FF');
  await iconCircle(s, 'FaClock', MX + 0.3, 1.85, 0.8, BLUE);
  txt(s, [{ text: 'RTO · Recovery Time Objective', options: { bold: true, color: '1D4ED8', breakLine: true } }, { text: 'How long can we be down? e.g. 30 minutes' }], MX + 1.3, 1.8, 4.5, 1.2, { fontSize: 15, valign: 'middle' });
  card(s, 6.78, 1.6, 5.95, 1.55, 'F0FDF4');
  await iconCircle(s, 'FaDatabase', 7.08, 1.85, 0.8, GREEN);
  txt(s, [{ text: 'RPO · Recovery Point Objective', options: { bold: true, color: '166534', breakLine: true } }, { text: 'How much data can we lose? e.g. 5 minutes' }], 8.08, 1.8, 4.5, 1.2, { fontSize: 15, valign: 'middle' });
  const strat = [
    ['Backup & restore', 'hours to recover', 'lowest cost', '16A34A', '—'],
    ['Pilot light', 'tens of minutes to hours', 'low cost', '65A30D', 'PicShare · RTO 2 h · RPO 15 min'],
    ['Warm standby', 'minutes', 'medium cost', 'F59E0B', 'ShopStack 30 / 5 min\nChatPulse 15 / 1 min'],
    ['Active-active', 'near zero', 'highest cost', 'E11D48', 'LinkLite · RTO 5 min · RPO 1 min'],
  ];
  const w = 2.9, gap = 0.18;
  strat.forEach(([t, r, c, col, prod], i) => {
    const x = MX + i * (w + gap);
    s.addText([{ text: t, options: { fontSize: 17, bold: true, color: 'FFFFFF', breakLine: true } }, { text: `Recovery: ${r}`, options: { fontSize: 13, color: 'FFFFFF', breakLine: true } }, { text: c, options: { fontSize: 13, italic: true, color: 'FFFFFF' } }],
      { shape: S.ROUNDED_RECTANGLE, x, y: 3.45, w, h: 1.5, rectRadius: 0.1, fill: { color: col }, line: { type: 'none' }, align: 'center', valign: 'middle', margin: 4 });
    s.addText(prod, { shape: S.ROUNDED_RECTANGLE, x: x + 0.15, y: 5.15, w: w - 0.3, h: 0.95, rectRadius: 0.1, fill: { color: tint(col, 0.88) }, line: { color: col, width: 1.25 }, color: DARK, fontSize: 13, bold: true, align: 'center', valign: 'middle', margin: 3 });
  });
  s.addShape(S.LEFT_RIGHT_ARROW, { x: MX, y: 6.3, w: 12.13, h: 0.38, fill: { color: 'E5E7EB' }, line: { type: 'none' } });
  txt(s, 'faster recovery and higher cost →', 4.5, 6.33, 4.3, 0.32, { fontSize: 12, bold: true, color: '374151', align: 'center' });
}

{
  const s = content('Advanced · Cost', 'Good design is also affordable design', 'Six levers. Right-size instances to the real workload. Commit with Savings Plans or Reserved Instances for steady load. Use Spot for fault-tolerant batch jobs — they can be interrupted. Move old data to cheaper S3 storage classes such as Glacier with lifecycle rules. Delete idle servers, unattached EBS volumes and unused load balancers. Scale with demand instead of running peak capacity all day. Watch it all in Cost Explorer and Budgets.');
  const items = [
    ['Right-size', 'Do not run a large instance for a small workload.', 'FaGaugeHigh', '0D9488'],
    ['Commit for steady load', 'Savings Plans or Reserved Instances for predictable use.', 'FaPiggyBank', '7C3AED'],
    ['Spot for batch', 'Big discounts for jobs that tolerate interruption.', 'FaBolt', 'F59E0B'],
    ['S3 lifecycle rules', 'Move old data to cheaper classes such as Glacier.', 'FaBoxArchive', '0891B2'],
    ['Clean up idle things', 'Unused servers, unattached EBS volumes, idle load balancers.', 'FaBroom', 'E11D48'],
    ['Scale with demand', 'Auto Scaling instead of peak capacity all day long.', 'FaArrowsLeftRight', '16A34A'],
  ];
  const w = 3.9, h = 2.05, gx = 0.21, gy = 0.22;
  for (let i = 0; i < items.length; i++) {
    const [t, d, ic, c] = items[i];
    const x = MX + (i % 3) * (w + gx), y = 1.6 + Math.floor(i / 3) * (h + gy);
    card(s, x, y, w, h, tint(c, 0.9));
    await iconCircle(s, ic, x + 0.3, y + 0.3, 0.7, c);
    txt(s, t, x + 1.2, y + 0.42, w - 1.4, 0.45, { fontSize: 18, bold: true, color: c, fontFace: 'Arial' });
    txt(s, d, x + 0.3, y + 1.15, w - 0.55, 0.8, { fontSize: 14 });
  }
  txt(s, 'Track everything with AWS Cost Explorer and AWS Budgets — and tag resources so you know who spends what.', MX, 6.3, 12.13, 0.45, { fontSize: 15, italic: true, bold: true, color: VIOLET, align: 'center' });
}

{
  const s = content('Advanced · Deployments', 'Ship new versions without downtime', 'Rolling replaces a few servers at a time while enough healthy capacity keeps serving. Blue/green runs the new version beside the old one and switches traffic in one step — and back again if needed, as long as the data stays compatible. Canary sends a small slice, say five percent, to the new version, watches the error and latency metrics, then increases gradually or rolls back.');
  const cols = [
    ['Rolling', 'Replace a few servers at a time', 'Queue workers, simple services', '2563EB'],
    ['Blue / green', 'Two environments, switch all traffic', 'APIs on ECS (fast rollback)', '16A34A'],
    ['Canary', 'A small slice first, then more', 'Lambda functions, risky changes', 'F59E0B'],
  ];
  const w = 3.9, gap = 0.21;
  const OLD = '93C5FD', NEW = '86EFAC';
  cols.forEach(([t, d, b, c], i) => {
    const x = MX + i * (w + gap);
    card(s, x, 1.6, w, 5.15, tint(c, 0.92));
    txt(s, t, x + 0.3, 1.75, w - 0.5, 0.45, { fontSize: 21, bold: true, color: c, fontFace: 'Arial' });
    txt(s, d, x + 0.3, 2.22, w - 0.5, 0.4, { fontSize: 14, color: '374151' });
    s.addText([{ text: 'Best for: ', options: { bold: true, color: c } }, { text: b }], { x: x + 0.3, y: 6.0, w: w - 0.5, h: 0.55, fontSize: 13, margin: 0, isTextBox: true, valign: 'middle' });
  });
  // rolling: 3 rows of 4 boxes
  for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) {
    const isNew = k < [1, 2, 4][r];
    s.addShape(S.ROUNDED_RECTANGLE, { x: MX + 0.45 + k * 0.82, y: 2.95 + r * 0.95, w: 0.68, h: 0.6, rectRadius: 0.08, fill: { color: isNew ? NEW : OLD }, line: { color: isNew ? '15803D' : '1D4ED8', width: 1.25 } });
  }
  txt(s, 'v1 → v2, one at a time', MX + 0.3, 5.55, 3.4, 0.3, { fontSize: 12, italic: true, color: GRAY, align: 'center' });
  // blue/green
  const X2 = MX + w + gap;
  box(s, 'Blue · v1\ncurrent', X2 + 0.3, 3.0, 1.45, 0.95, 'network', { fontSize: 12 });
  box(s, 'Green · v2\nnew', X2 + 2.15, 3.0, 1.45, 0.95, 'data', { fontSize: 12 });
  box(s, 'Router / load balancer', X2 + 0.55, 4.55, 2.8, 0.65, 'edge', { fontSize: 12 });
  arrow(s, X2 + 1.95, 4.55, X2 + 2.85, 3.95, { label: 'switch', lw: 0.8, lx: X2 + 2.75, ly: 4.15, align: 'left' });
  arrow(s, X2 + 1.95, 4.55, X2 + 1.05, 3.95, { dash: 'dash', color: GRAY, label: 'roll back', lw: 0.9, lx: X2 + 0.3, ly: 4.15, align: 'left', labelColor: GRAY });
  // canary
  const X3 = MX + 2 * (w + gap);
  [[5, '5 %'], [25, '25 %'], [100, '100 %']].forEach(([p, l], r) => {
    const y = 3.0 + r * 0.9, full = 3.3;
    s.addShape(S.ROUNDED_RECTANGLE, { x: X3 + 0.3, y, w: full, h: 0.55, rectRadius: 0.08, fill: { color: OLD }, line: { color: '1D4ED8', width: 1 } });
    s.addShape(S.ROUNDED_RECTANGLE, { x: X3 + 0.3, y, w: Math.max(0.3, (full * p) / 100), h: 0.55, rectRadius: 0.08, fill: { color: NEW }, line: { color: '15803D', width: 1 } });
    txt(s, l + ' on v2', X3 + 0.4, y + 0.12, 2.5, 0.32, { fontSize: 12, bold: true, color: '052E16' });
  });
  txt(s, 'watch errors and latency at each step', X3 + 0.3, 5.55, 3.4, 0.3, { fontSize: 12, italic: true, color: GRAY, align: 'center' });
}

// ---------------------------------------------------------------- PART 5
await sectionSlide(5, 'Practice', 'Turn knowledge into a habit', GREEN,
  ['A four-week plan', 'A seven-step interview answer', 'Seven questions for any design'], 'FaBullseye',
  'Knowing the services is not enough. Practise explaining designs out loud, with numbers and trade-offs.');

{
  const s = content('Practice · Plan', 'A four-week plan to get confident', 'Week one, the core services. Week two, distributed-systems ideas. Week three, design the four systems in this deck plus a video-streaming service, explaining why each component is there. Week four, one design a day against a timer, out loud, including failure scenarios — record yourself and review.');
  const weeks = [
    ['Week 1', 'AWS basics', ['EC2 and Auto Scaling', 'S3, EBS, EFS', 'RDS and DynamoDB', 'IAM and VPC', 'Load balancers'], VIOLET, 'FaGraduationCap'],
    ['Week 2', 'Distributed ideas', ['Caching', 'Queues and pub/sub', 'Microservices', 'Database scaling', 'Networking and CDN'], TEAL, 'FaSitemap'],
    ['Week 3', 'Real designs', ['URL shortener', 'Photo-sharing app', 'Chat app', 'E-commerce store', 'Video streaming'], 'D97706', 'FaScrewdriverWrench'],
    ['Week 4', 'Daily practice', ['One system per day', 'Set a timer', 'Explain out loud', 'Discuss failures', 'Record and review'], CORAL, 'FaBullseye'],
  ];
  const w = 2.83, gap = 0.27;
  s.addShape(S.LINE, { x: MX + 0.4, y: 2.1, w: 11.3, h: 0, line: { color: 'C4B5FD', width: 3, dashType: 'dash' } });
  for (let i = 0; i < 4; i++) {
    const [wk, t, items, c, ic] = weeks[i];
    const x = MX + i * (w + gap);
    await iconCircle(s, ic, x + w / 2 - 0.42, 1.68, 0.84, c);
    card(s, x, 2.75, w, 3.95, tint(c, 0.9));
    txt(s, wk.toUpperCase(), x + 0.3, 2.9, w - 0.5, 0.3, { fontSize: 12, bold: true, color: c, charSpacing: 3 });
    txt(s, t, x + 0.3, 3.2, w - 0.5, 0.45, { fontSize: 18, bold: true, color: INK, fontFace: 'Arial' });
    txt(s, items.map((it, j) => ({ text: it, options: { bullet: true, breakLine: j < items.length - 1 } })), x + 0.3, 3.85, w - 0.5, 2.7, { fontSize: 15, paraSpaceAfter: 6 });
  }
}

{
  const s = content('Practice · Interviews', 'Answer any design question in seven steps', 'Use the same flow every time. Clarify requirements, estimate the numbers, sketch the big picture, choose data stores, deep-dive the hardest part, plan for failure, and finish with trade-offs and cost. In a forty-five minute interview, spend most of your time on the deep dive.');
  const steps = [
    ['Clarify', 'Who uses it? What must it do? How fast, how big?'], ['Estimate', 'Requests per second, storage, read : write ratio'],
    ['Sketch', 'Boxes and arrows: client to database'], ['Pick data', 'SQL, NoSQL, cache, object storage — and why'],
    ['Deep-dive', 'The hard part: IDs, feeds, delivery, payments'], ['Failures', 'What breaks? Retries, replicas, DR'],
    ['Trade-offs', 'What you gained, what you gave up, cost'],
  ];
  const colors = [VIOLET, '6D28D9', BLUE, TEAL, '16A34A', 'D97706', CORAL];
  const p = 12.13 / 7;
  steps.forEach(([t, d], i) => {
    const x = MX + i * p;
    s.addText([{ text: String(i + 1), options: { fontSize: 22, bold: true, color: 'FFFFFF', breakLine: true } }, { text: t, options: { fontSize: 13, bold: true, color: 'FFFFFF' } }],
      { shape: S.CHEVRON, x, y: 1.75, w: p, h: 1.4, fill: { color: colors[i] }, line: { type: 'none' }, align: 'center', valign: 'middle', margin: 0 });
    card(s, x + 0.1, 3.45, p - 0.2, 2.05, tint(colors[i], 0.9));
    txt(s, d, x + 0.22, 3.6, p - 0.44, 1.8, { fontSize: 14 });
  });
  card(s, MX, 5.75, 12.13, 0.95, 'F5F3FF', { line: 'C4B5FD' });
  await iconCircle(s, 'FaClock', MX + 0.2, 5.9, 0.62, VIOLET);
  txt(s, '45-minute interview: 5 min requirements · 5 estimates · 10 big picture · 15 deep dive · 10 failures and trade-offs', MX + 1.0, 5.85, 11, 0.75, { fontSize: 15, bold: true, color: INK, valign: 'middle' });
}

// closing
{
  const s = pres.addSlide({ masterName: 'CLOSING_DARK', sectionTitle: section });
  s.addText('Ask these seven questions of every architecture', { placeholder: 'title' });
  const qs = [['Why is this component here?', 'What problem does it solve?'], ['What happens if it fails?', 'Is there a fallback or a second copy?'],
    ['Can it scale?', 'What breaks first at 10× traffic?'], ['Is it secure?', 'Who can reach it, with what permissions?'],
    ['Is it fast enough?', 'Where does the time go?'], ['Is it cost-efficient?', 'Are we paying for idle capacity?'], ['What is the trade-off?', 'What did we give up to get this?']];
  const colors = [VIOLET, TEAL, AMBER, '64748B', BLUE, CORAL, PINK];
  qs.forEach(([q, d], i) => {
    const col = i < 4 ? 0 : 1, row = i < 4 ? i : i - 4;
    const x = MX + col * 6.2, y = 1.6 + row * 1.12;
    s.addText(String(i + 1), { shape: S.OVAL, x, y: y + 0.08, w: 0.72, h: 0.72, fill: { color: colors[i] }, line: { type: 'none' }, color: 'FFFFFF', fontSize: 18, bold: true, align: 'center', valign: 'middle' });
    txt(s, [{ text: q, options: { bold: true, color: 'FFFFFF', fontSize: 18, breakLine: true } }, { text: d, options: { color: 'C4B5FD', fontSize: 14 } }], x + 0.95, y, 5.0, 0.9, { valign: 'middle' });
  });
  s.addShape(S.ROUNDED_RECTANGLE, { x: 6.8, y: 5.1, w: 5.93, h: 1.65, rectRadius: 0.15, fill: { color: VIOLET }, line: { type: 'none' } });
  txt(s, 'Thank you', 7.1, 5.22, 5.4, 0.65, { fontSize: 30, bold: true, color: 'FFFFFF', fontFace: 'Arial' });
  txt(s, 'AWS System Design · December 2026', 7.1, 5.92, 5.4, 0.4, { fontSize: 16, color: 'EDE9FE' });
  txt(s, 'Do not memorise diagrams — understand the problem each box solves.', 7.1, 6.3, 5.5, 0.4, { fontSize: 13, italic: true, color: 'FCD34D' });
  s.addNotes('Close with the habit, not a fact. Whenever you see any architecture — in an interview, at work, or in this deck — ask these seven questions. That is what system-design thinking really is. Thank you.');
}

// ------------------------------------------------------------------ write + theme colours
await pres.writeFile({ fileName: OUT });

// pptxgenjs cannot write theme colours, so patch theme1.xml with the deck palette.
const zip = await JSZip.loadAsync(fs.readFileSync(OUT));
const themePath = Object.keys(zip.files).find((f) => /^ppt\/theme\/theme\d+\.xml$/.test(f));
let xml = await zip.file(themePath).async('string');
const c = THEME.colors;
const slot = (n, v) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`;
const scheme = `<a:clrScheme name="${THEME.name.replace(/&/g, '&amp;')}">${slot('dk1', c.dk1)}${slot('lt1', c.lt1)}${slot('dk2', c.dk2)}${slot('lt2', c.lt2)}${slot('accent1', c.accent1)}${slot('accent2', c.accent2)}${slot('accent3', c.accent3)}${slot('accent4', c.accent4)}${slot('accent5', c.accent5)}${slot('accent6', c.accent6)}${slot('hlink', c.hlink)}${slot('folHlink', c.folHlink)}</a:clrScheme>`;
xml = xml.replace(/<a:clrScheme[\s\S]*?<\/a:clrScheme>/, scheme).replace(/<a:theme([^>]*?)name="[^"]*"/, `<a:theme$1name="${THEME.name.replace(/&/g, '&amp;')}"`);
zip.file(themePath, xml);
// Neutral document properties (no author or tool names).
const core = await zip.file('docProps/core.xml').async('string');
zip.file('docProps/core.xml', core
  .replace(/<dc:creator>[^<]*<\/dc:creator>/, '<dc:creator></dc:creator>')
  .replace(/<cp:lastModifiedBy>[^<]*<\/cp:lastModifiedBy>/, '<cp:lastModifiedBy></cp:lastModifiedBy>'));
const app = await zip.file('docProps/app.xml').async('string');
zip.file('docProps/app.xml', app.replace(/<Company>[^<]*<\/Company>/, '<Company></Company>'));
// Re-pack without directory entries (they upset some cloud viewers).
const clean = new JSZip();
for (const [name, f] of Object.entries(zip.files)) if (!f.dir) clean.file(name, await f.async('nodebuffer'), { createFolders: false });
fs.writeFileSync(OUT, await clean.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
console.log(`✓ ${path.relative(REPO_DIR, OUT)} — ${pres.slides.length} slides`);
