'use strict';
/*
 * How often is a meaning from the PubMed glossary right, at each score?
 *
 *   node eval/glossary/reliability.js <folder with the texts of the benchmark's dev papers>
 *
 * Hides each definition a dev paper gives, one at a time, and lets the glossary
 * guess it from the paper's other definitions. The paper's own words are the
 * answer, so nothing is labelled by hand; but these are abbreviations authors
 * chose to define, which are harder than those they leave undefined. Prints
 * the share of right guesses by score and length, and what each part of the
 * score adds. Only dev papers: the limits in howSure() were set on them.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const { loadPapers, grade } = require('../benchmark/scoring.js');
const SRC = path.join(__dirname, '..', '..', 'src'), textDir = process.argv[2];
if (!textDir) { console.log('usage: node eval/glossary/reliability.js <text-dir>'); process.exit(1); }

const code = fs.readFileSync(SRC + '/abbreviation.js', 'utf8');
const read = name => JSON.parse(fs.readFileSync(SRC + '/data/' + name, 'utf8'));
const curated = read('abbreviations.json'), pubmed = read('glossary.json');
const { papers } = loadPapers('dev', textDir);

/** Every guess, with the two weights of the score as given. */
function guesses(weights) {
  const sb = { globalThis: {}, console, Zotero: { debug() {} } };
  vm.createContext(sb);
  vm.runInContext(code, sb);
  Object.assign(sb, weights);
  return papers.flatMap(({ text }) => {
    const defined = sb.detectAbbreviations(text, curated).filter(p => p.certainty === 'defined' && !p.several);
    return defined.flatMap(p => {
      const meanings = sb.readGlossaryEntry(pubmed.terms[sb.shortFormKey(p.abbr)]);
      if (!meanings.length) return [];
      const votes = sb.fieldsOfPaper(defined.filter(other => other !== p), pubmed);
      // The definition itself is hidden: nothing counts as written out.
      const { term, certainty } = sb.chooseMeaning(meanings, votes, pubmed.fields, () => false);
      const g = grade({ lf: p.term }, term);
      return [{ length: p.abbr.replace(/[^\p{L}\p{N}]/gu, '').replace(/s$/, '').length, score: certainty, right: g === 'exact' || g === 'close' || g === 'partial' }];
    });
  });
}
const share = list => (list.length ? (100 * list.filter(g => g.right).length / list.length).toFixed(0) + ' %' : '-') + ' of ' + list.length;

const all = guesses({});
console.log(all.length + ' hidden definitions the glossary has an entry for\n');
const BANDS = [[0, 0.5], [0.5, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 0.95], [0.95, 1.01]];
const LENGTHS = [['2', n => n === 2], ['3', n => n === 3], ['4', n => n === 4], ['5+', n => n > 4], ['all', () => true]];
console.log('score'.padEnd(13) + LENGTHS.map(([name]) => (name + (name === 'all' ? '' : ' letters')).padEnd(14)).join(''));
for (const [low, high] of BANDS) {
  const band = all.filter(g => g.score >= low && g.score < high);
  console.log((low.toFixed(2) + '-' + Math.min(1, high).toFixed(2)).padEnd(13) + LENGTHS.map(([, f]) => share(band.filter(g => f(g.length))).padEnd(14)).join(''));
}
console.log('\nguesses that would be shown (0.8 and up; 0.9 for two letters)');
for (const [name, weights] of [['as it is', {}], ['without the paper\'s fields', { FIELD_WEIGHT: 0 }]]) {
  console.log('  ' + name.padEnd(28) + share(guesses(weights).filter(g => g.score >= (g.length > 2 ? 0.8 : 0.9))));
}
