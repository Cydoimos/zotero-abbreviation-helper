/*
 * What a paper itself says its abbreviations mean.
 *
 * Every candidate (candidates.js) is judged by the same scorer (alignment.js).
 * Nothing is decided in a fixed order and no short form is blocked by a failed
 * attempt: for each short form the most reliable acceptable candidate is kept.
 * Precision is favoured over recall: a candidate that cannot be aligned with its
 * long form is dropped rather than guessed at. The entry points are
 * readDefinitions() and, for what the letters cannot confirm, addProbable().
 */

// What each kind of evidence needs to be accepted: the minimum alignment
// quality (score per short-form unit; 3 = every unit at the start of a word),
// how many content words may contribute no letter, and how many words the
// long form needs. Measured on the dev set: a long form in which every word
// contributes a letter is right at almost any quality, including one-word
// chemical names (phosphoenolpyruvate PEP, dithiothreitol DTT); words that
// contribute nothing are where wrong spans come from. A reverse "SF (text)"
// is the weakest evidence, because prose often follows a term with a
// bracketed synonym or example, so it needs a near-perfect multi-word match.
// One more contributing-nothing word is allowed at 0.5 more quality
// ("Fragments Per Kilobase per Million mapped reads (FPKM)").
var ACCEPT = {
    forward: { quality: 1.0, unmatched: 1, words: 1 },
    phrase: { quality: 1.0, unmatched: 1, words: 1 },
    key: { quality: 1.0, unmatched: 1, words: 1 },
    inside: { quality: 1.0, unmatched: 2, words: 1 },
    reverse: { quality: 2.2, unmatched: 1, words: 2 }
};

/**
 * A long form without what the sentence put before it: a sign ("PDK1 = = pyruvate
 * ...", "± standard error"), or an amount ("7-base pair (bp)", "4% paraformaldehyde").
 */
function withoutLead(term) {
    return String(term || '').replace(/^[\s=:±~≈]+/, '').replace(/^\d+(?:[.,]\d+)?\s?%\s+(?=\p{L})/u, '')
        .replace(/^\d+[\s\-\u2010-\u2014]*(?=(?:base[\s-]?pairs?|nucleotides?|kilobases?|amino[\s-]acids?)$)/i, '');
}

/**
 * Accept or reject one candidate; returns the long form to keep, or ''.
 * `known` gives a short form's meanings in the curated dictionaries, and
 * `listed` those in PubMed.
 */
function judgeCandidate(sf, text, mode, kind, known, listed) {
    if (kind === 'list') return text;
    const a = alignLongForm(sf, text, mode);
    const rule = ACCEPT[kind];
    if (a && a.quality >= rule.quality + (a.unmatched > rule.unmatched ? 0.5 : 0) &&
        a.unmatched <= rule.unmatched + 1 && a.words >= rule.words &&
        !restatesShortForm(sf, a.longForm)) {
        // A dictionary meaning written out here that contains the aligned
        // span is the fuller reading: "half maximal inhibitory concentration
        // (IC50)", where the alignment alone finds "inhibitory concentration".
        const fuller = knownMeaningInText(text, known(sf));
        return fuller.length > a.longForm.length && flatten(fuller).includes(flatten(a.longForm)) ? fuller : a.longForm;
    }
    // A meaning known from elsewhere and written out right there counts as
    // alignment: "methanol (MeOH)".
    return knownMeaningInText(text, known(sf)) || knownMeaningInText(text, listed(sf));
}

/**
 * Is the "long form" just the short form again, or another short form?
 * "bKLs (KLs)", "nPAGE (PAGE)", "FPKM ... GeneiFPKMmale", "MAP2Ks (MAP3Ks)":
 * one token of capitals and fragments, with no lowercase word in it.
 * A short form with one capital may legitimately start its long form
 * ("Ub", ubiquitin), so containment only counts from two capitals.
 */
function restatesShortForm(sf, lf) {
    const base = singularShortForm(sf) || sf;
    if ((base.match(/\p{Lu}/gu) || []).length >= 2 && lf.includes(base)) return true;
    return !/\s/.test(lf) && (lf.match(/\p{Lu}/gu) || []).length >= 2 && !/\p{Ll}{4}/u.test(lf);
}

/**
 * Shaped like an abbreviation, as needed to trust the phrase before it without
 * letter evidence: one token, at least two capitals, more letters than digits.
 * Positions and mutations ("A3", "6F"), names ("GeneCopoeia") and versions
 * are excluded.
 */
function isAbbreviationLike(sf) {
    const upper = (sf.match(/\p{Lu}/gu) || []).length;
    const letters = (sf.match(/\p{L}/gu) || []).length, digits = (sf.match(/\d/g) || []).length;
    return !/\s/.test(sf) && upper >= 2 && letters > digits && !/\p{Ll}{4}/u.test(sf);
}

// Words that end a noun phrase when reading backwards from a bracket.
var PHRASE_STOP = new Set(['a', 'an', 'the', 'this', 'that', 'these', 'those', 'its', 'their', 'our',
    'his', 'her', 'which', 'who', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'has', 'have',
    'had', 'called', 'termed', 'named', 'known', 'using', 'used', 'use', 'via', 'by', 'with', 'from',
    'into', 'onto', 'for', 'as', 'to', 'at', 'on', 'in', 'and', 'or', 'but', 'than', 'also', 'both',
    'between', 'such', 'including', 'include', 'includes', 'contains', 'containing', 'we', 'it', 'of',
    'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']);

/**
 * The noun phrase that ends a window of text: the words back to a
 * determiner, preposition, verb or punctuation, two to six of them.
 */
function phraseBefore(window) {
    const words = String(window).trim().split(/\s+/);
    const out = [];
    for (let i = words.length - 1; i >= 0 && out.length < 6; i--) {
        const w = words[i];
        if (/[,;:.)\]"”]$/.test(w) && out.length) break;
        const bare = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase();
        if (!bare || PHRASE_STOP.has(bare) || /^[\d.,]/.test(bare)) break;
        // A capitalised word after a lowercase one starts the name or sentence:
        // "...pool homeostasis Mitochondrial carrier family members (SLC25)".
        if (out.length && /^\p{Ll}/u.test(w) && /^\p{Lu}\p{Ll}/u.test(out[0])) break;
        out.unshift(w);
        if (/^["“‘(\[]/.test(w)) break;
    }
    const phrase = out.join(' ').replace(/^[\s"“‘'(\[]+|[\s"”’',;:]+$/g, '');
    // One word alone is too often a verb, a unit or a name ("calculated (Fluo/CBB)").
    return out.length >= 2 && /\p{L}{3}/u.test(phrase) ? phrase : '';
}

/** The first of `meanings` that the text ends (or starts) with, or ''. */
function knownMeaningInText(text, meanings) {
    if (!meanings.length) return '';
    const t = flatten(text);
    for (const m of meanings) {
        const f = flatten(m);
        if (f.length >= 4 && (t.endsWith(f) || t.startsWith(f))) return m;
    }
    return '';
}

/** Can this be what the short form stands for: words, not too many, and not just itself again? */
function canStandFor(sf, term) {
    if (!term || term.length > 160 || !/\p{L}{3}/u.test(term)) return false;
    // "shown as bars (A&B)": the ampersand has to stand for an "and".
    if (sf.includes('&') && !/&|\band\b/i.test(term)) return false;
    return flatten(term) !== flatten(sf);
}

// How reliable each kind of evidence is: the lower, the better.
var EVIDENCE_RANK = { list: 0, key: 1, forward: 2, inside: 2, phrase: 2, reverse: 3 };

/**
 * Keep a definition, { abbr, term, source, pos, fits }, or not, next to those
 * found before. The more reliable one counts, then the earlier one. Where the
 * paper gives a short form a different second meaning, that is kept with it as
 * `second`; `disputed` says that there was one, whether or not it is shown.
 */
function keepDefinition(accepted, found) {
    // One meaning for the singular and the plural, unless the paper gives
    // them two: "extracellular vesicles (EVs)" and "expected value (EV)".
    let key = singularShortForm(found.abbr) || found.abbr;
    const other = accepted.get(key);
    if (other && other.abbr !== found.abbr && !shareAWord(other.term, found.term)) key += ' as ' + found.abbr;

    const prev = accepted.get(key), rank = d => EVIDENCE_RANK[d.source];
    const disputed = !!prev && (prev.disputed || (prev.fits && found.fits && !sayTheSame(prev.term, found.term)));
    let [best, second] = !prev || rank(found) < rank(prev) || (rank(found) === rank(prev) && found.pos < prev.pos)
        ? [found, prev] : [prev, found];
    if (second && !shareAWord(best.term, second.term)) {
        // "SF (text)" is often no definition, so not worth showing as a second meaning.
        const isConfirmed = d => d.fits && d.source !== 'reverse';
        // "CC, stray text" in a list, but "cell culture (CC)" in the text.
        if (isConfirmed(second) && !isConfirmed(best)) best = second;
        // One short form for two things: "RT, reverse transcription; RT, room temperature".
        else if (isConfirmed(second)) best.second = best.second || second.term;
    }
    best.disputed = disputed;
    accepted.set(key, best);
}

/**
 * The definitions in a paper that the letters confirm.
 *
 * @param {{ raw: string, clean: string, body: string }} text  as extracted, made
 *   ready, and without the reference list as well
 * @param {Function} known, listed  the meanings of a short form in the curated
 *   dictionaries, and in PubMed
 * @returns {{ accepted: Map, attempted: Set, firstBracket: Map }}  by short form in
 *   the singular: the definitions kept (see keepDefinition); the short forms the
 *   paper sets out to define, whether or not that could be read; and the first
 *   "text (SF)" of each, as { sf, window: the text before it, pos }
 */
function readDefinitions({ raw, clean, body }, known, listed) {
    const accepted = new Map(), attempted = new Set(), firstBracket = new Map();
    // Author initials keys ("PMGR, Pablo M Garcia-Roves") expand to names
    // that are in the author list at the top of the paper.
    const head = raw.slice(0, 4000);
    const isAuthor = lf => /^\p{Lu}[\p{L}'\u2019.-]*(?:\s\p{Lu}[\p{L}'\u2019.-]*){1,3}$/u.test(lf) && head.includes(lf);

    const add = (sf, lfText, mode, kind, pos, whole) => {
        sf = sf.trim();
        const key = singularShortForm(sf) || sf;
        // A reverse "SF (...)" sets out to define nothing: most are not definitions.
        if (kind !== 'reverse') attempted.add(key);
        if (kind === 'forward' && whole === sf && (!firstBracket.has(key) || firstBracket.get(key).pos > pos)) {
            firstBracket.set(key, { sf, window: lfText, pos });
        }
        const term = withoutLead(judgeCandidate(sf, lfText, mode, kind, known, listed));
        if (!canStandFor(sf, term) || (kind === 'key' && isAuthor(term))) return;
        // List entries are taken as they are, but their letters may not fit.
        const fits = kind !== 'list' || !!judgeCandidate(sf, term, 'both', 'key', known, listed);
        keepDefinition(accepted, { abbr: sf, term, source: kind, pos, fits });
    };
    listCandidates(clean, add);
    keyCandidates(body, add);
    inlineKeyCandidates(body, add);
    bracketCandidates(body, add);
    phraseCandidates(body, add);
    return { accepted, attempted, firstBracket };
}

/**
 * Add what is probably a definition: a short form the paper puts in brackets on
 * first use, without a definition the letters confirm, means the phrase before
 * the bracket ("a cytoprotective transcription factor (ATF4)"). Not where a
 * curated meaning holds in every field. `countOf` and `forms`: see factsOf().
 */
function addProbable({ accepted, firstBracket }, { body, countOf, forms }, glossary) {
    for (const [key, { sf, window, pos }] of firstBracket) {
        if (accepted.has(key) || !isAbbreviationLike(sf) || (own(glossary, key) || []).some(o => o.ambiguity === 'low')) continue;
        const first = body.search(new RegExp('(?:^|[^\\p{L}\\p{N}])' + escapeRegExp(sf) + '(?=$|[^\\p{L}\\p{N}])', 'u'));
        if (first >= 0 && first < pos - sf.length - 2) continue;      // used before: not where it is introduced
        if (countOf(sf) + forms(sf).slice(2).reduce((n, f) => n + countOf(f), 0) < 2) continue;
        const phrase = phraseBefore(window);
        if (!phrase || restatesShortForm(sf, phrase)) continue;
        accepted.set(key, { abbr: sf, term: phrase, source: 'probable', pos });
    }
}
