'use strict';
/*
 * Scores the detector against the benchmark labels in labels/<set>/.
 *
 *   node eval/benchmark/score.js dev|test <text-dir> [abbreviation.js [abbreviations.json]] [--errors]
 *
 * What it prints
 *   listed      the labelled short forms the detector lists, with any meaning
 *   right       of those, the ones whose meaning is exact or close (see scoring.js)
 *   both        labelled short forms listed with the right meaning
 *   outputs     everything the detector lists: how much answers a label, how
 *               much is on the labels' ignore lists, and how much is not in the
 *               labels. Being listed there says nothing about the meaning, and
 *               the meanings of ignored outputs are not checked at all.
 *
 * <text-dir> is a folder written by export-from-zotero.js: papers.json plus
 * one <ZoteroKey>.txt per paper. The paper text comes from Zotero's own PDF
 * reader, so the detector sees exactly what it sees in the app. That text is
 * copyrighted and is not distributed; the labels and the paper lists are.
 *
 * To score an older version, give its two files. On the test set only totals
 * are printed: its errors must not steer the detector, which is what the dev
 * set is for. --errors writes the dev errors to errors-dev.json.
 */
const fs = require('fs'), path = require('path');
const { loadDetector, loadPapers, scorePaper } = require('./scoring.js');

const [set, textDir, ...files] = process.argv.slice(2).filter(a => !a.startsWith('--'));
if (!['dev', 'test'].includes(set) || !textDir) {
  console.log('usage: node eval/benchmark/score.js dev|test <text-dir> [abbreviation.js [abbreviations.json]] [--errors]');
  process.exit(1);
}
if (!fs.existsSync(path.join(textDir, 'papers.json'))) {
  console.log('No papers.json in ' + textDir + '. Run eval/benchmark/export-from-zotero.js inside');
  console.log('Zotero first; it writes the paper texts. See eval/benchmark/README.md.');
  process.exit(1);
}
const detect = loadDetector(...files);
const { papers, missing } = loadPapers(set, textDir);
if (!papers.length) { console.log('None of the ' + set + ' papers is in ' + textDir + '.'); process.exit(1); }

const scored = papers.map(({ labels, text }) => Object.assign({ name: labels.journal || labels.doi }, scorePaper(labels, detect(text))));
const results = scored.flatMap(p => p.results);
const count = (list, ...grades) => list.filter(r => grades.includes(r.grade)).length;
const pc = (a, b) => (b ? (100 * a / b).toFixed(1) + ' %' : '-').padStart(7);

function report(name, list) {
  const listed = list.filter(r => r.output), right = count(listed, 'exact', 'close');
  console.log('  ' + name.padEnd(22) + String(list.length).padStart(5) + ' labels   listed ' + pc(listed.length, list.length)
    + '   right ' + pc(right, listed.length) + '   both ' + pc(right, list.length)
    + '   (exact ' + count(listed, 'exact') + ', close ' + count(listed, 'close') + ', partial ' + count(listed, 'partial') + ', wrong ' + count(listed, 'wrong') + ')');
}
console.log('\n' + set + ' set: ' + papers.length + ' papers' + (missing.length ? ' (' + missing.length + ' without text, skipped)' : '') + '\n');
const never = results.filter(r => r.kind === 'undefined'), blind = never.filter(r => !r.label.recon);
report('defined in the paper', results.filter(r => r.kind === 'defined'));
report('never defined', never);
// Labels added during reconciliation (reconciliation-<set>.md) were found
// because the detector listed them, so they flatter it.
if (blind.length !== never.length) report('  labelled blind', blind);

const sum = f => scored.reduce((n, p) => n + f(p), 0);
const outputs = sum(p => p.outputs), ignored = sum(p => p.ignored.length), unlabelled = sum(p => p.unlabelled.length);
console.log('\n  ' + outputs + ' outputs: ' + (outputs - ignored - unlabelled) + ' answer a label, ' + ignored + ' are on an ignore list (meanings not checked), '
  + unlabelled + ' (' + pc(unlabelled, outputs).trim() + ', ' + (unlabelled / papers.length).toFixed(1) + ' per paper) are not in the labels');

if (set === 'test') {
  console.log('\nTest-set errors are deliberately not printed. Tune on the dev set.\n');
  process.exit(0);
}
console.log('\nPer paper');
for (const p of scored) {
  const listed = p.results.filter(r => r.output);
  console.log('  ' + String(p.name).slice(0, 34).padEnd(36) + String(p.results.length).padStart(4) + '   listed ' + pc(listed.length, p.results.length)
    + '   right ' + pc(count(listed, 'exact', 'close'), listed.length) + '   not in the labels ' + p.unlabelled.length);
}
const errors = scored.flatMap(p => [
  ...p.results.filter(r => ['missing', 'partial', 'wrong'].includes(r.grade))
    .map(r => ({ paper: p.name, kind: r.kind, sf: r.label.sf, type: r.grade, want: r.label.lf, got: r.output && r.output.term })),
  ...p.unlabelled.map(o => ({ paper: p.name, sf: o.abbr, type: 'not in the labels', got: o.term }))]);
if (process.argv.includes('--errors')) {
  fs.writeFileSync(path.join(__dirname, 'errors-dev.json'), JSON.stringify(errors, null, 1) + '\n');
  console.log('\n' + errors.length + ' errors written to eval/benchmark/errors-dev.json\n');
} else console.log('\n' + errors.length + ' errors; re-run with --errors to write them to a file.\n');
