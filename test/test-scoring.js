'use strict';
/* The rules the accuracy figures rest on (eval/benchmark/scoring.js). */
const { suite } = require('./fake-zotero.js');
const { grade, scorePaper, seededRandom } = require('../eval/benchmark/scoring.js');
const { check, done } = suite('SCORING');

// ---------- how right a meaning is ----------
const is = (want, got) => grade({ lf: want }, got);
check('the same words are exact, whatever their case, hyphens, spaces and notes', [['extracellular vesicles', 'Extracellular vesicle'],
  ['non-coding RNA', 'noncoding RNA'], ['\u03b2-catenin', 'beta-catenin'],
  ['polymerase chain reaction', 'polymerase chain reaction (common term; no definition found in this paper)'],
  ['nuclear factor', 'nuclear factor (usual meaning in PubMed; no definition found in this paper)']].every(([a, b]) => is(a, b) === 'exact'));
check('another order is close, and one word more that only says what kind of thing it is', is('protein kinase B', 'kinase B protein') === 'close'
  && is('natural killer', 'natural killer cells') === 'close' && is('cystic fibrosis', 'cystic fibrosis disease') === 'close');
check('any other word more makes it partial, as does one after a single word', [['epidermal growth factor', 'epidermal growth factor receptor'],
  ['epidermal growth factor', 'epidermal growth factor kinase'], ['tumor necrosis factor', 'tumor necrosis factor antibody'], ['interleukin', 'interleukin 6'],
  ['protein kinase', 'protein kinase inhibitor'], ['insulin', 'insulin resistance'], ['sodium', 'sodium chloride'], ['reactive oxygen species', 'intracellular reactive oxygen species'],
  ['stem', 'stem cell']].every(([a, b]) => is(a, b) === 'partial'));
check('and so does one word less', is('natural killer cell', 'natural killer') === 'partial');
check('a part of it is partial, another thing wrong', is('green fluorescent protein', 'fluorescent protein') === 'partial'
  && is('ultrasound', 'United States') === 'wrong');
check('an accepted alternative counts', grade({ lf: 'room temperature', alt: ['reverse transcription'] }, 'reverse transcription') === 'exact');

// ---------- what each output answers ----------
const out = (abbr, term) => ({ abbr, term });
{
  const p = scorePaper({
    defined: [{ sf: 'EV', lf: 'extracellular vesicle' }, { sf: 'EVs', lf: 'extracellular vesicles' }, { sf: 'NP', lf: 'nanoparticle' }],
    undefined: [{ sf: 'PCR', lf: 'polymerase chain reaction' }, { sf: 'XYZ', lf: '?', unclear: true }],
    ignore: ['OCT']
  }, [out('EVs', 'extracellular vesicles'), out('PCR', 'pathological complete response'), out('OCT', 'optical coherence tomography'),
    out('nm', 'nanometre'), out('QQQ', 'something'), out('XYZ', 'anything')]);
  check('singular and plural labels of one thing are one label', p.results.length === 3, p.results.map(r => r.label.sf + ':' + r.grade).join(' '));
  check('a label is found, missing or wrong', p.results.map(r => r.grade).join() === 'exact,missing,wrong');
  check('an ignored output is counted apart, not as right', p.ignored.map(o => o.abbr).join() === 'OCT,nm');
  check('and one that is in no list as such', p.unlabelled.map(o => o.abbr).join() === 'QQQ');
  check('every output is in one place', p.outputs === 6 && p.results.filter(r => r.output).length + p.ignored.length + p.unlabelled.length + p.unclear.length === 6);
}
{
  // Two pairs of the test papers: one letter apart, and nothing to do with each other.
  const nerves = { defined: [{ sf: 'CNS', lf: 'central nervous system' }], undefined: [{ sf: 'CN', lf: 'cranial nerve' }], ignore: [] };
  const grades = (labels, ...outputs) => scorePaper(labels, outputs).results.map(r => r.label.sf + ' ' + r.grade).join();
  check('CN and CNS are two labels', grades(nerves, out('CN', 'cranial nerve'), out('CNS', 'central nervous system')) === 'CNS exact,CN exact');
  check('and the meaning of one is wrong for the other', grades(nerves, out('CNS', 'cranial nerve')) === 'CNS wrong,CN missing');
  check('EV and EVs are one only if they mean the same', grades({ defined: [{ sf: 'EVs', lf: 'extracellular vesicles' }, { sf: 'EV', lf: 'expected value' }] },
    out('EV', 'expected value'), out('EVs', 'extracellular vesicles')) === 'EVs exact,EV exact');
  check('a plural answers a singular, a capital S only from three letters on', grades({ defined: [{ sf: 'EV', lf: 'extracellular vesicle' }, { sf: 'LNP', lf: 'lipid nanoparticle' },
    { sf: 'CN', lf: 'cranial nerve' }] }, out('EVs', 'extracellular vesicles'), out('LNPS', 'lipid nanoparticles'), out('CNS', 'cranial nerves')) === 'EV exact,LNP exact,CN missing');
  check('the same spelling goes before other capitals', grades({ defined: [{ sf: 'Pa', lf: 'pascal' }, { sf: 'PA', lf: 'phosphatidic acid' }] },
    out('PA', 'phosphatidic acid'), out('Pa', 'pascal')) === 'Pa exact,PA exact');
  const ignored = scorePaper({ ignore: ['CN'] }, [out('CNS', 'central nervous system'), out('CNs', 'x')]);
  check('an ignore list covers the plural too, and nothing else', ignored.ignored.map(o => o.abbr).join() === 'CNs' && ignored.unlabelled.map(o => o.abbr).join() === 'CNS');
}
{
  const p = scorePaper({ defined: [{ sf: 'AB', lf: 'antibody' }, { sf: 'ABs', lf: 'other things' }], ignore: [] }, [out('AB', 'antibody')]);
  check('one output never answers two labels', p.results.filter(r => r.output).length === 1);
}

// ---------- the random numbers behind the intervals ----------
{
  const random = seededRandom(20261101), again = seededRandom(20261101), seen = new Set(), N = 400000;
  let sum = 0;
  for (let i = 0; i < N; i++) { const x = random(); seen.add(x); sum += x; }
  // Of 400,000 draws from 2^32 values, about 19 coincide.
  check('400,000 draws do not run in a circle', seen.size > N - 100, (N - seen.size) + ' coincide');
  check('they are even, and the same every time', Math.abs(sum / N - 0.5) < 0.002 && again() === seen.values().next().value);
}
done();
