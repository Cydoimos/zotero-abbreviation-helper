'use strict';
/*
 * What score.js and intervals.js share: the detector, the labelled papers, and
 * the rules for comparing what the detector lists with the labels.
 */
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');

// ---- the detector ----------------------------------------------------------
/**
 * A version of the detector with its dictionaries, as a function from a
 * paper's text to what it lists. glossary.json, which 2.3.0 added, is read
 * from the folder of the dictionary.
 */
function loadDetector(pluginFile, dictionaryFile) {
  const sb = { globalThis: {}, Zotero: { debug() {} }, console };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(pluginFile || path.join(ROOT, 'src/abbreviation.js'), 'utf8') + '\n;this.__H = AbbreviationHelper;', sb);
  const file = dictionaryFile || path.join(ROOT, 'src/data/abbreviations.json');
  const { staticDefs, commonKnownDefs } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const glossary = path.join(path.dirname(file), 'glossary.json');
  const pubmed = fs.existsSync(glossary) ? JSON.parse(fs.readFileSync(glossary, 'utf8')) : undefined;
  sb.__H.dictionaries = { staticDefs, commonKnownDefs, pubmed };
  return text => sb.__H._detectAbbreviations(text);
}

// ---- labels and texts ------------------------------------------------------
const id = p => String(p.doi || (p.archiveID ? 'arXiv:' + String(p.archiveID).split(':').pop() : '') || '')
  .toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '');
const title = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The labelled papers of a set: { papers: [{ labels, text }], missing: [names] }. */
function loadPapers(set, textDir) {
  const folder = path.join(__dirname, 'labels', set);
  const exported = JSON.parse(fs.readFileSync(path.join(textDir, 'papers.json'), 'utf8')).papers || [];
  const byId = new Map(exported.filter(p => id(p)).map(p => [id(p), p]));
  // A paper may carry no DOI and no arXiv ID in the library; its label is then
  // matched by title. (Labels never hold Zotero item keys: those are private.)
  const byTitle = new Map(exported.filter(p => title(p.title)).map(p => [title(p.title), p]));
  const papers = [], missing = [];
  for (const f of fs.readdirSync(folder).filter(f => f.endsWith('.json')).sort()) {
    const labels = JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8'));
    const paper = (id(labels) && byId.get(id(labels))) || byTitle.get(title(labels.title));
    const file = paper && path.join(textDir, paper.file);
    if (file && fs.existsSync(file)) papers.push({ labels, text: fs.readFileSync(file, 'utf8') });
    else missing.push(labels.doi || labels.title);
  }
  return { papers, missing };
}

// ---- comparing short forms -------------------------------------------------
// PDFs render hyphen, en-dash and figure-dash inconsistently, and a paper may
// define the singular and use the plural.
const dash = s => String(s).replace(/[‐-―−﹘﹣－]/g, '-');
const key = s => dash(s).toLowerCase();
const variants = s => {
  const k = key(s), v = new Set([k]);
  v.add(k + 's'); v.add(k.replace(/s$/, ''));
  v.add(k.replace(/ies$/, 'y')); v.add(k.replace(/y$/, 'ies'));
  return [...v].filter(Boolean);
};

// Units are always ignored (GUIDELINES.md), so outputs for them are never
// false positives; where a paper's labels list one, it is scored as labelled.
const UNITS = ['bp', 'nt', 'kb', 'aa', 'kda', 'da', 'mda', 'nm', 'mm', 'mg', 'ml'];

// ---- comparing meanings ----------------------------------------------------
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'for', 'in', 'on', 'to', 'with', 'by']);
// Words that make another thing of what they are added to: epidermal growth
// factor is not its receptor.
const DISTINCT = new Set(('receptor inhibitor antagonist agonist blocker antibody vaccine gene deficiency ligand substrate analog analogue precursor '
  + 'subunit alpha beta gamma delta non negative positive').split(' '));
// A Greek letter and its name are the same word ("β-D-maltoside", "beta-D-
// maltoside"), and accents do not change a meaning ("Biomédica").
const GREEK = { α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ζ: 'zeta', η: 'eta',
  θ: 'theta', ι: 'iota', κ: 'kappa', λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', π: 'pi', ρ: 'rho',
  σ: 'sigma', τ: 'tau', φ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega' };
function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[α-ω]/g, c => ' ' + (GREEK[c] || '') + ' ')
    .normalize('NFD').replace(/\p{M}/gu, '')
    // the plugin's notes on where a meaning comes from are not part of it
    .replace(/\((?:common term|common possible meanings|usual meaning|probable|possible meanings from|from (?:another paper|\d+ other papers))[^()]*\)\s*$/, '')
    .replace(/[‐-―]/g, '-')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
function contentWords(s) {
  return norm(s).split(/\s+/).filter(w => w && !STOP.has(w)).map(w => w.replace(/s$/, ''));
}
// PDF text extraction loses hyphens and splits or glues words ("bone
// marrowderived", "deep neural net works", "Im proving"). The label records the
// true meaning, so compare word spacing-blind as well: the detector can only
// return what the extracted text says, and that is not its mistake.
function squash(s) {
  return norm(s).replace(/\s+/g, '').replace(/s$/, '');
}

/**
 * How a meaning compares with the one the label gives:
 *   exact    the same words in the same order; case, hyphens, spaces and a plural aside
 *   close    the same words in another order, or with one word more that does
 *            not make it another thing
 *   partial  part of it, or more than it
 *   wrong
 */
const GRADES = ['wrong', 'partial', 'close', 'exact'];
function gradeOne(want, got) {
  const sw = squash(want), sg = squash(got);
  if (sw && sg && sw === sg) return 'exact';
  const g = contentWords(want), p = contentWords(got);
  if (!g.length || !p.length) return 'wrong';
  if (g.join(' ') === p.join(' ')) return 'exact';
  const gset = new Set(g), pset = new Set(p);
  const overlap = g.filter(w => pset.has(w)).length;
  const extra = p.filter(w => !gset.has(w));
  if (overlap === g.length && (!extra.length || (extra.length === 1 && !DISTINCT.has(extra[0]) && !/\d/.test(extra[0])))) return 'close';
  if (overlap >= 1 && (!extra.length || overlap >= g.length * 0.5)) return 'partial';
  return sw && sg && (sg.includes(sw) || sw.includes(sg)) ? 'partial' : 'wrong';
}
/** The best grade over the label's long form and any accepted alternatives. */
function grade(label, got) {
  return [label.lf, ...(label.alt || [])].map(want => gradeOne(want, got))
    .reduce((a, b) => (GRADES.indexOf(b) > GRADES.indexOf(a) ? b : a));
}

// ---- a paper's score -------------------------------------------------------
/**
 * Compares what the detector lists for a paper with its labels, one to one: an
 * output answers one label only, first the one spelled the same, then one that
 * differs in number. Every other output is on the labels' ignore list (or a unit,
 * which the guidelines always ignore) or not in the labels at all.
 *
 * @returns {{ results: Array<{kind: string, label: Object, output: ?Object, grade: string}>,
 *            ignored: Object[], unclear: Object[], unlabelled: Object[], outputs: number }}
 */
function scorePaper(labels, pairs) {
  const free = new Map();
  for (const pair of pairs) if (!free.has(key(pair.abbr))) free.set(key(pair.abbr), pair);
  const outputs = free.size;
  const take = keys => {
    const k = keys.find(v => free.has(v)), pair = free.get(k);
    free.delete(k);
    return pair;
  };
  // Labelled twice, once in the singular and once in the plural: one label.
  const all = [];
  for (const kind of ['defined', 'undefined']) {
    for (const label of labels[kind] || []) {
      const twin = all.find(r => variants(r.label.sf).includes(key(label.sf)));
      if (twin) twin.label.alt = [...(twin.label.alt || []), label.lf, ...(label.alt || [])];
      else all.push({ kind, label: Object.assign({}, label) });
    }
  }
  for (const r of all) r.output = take([key(r.label.sf)]);
  for (const r of all) if (!r.output) r.output = take(variants(r.label.sf));
  const results = all.filter(r => !r.label.unclear)
    .map(r => Object.assign(r, { grade: r.output ? grade(r.label, r.output.term) : 'missing' }));
  const ignore = new Set([...UNITS, ...(labels.ignore || []).flatMap(variants)]);
  const rest = [...free.entries()], isIgnored = ([k]) => variants(k).some(v => ignore.has(v));
  return {
    results, outputs,
    unclear: all.filter(r => r.label.unclear && r.output).map(r => r.output),
    ignored: rest.filter(isIgnored).map(([, pair]) => pair),
    unlabelled: rest.filter(e => !isIgnored(e)).map(([, pair]) => pair)
  };
}

// ---- random numbers --------------------------------------------------------
/** A seeded generator of numbers from 0 to 1 (mulberry32), which repeats only after 2^32 of them. */
function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

module.exports = { loadDetector, loadPapers, scorePaper, grade, seededRandom };
