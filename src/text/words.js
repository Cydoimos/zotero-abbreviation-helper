/*
 * Characters and words, and whether two of them are the same.
 *
 * The files in text/ hold pure functions: text and tables in, data out. They
 * know nothing of Zotero, of pages on screen or of settings, and each uses only
 * the ones loaded before it (the order is in bootstrap.js).
 */

var GREEK_NAMES = {
    'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'ε': 'epsilon', 'ζ': 'zeta',
    'η': 'eta', 'θ': 'theta', 'ι': 'iota', 'κ': 'kappa', 'λ': 'lambda', 'μ': 'mu',
    'ν': 'nu', 'ξ': 'xi', 'π': 'pi', 'ρ': 'rho', 'σ': 'sigma', 'τ': 'tau',
    'φ': 'phi', 'χ': 'chi', 'ψ': 'psi', 'ω': 'omega'
};

// Function words: free inside a long form ("Translocase of the Outer
// Membrane"), and only able to supply a letter when capitalised ("The Cancer
// Genome Atlas"). Quantities ("10 mM") are treated the same way.
var FUNCTION_WORDS = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'for', 'in', 'on',
    'at', 'to', 'by', 'with', 'from', 'as', 'into', 'via', 'per', 'its', 'their', 'that',
    'which', 'is', 'are', 'was', 'were', 'be', 'this', 'these', 'we', 'our',
    // in institution names: Institut de ..., Zentrum f\u00fcr ...
    'de', 'des', 'du', 'del', 'della', 'di', 'la', 'le', 'les', 'et', 'y', 'f\u00fcr', 'und', 'der', 'van', 'von']);

/** Soft hyphens, odd spaces and ligatures, as PDF text extraction leaves them. */
function fixCharacters(text) {
    return String(text || '')
        .replace(/[\u00ad\u200b\u200c\u200d\u2060\ufeff]/g, '')
        .replace(/[\u00a0\u2007\u2009\u202f]/g, ' ')
        .replace(/\ufb00/g, 'ff').replace(/\ufb01/g, 'fi').replace(/\ufb02/g, 'fl')
        .replace(/\ufb03/g, 'ffi').replace(/\ufb04/g, 'ffl').replace(/[\ufb05\ufb06]/g, 'st')
        .normalize('NFC');
}

/** Lowercase letters and digits only, for comparing spellings. */
function flatten(s) { return String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); }

/** Two spellings of one meaning: case, hyphens, spaces and a plural -s aside. */
function sameMeaning(a, b) { return flatten(a).replace(/s$/, '') === flatten(b).replace(/s$/, ''); }

/** The words of a meaning, each without its ending, so that enriched and enrichment are one. */
function stemsOf(meaning) {
    return new Set((meaning.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(w => !FUNCTION_WORDS.has(w))
        .map(w => w.replace(/s$/, '').slice(0, 5)));
}

/** Do two meanings have a word in common? If not, they are two different things rather than two wordings. */
function shareAWord(a, b) {
    const ofA = stemsOf(a);
    return [...stemsOf(b)].some(w => ofA.has(w));
}

/** Do they say the same? Then more than half the words of the shorter one are in the other. */
function sayTheSame(a, b) {
    if (sameMeaning(a, b)) return true;
    const [less, more] = [stemsOf(a), stemsOf(b)].sort((x, y) => x.size - y.size);
    return [...less].filter(w => more.has(w)).length > less.size / 2;
}

function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** An entry of an object used as a table: "constructor" is a word, not an entry. */
function own(table, key) { return table && Object.hasOwn(table, key) ? table[key] : undefined; }

/** Store a value as the newest entry of a Map, dropping the oldest past `limit`. */
function keepRecent(map, key, value, limit) {
    map.delete(key);
    map.set(key, value);
    while (map.size > limit) map.delete(map.keys().next().value);
}
