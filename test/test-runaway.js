'use strict';
const { loadPlugin } = require('./load-plugin.js');
const dicts = require('../src/data/abbreviations.json');
const H = loadPlugin({ Zotero: { debug() {} }, console });
H.dictionaries = { staticDefs: dicts.staticDefs, commonKnownDefs: dicts.commonKnownDefs };

let pass = true;
function check(name, cond, detail) {
  console.log((cond ? 'PASS' : 'FAIL') + ' - ' + name + (detail ? '  ' + detail : ''));
  if (!cond) pass = false;
}
function get(pairs, abbr) { const p = pairs.find(x => x.abbr === abbr); return p ? p.term : null; }

// Case A: no paragraph break at all — layer 1 (block boundary) cannot fire,
// so the per-entry word window must bound the damage on its own.
const noBreak = 'Abbreviations: BAs, bile acids; RS, resistant starch phenolic compounds, all of which are considered to be bioactive compounds and are widely distributed across many different legume species studied to date. The following section describes the methods used.';
const a = H._detectAbbreviations(noBreak);
const rsA = get(a, 'RS');
check('A: BAs still detected', get(a, 'BAs') === 'bile acids');
check('A: RS is bounded (not a paragraph)', rsA && rsA.length <= 60, '-> ' + JSON.stringify(rsA));

// Case B: real-world shape (paragraph break present) -> exact definition.
const withBreak = 'Abbreviations: BAs, bile acids; CHD, coronary heart disease; RS, resistant starch\n\nphenolic compounds, all of which are considered to be bioactive compounds [2]. Epidemiological studies indicate that legume consumption is associated with lower risk.';
const b = H._detectAbbreviations(withBreak);
check('B: RS is exactly "resistant starch"', get(b, 'RS') === 'resistant starch', '-> ' + JSON.stringify(get(b, 'RS')));
check('B: CHD intact', get(b, 'CHD') === 'coronary heart disease');

// Case C: legitimate long definitions must survive untouched.
const legit = 'Abbreviations: SDS-PAGE, sodium dodecyl sulfate polyacrylamide gel electrophoresis; PAST, Paleontological Statistics Software Package; GC-FID, GC-flame ionization detector; AUC, areas under the curve.';
const c = H._detectAbbreviations(legit);
check('C: SDS-PAGE full 6-word definition kept',
  get(c, 'SDS-PAGE') === 'sodium dodecyl sulfate polyacrylamide gel electrophoresis', '-> ' + JSON.stringify(get(c, 'SDS-PAGE')));
check('C: PAST kept', get(c, 'PAST') === 'Paleontological Statistics Software Package', '-> ' + JSON.stringify(get(c, 'PAST')));
check('C: GC-FID kept', get(c, 'GC-FID') === 'GC-flame ionization detector', '-> ' + JSON.stringify(get(c, 'GC-FID')));
check('C: AUC kept', get(c, 'AUC') === 'areas under the curve', '-> ' + JSON.stringify(get(c, 'AUC')));

// Case D: numeric formula/spectra fragments must never become a definition.
// (Pattern A can still pair a bracketed token with a weak single-word
// neighbour such as "ion"; that is pre-existing behaviour and attempts to
// tighten it produced strictly worse expansions, so it is left alone.)
const junk = 'The ion [M-H]- m/z 407 was observed. The ion [M-H]- m/z 407 was observed again in the second run.';
const d = H._detectAbbreviations(junk);
const mh = get(d, 'M-H');
check('D: no numeric-fragment definition like "z 407"',
  mh === null || /[A-Za-z]{3}/.test(mh), '-> ' + JSON.stringify(mh));
check('D: every term contains a real word',
  d.every(p => /[A-Za-z]{3}/.test(p.term)));

// Case F: brackets in equations define nothing. A bracket glued to a
// variable holds its argument or subscript ("P(AB)", "E(HOMO)"), and one
// right after an operator is part of the expression.
const eqs = [
  ['AB', 'The probability P(AB) = P(A)P(B) holds for independent events. P(AB) was computed.'],
  ['HOMO', 'The orbital energy E(HOMO) is lower than the computed level E(HOMO) of the free ligand.'],
  ['KL', 'The fitted landscape is given by the relative entropy S(KL) and the divergence S(KL) is minimised.'],
  ['RD', 'The rotational diffusion coefficient D(RD) follows from the Stokes relation D(RD) = kT/8\u03c0\u03b7r3.'],
  ['DFE', 'The distribution of fitness effects enters as\nw = 1 + s (DFE)\nwhere DFE was sampled once, and DFE was gamma.']
];
for (const [sf, text] of eqs) {
  const got = get(H._detectAbbreviations(text), sf);
  check('F: no meaning for ' + sf + ' inside an equation', got === null, '-> ' + JSON.stringify(got));
}
// ...while ordinary definitions next to equations still count.
const near = H._detectAbbreviations('The hazard ratio (HR) was estimated as HR = exp(\u03b2). HR was large. '
  + 'Mean squared error (MSE) is MSE = (1/n) \u03a3 (yi \u2212 \u0177i)2 and MSE was low. '
  + 'T cells were stained with anti-CD3(OKT3) and green fluorescent protein (GFP); GFP was bright.');
check('F: a definition before an equation is kept', get(near, 'HR') === 'hazard ratio' && get(near, 'MSE') === 'Mean squared error',
  JSON.stringify(near.map(p => p.abbr)));
check('F: an ordinary bracketed definition is kept', get(near, 'GFP') === 'green fluorescent protein');
const ion = H._detectAbbreviations('We loaded the cells with a sodium ion indicator for the Na+ ion (NI) and imaged NI. NI rose.');
check('F: a plus that is part of a name is not an operator', !!get(ion, 'NI'), JSON.stringify(get(ion, 'NI')));

// G: a page of lists without a line break is read in no time.
{
  const page = 'Abbreviations: AB, alpha beta; CD, gamma delta. '.repeat(125);
  const t0 = process.hrtime.bigint();
  const lists = H._detectAbbreviations(page);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  check('G: a long line of abbreviation lists does not hold Zotero up', ms < 2000 && get(lists, 'AB') === 'alpha beta', Math.round(ms) + ' ms');
}

// Case E: nothing in any output may exceed the hard cap.
const all = [].concat(a, b, c, d);
const over = all.filter(p => p.term.length > 160);
check('E: no term exceeds 160 chars', over.length === 0, over.map(p => p.abbr).join(','));

console.log('\n' + (pass ? 'ALL RUNAWAY TESTS PASSED' : 'SOME TESTS FAILED'));
process.exit(pass ? 0 : 1);
