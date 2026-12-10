// Shared helpers: launch the locally installed Chrome and load Mermaid into a page.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
export const TOOLS_DIR = path.resolve(here, '..');
export const REPO_DIR = path.resolve(TOOLS_DIR, '..');
export const MERMAID_JS = path.join(TOOLS_DIR, 'node_modules/mermaid/dist/mermaid.min.js');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
].filter(Boolean);

export function chromePath() {
  const found = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!found) throw new Error('Chrome not found. Set CHROME_PATH to a Chrome/Chromium binary.');
  return found;
}

export async function launch() {
  return puppeteer.launch({
    executablePath: chromePath(),
    headless: true,
    args: ['--no-sandbox', '--font-render-hinting=none', '--allow-file-access-from-files'],
  });
}

// Theme shared by the PDF and the rendered slide diagrams. Flowcharts carry their own
// classDef colours; this theme colours everything else (sequence, ER, state, gantt, pie...).
export const MERMAID_CONFIG = {
  startOnLoad: false,
  securityLevel: 'loose',
  theme: 'base',
  fontFamily: '"Avenir Next", "Helvetica Neue", Arial, sans-serif',
  flowchart: { htmlLabels: true, curve: 'basis', padding: 12, useMaxWidth: true },
  sequence: { useMaxWidth: true, mirrorActors: false, actorMargin: 40 },
  er: { useMaxWidth: true },
  gantt: { useMaxWidth: true },
  themeVariables: {
    fontSize: '15px',
    primaryColor: '#EDE9FE',
    primaryBorderColor: '#7C3AED',
    primaryTextColor: '#1E1B4B',
    secondaryColor: '#CCFBF1',
    secondaryBorderColor: '#0D9488',
    tertiaryColor: '#FEF3C7',
    tertiaryBorderColor: '#F59E0B',
    lineColor: '#4C1D95',
    textColor: '#1E1B4B',
    mainBkg: '#EDE9FE',
    nodeBorder: '#7C3AED',
    clusterBkg: '#FAF5FF',
    clusterBorder: '#A78BFA',
    edgeLabelBackground: '#FFFFFF',
    actorBkg: '#DDD6FE',
    actorBorder: '#6D28D9',
    actorTextColor: '#1E1B4B',
    actorLineColor: '#A78BFA',
    signalColor: '#312E81',
    signalTextColor: '#1E1B4B',
    labelBoxBkgColor: '#FDE68A',
    labelBoxBorderColor: '#D97706',
    labelTextColor: '#451A03',
    loopTextColor: '#4C1D95',
    noteBkgColor: '#FEF3C7',
    noteBorderColor: '#F59E0B',
    noteTextColor: '#451A03',
    activationBkgColor: '#FBCFE8',
    activationBorderColor: '#BE185D',
    sequenceNumberColor: '#FFFFFF',
    // pie
    pie1: '#7C3AED', pie2: '#0D9488', pie3: '#F59E0B', pie4: '#F43F5E', pie5: '#3B82F6',
    pie6: '#10B981', pie7: '#EC4899', pie8: '#F97316', pie9: '#06B6D4', pie10: '#84CC16',
    pie11: '#A855F7', pie12: '#EAB308',
    pieTitleTextSize: '18px', pieSectionTextSize: '14px', pieSectionTextColor: '#FFFFFF',
    pieStrokeColor: '#FFFFFF', pieOuterStrokeColor: '#1E1B4B',
    // gantt
    sectionBkgColor: '#EDE9FE', altSectionBkgColor: '#CCFBF1', sectionBkgColor2: '#FEF3C7',
    taskBkgColor: '#7C3AED', taskBorderColor: '#4C1D95', taskTextColor: '#FFFFFF',
    taskTextLightColor: '#FFFFFF', taskTextOutsideColor: '#1E1B4B', taskTextDarkColor: '#1E1B4B',
    activeTaskBkgColor: '#F59E0B', activeTaskBorderColor: '#B45309',
    doneTaskBkgColor: '#0D9488', doneTaskBorderColor: '#115E59',
    critBkgColor: '#F43F5E', critBorderColor: '#9F1239', todayLineColor: '#F43F5E',
    gridColor: '#C4B5FD',
    // state / class / er
    attributeBackgroundColorOdd: '#F5F3FF', attributeBackgroundColorEven: '#ECFEFF',
    // mindmap / timeline sections
    cScale0: '#7C3AED', cScale1: '#0D9488', cScale2: '#F59E0B', cScale3: '#F43F5E',
    cScale4: '#3B82F6', cScale5: '#10B981', cScale6: '#EC4899', cScale7: '#F97316',
    cScale8: '#06B6D4', cScale9: '#84CC16', cScale10: '#A855F7', cScale11: '#EAB308',
    cScaleLabel0: '#FFFFFF', cScaleLabel1: '#FFFFFF', cScaleLabel2: '#1E1B4B', cScaleLabel3: '#FFFFFF',
    cScaleLabel4: '#FFFFFF', cScaleLabel5: '#FFFFFF', cScaleLabel6: '#FFFFFF', cScaleLabel7: '#FFFFFF',
    cScaleLabel8: '#1E1B4B', cScaleLabel9: '#1E1B4B', cScaleLabel10: '#FFFFFF', cScaleLabel11: '#1E1B4B',
  },
};

// Extract ```mermaid fenced blocks with their starting line numbers.
export function extractMermaid(markdown) {
  const lines = markdown.split('\n');
  const blocks = [];
  let inBlock = false;
  let start = 0;
  let buf = [];
  let fence = '';
  lines.forEach((line, i) => {
    const t = line.trim();
    if (!inBlock && /^(```|~~~)\s*mermaid\s*$/.test(t)) {
      inBlock = true; start = i + 1; buf = []; fence = t.slice(0, 3);
    } else if (inBlock && t === fence) {
      inBlock = false; blocks.push({ line: start, code: buf.join('\n') });
    } else if (inBlock) {
      buf.push(line);
    }
  });
  return blocks;
}

// Open a blank page with Mermaid loaded and initialised.
export async function mermaidPage(browser, config = MERMAID_CONFIG) {
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><head><meta charset="utf-8"></head><body><div id="out"></div></body></html>');
  await page.addScriptTag({ path: MERMAID_JS });
  await page.evaluate((cfg) => { window.mermaid.initialize(cfg); }, config);
  return page;
}

// Render one diagram; resolves to { ok, svg?, error? }.
export async function renderOne(page, code, id = 'm' + Math.random().toString(36).slice(2)) {
  return page.evaluate(async (src, rid) => {
    try {
      const { svg } = await window.mermaid.render(rid, src);
      const bad = /Syntax error in text|Parse error/i.test(svg);
      return bad ? { ok: false, error: 'Mermaid produced an error diagram' } : { ok: true, svg };
    } catch (e) {
      document.querySelectorAll('[id^="d' + rid + '"], #' + rid).forEach((n) => n.remove());
      return { ok: false, error: String((e && e.message) || e).slice(0, 600) };
    }
  }, code, id);
}
