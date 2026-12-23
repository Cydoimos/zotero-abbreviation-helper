'use strict';
/*
 * Which meaning a short form gets when a paper says more than one thing about
 * it, and that every spelling of it finds that meaning: in detection, under
 * the pointer and in the list of uses.
 */
const { makeZotero, suite, SRC } = require('./fake-zotero.js');
const fs = require('fs');
const { check, done } = suite('DEFINITION');

(async () => {
  const z = makeZotero();
  const H = await z.start(), { detectAbbreviations, dropReferences, findUses, glossaryUses } = z.sandbox;
  const detect = (text, extra) => detectAbbreviations(text, Object.assign({}, H.dictionaries, extra));
  const of = (text, abbr, extra) => detect(text, extra).find(p => p.abbr === abbr) || { term: '', certainty: '' };
  const hover = (text, word, extra) => { H._setActiveHoverPairs(1, detect(text, extra)); return (H._lookupHover(word) || { term: '' }).term; };

  // ---------- text that broke detection ----------
  for (const odd of ['(;)', '[;]', '(;;;)', '( , )', '(;) [,;]']) {
    check('"' + odd + '" in a paper costs nothing but itself',
      of('Note ' + odd + ' in the figure. The zinc zap tool (ZZT) was used.', 'ZZT').term === 'zinc zap tool');
  }
  const PROGRAM = 'The class (constructor) calls the constructor, then toString (toString) and hasOwnProperty. Abbreviations: toString, the text of it; valueOf, the value of it.';
  check('nor do the words every JavaScript object knows', Array.isArray(detect(PROGRAM, { library: { constructor: [{ term: 'class constructor', papers: 1 }] } })));
  check('also as endings', /vesicle/.test(hover('Extracellular vesicles (EVs) were seen.', 'EV-constructor')));

  {
    const SPELLINGS = 'TNF-\u03b1, TNF-alpha, TNF\u03b1 and TNFalpha; \u03b3H2AX, gamma-H2AX.', total = w => findUses(SPELLINGS, w, 8, 12).total;
    check('every spelling finds the uses of all', ['TNF-\u03b1', 'TNF-alpha', 'TNF\u03b1', 'TNFalpha'].map(total).join() === '4,4,4,4'
      && ['\u03b3H2AX', 'gammaH2AX', '\u03b3-H2AX'].map(total).join() === '2,2,2', ['TNF-\u03b1', 'TNF-alpha', 'TNF\u03b1', 'TNFalpha'].map(total).join());
    const words = 'The chip and the chi-square; a pipette, epigenetic marks, a muscle, beta cells, metal and theta.';
    check('words with a Greek name in them are only themselves', ['chip', 'pipette', 'epigenetic', 'muscle', 'metal', 'theta', 'beta'].every(w => findUses(words, w, 8, 12).total === 1));
    H._setActiveHoverPairs(1, detect('Extracellular vesicles (EVs) and expected value (EV). EVs and EVs.'));
    H.textCache.set(1, 'Extracellular vesicles (EVs) and expected value (EV). EVs and EVs.');
    check('EVs and EV with a meaning each are counted apart', H._usesOf('EVs').total === 3 && H._usesOf('EV').total === 1, H._usesOf('EVs').total + ' and ' + H._usesOf('EV').total);
    H._setActiveHoverPairs(1, detect('Extracellular vesicles (EVs) were seen. EV and EVs.'));
    H.textCache.set(1, 'Extracellular vesicles (EVs) were seen. EV and EVs.');
    check('and together when they are the same', H._usesOf('EVs').total === 3);
  }

  check('a word of invisible or odd signs is looked up without harm', findUses('a \u00ad b \\- c', '\u00ad', 3).total === 0
    && findUses('a \u00ad b \\- c', '\\-', 3).total === 1 && findUses('a + b', '+', 3).total === 1);
  {
    // The pieces that make up definitions, in any order; the same ones every time.
    const pieces = ['(', ')', '[', ']', ';', ',', '.', ':', '=', '-', '\u2013', "'", '\u2032', '\u03b1', '|', '\\', '\n', '\f', '\u00ad', '\ufb01', '%', '*', '+', '$', 'EV', 'EVs',
      'IL-6', 'TNF-\u03b1', 'PM2.5', "3'-UTR", 'Pol', 'II', 'constructor', '__proto__', 'extracellular', 'vesicles', 'of', 'abbreviated as', 'hereafter', 'Abbreviations:'];
    let n = 7, broken = '';
    const pick = limit => (n = n * 48271 % 2147483647) % limit;
    for (let i = 0; i < 400 && !broken; i++) {
      const text = Array.from({ length: pick(60) + 3 }, () => pieces[pick(pieces.length)] + (pick(3) ? ' ' : '')).join('');
      try {
        const pairs = detect(text, { userDefs: { 'IL-6': 'mine', constructor: 'a word' }, ignore: ['PM2.5'], library: { EV: [{ term: 'extracellular vesicle', papers: 2 }] } });
        H._setActiveHoverPairs(1, pairs);
        for (const word of text.split(/\s+/).slice(0, 8)) { H._lookupHover(word); findUses(text, word, 3); }
      } catch (e) { broken = e.message + ' in ' + JSON.stringify(text); }
    }
    check('400 texts of such pieces in any order are read without an error', !broken, broken);
  }

  // ---------- one spelling defined, another used ----------
  check('IL-6 is defined, IL6 is explained', hover('Interleukin 6 (IL-6) activated IL6.', 'IL6') === 'Interleukin 6');
  check('TNF-\u03b1 is defined, TNF\u03b1 and TNF-alpha are explained', ['TNF\u03b1', 'TNF-alpha', 'TNF\u2010\u03b1']
    .every(w => /necrosis/.test(hover('Tumor necrosis factor alpha (TNF-\u03b1) activated TNF\u03b1.', w))));
  check('inside a compound too', /Interleukin 6/.test(hover('Interleukin 6 (IL-6) activated IL6.', 'IL6-dependent')));
  check('a hyphen between letters still counts', !hover('A cytosine guanine pair (C-G) formed.', 'CG', { pubmed: null }));
  H._setActiveHoverPairs(1, [{ abbr: 'T-2', term: 'a toxin' }, { abbr: 'T2', term: 'a relaxation time' }]);
  check('two spellings with meanings of their own keep them', H._lookupHover('T-2').term === 'a toxin' && H._lookupHover('T2').term === 'a relaxation time');
  check('and a third spelling is not guessed', H._indexByKey(H.activeHoverMap).get('T2') === null);

  const mine = userDefs => ({ userDefs });
  check('your own ZZT-1 is used in a paper that writes ZZT1', hover('The ZZT1 was read.', 'ZZT1', mine({ 'ZZT-1': 'mine' })) === 'mine');
  check('your own EV in one that only writes EV-mediated', hover('It was EV-mediated here.', 'EV-mediated', mine({ EV: 'mine' })) === 'mediated by mine');
  check('and not in one without it', !detect('Nothing here.', mine({ EV: 'mine' })).length);
  {
    // Two of your own that differ in number, whichever stands first in the file.
    const BOTH = 'Extracellular vesicles (EVs) and expected value (EV).', one = { EV: 'my value', EVs: 'my vesicles' }, two = { EVs: 'my vesicles', EV: 'my value' };
    check('your own EV and EVs each count as they are written', [one, two].every(defs => hover(BOTH, 'EV', mine(defs)) === 'my value' && hover(BOTH, 'EVs', mine(defs)) === 'my vesicles'));
    check('without them the paper counts', /expected/.test(hover(BOTH, 'EV')) && /vesicle/.test(hover(BOTH, 'EVs')));
    check('one alone covers both', hover('Extracellular vesicles (EVs). EV and EVs.', 'EV', mine({ EVs: 'my vesicles' })) === 'my vesicles');
    check('two that agree do as well', detect('IL6 and IL-6 rose.', mine({ 'IL-6': 'mine', IL6: 'mine' })).every(p => p.term === 'mine')
      && detect('XQZ1 and XQZ-1 rose.', mine({ 'XQZ-1': 'mine', XQZ1: 'mine' })).length === 1);
    check('and one that is not written is not listed', detect('Only EVs here. EVs.', mine(one)).map(p => p.abbr).join() === 'EVs');
  }

  // ---------- shown here, but not to be learned from ----------
  const unsure = (text, abbr) => { const p = of(text, abbr); return p.certainty === 'defined' && !!p.unsure; };
  check('one definition is good enough to learn', !unsure('Dorsolateral striatum (DLS) was cut.', 'DLS') && !unsure('EV (electric vehicle) was driven.', 'EV'));
  check('two different ones are not, in whatever form', unsure('We cut the dorsolateral striatum (DLS). DLS (dynamic light scattering) was also used.', 'DLS')
    && unsure('We cut the dorsolateral striatum (DLS). Dynamic light scattering (DLS) was also used.', 'DLS')
    && unsure('EV (electric vehicle). EV (extracellular vesicle).', 'EV'));
  check('nor two that share a word', unsure('A heavy chain (HC) and a healthy chain (HC) were seen.', 'HC'));
  check('the same one in other words is', !unsure('Tumor necrosis factor (TNF) rose. TNF, or tumour necrosis factor (TNF), fell.', 'TNF')
    && !unsure('Lipid nanoparticles (LNPs) were made. Lipid nano-particle (LNP) size fell. Abbreviations: LNP, lipid nanoparticle; QA, quality assurance.', 'LNPs'));
  check('nor is a list entry whose letters do not fit', unsure('Abbreviations: ZZT, stray example; QA, quality assurance.', 'ZZT')
    && !unsure('Abbreviations: ZZT, stray example; QA, quality assurance.', 'QA'));
  check('a stray list entry does not spoil a good definition', !unsure('Cell culture (CC) was kept. Abbreviations: CC, stray example; QA, quality assurance.', 'CC'));

  // ---------- exceptions written by hand, each with a neighbour ----------
  {
    const named = (word, abbr) => { H._setActiveHoverPairs(1, [{ abbr, term: 'some thing', certainty: 'usual' }]); return H._lookupHover(word); };
    const wrong = [...H.OTHER_NAMES].filter(name => { const part = name.split('-')[0]; return named(name, part) || !named(part + '-treated', part); });
    check('no name on the list is explained by its first part, which still explains "-treated"', !wrong.length, wrong.join());
    const endings = Object.entries(H.HOVER_SUFFIXES).filter(([ending, said]) => named('EV-' + ending, 'EV').term !== said.replace('X', 'some thing')
      || named('EV-un' + ending, 'EV').term !== 'some thing');
    check('every ending is worked into the meaning, and one that is not on the list is not', !endings.length, endings.join());
    check('US-based and ab-initio hold no abbreviation, US-guided does', !named('US-based', 'US') && !named('US-FDA', 'US') && !named('ab-initio', 'ab') && !!named('US-guided', 'US'));
    const { isEnzyme, looksLikeSymbol } = z.sandbox;
    check('everyday words in -ase are no enzymes, others are', !['base', 'disease', 'release', 'Increases', 'metaphase'].some(isEnzyme)
      && ['kinase', 'Helicases', 'luciferase'].every(isEnzyme));
    const plain = ['Methods', 'El-Amin', 'McGuire', 'T-cell', 'X-ray', '96-well', '100nm', '1Department', 'v2.3', 'USA', 'DOI'];
    const symbols = ['mTOR', 'p53', 'NF-kB', 'H1299', 'RAW264.7', 'MeCP2', 'T7-RNAP', 'GDC-0941'];
    check('what is written like a word, an address or a version is no symbol, its neighbour is', !plain.some(looksLikeSymbol) && symbols.every(looksLikeSymbol),
      plain.filter(looksLikeSymbol).concat(symbols.filter(w => !looksLikeSymbol(w))).join());
  }


  check('AIDS is not the plural of AID', !/degron/.test(hover('The auxin-inducible degron (AID) worked. AID was used in patients with AIDS.', 'AIDS')));
  check('LNPS in a heading is that of LNP', /lipid nanoparticle/i.test(hover('Lipid nanoparticles (LNPs) were made.', 'LNPS')));

  check('every spelling counts as a use', findUses('IL6 and IL-6, then IL\u20136. IL-61 and AIL6 are others.', 'IL-6', 9).total === 3
    && findUses('TNF\u03b1, TNF-\u03b1, TNF-alpha, and TNF alone', 'TNF-\u03b1', 9).total === 3);

  // ---------- two definitions of one short form ----------
  const both = 'Extracellular vesicles (EVs) were counted. The expected value (EV) was high. EVs and EV.';
  check('EVs and EV can mean two things', of(both, 'EVs').term === 'Extracellular vesicles' && of(both, 'EV').term === 'expected value', JSON.stringify(detect(both)));
  check('and each word shows its own', hover(both, 'EVs') === 'Extracellular vesicles' && hover(both, 'EV') === 'expected value');
  const number = 'Mesenchymal stem cells (MSCs) grew. Human mesenchymal stromal cell (MSC) lines too.';
  check('two wordings of one thing stay one', detect(number).filter(p => /^MSC/.test(p.abbr)).length === 1);
  const list = 'Abbreviations: RT, reverse transcription; WB, western blot; RT, room temperature.\n\nThe RT was high.';
  check('one short form for two things shows both', of(list, 'RT').term === 'reverse transcription / room temperature', of(list, 'RT').term);
  const stray = 'We used cell culture (CC). CC worked, and CC grew.\n\nAbbreviations: CC, stray example; PCR, polymerase chain reaction; WB, western blot.\n';
  check('a list entry whose letters do not fit gives way to a definition whose letters do', of(stray, 'CC').term === 'cell culture', of(stray, 'CC').term);
  const loose = 'Abbreviations: CC, stray example; PCR, polymerase chain reaction; WB, western blot.\n\nCC worked.';
  check('but counts where nothing else is said', of(loose, 'CC').term === 'stray example');

  // ---------- definitions the letters do not give ----------
  check('"methanol (MeOH)" is a definition, since PubMed knows it', of('A methanol (MeOH) solution was tested.', 'MeOH').term === 'methanol'
    && of('A methanol (MeOH) solution was tested.', 'MeOH').certainty === 'defined');
  check('so is "MeOH (methanol)"', of('A solution in MeOH (methanol) was tested. MeOH again.', 'MeOH').certainty === 'defined');
  check('other words in the brackets are not', of('A solution in MeOH (freshly made) was tested. MeOH again.', 'MeOH').certainty !== 'defined');

  // ---------- several meanings in the glossaries ----------
  check('a paper on the dorsolateral striatum does not mean dynamic light scattering',
    !/light scattering/.test(of('We imaged the dorsolateral striatum. The DLS signal was recorded, and DLS activity rose.', 'DLS').term));
  check('unless it writes that out as well',
    /light scattering/.test(of('Dynamic light scattering, not the dorsolateral striatum. The DLS signal and DLS.', 'DLS').term));
  check('without either, DLS is what it usually is', /light scattering/.test(of('The DLS signal was recorded, and DLS activity rose.', 'DLS').term));

  // ---------- names with a space, a prime or a point ----------
  check('Ang II is found', /^angiotensin II/.test(of('Rats got Ang II for a week. Ang\nII raised the pressure.', 'Ang II').term));
  check('so are 3\u2032-UTR and PM2.5', /untranslated region/.test(of('The 3\u2032-UTR was long and the 3\u2019UTR was cloned.', "3'-UTR").term)
    && /particulate matter/.test(of('Air with PM2.5 was measured. PM2.5-bound metals rose.', 'PM2.5').term));
  const { terms } = H.dictionaries.pubmed;
  const lost = Object.keys(terms).filter(key => !glossaryUses('We used ' + key + ' here and then ' + key + ' again.', terms, () => false).has(key));
  check('every entry of the PubMed glossary can be found in a sentence', !lost.length, lost.slice(0, 10).join(', '));

  // ---------- reference lists ----------
  const prose = 'A line of ordinary text that is long enough to be judged by itself.';
  const reference = '12. Smith J, Jones K, Miller L. A study of things. J Biol Chem. 2014;289(3):1234-1245.';
  const lines = (...parts) => parts.join('\n');
  const kept = text => dropReferences(text).split('\n').filter(l => l && l.length > 1);
  check('short lines between references go with them', kept(lines(prose, reference, '17', 'page', reference, prose)).join() === [prose, prose].join());
  check('those before, after and next to ordinary text stay', kept(lines('Title', prose, 'Heading', reference, 'Methods', prose, 'End')).join('|')
    === ['Title', prose, 'Heading', 'Methods', prose, 'End'].join('|'));
  check('a text of only short lines stays', kept('a b\nc d\ne f').length === 3);
  const time = n => { const text = 'short line\n'.repeat(n), t = process.hrtime.bigint(); dropReferences(text); return Number(process.hrtime.bigint() - t) / 1e6; };
  time(20000);
  const ms = time(200000);
  check('200,000 short lines take no noticeable time', ms < 500, Math.round(ms) + ' ms');

  // ---------- the rules the glossary is built by ----------
  const reviewed = JSON.parse(fs.readFileSync(SRC + '/../eval/glossary/reviewed.json', 'utf8'));
  const inGlossary = Object.entries(reviewed).filter(([sf, term]) => [].concat(term).some(t => z.sandbox.glossaryMeanings(sf, H.dictionaries).includes(t)));
  check('the meanings accepted by hand are the ones in the glossary', inGlossary.length === Object.keys(reviewed).length,
    Object.keys(reviewed).filter(sf => !inGlossary.some(([k]) => k === sf)).join(', '));

  done();
})().catch(e => { console.error(e); process.exit(1); });
