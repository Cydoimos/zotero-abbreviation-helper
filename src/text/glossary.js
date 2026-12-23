/*
 * The glossaries: what short forms usually mean, for those a paper does not
 * define. The curated one is data/abbreviations.json. The large one, drawn from
 * PubMed, is data/glossary.json:
 *
 *   { terms: { SPF: "55c specific pathogen-free|17f sun protection factor|..." },
 *     fields: [[...]] }
 *
 * 55 is the share (%) of the papers using SPF that give it this meaning; c is the
 * group of research fields the meaning belongs to, a row and column of `fields`:
 * how much more often than by chance abbreviations of two groups meet in one
 * paper (a logarithm, times 100). See eval/glossary.
 */

/** The meanings of a glossary entry: [{ share, field, term }], the usual one first. */
function readGlossaryEntry(entry) {
    return String(entry || '').split('|').map(m => /^(\d+)([a-z-]) (.+)$/.exec(m)).filter(Boolean)
        .map(m => ({ share: Number(m[1]) / 100, field: m[2] === '-' ? -1 : m[2].charCodeAt(0) - 97, term: m[3] }));
}

/** What the glossaries say a short form can mean: the curated one, then PubMed's. */
function glossaryMeanings(sf, dicts) {
    return (own(dicts.commonKnownDefs, sf) || []).map(o => o.term)
        .concat(readGlossaryEntry(own((dicts.pubmed || {}).terms, glossaryKey(sf))).map(m => m.term));
}

/** Is `plural` ("AIDS") known by other meanings than `abbr` ("AID"), so not its plural? */
function isNameOfItsOwn(plural, abbr, dicts) {
    const meanings = glossaryMeanings(plural, dicts), ofAbbr = glossaryMeanings(abbr, dicts);
    return meanings.length > 0 && !meanings.some(m => ofAbbr.some(other => sameMeaning(m, other)));
}

// The heading and first 1500 characters of the sections that name authors by
// their initials, and grants by codes.
var BACK_MATTER = new RegExp('(?:^|\\n)[ \\t]*(?:[\\d.]+[ \\t]+)?(?:Authors?[\'\u2019]?s?[\'\u2019]? contributions?|CRediT|Funding'
    + '|Acknowledge?ments?|Declarations?|(?:Conflicts?|Declaration) of (?:competing )?interests?|Competing interests)\\b[\\s\\S]{0,1500}', 'gi');

/**
 * The words of a text that the glossary knows and that are used as
 * abbreviations, by glossary key: { spellings, n (how many uses), inSentence
 * (not only among the letters of figures and headings), alone (not only inside
 * compounds) }. One can go on after a space, a prime or a point ("Ang II",
 * "3'-UTR", "PM2.5"). Inside a compound, each known part counts, as the PBS of
 * "PBS-treated". Not counted are the start of a longer name or code (ALG-1,
 * GCF_0096, CRC 392), authors' initials in the back matter, and codons (AGU)
 * where the paper gives sequences: elsewhere, ANA is an antibody.
 */
function glossaryUses(text, terms, isDefinedHere) {
    const prose = text.replace(BACK_MATTER, '\n');
    const uses = new Map();
    const letters = new Set(text.match(/\b[ACGTUN]{3,}\b/g));
    const hasSequences = letters.size > 3 || /\bcodons?\b|\b[ACGTUN]{8,}\b/.test(text);
    const count = (sf, inSentence, alone) => {
        if ((sf.match(/\p{Lu}/gu) || []).length < 2 || !looksLikeShortForm(sf) || (hasSequences && /^[ACGTUN]{3,}$/.test(sf))) return false;
        const single = singularShortForm(sf) || sf, key = glossaryKey(single);
        if (!own(terms, key)) return false;
        const use = uses.get(key) || { spellings: new Set(), n: 0, inSentence: false, alone: false };
        use.spellings.add(plainSigns(single));
        use.n++;
        use.inSentence = use.inSentence || inSentence;
        use.alone = use.alone || alone;
        uses.set(key, use);
        return true;
    };
    const joint = '[' + HYPHENS + '/]';
    const word = '[\\p{L}\\p{N}]+(?:' + joint + '[\\p{L}\\p{N}]+)*(?![\\p{L}\\p{N}_])';
    const WORD = new RegExp('(?<![\\p{L}\\p{N}_])' + word, 'gu'), GOES_ON = new RegExp("^(?:\\s|['\u2019\u2032]-?|\\.)" + word, 'u');
    const LAST_PART = new RegExp(joint + '[^' + HYPHENS + '/]*$');
    let from = 0;
    for (const match of prose.matchAll(WORD)) {
        if (match.index < from) continue;       // part of the last one
        let word = match[0], end = match.index + word.length;
        if (!/[\p{Lu}\d]/u.test(word)) continue;
        // The longest known one: "PM2.5" of "PM2.5-bound".
        let rest = (GOES_ON.exec(prose.slice(end, end + 25)) || [''])[0].replace(/^\s/, ' ');
        while (rest && !own(terms, glossaryKey(word + rest))) rest = rest.slice(0, Math.max(0, rest.search(LAST_PART)));
        if (rest) {
            word += rest;
            end = from = end + rest.length;
        }
        if (!/\p{Lu}/u.test(word) || /^ \d/.test(prose.slice(end, end + 2))) continue;     // not "CRC 392"
        const before = prose.slice(Math.max(0, match.index - 30), match.index), after = prose.slice(end, end + 30);
        const inSentence = /(?<![\p{L}\p{N}])\p{Ll}{2,}[ ,(]+$/u.test(before) || /^[ ,)]+\p{Ll}{2,}(?![\p{L}\p{N}])/u.test(after);
        if (count(word, inSentence, true)) continue;
        // The longest known runs of its parts, unless the paper defines one itself.
        const parts = word.split(new RegExp('(' + joint + ')'));
        if (parts.length < 3 || parts.length > 11) continue;
        const run = (i, j) => parts.slice(i, j + 1).join('');
        for (let i = 0; i < parts.length; i += 2) {
            for (let j = parts.length - 1; j >= i; j -= 2) {
                if (j > i && isDefinedHere(run(i, j))) { i = j; break; }
                if (/^\d/.test(parts[j + 2] || '')) continue;
                if (count(run(i, j), inSentence || /^\p{Ll}{2,}$/u.test(parts[j + 2] || ''), false)) { i = j; break; }
            }
        }
    }
    return uses;
}

/** How many of a paper's own definitions belong to each group of fields. */
function fieldsOfPaper(definitions, { fields, terms }) {
    const votes = fields.map(() => 0);
    for (const { abbr, term } of definitions) {
        const known = readGlossaryEntry(own(terms, shortFormKey(abbr))).find(m => sameMeaning(m.term, term));
        if (known && known.field >= 0) votes[known.field]++;
    }
    return votes;
}

// Weight of the paper's fields, and of a meaning the paper writes out, against
// how common each meaning is. Set, like howSure(), by hiding the definitions of
// the benchmark's dev papers and predicting them.
var FIELD_WEIGHT = 3, WRITTEN_OUT_WEIGHT = 20;

// Limits for how certain a meaning is: a score between 0 and 1 that ranks the
// meanings of one short form. It is not the chance of being right; how often
// it was at each limit is in eval/glossary/README.md.
var LIKELY = 0.8, NEARLY_CERTAIN = 0.95;

/**
 * How certain a meaning must be to be shown. At these limits about 19 in 20
 * are right, though one in six in other words than the paper's own (see
 * eval/glossary/README.md). Two letters are more often a product or a code.
 * What is used once has to be nearly certain and stand by itself. A word that
 * the paper also writes in lowercase may only be stressed, unless it is there
 * three times.
 */
function howSure(key, { n, alone }, isOrdinaryWord) {
    if (n < (isOrdinaryWord ? 3 : 1)) return Infinity;
    if (n < 2) return alone && key.length > 2 ? NEARLY_CERTAIN : Infinity;
    return key.length > 2 ? LIKELY : 0.9;
}

/**
 * The meaning (of those a glossary entry lists) that fits a paper best, and
 * how certain it is, from 0 to 1. Each starts with its share of all uses in
 * PubMed, which the paper's fields then raise or lower: RT is mostly
 * radiotherapy, but room temperature in a paper that otherwise speaks of
 * chemistry.
 */
function chooseMeaning(meanings, votes, fields, isWrittenOut) {
    const total = votes.reduce((n, v) => n + v, 0);
    let best = { term: '', score: 0 };
    let sum = Math.max(0, 1 - meanings.reduce((n, m) => n + m.share, 0));     // meanings too rare to list
    for (const { term, share, field } of meanings) {
        const fit = field < 0 ? 0 : votes.reduce((n, v, other) => n + v * fields[field][other] / 100, 0) / (total + 2);
        const score = share * Math.exp(FIELD_WEIGHT * fit) * (isWrittenOut(term) ? WRITTEN_OUT_WEIGHT : 1);
        sum += score;
        if (score > best.score) best = { term, score };
    }
    return { term: best.term, certainty: best.score && best.score / sum };
}

/** Does the paper talk about the subject a glossary meaning belongs to? */
function hasContextSupport(option, lowerBody) {
    const ctx = option.context || [];
    if (!ctx.length) return option.ambiguity === 'low';
    for (const c of ctx) if (lowerBody.includes(String(c).toLowerCase())) return true;
    return false;
}
