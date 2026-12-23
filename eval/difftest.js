'use strict';
/*
 * Compares everything two versions of the detector list, to prove that a change
 * leaves detection as it was, or to see what it does. Do not read the test
 * papers' differences while tuning: give the folder of the dev papers.
 *
 *   node eval/difftest.js <src folder A> <src folder B> <folder with .txt files>
 */
const fs = require('fs'), path = require('path');
const { loadDetector } = require('./benchmark/scoring.js');
const [a, b, texts] = process.argv.slice(2);
if (!texts) { console.log('usage: node eval/difftest.js <src folder A> <src folder B> <folder with .txt files>'); process.exit(1); }

const A = loadDetector(a), B = loadDetector(b), files = fs.readdirSync(texts).filter(f => f.endsWith('.txt')).sort();
const listed = pairs => new Map(pairs.map(p => [p.abbr, p.term + ' [' + p.certainty + ']']));
let outputs = 0, differences = 0;
files.forEach((file, i) => {
  const text = fs.readFileSync(path.join(texts, file), 'utf8'), before = listed(A(text)), after = listed(B(text));
  outputs += after.size;
  const lines = [...new Set([...before.keys(), ...after.keys()])].filter(sf => before.get(sf) !== after.get(sf))
    .map(sf => '  ' + sf + '\n    A: ' + (before.get(sf) || '-') + '\n    B: ' + (after.get(sf) || '-'));
  if (lines.length) console.log('Text ' + (i + 1) + '\n' + lines.join('\n'));
  differences += lines.length;
});
console.log(files.length + ' texts, ' + outputs + ' outputs, ' + differences + ' differences');
process.exitCode = differences ? 1 : 0;
