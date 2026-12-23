'use strict';
/*
 * Builds src/data/glossary.json from what fetch.py and groups.py write.
 *
 *   node eval/glossary/build.js <folder> [-v | -m]
 *
 * -v lists the usual meanings that are left out, -m the meanings merged.
 *
 * One line per abbreviation, its meanings from the most to the least used:
 *   "SPF":"55c specific pathogen-free|17f sun protection factor|..."
 * 55 is the share of the PubMed papers using SPF that give it this meaning,
 * c the group of research fields the meaning belongs to.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..'), dir = process.argv[2];
if (!dir) { console.log('usage: node eval/glossary/build.js <folder>'); process.exit(1); }

const MIN_PAPERS = 100;       // an abbreviation used in fewer papers is left out
const MIN_SHARE = 0.03;       // and so is a meaning with less of its uses
const MAX_MEANINGS = 6;
// Meanings whose letters do not give the short form in order, read by hand and
// found right and complete ("von" is skipped, "X" stands for "extreme", ...).
const REVIEWED = new Set(('vWF GSH-Px L-NAME l-NAME WOMAC XGBoost VHL EtOH ENaC XDR VWD PDE5 L-NMMA l-NMMA muCT HaCaT rFVIIa XAI PEDro AEA L-NNA '
  + 'MeOH DCFH-DA O-GlcNAc APTES XGB TAZ LC-MS-MS PPHN DNL CLCR CuZnSOD ROS/RNS PEComa DEET KATP CYP7A1 SNCA TTSS GlcNAc SERCA2a XDR-TB CCR7 '
  + 'FENa LOOH BUdR FOX EDAX DMAPP L-NOARG DPCPX PPPM SERCA2 PIIINP SOX2 PIP3 T-VEC t-BOOH t-BuOOH PMPM ADRB2 beta-OHB BOHB IXT GalNAc XML UX '
  + 'EQEmax V/F ALPL TDCIPP MxA PI3K-AKT XR-NTX CuS TFMPP ACTB WOX LCK PPPY IUdR MEH-PPV dnDSA XDLVO VLB FTOH DNM vdWH G6PC BMI1 FUDR AECII '
  + 'SIVmac GSNO GPTMS APTMS THA/TKA m-AMSA HBCDD BZA KNOX BD-II DOPEG 8-BrcGMP XFEM VHH GGPPS GUSB CRYAB TDF/FTC DCPIP NBD-Cl BODE PVOH LYSO '
  + 'NeuGc LDAC HDTMA AUC-PR vWF-Ag D-NAME DBTC ACSL ADRB3 KIF L-NIO HlyA KLB KLK4 KLK6 PODXL CKX IBX VPg IGIV').split(' '));

const NUMBER_WORDS = /\b[IVX]+\b|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|mono|single|di|bi|double|dual|tri|triple|tetra|quad|penta|hexa|hepta|octa/i;

const sb = { globalThis: {}, console, Zotero: { debug() {} } };
vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/abbreviation.js'), 'utf8'), sb);
const { glossaryKey, looksLikeShortForm, alignLongForm, flatten, singularShortForm } = sb;

const table = name => fs.readFileSync(path.join(dir, name), 'utf8').split(/\r?\n/).filter(Boolean).map(line => {
  const cells = [];
  line.replace(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g, (m, cell) => { cells.push(cell.replace(/^"|"$/g, '').replace(/""/g, '"')); return ''; });
  return cells;
});
const { group, affinity } = JSON.parse(fs.readFileSync(path.join(dir, 'groups.json'), 'utf8'));
const fieldName = new Map(table('fieldnames.csv')), fieldOf = new Map(table('pairfield.csv'));
const letter = pair => { const g = group[fieldName.get(fieldOf.get(pair))]; return g === undefined ? '-' : String.fromCharCode(97 + g); };

// 1. The meanings of each short form, however its hyphens and Greek letters are
//    written. Allie lists a short form and its plural apart, each with the uses
//    of both: RBP is retinol-binding protein, RBPs are RNA-binding proteins.
const keyOf = sf => glossaryKey(singularShortForm(sf) || sf);
// "Giant axonal neuropathy" opened a sentence; "Marek's disease" is a name.
const opened = new Map();
for (const [, , term, uses] of table('pairs.csv')) {
  const first = /^\p{L}\p{Ll}{2,}(?=[ -]|$)/u.exec(term);
  if (!first) continue;
  const word = first[0].toLowerCase(), sign = first[0] === word ? 1 : -1;
  opened.set(word, (opened.get(word) || 0) + sign * Number(uses));
}
const inSentence = term => /^\p{Lu}\p{Ll}{2,}(?:[ -][^\p{Lu}]*)?$/u.test(term)
  && opened.get(/^\p{L}+/u.exec(term)[0].toLowerCase()) > 0 ? term[0].toLowerCase() + term.slice(1) : term;
const SINGULARS = [[/species$/, 'species'], [/ies$/, 'y'], [/(ul|ruct|uc)oses$/, '$1ose'],
  [/(analy|metasta|prosthe|cri|hypothe|[a-z]{4}o)ses$/i, '$1sis'], [/(ma)trices$/, '$1trix'], [/(ind|vort)ices$/, '$1ex'], [/(hel|var)ices$/, '$1ix'], [/\b(len|ga)ses$/, '$1s'], [/leaves$/, 'leaf'], [/wives$/, 'wife'],
  [/(ouse|ause|iche)s$/, '$1'], [/(ss|x|ch|sh|us)es$/, '$1'], [/(?<![sui])s$/, '']];
const singular = term => {
  const [plural, one] = SINGULARS.find(([re]) => re.test(term)) || [/$/, ''];
  return term.replace(plural, one);
};
const meanings = new Map(), total = new Map();
for (const [sf, uses] of table('totals.csv')) total.set(keyOf(sf), (total.get(keyOf(sf)) || 0) + Number(uses));
for (const [pair, sf, term, uses] of table('pairs.csv')) {
  if (!looksLikeShortForm(sf) || (sf.match(/\p{Lu}/gu) || []).length < 2) continue;
  const key = keyOf(sf), one = singularShortForm(sf);
  if (!meanings.has(key)) meanings.set(key, []);
  meanings.get(key).push({ sf: one || sf, term: inSentence(one ? singular(term) : term), uses: Number(uses), field: letter(pair) });
}

// 2. Spellings of one meaning count together, or they would make each other
//    look doubtful: "AMP-activated protein kinase" and "adenosine monophosphate-
//    activated protein kinase", "myeloid leukemia" and "myelogenous leukemia".
const byUse = (a, b) => b.uses - a.uses;
for (const list of meanings.values()) list.sort(byUse);
const flat = term => flatten(glossaryKey(term)).replace(/s$/, '');
/** A meaning with each abbreviation in it as it is, and written out in each usual way. */
const spelledOut = term => {
  const forms = new Set([flat(term)]);
  for (const sf of term.match(/(?<![\p{L}\p{N}])\p{Lu}[\p{Lu}\d]+(?![\p{L}\p{N}])/gu) || []) {
    for (const m of (meanings.get(sf) || []).slice(0, MAX_MEANINGS)) forms.add(flat(term.replace(sf, m.term)));
  }
  return forms;
};
const SMALL = new Set('a an and by for from in of on or the to with'.split(' '));
const GENERIC = new Set('protein receptor type human disease gene cell class factor family member domain scale score index test level assay'.split(' '));
const wordsOf = term => (glossaryKey(term).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(w => !SMALL.has(w));
const akin = (a, b) => {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return a === b || (n >= 4 && n >= 0.6 * Math.max(a.length, b.length) && !/\d/.test(a + b));
};
/** The same words, give or take an ending and one general word ("receptor"). */
const sameWords = (a, b) => {
  if (a.length > b.length) [a, b] = [b, a];
  if (a.length < 2) return false;
  const rest = b.slice();
  for (const word of a) {
    const i = rest.findIndex(other => akin(word, other));
    if (i < 0) return false;
    rest.splice(i, 1);
  }
  return !rest.length || (rest.length === 1 && GENERIC.has(rest[0]));
};
const within = (a, b) => a.length > 8 && b.length > 8 && (a.includes(b) || b.includes(a));
let dropped = 0;
const entries = [];
for (const [key, list] of meanings) {
  const merged = [];
  for (const m of list) {
    Object.assign(m, { forms: spelledOut(m.term), words: wordsOf(m.term) });
    const same = merged.find(x => within(flat(x.term), flat(m.term)) || [...m.forms].some(f => x.forms.has(f)) || sameWords(x.words, m.words));
    if (same) {
      if (process.argv[3] === '-m' && m.uses >= 300) console.log('merged', m.sf, '=', same.term, '<', m.term);
      same.uses += m.uses;
    } else merged.push(m);
  }
  const uses = Math.max(total.get(key) || 0, merged.reduce((n, m) => n + m.uses, 0));
  if (uses < MIN_PAPERS) continue;
  // 3. Only meanings whose letters give the short form, and that do not repeat it.
  const kept = merged.sort(byUse).filter(m => {
    const repeats = new RegExp('(?<![\\p{L}\\p{N}])' + m.sf.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'u').test(m.term);
    const fit = alignLongForm(m.sf, m.term, 'start');
    // "prostate cancer" says nothing about the 3 of PC3.
    const digits = m.sf.replace(/\D/g, ''), numbered = !digits || !/^[a-z -]*$/i.test(m.term) || NUMBER_WORDS.test(m.term);
    const ok = !repeats && numbered && !m.term.includes('|') && ((fit && fit.quality >= 1) || (REVIEWED.has(m.sf) && m.uses >= 0.25 * uses));
    if (!ok && m.uses >= 0.5 * uses) { dropped++; if (process.argv[3] === '-v') console.log('left out', m.sf, '=', m.term, m.uses); }
    return ok && m.uses >= MIN_SHARE * uses;
  }).slice(0, MAX_MEANINGS);
  if (kept.length) entries.push([key, kept.map(m => Math.round(100 * m.uses / uses) + m.field + ' ' + m.term).join('|')]);
}
// 4. PDFs lose hyphens at the end of a line, and some authors leave them out:
//    NFkB is NF-kB, unless NFkB is an abbreviation of its own.
const known = new Set([...total.keys(), ...entries.map(([key]) => key)]);
for (const [key, value] of entries.slice()) {
  const joined = key.replace(/-/g, '');
  if (joined.length >= 4 && !known.has(joined)) { known.add(joined); entries.push([joined, value]); }
}
entries.sort((a, b) => a[0] < b[0] ? -1 : 1);

// 5. How often abbreviations of two groups of fields occur in the same paper,
//    against chance, as a logarithm times 100.
const fields = affinity.map(row => row.map(x => Math.round(100 * Math.log(Math.max(x, 0.1)))));
const about = 'Generated by eval/glossary/build.js; do not edit. From Allie (http://allie.dbcls.jp/), a database developed by '
  + 'Integrated Database Project, MEXT, Japan, licensed under CC BY 2.1 JP (https://creativecommons.org/licenses/by/2.1/jp/); derived from '
  + 'MEDLINE/PubMed, a database of the U.S. National Library of Medicine. Changes: only frequent abbreviations and meanings, spellings '
  + 'merged, counts turned into shares, research fields grouped.';
const out = '{\n"_about":' + JSON.stringify(about) + ',\n"fields":' + JSON.stringify(fields) + ',\n"terms":{\n'
  + entries.map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n}\n';
JSON.parse(out);
fs.writeFileSync(path.join(ROOT, 'src/data/glossary.json'), out);
console.log(entries.length + ' abbreviations, ' + Math.round(out.length / 1024) + ' KB; usual meanings left out: ' + dropped);
