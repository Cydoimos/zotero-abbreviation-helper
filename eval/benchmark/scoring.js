'use strict';
/*
 * What score.js and intervals.js share: the detector, the labelled papers, and
 * the rules for comparing what the detector lists with the labels.
 */
const fs = require('fs'), path = require('path');
const { SRC, loadPlugin } = require('../../test/load-plugin.js');

// ---- the detector ----------------------------------------------------------
/**
 * The detector of the version in the folder `src`, with its dictionaries, as a
 * function from a paper's text to what it lists. (glossary.json came with 3.0.0.)
 */
function loadDetector(src = SRC) {
  const H = loadPlugin({ Zotero: { debug() {} }, console }, src);
  const { staticDefs, commonKnownDefs } = JSON.parse(fs.readFileSync(path.join(src, 'data/abbreviations.json'), 'utf8'));
  const glossary = path.join(src, 'data/glossary.json');
  const pubmed = fs.existsSync(glossary) ? JSON.parse(fs.readFileSync(glossary, 'utf8')) : undefined;
  H.dictionaries = { staticDefs, commonKnownDefs, pubmed };
  return text => H._detectAbbreviations(text);
}

// ---- labels and texts ------------------------------------------------------
const id = p => String(p.doi || (p.archiveID ? 'arXiv:' + String(p.archiveID).split(':').pop() : '') || '')
  .toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '');
const title = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The labelled papers of a set, [{ labels, text }], or of those there is a text
 * for if `--some` is given. Without it, a missing paper ends the program: a figure
 * for part of a set looks like one for all of it.
 */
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
  if (missing.length && !process.argv.includes('--some')) {
    console.error(missing.length + ' of the ' + (papers.length + missing.length) + ' ' + set + ' papers have no text in ' + textDir + ':\n  '
      + missing.join('\n  ') + '\nGive --some to go on without them.');
    process.exit(1);
  }
  return papers;
}

// ---- comparing short forms -------------------------------------------------
// PDFs render hyphen, en-dash and figure-dash inconsistently.
const dash = s => String(s).replace(/[‐-―−﹘﹣－]/g, '-');
const lower = s => dash(s).toLowerCase();
/**
 * How alike two short forms are: 3 the same, 2 but for capitals, 1 but for
 * number (EV and EVs, LNP and LNPS), 0 different. CN and CNS are different: a
 * capital S makes a plural only from three letters on, as in the plugin.
 */
function likeness(a, b) {
  if (dash(a) === dash(b)) return 3;
  if (lower(a) === lower(b)) return 2;
  const [one, many] = [dash(a), dash(b)].sort((x, y) => x.length - y.length), end = many.slice(one.length);
  const isPlural = lower(many.slice(0, one.length)) === lower(one) && (end === 's' || (end === 'S' && one.length > 2));
  return isPlural || (/y$/.test(one) && lower(many) === lower(one).replace(/y$/, 'ies')) ? 1 : 0;
}

// Units are always ignored (GUIDELINES.md), so outputs for them are never
// false positives; where a paper's labels list one, it is scored as labelled.
const UNITS = ['bp', 'nt', 'kb', 'aa', 'kda', 'da', 'mda', 'nm', 'mm', 'mg', 'ml'];

// ---- comparing meanings ----------------------------------------------------
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'for', 'in', 'on', 'to', 'with', 'by']);
// Words that only say what kind of thing something is, so that a meaning with one
// of them more is the same meaning: a "natural killer" is a natural killer cell. Any
// other word makes another thing of it (sodium chloride, insulin resistance, the
// receptor of a growth factor), or may do so.
const KINDS = new Set(['protein', 'disease', 'cell', 'family', 'type']);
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
 *   close    the same words in another order, or two or more of them and one of
 *            KINDS as well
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
  if (overlap === g.length && (!extra.length || (extra.length === 1 && overlap > 1 && KINDS.has(extra[0])))) return 'close';
  if (overlap >= 1 && (!extra.length || overlap >= g.length * 0.5)) return 'partial';
  return sw && sg && (sg.includes(sw) || sw.includes(sg)) ? 'partial' : 'wrong';
}
/** The best grade over the label's long form and any accepted alternatives. */
function grade(label, got) {
  return [label.lf, ...(label.alt || [])].map(want => gradeOne(want, got))
    .reduce((a, b) => (GRADES.indexOf(b) > GRADES.indexOf(a) ? b : a));
}

// ---- a paper's score -------------------------------------------------------
const isRight = g => g === 'exact' || g === 'close';

/**
 * Compares what the detector lists for a paper with its labels, one to one: an
 * output answers one label only, the one spelled the same if there is one, else
 * one that differs in capitals, else one that differs in number. Every other
 * output is on the labels' ignore list (or a unit, which the guidelines always
 * ignore) or not in the labels at all.
 *
 * @returns {{ results: Array<{kind: string, label: Object, output: ?Object, grade: string}>,
 *            ignored: Object[], unclear: Object[], unlabelled: Object[], outputs: number }}
 */
function scorePaper(labels, pairs) {
  const free = [...new Map(pairs.map(pair => [dash(pair.abbr), pair])).values()], outputs = free.length;
  // Labelled twice, in the singular and in the plural, with one meaning: one
  // label. With two meanings, CN and CNS, or EV and EVs, they are two.
  const all = [];
  for (const kind of ['defined', 'undefined']) {
    for (const label of labels[kind] || []) {
      const twin = all.find(r => likeness(r.label.sf, label.sf) && !!r.label.unclear === !!label.unclear
        && (label.unclear || isRight(grade(r.label, label.lf)) || isRight(grade(label, r.label.lf))));
      if (twin) twin.label.alt = [...(twin.label.alt || []), label.lf, ...(label.alt || [])];
      else all.push({ kind, label: Object.assign({}, label) });
    }
  }
  for (const like of [3, 2, 1]) {
    for (const r of all) {
      const i = r.output ? -1 : free.findIndex(pair => likeness(pair.abbr, r.label.sf) === like);
      if (i >= 0) [r.output] = free.splice(i, 1);
    }
  }
  const results = all.filter(r => !r.label.unclear)
    .map(r => Object.assign(r, { grade: r.output ? grade(r.label, r.output.term) : 'missing' }));
  const isIgnored = pair => UNITS.some(unit => [unit, unit + 's'].includes(lower(pair.abbr)))
    || (labels.ignore || []).some(sf => likeness(sf, pair.abbr));
  return {
    results, outputs,
    unclear: all.filter(r => r.label.unclear && r.output).map(r => r.output),
    ignored: free.filter(isIgnored),
    unlabelled: free.filter(pair => !isIgnored(pair))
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

module.exports = { loadDetector, loadPapers, scorePaper, grade, isRight, seededRandom };
