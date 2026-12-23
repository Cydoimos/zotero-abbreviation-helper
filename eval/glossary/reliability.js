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
 * the share of right guesses by score and length, and for those the plugin
 * would show (howSure() in src/text/glossary.js), what the paper's fields add.
 * Right is what the benchmark calls right: the same meaning, not a part of it.
 * Only dev papers: the limits in howSure() were set on them.
 */
const fs = require('fs');
const { SRC, loadPlugin } = require('../../test/load-plugin.js');
const { loadPapers, grade, isRight } = require('../benchmark/scoring.js');
const textDir = process.argv[2];
if (!textDir) { console.log('usage: node eval/glossary/reliability.js <text-dir>'); process.exit(1); }

const read = name => JSON.parse(fs.readFileSync(SRC + '/data/' + name, 'utf8'));
const curated = read('abbreviations.json'), pubmed = read('glossary.json');
const papers = loadPapers('dev', textDir);

/** Every guess, with the two weights of the score as given. */
function guesses(weights) {
  const sb = { console, Zotero: { debug() {} } };
  loadPlugin(sb);
  Object.assign(sb, weights);
  return papers.flatMap(({ text }) => {
    const defined = sb.detectAbbreviations(text, curated).filter(p => p.certainty === 'defined' && !p.unsure);
    const body = sb.dropReferences(sb.cleanText(text)), uses = sb.glossaryUses(body, pubmed.terms, () => false);
    return defined.flatMap(p => {
      const key = sb.shortFormKey(p.abbr), meanings = sb.readGlossaryEntry(pubmed.terms[key]);
      if (!meanings.length) return [];
      const votes = sb.fieldsOfPaper(defined.filter(other => other !== p), pubmed);
      // The definition itself is hidden: nothing counts as written out.
      const { term, certainty } = sb.chooseMeaning(meanings, votes, pubmed.fields, () => false);
      // The limits of the plugin, for this short form as this paper uses it.
      const use = uses.get(key), isWord = new RegExp('(?<![\\p{L}\\p{N}./@_-])' + sb.escapeRegExp(key.toLowerCase()) + '(?![\\p{L}\\p{N}/@_-])', 'u').test(body);
      return [{ length: p.abbr.replace(/[^\p{L}\p{N}]/gu, '').replace(/s$/, '').length, score: certainty, grade: grade({ lf: p.term }, term),
        shown: !!use && use.inSentence && certainty >= sb.howSure(key, use, isWord) }];
    });
  });
}
const share = list => (list.length ? (100 * list.filter(g => isRight(g.grade)).length / list.length).toFixed(0) + ' %' : '-') + ' of ' + list.length;

const all = guesses({});
console.log(all.length + ' hidden definitions the glossary has an entry for\n');
const BANDS = [[0, 0.5], [0.5, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 0.95], [0.95, 1.01]];
const LENGTHS = [['2', n => n === 2], ['3', n => n === 3], ['4', n => n === 4], ['5+', n => n > 4], ['all', () => true]];
console.log('score'.padEnd(13) + LENGTHS.map(([name]) => (name + (name === 'all' ? '' : ' letters')).padEnd(14)).join(''));
for (const [low, high] of BANDS) {
  const band = all.filter(g => g.score >= low && g.score < high);
  console.log((low.toFixed(2) + '-' + Math.min(1, high).toFixed(2)).padEnd(13) + LENGTHS.map(([, f]) => share(band.filter(g => f(g.length))).padEnd(14)).join(''));
}
console.log('\nguesses the plugin would show, and how many it gives of all');
for (const [name, weights] of [['as it is', {}], ['without the paper\'s fields', { FIELD_WEIGHT: 0 }]]) {
  const shown = guesses(weights).filter(g => g.shown), partial = shown.filter(g => g.grade === 'partial').length;
  console.log('  ' + name.padEnd(28) + share(shown) + ' right (' + partial + ' more in part)');
}
