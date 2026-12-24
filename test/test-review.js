'use strict';
/* Regression tests for the fixes from the November 2026 review: singular and
 * plural forms in your own definitions and the ignore list, what the tooltip
 * shows for a hovered word, words joined by slashes, and the store of
 * definitions from other papers (supplements, forgetting, overlapping saves).
 * Zotero and the file system are faked; the detector is the real one. */
const SRC_DIR = require('path').join(__dirname, '..', 'src');
const fs = require('fs');
const { loadPlugin } = require('./load-plugin.js');
const bundled = JSON.parse(fs.readFileSync(SRC_DIR + '/data/abbreviations.json', 'utf8'));
const LIBRARY = '/zotero/abbreviation-helper/library-definitions.json';

let pass = true;
const check = (n, c, d) => { console.log((c ? 'PASS' : 'FAIL') + ' - ' + n + (d ? '  ' + d : '')); if (!c) pass = false; };
const wait = ms => new Promise(r => setTimeout(r, ms));

function makeEnv(files) {
  const FS = Object.assign({}, files);
  let writing = 0, overlapped = false;
  const io = {
    async exists(p) { return Object.prototype.hasOwnProperty.call(FS, p); },
    async makeDirectory() {},
    async readUTF8(p) { if (!(p in FS)) throw new Error('ENOENT'); return FS[p]; },
    async copy(from, to) { FS[to] = FS[from]; },
    async writeUTF8(p, s) {
      if (p === LIBRARY && writing++) overlapped = true;
      await wait(5);
      FS[p] = s;
      if (p === LIBRARY) writing--;
    },
    async remove(p) { delete FS[p]; }
  };
  const sb = {
    globalThis: {}, console, IOUtils: io, setTimeout, clearTimeout, setInterval, clearInterval,
    fetch: async () => ({ ok: true, json: async () => bundled }),
    Zotero: { debug() {}, alert() {}, DataDirectory: { dir: '/zotero' }, Prefs: { get() {}, set() {} },
      getMainWindow: () => null, getMainWindows: () => [] }
  };
  const H = loadPlugin(sb);
  return { H, sb, FS, overlapped: () => overlapped };
}

/* Just enough DOM for a tooltip. */
/** A page showing paper 1, as every page with listeners belongs to a reader. */
function makePage(H) {
  const doc = makeDoc();
  H._docReader.set(doc, { itemID: 1 });
  return doc;
}
function makeDoc() {
  const store = {};
  const mk = tag => ({
    tagName: tag, style: {}, dataset: {}, childNodes: [], id: '', parentNode: null,
    get textContent() { return this._text || this.childNodes.map(c => c.textContent).join(''); },
    set textContent(t) { this._text = t; },
    appendChild(c) { c.parentNode = this; this.childNodes.push(c); if (c.id) store[c.id] = c; return c; },
    removeChild(c) { this.childNodes = this.childNodes.filter(x => x !== c); c.parentNode = null; if (store[c.id] === c) delete store[c.id]; },
    addEventListener() {}, setAttribute(k, v) { this[k] = v; }, contains() { return false; },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 100, bottom: 40, width: 100, height: 40 }),
    get firstChild() { return this.childNodes[0] || null; }
  });
  const body = mk('body');
  return {
    body, defaultView: { innerWidth: 1200, innerHeight: 800 },
    createElement: mk, createTextNode: t => ({ nodeType: 3, textContent: String(t) }),
    getElementById: id => store[id] || null
  };
}
const tip = doc => doc.getElementById('abbreviation-helper-tooltip');

(async () => {
  const { H, sb, FS } = makeEnv({});
  const dicts = { staticDefs: bundled.staticDefs, commonKnownDefs: bundled.commonKnownDefs };
  const detect = (text, extra) => sb.detectAbbreviations(text, Object.assign({}, dicts, extra));
  const realWordAtPoint = H._wordAtPoint;
  H.hoverDelay = 0;   // these check what the tooltip shows, not when (see test-fixes.js)
  check('the line saying where a meaning comes from is on by default', H.showMeaningSource === true);
  const EVS = 'We isolated extracellular vesicles (EVs) from plasma. EVs were counted. The EVs were lysed.';

  // ---------- singular and plural in your own entries ----------
  check('ignoring "EV" also hides a paper\'s "EVs"', !detect(EVS, { ignore: ['EV'] }).length);
  check('ignoring "EVs" also hides a paper\'s "EV"',
    !detect('An extracellular vesicle (EV) was seen. EV size varied. EV counts rose.', { ignore: ['EVs'] }).length);
  const mine = detect(EVS, { userDefs: { EV: 'my vesicle' } });
  check('your definition of "EV" applies to a paper that writes "EVs"',
    mine.length === 1 && mine[0].term === 'my vesicle' && mine[0].certainty === 'user', JSON.stringify(mine));

  // ---------- what the tooltip shows ----------
  {
    const doc = makePage(H);
    H.databaseLinksEnabled = false;
    H._setActiveHoverPairs(1, detect('DNA was cut. DNA was purified. Cells were DNA-positive.'));
    H._wordAtPoint = () => 'DNA.';
    H._onReaderMouseMove(doc, { clientX: 50, clientY: 50, target: null });
    check('the tooltip names the abbreviation without the full stop after it',
      tip(doc) && /^DNA — /.test(tip(doc).childNodes[0].textContent), tip(doc) && tip(doc).childNodes[0].textContent);
    check('"Ignore an Abbreviation…" offers the short form as detected', H.lastHoveredToken === 'DNA', H.lastHoveredToken);

    H._wordAtPoint = () => 'DNA-positive';
    H._onReaderMouseMove(doc, { clientX: 60, clientY: 60, target: null });
    const lines = tip(doc).childNodes.map(c => c.textContent);
    check('an affixed form keeps the meaning readable', lines[0] === 'DNA-positive — deoxyribonucleic acid-positive', lines[0]);
    check('and keeps where the meaning comes from', /^Common term/.test(lines[1]), lines[1]);

    H._setActiveHoverPairs(1, [{ abbr: 'GFP', term: 'green fluorescent protein', certainty: 'user' }]);
    H._wordAtPoint = () => 'GFP';
    H._onReaderMouseMove(doc, { clientX: 70, clientY: 70, target: null });
    check('your own definition is labelled as yours', tip(doc).childNodes[1].textContent === 'Your own definition');
    H._setActiveHoverPairs(1, [{ abbr: 'GFP', term: 'green fluorescent protein', certainty: 'defined' }]);
    H._onReaderMouseMove(doc, { clientX: 71, clientY: 71, target: null });
    check('the same words defined by the paper are labelled as the paper\'s',
      tip(doc).childNodes[1].textContent === 'Defined in this paper');
  }

  // ---------- words joined by slashes ----------
  {
    H._wordAtPoint = realWordAtPoint;
    H._setActiveHoverPairs(1, [{ abbr: 'CD4', term: 'cluster of differentiation 4' },
      { abbr: 'CD8', term: 'cluster of differentiation 8' }, { abbr: 'LC-MS/MS', term: 'tandem mass spectrometry' }]);
    const textNode = { nodeType: 3, nodeValue: 'markers CD4/CD8 and LC-MS/MS were' };
    const docAt = offset => ({
      caretPositionFromPoint: () => ({ offsetNode: textNode, offset }),
      createRange: () => ({ setStart() {}, setEnd() {}, getClientRects: () => [{ left: 0, right: 999, top: 0, bottom: 999 }] })
    });
    const word = offset => H._wordAtPoint(docAt(offset), 10, 10, null);
    check('hovering "CD4" in "CD4/CD8" explains CD4', word(9) === 'CD4', word(9));
    check('hovering "CD8" in "CD4/CD8" explains CD8', word(13) === 'CD8', word(13));
    check('a slashed abbreviation of its own stays whole', word(24) === 'LC-MS/MS', word(24));
  }

  // ---------- compounds and special signs ----------
  {
    const D = (abbr, term, certainty) => ({ abbr, term, certainty: certainty || 'defined' });
    const dictionaries = H.dictionaries;
    H.dictionaries = Object.assign({ pubmed: JSON.parse(fs.readFileSync(SRC_DIR + '/data/glossary.json', 'utf8')) }, bundled);
    H._setActiveHoverPairs(1, [D('PDAC', 'pancreatic ductal adenocarcinoma'), D('PD', "Parkinson's disease"),
      D('CT', 'computed tomography'), D('ER', 'endoplasmic reticulum'), D('RT', 'room temperature'), D('NP', 'nanoparticle'),
      D('EGFR', 'epidermal growth factor receptor'), D('TKI', 'tyrosine kinase inhibitor'), D('IL', 'interleukin'),
      D('µTAS', 'micro total analysis system'), D('AP', 'action potential', 'common'), D('MDA', 'malondialdehyde'),
      D('Pol II', 'RNA polymerase II'), D("3'UTR", "3' untranslated region"), D('H&E', 'hematoxylin and eosin')]);
    const shown = w => { const r = H._lookupHover(w); return r ? (r.part || w) + ': ' + r.term : ''; };
    const PDAC = 'PDAC: pancreatic ductal adenocarcinoma';
    for (const w of ['PDAC-looking', 'pre-PDAC', 'PDAC-like', 'PDAC\u2010looking', 'PDAC\u2011looking', 'PDAC\u2012looking',
      'PDAC\u2013stroma', 'PDAC\u2014a', 'PDAC\u2212looking', 'non-PDAC-like', 'PDAC.12', 'KRAS/PDAC-type']) {
      check('"' + w + '" is explained by PDAC, and says so', shown(w) === PDAC, shown(w));
    }
    check('a known ending is still worked into the meaning, with any hyphen',
      shown('PDAC\u2010derived') === 'PDAC\u2010derived: derived from pancreatic ductal adenocarcinoma', shown('PDAC\u2010derived'));
    check('both kinds of \u00b5 are the same letter', /micro total/.test(shown('\u03bcTAS')) && /micro total/.test(shown('\u00b5TAS-based')));
    for (const w of ['PD-1', 'anti-PD-1-treated', 'PD\u20101', 'CT-26', 'ER-\u03b1', 'RT-PCR', 'MDA-MB-231', 'AP-7', 'CT-12345',
      'https://example.org/PDAC-looking']) {
      check('"' + w + '" is a name of its own', shown(w) === '', shown(w));
    }
    check('numbered samples of the paper\'s own abbreviation are explained', shown('NP-10') === 'NP: nanoparticle', shown('NP-10'));
    check('a number that fits the meaning keeps it', shown('IL-6') === 'IL: interleukin', shown('IL-6'));

    // Read from the page: which of several, and where it is drawn.
    const at = (text, offset) => {
      const node = { nodeType: 3, nodeValue: text };
      const word = H._wordAtPoint({
        caretPositionFromPoint: () => ({ offsetNode: node, offset }),
        createRange: () => {
          const r = {};
          return { setStart(n, o) { r.a = o; }, setEnd(n, o) { r.b = o; },
            getClientRects: () => [{ left: r.a * 10, right: r.b * 10, top: 0, bottom: 20 }] };
        }
      }, offset * 10, 10);
      return word + ' ' + (H._wordBox ? H._wordBox.left / 10 + '-' + H._wordBox.right / 10 : '');
    };
    check('hovering EGFR in "EGFR-TKI" gives EGFR', at('an EGFR-TKI was', 4) === 'EGFR 3-7', at('an EGFR-TKI was', 4));
    check('and hovering TKI gives TKI', at('an EGFR-TKI was', 9) === 'TKI 8-11', at('an EGFR-TKI was', 9));
    check('a compound with one short form stays one word', at('a PDAC-looking cell', 10) === 'PDAC-looking 2-14', at('a PDAC-looking cell', 10));
    for (const [text, offset, key] of [['by Pol II here', 4, 'Pol II'], ['by Pol II here', 8, 'Pol II'],
      ['by Pol II-dependent', 14, 'Pol II'], ["the 3'UTR of", 4, "3'UTR"], ['the 3\u2032UTR of', 7, "3'UTR"], ['an H&E stain', 3, 'H&E'], ['an H&E stain', 6, 'H&E']]) {
      const got = at(text, offset);
      check('"' + key + '" is read as one in "' + text + '" at ' + offset, got.startsWith(key + ' '), got);
    }
    // What is explained when pointing at `on` in a word: "short form = meaning", '' for nothing.
    const over = (word, on) => {
      const text = 'the ' + word + ' was';
      const token = at(text, text.indexOf(on) + 1).replace(/ [\d.-]+$/, '');
      const entry = H._lookupHover(token);
      return { token, says: entry ? (entry.part || H._trimToken(token)) + ' = ' + entry.term : '' };
    };
    H._setActiveHoverPairs(1, [D('PDAC', 'pancreatic cancer'), D('CD45', 'cluster of differentiation 45'), D('EVs', 'extracellular vesicles'),
      D('EGFR', 'growth factor receptor'), D('KRAB', 'associated box'), D('dCas9', 'dead Cas9'), D('MMP', 'mitochondrial membrane potential'),
      D('HLA', 'human leukocyte antigen'), D('ER', 'estrogen receptor'), D('HO', 'heme oxygenase'), D('SD', 'standard deviation'),
      D('CSF', 'cerebrospinal fluid'), D('TGF-\u03b21', 'transforming growth factor'), D('H&E', 'hematoxylin and eosin'), D('Arg3.1', 'gene 3.1'),
      D('LNP', 'lipid nanoparticle'), D('RT', 'room temperature'), D('PCR', 'polymerase chain reaction')]);
    const dead = 'dCas9 = dead Cas9', pdac = 'PDAC = pancreatic cancer', egfr = 'EGFR = growth factor receptor';
    for (const [word, on, says, token] of [
      // Each name for itself; an ending goes with the nearest.
      ['dCas9-KRAB-MeCP2', 'KRAB', 'KRAB = associated box'], ['dCas9-KRAB-MeCP2', 'MeCP2', '', 'MeCP2'],
      ['Zim3-dCas9-expressing', 'Zim3', '', 'Zim3'], ['Zim3-dCas9-expressing', 'expressing', dead],
      ['EGFR-KRAS', 'EGFR', egfr, 'EGFR'], ['EGFR-KRAS', 'KRAS', '', 'KRAS'], ['EGFR-T790M', 'T790M', egfr, 'EGFR-T790M'],
      ['EGFR-III', 'III', egfr], ['PDAC-looking', 'looking', pdac], ['pre-PDAC', 'pre', pdac],
      ['HLA-DRB1', 'DRB1', 'HLA = human leukocyte antigen', 'HLA-DRB1'],
      // Words side by side are not one compound.
      ['EVs\u2014which', 'EVs', 'EVs = extracellular vesicles'], ['EVs\u2014which', 'which', '', 'which'],
      ['PDAC.The', 'PDAC', pdac], ['PDAC.The', 'The', ''], ['PDAC.12', '12', ''], ['Arc/Arg3.1', 'Arg3', 'Arg3.1 = gene 3.1'],
      // A minus sign is a hyphen, or says negative.
      ['PDAC\u2212looking', 'looking', pdac], ['CD45\u2212CD31+', 'CD45', 'CD45 = cluster of differentiation 45', 'CD45'],
      ['CD45\u2212CD31+', 'CD31', '', 'CD31'], ['Atg5\u2212/\u2212', 'Atg5', '', 'Atg5'], ['EGFR\u2212/\u2212', 'EGFR', egfr],
      // Names with a first part that means something else here, or the same.
      ['MMP-9', 'MMP', ''], ['PDAC-MMP-9', 'MMP', '', 'MMP-9'], ['PDAC-MMP-9', 'PDAC', pdac], ['GM-CSF', 'CSF', ''],
      ['ER-\u03b1', 'ER', 'ER = estrogen receptor'], ['HO-1', 'HO', 'HO = heme oxygenase'], ['RT-PCR', 'PCR', 'PCR = polymerase chain reaction'],
      ['RT-PCR', 'RT', 'PCR = polymerase chain reaction'],
      // Signs that look alike, and plurals in capitals.
      ['TGF-\u00df1', 'TGF', 'TGF-\u00df1 = transforming growth factor'], ['TGF\u2010\u03b21-treated', 'treated', 'TGF\u2010\u03b21 = transforming growth factor'],
      ['H & E', 'E', 'H&E = hematoxylin and eosin'], ['SDS', 'SDS', ''], ['SDS-PAGE', 'SDS', ''], ['LNPS', 'LNPS', 'LNPS = lipid nanoparticle'],
      ['https://doi.org/EGFR-KRAS', 'EGFR', '']
    ]) {
      const got = over(word, on);
      check('pointing at "' + on + '" in "' + word + '": ' + (says || 'nothing'),
        got.says === says && (!token || got.token === token), JSON.stringify(got));
    }
    // The menu, and where a word is used, are about the short form too.
    H._wordAtPoint = () => 'PDAC-looking';
    H._onReaderContextMenu(makePage(H), { clientX: 1, clientY: 1 });
    check('a right-click on "PDAC-looking" is about PDAC', H._contextAbbr && H._contextAbbr.abbr === 'PDAC'
      && H._contextAbbr.meaning === 'pancreatic cancer', JSON.stringify(H._contextAbbr));
    H._contextAbbr = null;
    H._wordAtPoint = realWordAtPoint;
    H._setActiveHoverPairs(1, [D('Pol II', 'RNA polymerase II'), D('H&E', 'hematoxylin and eosin')]);
    check('the words around them are read as usual', at('by Pol II here', 11) === 'here 10-14' && at('an H&E stain', 9) === 'stain 7-12',
      at('by Pol II here', 11) + ' / ' + at('an H&E stain', 9));

    // The tooltip names the part, so the meaning is not taken for the whole word's.
    const doc = makePage(H);
    H.databaseLinksEnabled = false;
    H._setActiveHoverPairs(1, [D('PDAC', 'pancreatic ductal adenocarcinoma')]);
    H._wordAtPoint = () => 'PDAC-looking';
    H._onReaderMouseMove(doc, { clientX: 50, clientY: 50, target: null });
    const line = tip(doc) && tip(doc).childNodes[0].textContent;
    check('the tooltip over "PDAC-looking" is about PDAC', line === 'PDAC \u2014 pancreatic ductal adenocarcinoma', line);
    H._wordAtPoint = realWordAtPoint;

    // ---------- which words get database links ----------
    H.databaseLinksEnabled = true;
    const linksFor = (word, name) => H._lookupDatabaseLinks(word, name);
    const symbolOf = word => (linksFor(word) || { symbol: '' }).symbol;
    H._setActiveHoverPairs(1, [D('Akt', 'protein kinase B'), D('H&E', 'hematoxylin and eosin'), D('Pol II', 'polymerase II')]);
    for (const word of ['p53', 'p38', 'mTOR', 'mTORC1', 'cGAS', 'dCas9', 'sgRNA', 'miR-21', 'NF-\u03baB', 'eIF2\u03b1', 'I\u03baB\u03b1', 'HeLa', 'KRas',
      'c-Myc', 'Bcl-2', 'IL-6', 'MMP-9', 'A549', 'H1299', 'RAW264.7', 'Kv1.5', 'Q15118', 'GDC-0941', 'EGFR', '4E-BP1', 'TNF-alpha',
      'V131', 'cyclin-D1', 'HIF-1alpha', 'let-7a', 'caspase-3', 'galectin-3', 'interleukin-1\u03b2', '\u03b1-actinin-4', 'E-cadherin', '\u03b2-catenin', '\u03b3-secretase', 'glucose-6-phosphate', 'Inositol-3-phosphate', 'Akt']) {
      check('"' + word + '" gets database links', symbolOf(word) === word, symbolOf(word));
    }
    for (const word of ['The', 'Wang', 'Wnt', 'Methods', 'Gyrd-Hansen', 'El-Amin', 'McGuire', 'well-known', 'T-cell', 'X-ray', 'C-terminal', 'S-phase',
      'G-protein', '\u03b1-chain', '\u03b2-sheet', 'III', 'protein-1', 'USA', 'DOI', 'V2.0', 'anti-HA', '10kDa', '100nm', '96-well', '10-fold', '2019', 'v2.3', '1Department', 'P.W.K.', 'PDAC.The',
      'CD4/CD8', 'H&E', 'Pol II', 'ER', 'ERs', 'c.144', 'ref.15']) {
      check('"' + word + '" does not', symbolOf(word) === '', symbolOf(word));
    }
    for (const [word, symbol] of [['TP53-mutant', 'TP53'], ['EGFR\u2010looking', 'EGFR'], ['phospho-ERK', 'ERK'], ['Anti-PD-1', 'PD-1'], ['non-GFP', 'GFP'],
      ['EGFRs', 'EGFR'], ['GTPases', 'GTPase'], ['KRas', 'KRas'],
      ['anti-E-cadherin', 'E-cadherin'], ['anti-\u03b2-catenin-treated', '\u03b2-catenin'], ['caspase-3-mediated', 'caspase-3'],
      ['cyclin-D1-dependent', 'cyclin-D1'], ['TNF-alpha-induced', 'TNF-alpha'], ['non-phospho-ERK-like', 'ERK'],
      // Not "pERK", which is another gene, nor "siEGFR".
      ['p-ERK', 'ERK'], ['p-p38', 'p38'], ['si-EGFR', 'EGFR'],
      ['TLR22-Induced', 'TLR22'], ['Caspase-3-mediated', 'Caspase-3'], ['c-Myc-driven', 'c-Myc'],
      ['E-cadherin-positive', 'E-cadherin'], ['Atg5-', 'Atg5'], ['Atg5\u2212', 'Atg5'], ['(IL-6).', 'IL-6'], ['TGF-\u00df1', 'TGF-\u03b21']]) {
      check('"' + word + '" is searched as ' + symbol, symbolOf(word) === symbol, symbolOf(word));
    }
    // The paper tells words from symbols, also a gene spelled like a word.
    const paperText = 'RESEARCH ARTICLE\nThis article is about the circadian clock.\nMATERIALS AND METHODS\nThe materials and methods follow. '
      + 'The clock gene CLOCK binds BMAL1. A clock ticks. We used a kit. This kit and that kit bind KIT, a receptor. '
      + 'CRISPR cut exon4; the exon was lost, not exon5. Few cells43 lived, and cells died.\nRad51 and rad51 were read. type-2 cells, of any type. A phase-3 trial has a third phase. '
      + 'Active caspase-3 is a caspase. See www.pnas.org.\nPNAS\nCLOCK\n';
    H.ordinaryCache.set(1, sb.ordinaryWords(paperText));
    for (const word of ['ARTICLE', 'MATERIALS', 'METHODS', 'AND', 'exon4', 'exon5', 'cells43', 'type-2', 'phase-3']) {
      check('"' + word + '" is an ordinary word of the paper', symbolOf(word) === '', symbolOf(word));
    }
    for (const word of ['CLOCK', 'KIT', 'BMAL1', 'CRISPR', 'rad51', 'caspase-3', 'PNAS']) check('"' + word + '" is not', symbolOf(word) === word, symbolOf(word));
    H.ordinaryCache.delete(1);
    for (const word of ['THE', 'AND', 'FIGURE']) check('"' + word + '" gets no links without the text either', symbolOf(word) === '', symbolOf(word));
    check('and EGFR does', symbolOf('EGFR') === 'EGFR');
    // Names of several words.
    const nameIn = (line, word) => {
      at(line, line.lastIndexOf(word) + 1);
      return sb.moleculeNameAt(H._wordPlace.text, H._wordPlace.at);
    };
    for (const [line, word, name] of [
      ['bound by RNA polymerases in vitro', 'RNA', 'RNA polymerase'], ['the HMG-CoA reductase was', 'HMG-CoA', 'HMG-CoA reductase'],
      ['an ATP\u2010dependent DNA helicase', 'DNA', 'ATP-dependent DNA helicase'], ['AMP-activated protein kinase (AMPK)', 'AMP-activated', 'AMP-activated protein kinase'],
      ['a MAP kinase kinase', 'MAP', 'MAP kinase kinase'], ['PDK1 suppresses AKT kinase', 'AKT', 'AKT kinase'], ['PDK1 suppresses AKT kinase', 'PDK1', ''],
      ['the T4 DNA ligase', 'T4', 'T4 DNA ligase'], ['the JNK pathway', 'JNK', ''], ['the EGR1 protein', 'EGR1', ''], ['in COVID disease', 'COVID', ''],
      ['in the M phase', 'M', ''], ['EGFR is a kinase', 'EGFR', ''], ['RNA polymerase and CDK7', 'CDK7', ''],
      ['RNA polymerase bound the RNA', 'RNA', '']
    ]) check('"' + word + '" in "' + line + '" belongs to "' + name + '"', nameIn(line, word) === name, nameIn(line, word));
    const query = (word, name) => decodeURIComponent(linksFor(word, name).groups[0].links[0].url.split('query=')[1]);
    for (const [word, name, q] of [['NF-\u03baB', '', 'NFKB'], ['TGF-\u03b21', '', 'TGFB1'], ['\u03b2-catenin', '', 'beta-catenin'], ['E-cadherin', '', 'E-cadherin'],
      ['HMG-CoA', 'HMG-CoA reductase', 'HMG-CoA reductase']]) {
      check('"' + (name || word) + '" is searched for as ' + q, query(word, name) === q, query(word, name));
    }
    // Under a shorter heading, the tooltip says what the links search for.
    {
      H._setActiveHoverPairs(1, [D('DNA', 'deoxyribonucleic acid')]);
      H.databaseLinksModifier = 'none';
      const linesOver = (line, word = 'DNA') => {
        const linksDoc = makePage(H);
        H._wordAtPoint = () => { H._wordPlace = { text: line, at: line.indexOf(word) + 1 }; return word; };
        H.lastHoverState = null;
        H._onReaderMouseMove(linksDoc, { clientX: 50, clientY: 50, target: null });
        return tip(linksDoc).childNodes.map(c => c.textContent);
      };
      check('over DNA in "DNA helicase", the links say that they search for it',
        linesOver('a DNA helicase').includes('Look up DNA helicase:'), linesOver('a DNA helicase').join(' / '));
      H._setActiveHoverPairs(1, [D('IFN-\u03b3', 'interferon gamma')]);
      check('nor for a hyphen of another kind', !linesOver('some IFN\u2010\u03b3 here', 'IFN\u2010\u03b3').some(l => /^Look up/.test(l)),
        linesOver('some IFN\u2010\u03b3 here', 'IFN\u2010\u03b3').join(' / '));
      H._setActiveHoverPairs(1, [D('DNA', 'deoxyribonucleic acid')]);
      check('over DNA alone, nothing is added', !linesOver('some DNA here').some(l => /^Look up/.test(l)));
      H._wordAtPoint = realWordAtPoint;
      H.databaseLinksModifier = 'shift';
    }
    H.databaseLinksEnabled = false;
    H.dictionaries = dictionaries;

    check('"H&E" is found with its definition', detect('Sections were stained with hematoxylin and eosin (H&E). H&E staining was read.')
      .some(p => p.abbr === 'H&E' && p.term === 'hematoxylin and eosin'));
    check('and so is "H & E"', detect('Sections were stained with hematoxylin and eosin (H & E). H & E staining was read.')
      .some(p => p.abbr === 'H & E' && p.term === 'hematoxylin and eosin'));
    check('panels "(A&B)" define nothing', !detect('Cells were counted as bars (A&B). Values are shown as boxes (A & B). A&B rose. A&B fell.')
      .some(p => p.abbr.includes('&')));
    // Abbreviation lists under a heading of their own.
    const list = (head, body) => detect('Text.\n' + head + '\n' + body + '\n\n1 Introduction\nWe used CHO, DdRp, AAV and ER here.\n')
      .map(p => p.abbr + '=' + p.term).join('; ');
    const three = 'AAV=adeno-associated virus; CHO=Chinese hamster ovary; ER=endoplasmic reticulum';
    for (const [name, head, body, want] of [
      ['commas and a page number', 'Abbreviations', 'AAV, adeno-associated virus; CHO, Chinese hamster ovary; ER, endoplasmic reticulum.\n4', three],
      ['one per line', 'List of abbreviations', 'AAV adeno-associated virus\nCHO Chinese hamster ovary\nER endoplasmic reticulum', three],
      ['short and long forms on lines of their own', 'Abbreviations', 'AAV\nadeno-associated virus\nCHO\nChinese hamster ovary\nER\nendoplasmic reticulum', three],
      ['an entry that runs over the line', 'List of abbreviations', 'AAV adeno-associated virus\nDdRp DNA-dependent\nRNA polymerase\nER endoplasmic reticulum',
        'AAV=adeno-associated virus; DdRp=DNA-dependent RNA polymerase; ER=endoplasmic reticulum'],
      ['prose under the heading', 'Abbreviations', 'All abbreviations are defined at first use in the text. The CHO cells were bought. DNA was cut, and RNA was made.', ''],
      ['a contents page', 'List of abbreviations', 'IV\n1 Introduction\nPCR and Western blot 12\nDNA extraction 14', '']
    ]) check('abbreviation list, ' + name, list(head, body) === want, list(head, body));
    check('the \u00b5 of \u00b5TAS stands for micro', detect('A micro total analysis system (\u00b5TAS) ran. The \u00b5TAS ran.')
      .some(p => p.term === 'micro total analysis system' && p.certainty === 'defined'));
    check('ignoring "SD" leaves "SDS" alone', detect('Sodium dodecyl sulfate (SDS) was added. SDS was removed.', { ignore: ['SD'] }).some(p => p.abbr === 'SDS'));
    check('"U&U" in a formula or a name is not', !detect('The value a&b was read. Smith&Jones wrote it (Smith&Jones).').length);
    const bp = detect('We placed a 7-base pair (bp) stem. The bp count rose. PDK1 bound. Abbreviations: PDK1 = = pyruvate dehydrogenase kinase 1; EV = extracellular vesicle.');
    check('an amount before a unit is not part of its meaning', (bp.find(p => p.abbr === 'bp') || {}).term === 'base pair', JSON.stringify(bp));
    check('a stray sign is not part of a meaning', (bp.find(p => p.abbr === 'PDK1') || {}).term === 'pyruvate dehydrogenase kinase 1', JSON.stringify(bp));
  }

  // ---------- definitions from other papers ----------
  {
    const env = makeEnv({});
    env.H.init({ id: 'x', version: '1', rootURI: 'r://' });
    await env.H._dictionariesReady; await env.H._libraryReady;
    const main = { libraryID: 1, key: 'MAIN0001', parentKey: 'PAPER001' };
    const supplement = { libraryID: 1, key: 'SUPP0001', parentKey: 'PAPER001' };
    const other = { libraryID: 1, key: 'OTHR0001', parentKey: 'PAPER002' };
    const read = (text, item) => env.H._learnFrom(item, env.H._detectAbbreviations(text, item));
    read('We measured the zinc zap tool (ZZT) twice. ZZT rose.', main);
    const fromSupplement = env.H._detectAbbreviations('The zinc and the zap of the tool. ZZT here. ZZT there.', supplement)
      .find(p => p.abbr === 'ZZT');
    check('a paper\'s supplement does not count as another paper', !fromSupplement || fromSupplement.certainty !== 'library',
      fromSupplement && fromSupplement.term);
    read('The zinc zap tool (ZZT) again. ZZT fell.', supplement);
    const counted = env.H._detectAbbreviations('The zinc and the zap of the tool. ZZT here. ZZT there.', other)
      .find(p => p.abbr === 'ZZT');
    check('two PDFs of one paper count as one paper', counted && /from another paper/.test(counted.term), counted && counted.term);
    check('Settings can say how many papers were learned from', env.H._libraryPaperCount() === 1);

    env.H._flushLibrary();
    env.H._scheduleLibrarySave();
    env.H._flushLibrary();
    await wait(40);
    check('saves never overlap', !env.overlapped());
    check('the file is written', !!env.FS[LIBRARY]);

    read('A new probe tool (NPT) was used. NPT twice.', { libraryID: 1, key: 'NEW00001' });
    await env.H._forgetLibrary();
    await wait(env.H.LIBRARY_SAVE_DELAY + 50);
    check('"Forget learned definitions" empties memory', env.H._libraryPaperCount() === 0);
    check('and the file, which a pending save does not bring back', !env.FS[LIBRARY], env.FS[LIBRARY]);
  }

  // ---------- the line saying where a meaning comes from can be hidden ----------
  {
    const doc = makePage(H);
    H._wordAtPoint = () => 'GFP';
    H._setActiveHoverPairs(1, [{ abbr: 'GFP', term: 'green fluorescent protein', certainty: 'defined' }]);
    H.showMeaningSource = false;
    H._onReaderMouseMove(doc, { clientX: 80, clientY: 80, target: null });
    check('the source line can be switched off', tip(doc).childNodes.length === 1
      && tip(doc).childNodes[0].textContent === 'GFP — green fluorescent protein', tip(doc).childNodes.map(c => c.textContent).join(' | '));
    H.showMeaningSource = true;
  }

  // ---------- a highlight drawn over the words (Reading Mode) ----------
  {
    H._wordAtPoint = realWordAtPoint;
    H._setActiveHoverPairs(1, [{ abbr: 'EGFR', term: 'epidermal growth factor receptor' }]);
    // One line of text, 10 px per character, under a highlight box.
    const text = { nodeType: 3, nodeValue: 'binding of EGFR ligands' };
    const paragraph = { nodeType: 1, childNodes: [text], closest: () => null };
    const highlight = { nodeType: 1, childNodes: [], closest: () => null };
    const doc = {
      caretPositionFromPoint: () => ({ offsetNode: highlight, offset: 0 }),
      elementsFromPoint: () => [highlight, paragraph],
      createRange: () => ({
        setStart(n, s) { this.s = s; }, setEnd(n, e) { this.e = e; },
        getClientRects() { return [{ left: this.s * 10, right: this.e * 10, top: 0, bottom: 20 }]; }
      })
    };
    check('a word under a highlight is still found', H._wordAtPoint(doc, 125, 10) === 'EGFR', H._wordAtPoint(doc, 125, 10));
    check('blank space under a highlight finds nothing', H._wordAtPoint(doc, 125, 40) === '');
    check('a dash at the edge of a word is not part of it', H._lookupHover('EGFR-') && H._lookupHover('EGFR-').abbr === 'EGFR');
  }

  // ---------- keys ----------
  {
    const shown = makePage(H), focused = makePage(H);
    const opened = [];
    H._openExternalURL = url => opened.push(url);
    const showLinks = () => H._showTooltip(shown, 10, 10, { word: 'EGFR',
      links: [{ groupLabel: 'Databases', links: [{ label: 'A', url: 'u1' }, { label: 'B', url: 'u2' }] }] });
    const key = (k, code, target) => H._onReaderKeyDown(focused,
      { key: k, code, target: target || {}, preventDefault() {}, stopPropagation() {} });
    showLinks();
    key('"', 'Digit2');
    check('Shift+2 on a German keyboard opens link 2', opened.join() === 'u2', opened.join());
    key('é', 'Digit2');
    check('the 2 key on a French keyboard opens link 2', opened.join() === 'u2,u2', opened.join());
    key('2', 'Digit2', { tagName: 'INPUT' });
    check('typing a digit into a field is left alone', opened.length === 2);
    key('Escape', 'Escape');
    check('Escape hides the tooltip even when another page has the focus', tip(shown).style.display === 'none');

    const doc = makePage(H);
    H._wordAtPoint = () => 'EGFR';
    H._onReaderMouseMove(doc, { clientX: 10, clientY: 10, target: null });
    let renders = 0;
    const render = H._renderHoverFromState;
    H._renderHoverFromState = function (s) { renders++; return render.call(this, s); };
    const mod = (down, repeat) => (down ? H._onReaderKeyDown : H._onReaderKeyUp).call(H, doc,
      { key: 'Shift', shiftKey: down, repeat });
    mod(true); mod(true, true); mod(true, true);
    check('holding Shift redraws the tooltip once, not on every repeat', renders === 1, renders + ' redraws');
    mod(false); mod(false);
    check('and releasing it once more', renders === 2, renders + ' redraws');
    H._renderHoverFromState = render;
  }

  // ---------- right-click in the reader: edit or ignore the abbreviation ----------
  {
    const doc = makePage(H);
    let word = 'GFP', around = null;        // `around`: the text the word stands in
    H._wordAtPoint = () => { const text = around || word; H._wordPlace = { text, at: text.indexOf(word) + 1 }; return word; };
    const found = [{ abbr: 'GFP', term: 'green fluorescent protein', certainty: 'defined' },
      { abbr: 'EV', term: 'extracellular vesicle', certainty: 'defined' }];
    H._setActiveHoverPairs(1, found);
    const registered = {}, unregistered = {};
    sb.Zotero.Reader = {
      registerEventListener(type, fn) { registered[type] = fn; },
      unregisterEventListener(type, fn) { unregistered[type] = fn; }
    };
    H.registerReaderMenu();
    check('both of the reader\'s context menus are joined: over the page and over a highlight', Object.keys(registered).join() === 'createViewContextMenu,createAnnotationContextMenu');

    let items = [], groups = 0;
    const readerWindow = { name: 'reader window' };
    const menu = (type) => {
      items = []; groups = 0;
      registered[type || 'createViewContextMenu']({ reader: { itemID: 1, _window: readerWindow }, params: {},
        append: (...a) => { groups++; items.push(...a); } });
    };
    const rightClick = (w) => { word = w; H._onReaderContextMenu(doc, { clientX: 20, clientY: 20 }); };
    // The question Edit asks, answered by `answer`: a string, or null to cancel.
    let asked = null, answer = null;
    sb.Services = { prompt: { prompt(win, title, text, field) {
      asked = { win, text, offered: field.value };
      if (answer === null) return false;
      field.value = answer;
      return true;
    } } };
    const editAs = async (w, a) => { rightClick(w); menu(); asked = null; answer = a; items[0].onCommand(); await wait(40); };
    const defs = () => JSON.stringify(H._userDefinitions());

    H._onReaderMouseMove(doc, { clientX: 20, clientY: 20, target: null });
    rightClick('GFP');
    check('right-clicking hides the tooltip', tip(doc).style.display === 'none');
    menu();
    check('the menu offers to edit or ignore the abbreviation under the pointer, in one group', groups === 1
      && items.map(i => i.label).join('|') === 'Edit \u201cGFP\u201d\u2026 (Abbreviation Helper)|Ignore \u201cGFP\u201d (Abbreviation Helper)',
      items.map(i => i.label).join('|'));
    rightClick('GFP');
    menu('createAnnotationContextMenu');
    check('also over a highlight, where the reader opens another menu', items.length === 2);

    const before = defs();
    await editAs('GFP', null);
    check('Edit asks in the reader\'s own window, starting from the meaning shown', asked.win === readerWindow
      && asked.offered === 'green fluorescent protein' && /every paper/.test(asked.text) && !/empty/.test(asked.text), asked.text);
    check('cancelling changes nothing', defs() === before);
    await editAs('GFP', ' green fluorescent protein ');
    check('nor does leaving the meaning as it is', defs() === before);
    await editAs('GFP', 'glial fibrillary protein');
    check('a new meaning is kept as your own definition', H._userDefinitions().GFP === 'glial fibrillary protein', defs());
    check('and written to the abbreviations file', Object.values(FS).some(t => /"GFP": "glial fibrillary protein"/.test(t)));
    const text = 'We used green fluorescent protein (GFP). GFP was bright.';
    check('it replaces the meaning a paper gives', detect(text, H.dictionaries).find(p => p.abbr === 'GFP').term === 'glial fibrillary protein');

    H._setActiveHoverPairs(1, [{ abbr: 'GFP', term: 'glial fibrillary protein', certainty: 'user' }, found[1]]);
    await editAs('GFP', '');
    check('emptying it takes your own definition back, and the question says so', /empty/.test(asked.text) && !('GFP' in H._userDefinitions()), defs());
    H._setActiveHoverPairs(1, found);
    await editAs('GFP', '');
    check('emptying it without an own definition changes nothing', defs() === before);

    await editAs('anti-EV', null);
    check('over "anti-EV", the meaning of EV is offered, not that of anti-EV', asked.offered === 'extracellular vesicle', asked.offered);
    await H._setUserDefinition('EVs', 'electric vehicles');
    H._setActiveHoverPairs(1, found);
    await editAs('EV', 'extracellular vesicles');
    check('a definition you have for the plural is changed, not doubled', H._userDefinitions().EVs === 'extracellular vesicles'
      && !('EV' in H._userDefinitions()), defs());
    await H._removeUserDefinition('EVs');

    // A file that cannot be read is never written over: the person is told.
    {
      const [file] = Object.entries(FS).find(([, t]) => /userDefs/.test(t));
      const good = FS[file], alerts = [], alert = sb.Zotero.alert;
      FS[file] = '{ broken';
      sb.Zotero.alert = (win, title, message) => alerts.push(message);
      H._setActiveHoverPairs(1, found);
      await editAs('GFP', 'something else');
      check('if the file cannot be read, nothing is written and an alert says so', FS[file] === '{ broken'
        && alerts.length === 1 && /Nothing was saved/.test(alerts[0]), alerts.join());
      FS[file] = good; sb.Zotero.alert = alert;
      await H._reloadDictionaries(null);
    }

    H._setActiveHoverPairs(1, found);
    rightClick('GFP'); menu();
    items[1].onCommand();
    await wait(40);
    check('Ignore adds it to the ignore list', H._ignoreList().includes('GFP'), H._ignoreList().join());

    // Now it has no meaning any more, but can be taken off the list in the same place.
    const without = found.filter(p => p.abbr !== 'GFP'), offers = (w, text) => { around = text; rightClick(w); menu(); around = null; return items.map(i => i.label).join('|'); };
    H._setActiveHoverPairs(1, without);
    const stop = 'Stop Ignoring \u201cGFP\u201d (Abbreviation Helper)';
    check('on an ignored one, the menu offers to stop ignoring it', offers('GFP') === stop, items.map(i => i.label).join('|'));
    check('also in the plural and inside a compound', offers('GFPs') === stop && offers('GFP-positive') === stop);
    check('but not on another word, or on another part of a compound', offers('EGFP') === '' && offers('cells', 'GFP cells') === ''
      && offers('TKI', 'GFP-TKI') === '' && /^Edit/.test(offers('EVs', 'GFP EVs')));
    await H._ignoreAbbreviation('Pol II');
    H._setActiveHoverPairs(1, without);
    check('a name with a space is found from either word', /Pol II/.test(offers('Pol', 'a Pol II site')) && /Pol II/.test(offers('II', 'a Pol II site')) && !offers('site', 'a Pol II site'));
    offers('GFP');
    items[0].onCommand();
    await wait(40);
    check('and that takes it off the list, and only it', H._ignoreList().join() === 'Pol II', H._ignoreList().join());
    await H._stopIgnoring('Pol II');

    H._setActiveHoverPairs(1, found);
    rightClick('cells'); menu();
    check('a word without a meaning adds nothing to the menu', items.length === 0);
    menu();
    check('nor does a menu opened without a right-click on a word', items.length === 0);

    H.unregisterReaderMenu();
    check('it leaves both menus on shutdown', H.READER_MENUS.every(m => unregistered[m] && unregistered[m] === registered[m]));
    delete sb.Zotero.Reader; delete sb.Services;
    await H._stopIgnoring('GFP');
  }

  // ---------- the Settings pane ----------
  {
    const css = fs.readFileSync(SRC_DIR + '/settings.css', 'utf8');
    check('sections are separated by a line, as in Zotero\'s own panes',
      /groupbox:not\(:first-of-type\)\s*\{[^}]*border-top:\s*var\(--material-panedivider/.test(css));
    // A comma outside var() makes a colour declaration invalid, and it is dropped.
    const colours = (css.replace(/var\([^)]*\)/g, 'v').match(/\bcolor:[^;]*/g) || []);
    check('error messages have a valid colour', colours.length && colours.every(c => !c.includes(',')), colours.join(' | '));
    const xhtml = fs.readFileSync(SRC_DIR + '/settings.xhtml', 'utf8');
    check('the pane offers to forget learned definitions', /id="abbrev-settings-library-forget"/.test(xhtml));
  }

  console.log('\n' + (pass ? 'ALL REVIEW TESTS PASSED' : 'SOME TESTS FAILED'));
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
