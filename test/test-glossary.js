'use strict';
/* The glossary drawn from PubMed (data/glossary.json): the file itself, how a
 * meaning is chosen from the fields a paper is about, which words count as
 * uses, what goes before it, and loading. The detector is the real one; Zotero
 * and the file system are faked. */
const SRC_DIR = require('path').join(__dirname, '..', 'src');
const fs = require('fs'), vm = require('vm');
const read = name => JSON.parse(fs.readFileSync(SRC_DIR + '/data/' + name, 'utf8'));
const bundled = read('abbreviations.json'), glossary = read('glossary.json');
const USER = '/zotero/abbreviation-helper/abbreviations.json';

let pass = true;
const check = (n, c, d) => { console.log((c ? 'PASS' : 'FAIL') + ' - ' + n + (d ? '  ' + d : '')); if (!c) pass = false; };

function makeEnv(files, available) {
  const FS = Object.assign({}, files);
  const sb = {
    globalThis: {}, console, setTimeout, clearTimeout, setInterval, clearInterval,
    IOUtils: {
      async exists(p) { return p in FS; }, async makeDirectory() {}, async remove(p) { delete FS[p]; },
      async readUTF8(p) { return FS[p]; }, async writeUTF8(p, s) { FS[p] = s; }
    },
    fetch: async url => {
      const file = Object.keys(available).find(f => url.endsWith('data/' + f));
      return { ok: !!file, json: async () => available[file] };
    },
    Zotero: { debug() {}, DataDirectory: { dir: '/zotero' }, Prefs: { get() {}, set() {} } }
  };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(SRC_DIR + '/abbreviation.js', 'utf8') + '\n;this.__H=AbbreviationHelper;', sb);
  sb.__H.rootURI = 'resource://helper/';
  return sb;
}

(async () => {
  const sb = makeEnv({}, { 'abbreviations.json': bundled, 'glossary.json': glossary });
  const H = sb.__H;
  await H._loadDictionaries();

  // ---------- the file ----------
  {
    const { fields, terms, _about } = glossary;
    check('names its source and licence', /allie\.dbcls\.jp.*CC BY 2\.1 JP.*U\.S\. National Library of Medicine/.test(_about));
    check('has more than 20,000 abbreviations', Object.keys(terms).length > 20000, String(Object.keys(terms).length));
    check('the fields are a square table', fields.every(row => row.length === fields.length && row.every(Number.isFinite)));
    const broken = Object.entries(terms).filter(([key, entry]) => {
      const meanings = sb.readGlossaryEntry(entry);
      return meanings.length !== entry.split('|').length || meanings.some(m => !m.share || m.field >= fields.length)
        || meanings.reduce((n, m) => n + m.share, 0) > 1.05 || sb.glossaryKey(key) !== key;
    });
    check('every entry can be read', !broken.length, broken.slice(0, 5).join(' | '));
  }

  // ---------- spellings ----------
  for (const [a, b] of [['TNF-\u03b1', 'TNF\u03b1'], ['TNF-\u03b1', 'TNF-alpha'], ['IL-6', 'IL6'], ['IL\u20116', 'IL-6'], ['5-HT', '5HT'], ['NF-\u03baB', 'NF\u03baB']]) {
    check('"' + a + '" and "' + b + '" are one entry', sb.glossaryKey(a) === sb.glossaryKey(b));
  }
  check('"C-G" is not "CG"', sb.glossaryKey('C-G') !== sb.glossaryKey('CG'));

  // ---------- choosing a meaning ----------
  {
    // Two meanings from two fields, 0 and 1, which avoid each other's papers.
    const fields = [[120, -120], [-120, 120]], no = () => false;
    const meanings = [{ share: 0.6, field: 0, term: 'usual one' }, { share: 0.3, field: 1, term: 'other one' }];
    const choose = (votes, isWrittenOut) => sb.chooseMeaning(meanings, votes, fields, isWrittenOut || no);
    check('without evidence, a meaning is as certain as it is common', Math.abs(choose([0, 0]).certainty - 0.6) < 0.01);
    check('the paper\'s own field makes it more certain', choose([5, 0]).certainty > 0.9 && choose([5, 0]).term === 'usual one');
    check('another field turns it round', choose([0, 5]).term === 'other one', JSON.stringify(choose([0, 5])));
    check('so does a meaning the paper writes out', choose([0, 0], t => t === 'other one').term === 'other one');
    check('an unknown abbreviation has no meaning', sb.chooseMeaning([], [0, 0], fields, no).certainty === 0);
  }

  // ---------- what counts as a use ----------
  {
    const uses = (text, defined) => sb.glossaryUses(text, glossary.terms, sf => (defined || []).includes(sf));
    const n = (text, key, defined) => (uses(text, defined).get(key) || { n: 0 }).n;
    check('words and parts of compounds count', n('We used AMPK here. The AMPK-dependent and anti-AMPK ones.', 'AMPK') === 3);
    check('plurals count with the singular', n('One GPCR and two GPCRs were', 'GPCR') === 2);
    check('the longest known part counts, not its parts', n('by HPLC-MS analysis', 'HPLC-MS') === 1 && n('by HPLC-MS analysis', 'HPLC') === 0);
    check('part of a compound the paper defines does not', n('the AMPK-TKI drug', 'AMPK', ['AMPK-TKI']) === 0);
    check('the start of a longer name does not', n('the ALG-1 and ALG\u22122 genes, ALG_22, ALG 392', 'ALG') === 0);
    check('codons do not', !uses('the AGC codon and the AAC codon').size && !uses('loops of AGC, AAC, ACC and ACT were').size);
    check('but the same letters do in a paper without sequences', n('a test for ANA was done', 'ANA') === 1);
    check('initials in the author contributions do not', n('Text.\nAuthor contributions\nPL: writing. PL and ALG: funding.', 'ALG') === 0);
    check('letters of figure panels are not in a sentence', uses('AB\nTKI\n0\n5').get('TKI').inSentence === false
      && uses('cells with TKI were').get('TKI').inSentence === true);
  }

  // ---------- in a paper ----------
  const detect = (text, extra) => sb.detectAbbreviations(text, Object.assign({}, H.dictionaries, extra));
  const of = (text, abbr, extra) => detect(text, extra).find(p => p.abbr === abbr);
  {
    const text = 'Cells were treated and AMPK activity was measured. Loss of AMPK reduced growth.';
    const found = of(text, 'AMPK');
    check('an abbreviation the paper never defines gets its usual meaning', found && found.certainty === 'usual'
      && /^AMP-activated protein kinase \(usual meaning in PubMed/.test(found.term), JSON.stringify(found));
    check('the tooltip says where it is from', H._meaningAndOrigin(found.term, found.certainty).meaning === 'AMP-activated protein kinase'
      && H._meaningAndOrigin(found.term, found.certainty).origin === 'Usual meaning in PubMed; no definition found in this paper');
    check('one use is enough for a near-certain meaning', of('Images were taken by fMRI and compared.', 'fMRI').certainty === 'usual');
    check('but not for a likely one', !of('We measured the GDP of cells.', 'GDP', { commonKnownDefs: {} }));
    check('nor inside a compound, nor for two letters', !detect('The fMRI-EEG data and the ICU-XYZ code. By CT it was.').length,
      JSON.stringify(detect('The fMRI-EEG data and the ICU-XYZ code. By CT it was.')));
    check('each spelling the paper uses is explained', ['TNF-\u03b1', 'TNF\u03b1'].every(sf =>
      /^tumor necrosis factor/.test((of('We added TNF-\u03b1 to cells, and TNF\u03b1 was then measured.', sf) || {}).term)));
    check('an ambiguous one stays without a meaning', !of('The CP group was larger. The CP was then compared.', 'CP'));
  }
  {
    const text = 'Assays of a made-up protein kinase (AMPK) were done, and AMPK was then measured by AMPK assays.';
    check('the paper\'s own words go first', !/usual/.test((of(text, 'AMPK') || {}).certainty || ''), JSON.stringify(of(text, 'AMPK')));
    const twice = 'Cells were treated and AMPK activity was measured. Loss of AMPK reduced growth.';
    const parts = 'The epidermal growth factor receptor (EGFR) and tyrosine kinase inhibitors (TKIs) were studied. An EGFR-TKI was given, and the '
      + 'EGFR-TKI worked. The mitochondrial membrane potential (MMP) fell, and MMP-9 rose. We saw MMP-9 again, and MMP and TKIs.';
    check('a compound whose parts the paper defines is left to them', !of(parts, 'EGFR-TKI') && of(parts, 'EGFR').certainty === 'defined');
    check('unless they mean something else in it', /^matrix metalloproteinase/.test((of(parts, 'MMP-9') || {}).term), JSON.stringify(of(parts, 'MMP-9')));
    check('your own definition goes first', of(twice, 'AMPK', { userDefs: { AMPK: 'mine' } }).term === 'mine');
    check('an ignored one stays away', !of(twice, 'AMPK', { ignore: ['AMPK'] }));
    const tnf = 'We added TNF-\u03b1 to cells, and TNF\u03b1 was then measured.';
    check('both hold for every spelling the paper uses', ['TNF-\u03b1', 'TNF\u03b1'].every(sf =>
      of(tnf, sf, { userDefs: { 'TNF-alpha': 'mine' } }).certainty === 'user') && !detect(tnf, { ignore: ['TNF\u03b1'] }).length);
    const guess = 'We looked at a prokaryotic genome (mtDNA) here. The mtDNA was cut, and mtDNA was read.';
    check('only a guess from the words before a bracket gives way', of(guess, 'mtDNA').certainty === 'usual'
      && detect(guess).filter(p => p.abbr === 'mtDNA').length === 1, JSON.stringify(detect(guess)));
    check('capitals for stress are no abbreviation', !of('This holds for ALL patients, and for all samples. Again ALL cells died.', 'ALL')
      && of('The ALL cells died. All ALL lines and ALL patients were studied in all trials.', 'ALL').certainty === 'usual');
    check('your other papers go first', of(twice + ' This membrane protein is a known kinase.', 'AMPK',
      { library: { AMPK: [{ term: 'a membrane protein kinase', papers: 2 }] } }).certainty === 'library');
    check('the curated glossary goes first', of('We ran a PCR on it, and the PCR was good.', 'PCR').certainty === 'common');
    check('without the file, all else works', !detect(twice, { pubmed: undefined }).length);
  }
  {
    // Lab shorthand that means something else in the clinic.
    check('TBE in a lab paper is the buffer', /^Tris-borate-EDTA/.test((of('Gels were run in TBE on agarose. The TBE was cooled.', 'TBE') || {}).term));
    const clinic = 'Vaccination against TBE is advised. The burden of TBE is high in endemic areas. Human immunodeficiency virus (HIV) and '
      + 'hepatitis B virus (HBV) were tested. We thank human papillomavirus (HPV) groups.';
    check('and is not in a paper on infections', !/^Tris/.test((of(clinic, 'TBE') || { term: '' }).term), JSON.stringify(of(clinic, 'TBE')));
  }

  // ---------- longer names ----------
  {
    const D = (abbr, term) => ({ abbr, term, certainty: 'defined' });
    H._setActiveHoverPairs(1, [D('AP', 'action potential'), D('CD', "Crohn's disease"), D('CK', 'creatine kinase'), D('Cas9', 'CRISPR-associated protein 9')]);
    const says = w => (H._lookupHover(w) || { term: '' }).term;
    check('AP-1 is not about action potentials', says('AP-1') === '');
    check('nor CD-45 about Crohn\'s disease: one of a series', says('CD-45') === '');
    check('nor CK-2 about creatine kinase, though both are kinases', says('CK-2') === '');
    check('Cas9 is still explained in CRISPR-Cas9', says('CRISPR-Cas9') === 'CRISPR-associated protein 9', says('CRISPR-Cas9'));
    check('and AP in "AP-like"', /action potential/.test(says('AP-like')));
  }

  // ---------- loading ----------
  {
    check('it is loaded with the other dictionaries', Object.keys(H.dictionaries.pubmed.terms).length === Object.keys(glossary.terms).length);
    const mine = makeEnv({ [USER]: JSON.stringify({ userDefs: { MSA: 'mannitol salt agar' } }) }, { 'abbreviations.json': bundled, 'glossary.json': glossary }).__H;
    await mine._loadDictionaries();
    check('and stays when your own file is merged in', mine.dictionaries.pubmed && mine.dictionaries.userDefs.MSA === 'mannitol salt agar');
    const without = makeEnv({}, { 'abbreviations.json': bundled }).__H;
    await without._loadDictionaries();
    check('a missing file is no problem', !without.dictionaries.pubmed && without.dictionaries.commonKnownDefs.PCR
      && without._detectAbbreviations('We ran a PCR on it, and the PCR was good.').length === 1);
  }

  console.log('\n' + (pass ? 'ALL GLOSSARY TESTS PASSED' : 'SOME TESTS FAILED'));
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
