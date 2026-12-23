/*
 * Names to look up in databases.
 *
 * Which words are worth a database search, judged by how they are written.
 * Nothing here claims that a word is a gene, a protein or a cell line.
 */

// Everyday words in -ase; any other word in -ase is an enzyme.
var NOT_ENZYMES = new Set(['base', 'database', 'nucleobase', 'case', 'phrase', 'disease', 'release',
    'lease', 'increase', 'decrease', 'crease', 'grease', 'cease', 'ease', 'erase', 'please', 'purchase',
    'chase', 'vase']);

/** "kinase", "Helicases"; not "disease" or "metaphase". (GTPase is a short form.) */
function isEnzyme(word) {
    const singular = String(word).toLowerCase().replace(/s$/, '');
    return /\p{Ll}ases?$/u.test(word) && !/phase$/.test(singular) && !NOT_ENZYMES.has(singular);
}

// Names with an ordinary word in them that belongs to the name. A protein in
// -in or an enzyme in -ase, with a letter before it or a number after it
// (E-cadherin, β-catenin, caspase-3; not α-chain, G-protein or phase-3), and a
// chemical with a numbered position (glucose-6-phosphate).
var PROTEIN_NAME = /^(?:(\p{Lu}|[\u03b1-\u03c9])-)?(\p{L}\p{Ll}+(?:[^a]in|ase))(?:-(\d{1,2}\p{L}?))?$/u;

var NUMBERED_CHEMICAL = /^\p{L}+(?:-\d+-\p{Ll}{3,})*-\d+-\p{Ll}*(?:ate|yl|ol|ide|ine)$/u;

function isWordyName(word) {
    const [, letter, stem, number] = PROTEIN_NAME.exec(word) || [];
    if (letter || number) return isEnzyme(stem) || (/in$/.test(stem) && !/^protein$/i.test(stem));
    return NUMBERED_CHEMICAL.test(word);
}

// Never a symbol, although some look like one. Title case is among them: Akt
// and Wnt are written just like Wang and Biol.
var NOT_SYMBOLS = [
    /^(?:Mc)?(?:\p{Lu}|[a-z])[a-z\u00df-\u024f]+(?:-\p{Lu}?[a-z\u00df-\u024f]{2,})*$/u,     // Methods, El-Amin, McGuire
    /^\p{L}-[a-z]+$/u,                     // T-cell, X-ray
    /^\d[^\p{Lu}]*$/u,                     // 96-well, 100nm
    /^\d+\p{Lu}[a-z]{2,}/u,                // 1Department, an affiliation
    /^[vV]\d+\.|^v\d+$/,                   // v2.3, a version
    /^(?:USA|DOI|URL|PDF|HTML|HTTPS?)$/
];

// Codes, which may have more digits than the detector allows a short form: a
// cell line (H1299, RAW264.7), an accession (Q15118), a compound (GDC-0941).
var CODE = /^\p{Lu}+(?:[\p{Lu}\d]*\d(?:\.\d+)?|-\d+)$/u;

/**
 * Is a word written like a symbol: like anything the detector would take for a
 * short form (p53, mTOR, NF-κB, IL-6), like a code, or is it a wordy name?
 */
function looksLikeSymbol(word) {
    const length = (word.match(/[\p{L}\p{N}]/gu) || []).length;
    // A full stop only between digits (RAW264.7, Kv1.5; not "ref.15").
    if (length < 3 || /[^\p{L}\p{M}\p{N}.-]|(?<!\d)\.|\.(?!\d)/u.test(word)) return false;
    if (isWordyName(word)) return true;
    if (NOT_SYMBOLS.some(re => re.test(word)) || UNITS.has(word.replace(/^[\d.]+-?/, ''))) return false;
    return looksLikeShortForm(word) || (word.length <= 20 && CODE.test(word));
}

/**
 * The symbol to search for in a word: EGFR in "anti-EGFR", "EGFR-mutant" and
 * "EGFRs", or '' when there is none. Ordinary words at either end are left
 * out, as many as can be while a symbol remains: TNF-alpha and cyclin-D1 stay
 * whole. A wordy name inside is taken as it is (E-cadherin in
 * "anti-E-cadherin-treated").
 */
function symbolIn(word) {
    if (word.length > 80) return '';
    const pieces = plainSigns(word).replace(/^(?:anti|non)-/i, '').split('-').filter(Boolean);
    const isGreek = piece => Object.values(GREEK_NAMES).includes(piece.toLowerCase());
    // "phospho-ERK", "si-EGFR", "p-ERK"; but c-Myc and v-Src are names.
    const isPrefix = piece => /^(?:\p{Ll}{2,}|p)$/u.test(piece) && !isGreek(piece);
    const isEnding = piece => /^(?:\p{Ll}{3,}|\p{Lu}\p{Ll}{3,})$/u.test(piece) && !isGreek(piece);

    let symbol = '', dropped = -1;
    for (let from = 0; from < pieces.length && (from === 0 || isPrefix(pieces[from - 1])); from++) {
        for (let to = pieces.length; to > from && (to === pieces.length || isEnding(pieces[to])); to--) {
            const core = pieces.slice(from, to).join('-').replace(/(\p{Lu}|\d|ase)s$/u, '$1');
            if (isWordyName(core)) return core;
            const shorter = pieces.length - (to - from);
            if (shorter > dropped && looksLikeSymbol(core)) {
                symbol = core;
                dropped = shorter;
            }
        }
    }
    return symbol;
}

/**
 * The names of several words in a text that say more than their symbol, each
 * { name, start, end }: a molecule named after what it works on, as in "RNA
 * polymerase", "HMG-CoA reductase" or "AMP-activated protein kinase". Only an
 * enzyme, receptor or transporter ends one, and at most two words stand
 * between. In "JNK pathway" or "EGR1 protein" the symbol alone is the better
 * search.
 */
function moleculeNames(text) {
    const words = [...text.matchAll(/[\p{L}\p{N}]+/gu)];
    const word = i => words[i][0], end = i => words[i].index + word(i).length;
    const isSpace = /^\s$/, isJoint = new RegExp('^[\\s' + HYPHENS + ']$');
    const before = i => i < words.length ? text.slice(end(i - 1), words[i].index) : '';
    const isHead = i => isEnzyme(word(i)) || /^(?:receptor|transporter)s?$/i.test(word(i));
    const isSymbol = i => /\p{Lu}/u.test(word(i)) && !/^\p{Lu}\p{Ll}+$/u.test(word(i)) && looksLikeShortForm(word(i));
    const isBetween = i => !isHead(i) && !FUNCTION_WORDS.has(word(i).toLowerCase());

    const names = [];
    for (let i = 0; i < words.length; i++) {
        if (!isSymbol(i)) continue;
        let last = i + 1;
        while (last <= i + 2 && isJoint.test(before(last)) && isBetween(last)) last++;
        if (!isJoint.test(before(last)) || !isHead(last)) continue;
        // "PDK1 suppresses AKT kinase": the name starts at the later symbol.
        if (last === i + 3 && isSpace.test(before(i + 1)) && !isSymbol(i + 1) && isSymbol(i + 2)) i += 2;
        while (isJoint.test(before(last + 1)) && isHead(last + 1)) last++;           // MAP kinase kinase
        const start = words[i].index;
        const name = plainSigns(text.slice(start, end(last))).replace(/\s/g, ' ').replace(/s$/, '');
        names.push({ name, start, end: end(last) });
        i = last;
    }
    return names;
}

/** The name of several words that a place in a text belongs to, or ''. */
function moleculeNameAt(text, at) {
    const found = moleculeNames(text).find(({ start, end }) => at >= start && at <= end);
    return found ? found.name : '';
}

/**
 * The ordinary words of a text that are written like a symbol: in capitals, as
 * in a heading ("ARTICLE", "MATERIALS AND METHODS"), or with a number after
 * them ("exon4", "type-2", "cells43" with a citation). The text also writes
 * such a word by itself in lowercase, and never in capitals within a sentence,
 * as it does with a gene spelled like a word (CLOCK, KIT).
 */
function ordinaryWords(text) {
    const lowercase = new Set();
    for (const [word] of text.matchAll(/(?<![\p{L}\p{N}./@_])\p{Ll}{3,}(?![\p{L}\p{N}/@_]|\.\p{L})/gu)) lowercase.add(word);

    const ordinary = new Set(), symbols = new Set();
    for (const match of text.matchAll(/(?<![\p{L}\p{N}])(?:\p{Lu}{3,}|(\p{Ll}{3,})[.-]?\d(?:[\d.-]*\d)?)(?![\p{L}\p{N}])/gu)) {
        const [word, stem] = match, end = match.index + word.length;
        if (!lowercase.has(stem || word.toLowerCase()) || isWordyName(word)) continue;
        // In a sentence: a lowercase word stands right before or after it.
        const before = text.slice(Math.max(0, match.index - 30), match.index), after = text.slice(end, end + 30);
        const inSentence = /(?<![\p{L}\p{N}])\p{Ll}{2,}[ ,(-]+$/u.test(before) || /^[ ,)-]+\p{Ll}{2,}(?![\p{L}\p{N}])/u.test(after);
        (inSentence && !stem ? symbols : ordinary).add(word);
    }
    return new Set([...ordinary].filter(word => !symbols.has(word)));
}
