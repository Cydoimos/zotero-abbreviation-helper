/*
 * Where a word is used: its first uses in a paper, with their pages and the words
 * around them. Most useful for an abbreviation the detector could not explain:
 * its first use usually holds the definition, in whatever words the authors
 * chose. The entry point is findUses().
 */

/**
 * The words around a match: back to the start of its sentence and on to its
 * end, but at most `count` words each way, with "…" where more was cut.
 */
function wordsAround(page, start, end, count) {
    let before = page.slice(Math.max(0, start - 800), start);
    let after = page.slice(end, end + 800);
    // A sentence ends at . ! or ? followed by a capital, a digit or a bracket,
    // which may be the use itself: one that starts a sentence has no words
    // before it.
    const starts = [...(before + page.charAt(start)).matchAll(/[.!?]\s+(?=[\p{Lu}\d(\[])/gu)];
    const sentenceStart = starts.length > 0;
    if (sentenceStart) {
        const last = starts[starts.length - 1];
        before = before.slice(last.index + last[0].length);
    }
    const stop = /[.!?](?=\s+[\p{Lu}\d(\[]|$)/u.exec(after);
    if (stop) after = after.slice(0, stop.index + 1);
    const bw = before.match(/\S+\s*/g) || [];
    const aw = after.match(/\s*\S+/g) || [];
    const cutBefore = bw.length > count || (!sentenceStart && start > before.length);
    const cutAfter = aw.length > count || (!stop && end + after.length < page.length);
    return {
        before: (cutBefore ? '…' : '') + bw.slice(-count).join('').replace(/^\s+/, ''),
        after: aw.slice(0, count).join('').replace(/\s+$/, '') + (cutAfter ? '…' : '')
    };
}

/** The pattern of a short form as text, with any of the signs that look alike in it. */
function signPattern(shortForm) {
    const alike = ['-\u2010\u2011\u2012\u2013\u2014\u2212', "'\u2019\u2032`", '\u00b5\u03bc', '\u00df\u03b2', '\u2206\u0394'];
    return Array.from(shortForm, sign => {
        const signs = alike.find(set => set.includes(sign));
        return signs ? '[' + signs.replace('-', '\\-') + ']' : escapeRegExp(sign);
    }).join('').replace(/\s*&\s*/g, '\\s*&\\s*');
}

// The names of the Greek letters, the longest first: "beta" is not "b" and "eta".
var GREEK_NAME = new RegExp(Object.values(GREEK_NAMES).sort((a, b) => b.length - a.length).join('|'), 'g');

/**
 * The same for every spelling glossaryKey() takes as one: IL-6 and IL6, TNF-α,
 * TNFα and TNF-alpha.
 */
function spellingPattern(shortForm) {
    const letters = Object.fromEntries(Object.entries(GREEK_NAMES).map(([letter, name]) => [name, letter]));
    const isSign = piece => /^[\d\u0370-\u03ff]/.test(piece);
    const plain = plainSigns(shortForm).replace(GREEK_NAME, name => letters[name]);
    const pieces = plain.match(/\d+'?|[\u0370-\u03ff]|-|[^\d\u0370-\u03ff-]+/gu) || [];
    return pieces.map((piece, i) => {
        const last = pieces[i - 1], next = pieces[i + 1];
        // A hyphen next to a number or a Greek letter may be there or not.
        if (piece === '-') return last && next && (isSign(last) || isSign(next)) ? '[' + HYPHENS + ']?' : '[' + HYPHENS + ']';
        const name = own(GREEK_NAMES, piece.toLowerCase());
        return (last && last !== '-' && (isSign(last) || isSign(piece)) ? '[' + HYPHENS + ']?' : '')
            + (name ? '(?:' + [...new Set([piece, piece.toLowerCase(), piece.toUpperCase()])].map(signPattern).join('|') + '|' + name + ')' : signPattern(piece));
    }).join('');
}

/**
 * A pattern for a word as a whole word, in its singular and plural forms and
 * in any spelling, or null for no word (`isName`: see pluralShortForms;
 * `isOther`: is this form another short form of the paper, with a meaning of
 * its own?).
 */
function usesPattern(word, isName, isOther) {
    const w = fixCharacters(word).trim();       // nothing, if it is only a soft hyphen
    if (!w) return null;
    // Longest form first, so "EVs" is not found as "EV" followed by "s".
    const forms = [...new Set([w, singularShortForm(w) || w, ...pluralShortForms(w, isName)])]
        .filter(form => form === w || !(isOther && isOther(form)))
        .sort((a, b) => b.length - a.length)
        .map(spellingPattern);
    return new RegExp('(?<![\\p{L}\\p{N}])(?:' + forms.join('|') + ')(?![\\p{L}\\p{N}])', 'gu');
}

/**
 * Where a word is used: how often, and its first `limit` uses, each with its
 * page (0-based), the form found and the words around it. The singular, the
 * plural and every spelling count ("EV", "EVs"; "IL-6", "IL6"), and so do uses
 * inside compounds ("EV-derived"); case matters. For isName and isOther, see
 * usesPattern.
 *
 * @returns {{ total: number, uses: Array<{pageIndex: number,
 *            match: string, before: string, after: string}> }}
 */
function findUses(text, word, limit, contextWords, isName, isOther) {
    const re = usesPattern(word, isName, isOther);
    if (!re) return { total: 0, uses: [] };
    const uses = [];
    let total = 0;
    pageTexts(text).forEach((page, pageIndex) => {
        let m;
        re.lastIndex = 0;
        while ((m = re.exec(page))) {
            total++;
            if (uses.length < limit) {
                const around = wordsAround(page, m.index, m.index + m[0].length, contextWords || 15);
                uses.push({ pageIndex, match: m[0], before: around.before, after: around.after });
            }
        }
    });
    return { total, uses };
}
