/*
 * Finds the abbreviations of a paper and what they mean. The entry point is
 * detectAbbreviations(text, dicts).
 *
 * Every candidate (candidates.js) is judged by the same scorer (alignment.js).
 * Nothing is decided in a fixed order and no short form is blocked by a failed
 * attempt: for each short form the most reliable acceptable candidate is kept.
 * Precision is favoured over recall: a candidate that cannot be aligned with its
 * long form is dropped rather than guessed at. What the letters cannot confirm is
 * then filled in, less certain at each step and marked as such:
 *
 *   probable  the words before an abbreviation's first bracket
 *   library   definitions from the user's other papers
 *   common    the curated glossary of well-known abbreviations
 *   usual     the glossary drawn from PubMed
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

// Notes added to a meaning that the paper does not confirm, so that where it
// comes from travels with it (tooltips, the copied list).
var NOTES = {
    probable: 'probable meaning: the words before the bracketed abbreviation',
    common: 'common term; no definition found in this paper',
    commonSeveral: 'common possible meanings; no definition found in this paper',
    usual: 'usual meaning in PubMed; no definition found in this paper'
};

/**
 * Find abbreviation definitions in a paper's text.
 *
 * Each result says how certain it is: 'defined' (the paper defines it and
 * the letters confirm it), 'probable' (the words before the abbreviation's
 * first bracket), 'library' (defined in the user's other papers), 'common'
 * (the curated glossary), 'usual' (the glossary drawn from PubMed) or 'user'
 * (the user's own definition).
 *
 * @param {string} text  the extracted text of the PDF
 * @param {{staticDefs:Object, commonKnownDefs:Object, userDefs?:Object, ignore?:string[],
 *          library?:Object<string, Array<{term:string, papers:number}>>,
 *          pubmed?:{terms:Object<string, string>, fields:number[][]}}} dicts
 * @returns {Array<{abbr:string, term:string, source:string, certainty:string, unsure?:boolean}>} source
 *   is the kind of evidence ('forward', 'list', ..., 'probable', 'library', 'common-known', 'pubmed' or
 *   'user'); unsure is set on a definition that is good enough to show in this paper, but not to go by in
 *   others: the letters do not confirm it, or the paper also gives the short form another meaning.
 */
function detectAbbreviations(text, dicts) {
    const staticDefs = dicts.staticDefs || {};
    const glossary = dicts.commonKnownDefs || {};
    const raw = String(text || '');
    const clean = cleanText(raw);
    const body = dropReferences(clean);
    // Every dictionary meaning of a short form (or of its singular), and those in PubMed.
    const known = sf => [sf, singularShortForm(sf) || sf]
        .flatMap(k => [own(staticDefs, k), ...(own(glossary, k) || []).map(o => o.term)]).filter(Boolean);
    const listed = sf => readGlossaryEntry(own((dicts.pubmed || {}).terms, shortFormKey(sf))).map(m => m.term);

    // 1. Every candidate definition, scored where it stands.
    const accepted = new Map();     // key -> { abbr, term, source, rank, pos }
    const RANK = { list: 0, key: 1, forward: 2, inside: 2, phrase: 2, reverse: 3 };
    // Author initials keys ("PMGR, Pablo M Garcia-Roves") expand to names
    // that are in the author list at the top of the paper.
    const head = raw.slice(0, 4000);
    const isAuthor = lf => /^\p{Lu}[\p{L}'\u2019.-]*(?:\s\p{Lu}[\p{L}'\u2019.-]*){1,3}$/u.test(lf) && head.includes(lf);
    // Short forms the paper sets out to define, whether or not the definition
    // could be read. A reverse "SF (...)" does not count: most are not definitions.
    const attempted = new Set();
    const firstBracket = new Map();   // key -> { sf, window, pos } of its first "text (SF)"
    const add = (sf, lfText, mode, kind, pos, whole) => {
        sf = sf.trim();
        if (kind !== 'reverse') attempted.add(singularShortForm(sf) || sf);
        if (kind === 'forward' && whole === sf) {
            const k = singularShortForm(sf) || sf;
            if (!firstBracket.has(k) || firstBracket.get(k).pos > pos) firstBracket.set(k, { sf, window: lfText, pos });
        }
        const term = withoutLead(judgeCandidate(sf, lfText, mode, kind, known, listed));
        if (!term || term.length > 160 || !/\p{L}{3}/u.test(term)) return;
        // "shown as bars (A&B)": the ampersand has to stand for an "and".
        if (sf.includes('&') && !/&|\band\b/i.test(term)) return;
        if (kind === 'key' && isAuthor(term)) return;
        if (term.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase() === sf.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()) return;
        // One meaning for the singular and the plural, unless the paper gives
        // them two: "extracellular vesicles (EVs)" and "expected value (EV)".
        let key = singularShortForm(sf) || sf;
        const other = accepted.get(key);
        if (other && other.abbr !== sf && !shareAWord(other.term, term)) key += ' as ' + sf;
        // List entries are taken as they are, but their letters may not fit.
        const fits = kind !== 'list' || !!judgeCandidate(sf, term, 'both', 'key', known, listed);
        // "SF (text)" fits, but does not make a second meaning worth showing.
        const confirmed = fits && kind !== 'reverse';
        const found = { abbr: sf, term, source: kind, rank: RANK[kind], pos, fits, confirmed }, prev = accepted.get(key);
        const disputed = !!prev && (prev.disputed || (prev.fits && fits && !sayTheSame(prev.term, term)));
        let [best, second] = !prev || found.rank < prev.rank || (found.rank === prev.rank && pos < prev.pos) ? [found, prev] : [prev, found];
        if (second && !shareAWord(best.term, second.term)) {
            // "CC, stray text" in a list, but "cell culture (CC)" in the text.
            if (second.confirmed && !best.confirmed) best = second;
            // One short form for two things: "RT, reverse transcription; RT, room temperature".
            else if (second.confirmed) best.second = best.second || second.term;
        }
        best.disputed = disputed;
        accepted.set(key, best);
    };
    listCandidates(clean, add);
    keyCandidates(body, add);
    inlineKeyCandidates(body, add);
    bracketCandidates(body, add);
    phraseCandidates(body, add);

    const counts = countTokens(body, t => !!(own(staticDefs, t) || own(glossary, t)), t => attempted.has(t));
    // Uses of a short form written on its own, and inside compounds.
    const countOf = sf => {
        if (/^[\p{L}\p{N}][\p{L}\p{N}\-\u2010\u2011/.']*$/u.test(sf)) return counts.alone.get(sf) || 0;
        const re = new RegExp('(?:^|[^\\p{L}\\p{N}])' + escapeRegExp(sf) + '(?=$|[^\\p{L}\\p{N}])', 'gu');
        return (body.match(re) || []).length;
    };
    const compoundUses = sf => counts.inCompounds.get(sf) || 0;
    const formsOf = new Map();
    const forms = sf => {
        if (!formsOf.has(sf)) {
            formsOf.set(sf, [sf, singularShortForm(sf) || sf, ...pluralShortForms(sf, plural => isNameOfItsOwn(plural, sf, dicts))]);
        }
        return formsOf.get(sf);
    };

    // 2. A short form the paper puts in brackets on first use, without a
    //    definition the letters confirm: the phrase before the bracket is
    //    probably its meaning ("a cytoprotective transcription factor (ATF4)").
    //    Not where a curated meaning holds in every field.
    for (const [k, b] of firstBracket) {
        if (accepted.has(k) || !isAbbreviationLike(b.sf) || (own(glossary, k) || []).some(o => o.ambiguity === 'low')) continue;
        const first = body.search(new RegExp('(?:^|[^\\p{L}\\p{N}])' + escapeRegExp(b.sf) + '(?=$|[^\\p{L}\\p{N}])', 'u'));
        if (first >= 0 && first < b.pos - b.sf.length - 2) continue;      // used before: not where it is introduced
        if (countOf(b.sf) + forms(b.sf).slice(2).reduce((n, f) => n + countOf(f), 0) < 2) continue;
        const phrase = phraseBefore(b.window);
        if (!phrase || restatesShortForm(b.sf, phrase)) continue;
        accepted.set(k, { abbr: b.sf, term: phrase, source: 'probable', rank: 4, pos: b.pos });
    }

    const pairs = [...accepted.values()]
        .sort((a, b) => a.pos - b.pos)
        .map(p => p.source === 'probable'
            ? { abbr: p.abbr, term: p.term + ' (' + NOTES.probable + ')', source: 'probable', certainty: 'probable' }
            : Object.assign({ abbr: p.abbr, term: p.second ? p.term + ' / ' + p.second : p.term, source: p.source, certainty: 'defined' },
                p.disputed || !p.fits ? { unsure: true } : {}));

    // Short forms the paper uses at least twice without defining them get a
    // meaning from the user's other papers, else from the glossary. A
    // definition the paper gives always wins. Where the paper sets out to
    // define a short form in words that could not be read, a meaning from
    // elsewhere is given only if the paper also writes it out.
    const lowerBody = body.toLowerCase();
    const flatBody = flatten(body);
    const taken = new Set(accepted.keys());
    const isTaken = sf => forms(sf).some(f => taken.has(f));
    const usedTwice = sf => [...new Set(forms(sf))].reduce((n, f) => n + countOf(f), 0) + compoundUses(sf) >= 2;
    const selfDefinedHere = sf => forms(sf).some(f => attempted.has(f));
    const writtenOut = term => flatBody.includes(flatten(term));
    const aboutThisPaper = term => (term.toLowerCase().match(/\p{L}{4,}/gu) || [])
        .every(w => lowerBody.includes(w.replace(/(?:es|s)$/, '')));

    // 3. Definitions from the user's other papers (dicts.library: short form
    //    -> [{ term, papers }]), the meanings used in the user's own field.
    //    Most of the thousands kept are not in this paper, so that is asked first.
    const isInText = sf => (/[\s&]/.test(sf) ? body.includes(sf)
        : [sf, sf + 's', sf + 'S'].some(form => counts.alone.has(form) || counts.inCompounds.has(form)));
    for (let [abbr, options] of Object.entries(dicts.library || {})) {
        if (!options || !options.length || !isInText(abbr) || isTaken(abbr) || !usedTwice(abbr)) continue;
        // Where the glossary knows the short form, the library only chooses
        // among the glossary's meanings (the one the user's field uses); a
        // meaning the glossary does not list is not trusted over it.
        const curated = (own(glossary, abbr) || []).map(o => o.term);
        if (curated.length) options = options.filter(o => curated.some(t => sameMeaning(t, o.term)))
            .map(o => ({ term: curated.find(t => sameMeaning(t, o.term)), papers: o.papers }));
        // The meaning must belong to this paper's subject: every content word
        // of it occurs somewhere in the paper ("Golgi apparatus" for GA only
        // in a paper that mentions the Golgi).
        const usable = options.filter(o => (!selfDefinedHere(abbr) || writtenOut(o.term)) && aboutThisPaper(o.term))
            .sort((a, b) => b.papers - a.papers);
        if (!usable.length) continue;
        // Meanings seen in about as many papers as the most common one are all shown.
        const shown = usable.filter(o => o.papers * 2 >= usable[0].papers).slice(0, 3);
        const papers = shown.reduce((n, o) => n + o.papers, 0);
        taken.add(abbr);
        pairs.push({
            abbr,
            term: shown.map(o => o.term).join(' / ') + ' (' + (shown.length > 1 ? 'possible meanings ' : '') +
                'from ' + (papers === 1 ? 'another paper' : papers + ' other papers') + ' in your library)',
            source: 'library',
            certainty: 'library'
        });
    }

    // 4. The curated glossary of well-known abbreviations. How far it may go
    //    depends on how ambiguous the entry is.
    for (const [abbr, options] of Object.entries(glossary)) {
        if (!options || !options.length || isTaken(abbr) || !usedTwice(abbr)) continue;
        const selfDefined = selfDefinedHere(abbr);
        const terms = [];
        // Not where the paper writes out another of its meanings and never this
        // one: DLS in a paper on the dorsolateral striatum.
        if (listed(abbr).some(writtenOut) && !options.some(o => writtenOut(o.term))) continue;
        for (const opt of options) {
            if (opt.ambiguity === 'low') {
                if (!terms.includes(opt.term)) terms.push(opt.term);
                continue;
            }
            // A meaning that depends on the field needs the field's words in
            // the paper, and is never given where the paper defines the short
            // form itself, unless the paper also writes that meaning out.
            if (!hasContextSupport(opt, lowerBody)) continue;
            if (selfDefined && !writtenOut(opt.term)) continue;
            if (!terms.includes(opt.term)) terms.push(opt.term);
        }
        if (!terms.length) continue;
        taken.add(abbr);   // so the plural entry of the glossary is not added as well
        pairs.push({
            abbr,
            term: terms.join(' / ') + ' (' + (terms.length > 1 ? NOTES.commonSeveral : NOTES.common) + ')',
            source: 'common-known',
            certainty: 'common'
        });
    }

    // 5. The meaning most papers in PubMed give the short form, where the
    //    fields this paper is about leave little doubt (see chooseMeaning).
    if (dicts.pubmed) {
        const { fields, terms } = dicts.pubmed;
        const fieldsHere = fieldsOfPaper(accepted.values(), dicts.pubmed);
        const takenKeys = new Set([...taken].map(shortFormKey));
        // A probable meaning, only the words before a bracket, gives way to one
        // that is nearly certain (mtDNA is not a "prokaryotic genome").
        const probable = new Map(pairs.filter(p => p.certainty === 'probable').map(p => [shortFormKey(p.abbr), p]));
        // Where the paper defines the parts of a compound itself (EGFR and TKI
        // of EGFR-TKI), its own words explain it.
        const defined = new Map([...accepted.values()].map(p => [singularShortForm(p.abbr) || p.abbr, flatten(p.term).replace(/s$/, '')]));
        const definedInParts = (sf, term) => sf.split(/[-/]/).filter(part => /\p{Lu}/u.test(part))
            .every(part => defined.has(part) && flatten(term).includes(defined.get(part)));
        // "ALL patients" is about all of them, not about leukemia.
        const ordinary = new Set(body.match(/(?<![\p{L}\p{N}./@_-])\p{Ll}{2,}(?![\p{L}\p{N}/@_-]|\.\p{L})/gu));
        for (const [key, use] of glossaryUses(body, terms, sf => attempted.has(sf))) {
            const guess = probable.get(key);
            if (!use.inSentence || (takenKeys.has(key) && !guess)) continue;
            const { term, certainty } = chooseMeaning(readGlossaryEntry(own(terms, key)), fieldsHere, fields, writtenOut);
            if (certainty < (guess ? NEARLY_CERTAIN : howSure(key, use, ordinary.has(key.toLowerCase())))) continue;
            if (!guess && [...use.spellings].some(selfDefinedHere) && !writtenOut(term)) continue;
            if (guess) pairs.splice(pairs.indexOf(guess), 1);
            for (const abbr of use.spellings) {
                if (definedInParts(abbr, term)) continue;
                pairs.push({ abbr, term: term + ' (' + NOTES.usual + ')', source: 'pubmed', certainty: 'usual' });
            }
        }
    }

    // 6. The user's own definitions win, for short forms the paper uses. A
    //    definition of "EV" also covers a paper that writes "EVs" or only
    //    "EV-mediated", and one of "IL-6" a paper that writes "IL6". But where
    //    two spellings have a meaning each, "EV" and "EVs", say, each counts
    //    only as it is written.
    const mine = new Map();         // short form key -> [{ abbr, term }]
    for (const [abbr, term] of Object.entries(dicts.userDefs || {})) {
        if (!abbr || !term) continue;
        const key = shortFormKey(abbr);
        mine.set(key, (mine.get(key) || []).concat({ abbr, term }));
    }
    const written = new Set();
    if (mine.size) for (const use of [...counts.alone.keys(), ...counts.inCompounds.keys()]) written.add(shortFormKey(use));
    for (const [key, defs] of mine) {
        const shown = pairs.filter(p => shortFormKey(p.abbr) === key);
        const oneMeaning = defs.every(d => sameMeaning(d.term, defs[0].term));
        for (const p of shown) {
            const def = defs.find(d => d.abbr === p.abbr) || (oneMeaning ? defs[0] : null);
            if (def) Object.assign(p, { term: def.term, source: 'user', certainty: 'user' });
        }
        const isUsed = oneMeaning ? () => written.has(key) || forms(defs[0].abbr).some(countOf) : ({ abbr }) => countOf(abbr) + compoundUses(abbr) > 0;
        for (const def of oneMeaning ? defs.slice(0, shown.length ? 0 : 1) : defs.filter(d => !shown.some(p => p.abbr === d.abbr))) {
            if (isUsed(def)) pairs.push({ abbr: def.abbr, term: def.term, source: 'user', certainty: 'user' });
        }
    }
    // Ignoring a short form ignores its singular, plural and other spellings too.
    const ignored = dicts.ignore || [];
    return ignored.length ? pairs.filter(p => !ignored.some(i => sameShortForm(i, p.abbr))) : pairs;
}
