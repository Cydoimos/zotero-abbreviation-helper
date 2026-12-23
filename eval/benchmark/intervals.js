'use strict';
/*
 * How certain are the benchmark figures? Papers, not abbreviations, are the
 * unit of sampling (abbreviations within a paper succeed or fail together),
 * so this resamples papers 10,000 times and reports 95 % intervals. With a
 * second detector it also gives the interval for the difference, paired by
 * paper: only that tells whether two versions differ. Only totals are printed,
 * so it is safe on the test set. What is measured: see score.js.
 *
 *   node eval/benchmark/intervals.js dev|test <text-dir> [abbreviation.js abbreviations.json
 *        [other-abbreviation.js other-abbreviations.json]]
 */
const { loadDetector, loadPapers, scorePaper, seededRandom } = require('./scoring.js');
const [set, textDir, ...files] = process.argv.slice(2);
if (!['dev', 'test'].includes(set) || !textDir) {
  console.log('usage: node eval/benchmark/intervals.js dev|test <text-dir> [plugin.js dict.json [other.js other.json]]');
  process.exit(1);
}
const { papers } = loadPapers(set, textDir);

const tally = detect => papers.map(({ labels, text }) => {
  const p = scorePaper(labels, detect(text)), n = (kind, f) => p.results.filter(r => r.kind === kind && f(r)).length;
  const right = r => r.grade === 'exact' || r.grade === 'close';
  return {
    defined: n('defined', () => true), definedListed: n('defined', r => r.output), definedRight: n('defined', right),
    never: n('undefined', () => true), neverListed: n('undefined', r => r.output), neverRight: n('undefined', right),
    outputs: p.outputs, unlabelled: p.unlabelled.length
  };
});
const MEASURES = {
  'defined: listed': ['definedListed', 'defined'],
  '  right, of these': ['definedRight', 'definedListed'],
  '  listed and right': ['definedRight', 'defined'],
  'never defined: listed': ['neverListed', 'never'],
  '  right, of these ': ['neverRight', 'neverListed'],
  '  listed and right ': ['neverRight', 'never'],
  'outputs not in labels': ['unlabelled', 'outputs']
};
const A = tally(loadDetector(files[0], files[1])), B = files[2] ? tally(loadDetector(files[2], files[3])) : null;
const value = (rows, sample, [part, whole]) => {
  let a = 0, b = 0;
  for (const i of sample) { a += rows[i][part]; b += rows[i][whole]; }
  return a / b;
};

const random = seededRandom(20261101), every = papers.map((p, i) => i);      // seeded, so runs are repeatable
const samples = Array.from({ length: 10000 }, () => every.map(() => Math.floor(random() * every.length)));
const interval = xs => {
  const s = xs.filter(Number.isFinite).sort((x, y) => x - y);
  return '(' + [0.025, 0.975].map(q => (100 * s[Math.floor(q * s.length)]).toFixed(1)).join(' to ') + ')';
};
console.log('\n' + set + ' set: ' + papers.length + ' papers; 95 % intervals\n');
for (const [name, measure] of Object.entries(MEASURES)) {
  const a = value(A, every, measure);
  let line = '  ' + name.padEnd(24) + ((100 * a).toFixed(1) + ' ' + interval(samples.map(s => value(A, s, measure)))).padEnd(24);
  if (B) {
    const b = value(B, every, measure);
    line += 'other ' + (100 * b).toFixed(1).padEnd(7) + 'difference ' + (100 * (a - b)).toFixed(1) + ' '
      + interval(samples.map(s => value(A, s, measure) - value(B, s, measure)));
  }
  console.log(line);
}
console.log('');
