/*
 * Finds the abbreviations of a paper and what they mean. The entry point is
 * detectAbbreviations(text, dicts).
 *
 * What the paper defines itself comes first (definitions.js). What it uses without
 * defining is then filled in, less certain at each step and marked as such:
 *
 *   probable  the words before an abbreviation's first bracket
 *   library   definitions from the user's other papers
 *   common    the curated glossary of well-known abbreviations
 *   usual     the glossary drawn from PubMed
 *
 * The user's own definitions have the last word.
 */

// Notes added to a meaning that the paper does not confirm, so that where it
// comes from travels with it (tooltips, the copied list).
var NOTES = {
    probable: 'probable meaning: the words before the bracketed abbreviation',
    common: 'common term; no definition found in this paper',
    commonSeveral: 'common possible meanings; no definition found in this paper',
    usual: 'usual meaning in PubMed; no definition found in this paper'
};

/**
 * What the steps below ask about a paper: which short forms it uses and how often,
 * and what else is written in it. `attempted`: see readDefinitions().
 */
function factsOf(body, attempted, dicts) {
    const isKnown = t => !!(own(dicts.staticDefs, t) || own(dicts.commonKnownDefs, t));
    const { alone, inCompounds } = countTokens(body, isKnown, t => attempted.has(t));
    const lower = body.toLowerCase(), flat = flatten(body), formsOf = new Map();

    /** A short form, its singular and its plurals. */
    const forms = sf => {
        if (!formsOf.has(sf)) {
            formsOf.set(sf, [sf, singularShortForm(sf) || sf, ...pluralShortForms(sf, plural => isNameOfItsOwn(plural, sf, dicts))]);
        }
        return formsOf.get(sf);
    };
    /** How often a short form is written on its own, and how often inside compounds. */
    const countOf = sf => {
        if (/^[\p{L}\p{N}][\p{L}\p{N}\-\u2010\u2011/.']*$/u.test(sf)) return alone.get(sf) || 0;
        const re = new RegExp('(?:^|[^\\p{L}\\p{N}])' + escapeRegExp(sf) + '(?=$|[^\\p{L}\\p{N}])', 'gu');
        return (body.match(re) || []).length;
    };
    const countInCompounds = sf => inCompounds.get(sf) || 0;
    return {
        body, lower, forms, countOf, countInCompounds,
        words: () => [...alone.keys(), ...inCompounds.keys()],
        usedTwice: sf => [...new Set(forms(sf))].reduce((n, f) => n + countOf(f), 0) + countInCompounds(sf) >= 2,
        /** Is it in the text at all? Quick to answer, for lists of thousands. */
        holds: sf => (/[\s&]/.test(sf) ? body.includes(sf) : [sf, sf + 's', sf + 'S'].some(form => alone.has(form) || inCompounds.has(form))),
        /** Does the paper set out to define it, if in words that could not be read? */
        setsOutToDefine: sf => forms(sf).some(f => attempted.has(f)),
        writesOut: term => flat.includes(flatten(term)),
        /** Does every longer word of a meaning occur somewhere in the paper? */
        speaksOf: term => (term.toLowerCase().match(/\p{L}{4,}/gu) || []).every(w => lower.includes(w.replace(/(?:es|s)$/, '')))
    };
}

/** The definitions of a paper as results, in the order of the paper. */
function resultsOf(accepted) {
    return [...accepted.values()].sort((a, b) => a.pos - b.pos).map(({ abbr, term, source, second, disputed, fits }) => {
        if (source === 'probable') return { abbr, term: term + ' (' + NOTES.probable + ')', source, certainty: 'probable' };
        const result = { abbr, term: second ? term + ' / ' + second : term, source, certainty: 'defined' };
        if (disputed || !fits) result.unsure = true;
        return result;
    });
}

/*
 * The next three steps give a meaning to short forms the paper uses at least twice
 * without defining them. A definition the paper gives always wins: `taken` holds
 * the short forms that have a meaning by now. Where the paper sets out to define a
 * short form in words that could not be read, a meaning from elsewhere is given
 * only if the paper also writes it out.
 */

/**
 * Meanings from the user's other papers (`library`: short form -> [{ term,
 * papers }]), those used in the user's own field.
 */
function fillFromLibrary(results, taken, paper, library, glossary) {
    for (const [abbr, options] of Object.entries(library)) {
        // Most of the thousands kept are not in this paper, so that is asked first.
        if (!options || !options.length || !paper.holds(abbr) || paper.forms(abbr).some(f => taken.has(f)) || !paper.usedTwice(abbr)) continue;
        // Where the glossary knows the short form, the library only chooses
        // among the glossary's meanings (the one the user's field uses); a
        // meaning the glossary does not list is not trusted over it.
        const curated = (own(glossary, abbr) || []).map(o => o.term);
        const inGlossary = o => curated.find(t => sameMeaning(t, o.term));
        const trusted = curated.length ? options.filter(inGlossary).map(o => ({ term: inGlossary(o), papers: o.papers })) : options;
        // The meaning must belong to this paper's subject ("Golgi apparatus"
        // for GA only in a paper that mentions the Golgi).
        const usable = trusted.filter(o => (!paper.setsOutToDefine(abbr) || paper.writesOut(o.term)) && paper.speaksOf(o.term))
            .sort((a, b) => b.papers - a.papers);
        if (!usable.length) continue;
        // Meanings seen in about as many papers as the most common one are all shown.
        const shown = usable.filter(o => o.papers * 2 >= usable[0].papers).slice(0, 3);
        const papers = shown.reduce((n, o) => n + o.papers, 0);
        taken.add(abbr);
        results.push({
            abbr,
            term: shown.map(o => o.term).join(' / ') + ' (' + (shown.length > 1 ? 'possible meanings ' : '') +
                'from ' + (papers === 1 ? 'another paper' : papers + ' other papers') + ' in your library)',
            source: 'library',
            certainty: 'library'
        });
    }
}

/**
 * The curated glossary of well-known abbreviations. How far it may go depends on
 * how ambiguous the entry is. `listed`: the meanings of a short form in PubMed.
 */
function fillFromGlossary(results, taken, paper, glossary, listed) {
    for (const [abbr, options] of Object.entries(glossary)) {
        if (!options || !options.length || paper.forms(abbr).some(f => taken.has(f)) || !paper.usedTwice(abbr)) continue;
        // Not where the paper writes out another of its meanings and never this
        // one: DLS in a paper on the dorsolateral striatum.
        if (listed(abbr).some(paper.writesOut) && !options.some(o => paper.writesOut(o.term))) continue;
        // A meaning that depends on the field needs the field's words in the
        // paper, and is never given where the paper defines the short form
        // itself, unless the paper also writes that meaning out.
        const fits = o => o.ambiguity === 'low'
            || (hasContextSupport(o, paper.lower) && (!paper.setsOutToDefine(abbr) || paper.writesOut(o.term)));
        const terms = [...new Set(options.filter(fits).map(o => o.term))];
        if (!terms.length) continue;
        taken.add(abbr);   // so the plural entry of the glossary is not added as well
        results.push({
            abbr,
            term: terms.join(' / ') + ' (' + (terms.length > 1 ? NOTES.commonSeveral : NOTES.common) + ')',
            source: 'common-known',
            certainty: 'common'
        });
    }
}

/**
 * The meaning most papers in PubMed give a short form, where the fields this paper
 * is about leave little doubt (see chooseMeaning).
 */
function fillFromPubMed(results, taken, paper, pubmed, { accepted, attempted }) {
    const { fields, terms } = pubmed;
    const fieldsHere = fieldsOfPaper(accepted.values(), pubmed);
    const takenKeys = new Set([...taken].map(shortFormKey));
    // A probable meaning, only the words before a bracket, gives way to one
    // that is nearly certain (mtDNA is not a "prokaryotic genome").
    const probable = new Map(results.filter(p => p.certainty === 'probable').map(p => [shortFormKey(p.abbr), p]));
    // Where the paper defines the parts of a compound itself (EGFR and TKI
    // of EGFR-TKI), its own words explain it.
    const defined = new Map([...accepted.values()].map(p => [singularShortForm(p.abbr) || p.abbr, flatten(p.term).replace(/s$/, '')]));
    const isDefinedInParts = (sf, term) => sf.split(/[-/]/).filter(part => /\p{Lu}/u.test(part))
        .every(part => defined.has(part) && flatten(term).includes(defined.get(part)));
    // "ALL patients" is about all of them, not about leukemia.
    const ordinary = new Set(paper.body.match(/(?<![\p{L}\p{N}./@_-])\p{Ll}{2,}(?![\p{L}\p{N}/@_-]|\.\p{L})/gu));

    for (const [key, use] of glossaryUses(paper.body, terms, sf => attempted.has(sf))) {
        const guess = probable.get(key);
        if (!use.inSentence || (takenKeys.has(key) && !guess)) continue;
        const { term, certainty } = chooseMeaning(readGlossaryEntry(own(terms, key)), fieldsHere, fields, paper.writesOut);
        if (certainty < (guess ? NEARLY_CERTAIN : howSure(key, use, ordinary.has(key.toLowerCase())))) continue;
        if (!guess && [...use.spellings].some(paper.setsOutToDefine) && !paper.writesOut(term)) continue;
        if (guess) results.splice(results.indexOf(guess), 1);
        for (const abbr of use.spellings) {
            if (isDefinedInParts(abbr, term)) continue;
            results.push({ abbr, term: term + ' (' + NOTES.usual + ')', source: 'pubmed', certainty: 'usual' });
        }
    }
}

/**
 * The user's own definitions win, for short forms the paper uses. One of "EV" also
 * covers a paper that writes "EVs" or only "EV-mediated", and one of "IL-6" a
 * paper that writes "IL6". But where two spellings have a meaning each, "EV" and
 * "EVs", say, each counts only as it is written.
 */
function applyOwnDefinitions(results, paper, userDefs) {
    const byKey = new Map();        // short form key -> [{ abbr, term }]
    for (const [abbr, term] of Object.entries(userDefs)) {
        if (!abbr || !term) continue;
        const key = shortFormKey(abbr);
        byKey.set(key, (byKey.get(key) || []).concat({ abbr, term }));
    }
    if (!byKey.size) return;
    const written = new Set(paper.words().map(shortFormKey)), OWN = { source: 'user', certainty: 'user' };
    for (const [key, defs] of byKey) {
        const shown = results.filter(p => shortFormKey(p.abbr) === key);
        const agree = defs.every(d => sameMeaning(d.term, defs[0].term));
        for (const p of shown) {
            const def = defs.find(d => d.abbr === p.abbr) || (agree ? defs[0] : null);
            if (def) Object.assign(p, { term: def.term }, OWN);
        }
        // Those the paper uses and nothing was found for.
        const missing = agree
            ? defs.slice(0, 1).filter(({ abbr }) => !shown.length && (written.has(key) || paper.forms(abbr).some(paper.countOf)))
            : defs.filter(({ abbr }) => !shown.some(p => p.abbr === abbr) && paper.countOf(abbr) + paper.countInCompounds(abbr) > 0);
        for (const { abbr, term } of missing) results.push({ abbr, term, ...OWN });
    }
}

/**
 * Find the abbreviations in a paper's text, and what they mean.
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
    const glossary = dicts.commonKnownDefs || {}, pubmed = dicts.pubmed || {};
    const raw = String(text || ''), clean = cleanText(raw), body = dropReferences(clean);
    // Every curated meaning of a short form (or of its singular), and those in PubMed.
    const known = sf => [sf, singularShortForm(sf) || sf]
        .flatMap(k => [own(dicts.staticDefs, k), ...(own(glossary, k) || []).map(o => o.term)]).filter(Boolean);
    const listed = sf => readGlossaryEntry(own(pubmed.terms, shortFormKey(sf))).map(m => m.term);

    const definitions = readDefinitions({ raw, clean, body }, known, listed);
    const paper = factsOf(body, definitions.attempted, dicts);
    addProbable(definitions, paper, glossary);
    const results = resultsOf(definitions.accepted), taken = new Set(definitions.accepted.keys());
    fillFromLibrary(results, taken, paper, dicts.library || {}, glossary);
    fillFromGlossary(results, taken, paper, glossary, listed);
    if (dicts.pubmed) fillFromPubMed(results, taken, paper, dicts.pubmed, definitions);
    applyOwnDefinitions(results, paper, dicts.userDefs || {});

    // Ignoring a short form ignores its singular, plural and other spellings too.
    const ignored = new Set((dicts.ignore || []).map(shortFormKey));
    return results.filter(p => !ignored.has(shortFormKey(p.abbr)));
}
