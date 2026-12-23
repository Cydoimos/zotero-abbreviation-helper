'use strict';
/*
 * Builds src/data/glossary.json from what fetch.py and groups.py write.
 *
 *   node eval/glossary/build.js <folder>
 *
 * Next to its sources it writes two lists to check: merged.csv, every meaning
 * counted with another and why, and left-out.csv, the usual meanings that are
 * left out. sources.json records which files the glossary was made from.
 *
 * One line per abbreviation, its meanings from the most to the least used:
 *   "SPF":"55c specific pathogen-free|17f sun protection factor|..."
 * 55 is the share of the PubMed papers using SPF that give it this meaning,
 * c the group of research fields the meaning belongs to.
 */
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const { loadPlugin } = require('../../test/load-plugin.js');
const ROOT = path.join(__dirname, '..', '..'), dir = process.argv[2];
if (!dir) { console.log('usage: node eval/glossary/build.js <folder>'); process.exit(1); }

const MIN_PAPERS = 100;       // an abbreviation used in fewer papers is left out
const MIN_SHARE = 0.03;       // and so is a meaning with less of its uses
const MAX_MEANINGS = 6;
// Meanings whose letters do not give the short form in order, read by hand and
// found right and complete ("von" is skipped, "X" stands for "extreme", ...).
const REVIEWED = JSON.parse(fs.readFileSync(path.join(__dirname, 'reviewed.json'), 'utf8'));

const NUMBER_WORDS = /\b[IVX]+\b|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|mono|single|di|bi|double|dual|tri|triple|tetra|quad|penta|hexa|hepta|octa/i;

const sb = { console, Zotero: { debug() {} } };
loadPlugin(sb);
const { glossaryKey, glossaryUses, looksLikeShortForm, alignLongForm, flatten, sameMeaning, shortFormKey, singularShortForm } = sb;

const sources = {};
const digest = text => crypto.createHash('sha256').update(text).digest('hex');
/** The rows of a CSV file, whose cells may be quoted and hold commas, quotes and line breaks. */
const table = name => {
  const text = fs.readFileSync(path.join(dir, name), 'utf8'), rows = [[]];
  for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    rows.at(-1).push(quoted === undefined ? plain : quoted.replace(/""/g, '"'));
    if (end === '') break;
    if (end !== ',') rows.push([]);
  }
  while (rows.length && rows.at(-1).join('') === '') rows.pop();
  if (rows.some(row => row.length !== rows[0].length)) throw new Error(name + ' has rows of different lengths');
  sources[name] = { rows: rows.length, sha256: digest(text) };
  return rows;
};
const pairs = table('pairs.csv'), totals = table('totals.csv');
/** A table of two columns, each first cell once. */
const mapOf = name => {
  const rows = table(name), map = new Map(rows);
  if (map.size !== rows.length) throw new Error(name + ' gives something two values');
  return map;
};
const { group, affinity, made_with: madeWith } = JSON.parse(fs.readFileSync(path.join(dir, 'groups.json'), 'utf8'));
const fieldName = mapOf('fieldnames.csv'), fieldOf = mapOf('pairfield.csv');
const letter = pair => { const g = group[fieldName.get(fieldOf.get(pair))]; return g === undefined ? '-' : String.fromCharCode(97 + g); };

// 1. The meanings of each short form, however its hyphens and Greek letters are
//    written. Allie lists a short form and its plural apart, each with the uses
//    of both: RBP is retinol-binding protein, RBPs are RNA-binding proteins.
// "Giant axonal neuropathy" opened a sentence; "Marek's disease" is a name.
const opened = new Map();
for (const [, , term, uses] of pairs) {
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
for (const [sf, uses] of totals) total.set(shortFormKey(sf), (total.get(shortFormKey(sf)) || 0) + Number(uses));
for (const [pair, sf, term, uses] of pairs) {
  if (!looksLikeShortForm(sf) || (sf.match(/\p{Lu}/gu) || []).length < 2 || /'s$/.test(sf)) continue;
  const key = shortFormKey(sf), one = singularShortForm(sf);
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
// (A gene and its protein share their name, and Allie does not tell them apart.)
const GENERIC = new Set('protein gene type human disease cell class factor family member domain scale score index test level assay'.split(' '));
// Words that make another thing of what they are added to: an inhibitor is not
// the enzyme, a vaccine not the virus.
const DISTINCT = new Set(('receptor inhibitor antagonist agonist blocker vaccine antibody deficiency deficient ligand substrate analog analogue precursor '
  + 'alpha beta gamma delta epsilon non negative positive resistant').split(' '));
const numbersOf = term => (glossaryKey(term).match(/\d+/g) || []).sort().join(' ');
const wordsOf = term => (glossaryKey(term).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(w => !SMALL.has(w));
const akin = (a, b) => {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return a === b || (n >= 4 && n >= 0.6 * Math.max(a.length, b.length) && !/\d/.test(a + b));
};
/** The words only one of two meanings has, whatever their endings. */
const onlyInOne = (a, b) => {
  const rest = b.slice(), left = [];
  for (const word of a) {
    const i = rest.findIndex(other => akin(word, other));
    if (i < 0) left.push(word); else rest.splice(i, 1);
  }
  return left.concat(rest);
};
/**
 * The antibody of thyroid peroxidase (TPO) is another thing than TPO. But
 * "anticardiolipin" or an immunoglobulin is one as it stands, and "parietal cell"
 * is one cut short where the letters ask for it (PCA).
 */
const isAntibodyCutShort = (a, b, sf) => {
  const [less, more] = a.words.length < b.words.length ? [a, b] : [b, a];
  const fit = m => (alignLongForm(sf || '', m.term, 'both') || { quality: 0 }).quality;
  return /^anti|immunoglobulin|\bIg[AEGM]\b/i.test(less.term) || fit(more) > fit(less);
};
/** Why two meanings of a short form are the same one: '' if they are not. */
const whySame = (a, b, sf) => {
  if (flat(a.term) === flat(b.term)) return 'the same spelling';
  if ([...b.forms].some(f => a.forms.has(f))) return 'the same, an abbreviation in it written out';
  const extra = onlyInOne(a.words, b.words);
  const another = extra.map(word => word.replace(/ies$/, 'y').replace(/s$/, '')).filter(word => DISTINCT.has(word) && !(word === 'antibody' && isAntibodyCutShort(a, b, sf)));
  if (numbersOf(a.term) !== numbersOf(b.term) || another.length) return '';
  if (Math.min(a.words.length, b.words.length) > 1 && (!extra.length || (extra.length === 1 && GENERIC.has(extra[0])))) return 'the same words';
  const x = flat(a.term), y = flat(b.term);
  return x.length > 8 && y.length > 8 && (x.includes(y) || y.includes(x)) ? 'one within the other' : '';
};
const entries = [], mergedList = [], leftOut = [];
for (const [key, list] of meanings) {
  const merged = [];
  for (const m of list) {
    Object.assign(m, { forms: spelledOut(m.term), words: wordsOf(m.term) });
    const same = merged.find(x => whySame(x, m, m.sf));
    if (same) {
      mergedList.push([m.sf, same.term, same.uses, m.term, m.uses, whySame(same, m, m.sf)]);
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
    const ok = !repeats && numbered && !m.term.includes('|') && ((fit && fit.quality >= 1) || [].concat(REVIEWED[m.sf] || []).some(t => sameMeaning(t, m.term)));
    if (!ok && m.uses >= 0.5 * uses) leftOut.push([m.sf, m.term, m.uses]);
    return ok && m.uses >= MIN_SHARE * uses;
  }).slice(0, MAX_MEANINGS);
  if (kept.length) entries.push([key, kept.map(m => Math.round(100 * m.uses / uses) + m.field + ' ' + m.term).join('|')]);
}
// 4. PDFs lose hyphens at the end of a line, and some authors leave them out:
//    NFkB is NF-kB, unless NFkB is an abbreviation of its own.
const known = new Set([...total.keys(), ...entries.map(([key]) => key)]);
const abbreviations = entries.length;
for (const [key, value] of entries.slice()) {
  const joined = key.replace(/-/g, '');
  if (joined.length >= 4 && !known.has(joined)) { known.add(joined); entries.push([joined, value]); }
}
// A key the plugin would never find in a sentence is of no use.
const terms = Object.fromEntries(entries);
const findable = entries.filter(([key]) => glossaryUses(`We used ${key} here and then ${key} again.`, terms, () => false).has(key))
  .sort((a, b) => a[0] < b[0] ? -1 : 1);

// 5. How often abbreviations of two groups of fields occur in the same paper,
//    against chance, as a logarithm times 100.
const fields = affinity.map(row => row.map(x => Math.round(100 * Math.log(Math.max(x, 0.1)))));
const about = 'Generated by eval/glossary/build.js; do not edit. From Allie (http://allie.dbcls.jp/), a database developed by '
  + 'Integrated Database Project, MEXT, Japan, licensed under CC BY 2.1 JP (https://creativecommons.org/licenses/by/2.1/jp/); derived from '
  + 'MEDLINE/PubMed, a database of the U.S. National Library of Medicine. Changes: only frequent abbreviations and meanings, spellings '
  + 'merged, counts turned into shares, research fields grouped.';
const out = '{\n"_about":' + JSON.stringify(about) + ',\n"fields":' + JSON.stringify(fields) + ',\n"terms":{\n'
  + findable.map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n}\n';
JSON.parse(out);
fs.writeFileSync(path.join(ROOT, 'src/data/glossary.json'), out);

const csv = (name, head, rows) => fs.writeFileSync(path.join(dir, name),
  [head, ...rows].map(row => row.map(cell => '"' + String(cell).replace(/"/g, '""') + '"').join(',')).join('\n') + '\n');
csv('merged.csv', ['abbreviation', 'meaning', 'papers', 'counted with it', 'papers', 'why'], mergedList);
csv('left-out.csv', ['abbreviation', 'meaning', 'papers'], leftOut);
// What groups.py made groups.json from, and with.
sources['cooccurring.csv'] = { sha256: digest(fs.readFileSync(path.join(dir, 'cooccurring.csv'))) };
sources['groups.json'] = { sha256: digest(fs.readFileSync(path.join(dir, 'groups.json'))), madeWith };
fs.writeFileSync(path.join(__dirname, 'sources.json'), JSON.stringify(sources, null, 1) + '\n');
console.log(`${abbreviations} abbreviations under ${findable.length} spellings (${entries.length - findable.length} that cannot be found dropped), `
  + `${Math.round(out.length / 1024)} KB; ${mergedList.length} meanings merged, ${leftOut.length} usual ones left out`);
