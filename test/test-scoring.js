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
check('one harmless word more is close', is('reactive oxygen species', 'intracellular reactive oxygen species') === 'close');
check('one that makes another thing of it is not', is('epidermal growth factor', 'epidermal growth factor receptor') === 'partial'
  && is('interleukin', 'interleukin 6') === 'partial' && is('protein kinase', 'protein kinase inhibitor') === 'partial');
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
