/*
 * Every place in a paper that may define a short form:
 *
 *   forward   long form (SF)       long form [SF]     long form (SF, Fig. 2)
 *   inside    (long form, SF)      (a long form; SF)
 *   reverse   SF (long form)
 *   phrase    long form, hereafter SF      ... abbreviated as SF
 *   key       SF = long form       (table footnotes)
 *   list      Abbreviations: SF, long form; SF, long form ...
 *
 * Each finder calls add(sf, text, mode, kind, position) for what it sees. Whether
 * that is a definition is decided in definitions.js.
 */

var LEAD_IN = /^(?:i\.?\s?e\.?|hereafter(?:\s+(?:referred\s+to\s+as|called|termed|named|abbreviated(?:\s+as)?))?|henceforth(?:\s+(?:referred\s+to\s+as|called))?|abbreviated(?:\s+as)?|abbr\.|referred\s+to\s+as|termed|called|named|known\s+as|denoted(?:\s+(?:as|by))?|or|also|short\s+for)\s*[,:]?\s+/i;
var PHRASE_LINK = /(?:,\s+or(?=\s)|(?:,\s*)?\b(?:hereafter(?:\s+(?:referred\s+to\s+as|called|termed|named|abbreviated(?:\s+as)?))?|henceforth(?:\s+(?:referred\s+to\s+as|called))?|abbreviated(?:\s+as)?|referred\s+to\s+as|termed|denoted\s+(?:as|by)))\s+["“‘']?([\p{L}\p{N}][\p{L}\p{N}\-\u2010\u2011/.]{0,18}[\p{L}\p{N}])["”’']?/giu;

/**
 * The text a long form may come from, ending at `end`: back to the start of
 * the sentence, clause, enclosing bracket or removed region.
 */
function windowBefore(text, end) {
    let w = text.slice(Math.max(0, end - 260), end);
    // Never across a removed region.
    w = w.slice(w.lastIndexOf(BREAK) + 1);
    // Clause and sentence boundaries. A full stop after a capital letter or a
    // known abbreviation ("E. coli", "et al.", "Fig.") is not a boundary.
    let cut = -1;
    const re = /([\p{L}\p{N})\]"”’%]+)([.!?;]|:)\s+/gu;
    let m;
    while ((m = re.exec(w))) {
        const word = m[1];
        if (m[2] === '.' && (/^\p{Lu}$/u.test(word) || /^(?:al|Fig|Figs|e\.g|i\.e|vs|cf|approx|ref|refs|Ref|Eq|Eqs|no|No|Dr|Prof|St|sp|spp|var|ca|Inc|Ltd|Co|Corp|vol|Vol|pp)$/.test(word))) continue;
        cut = m.index + m[0].length;
    }
    if (cut >= 0) w = w.slice(cut);
    // Inside an enclosing bracket, stop at its opening.
    let depth = 0;
    for (let i = w.length - 1; i >= 0; i--) {
        const c = w[i];
        if (c === ')' || c === ']') depth++;
        else if (c === '(' || c === '[') {
            if (depth === 0) return w.slice(i + 1);
            depth--;
        }
    }
    return w;
}

/** Bracket groups with their contents, innermost included; nesting tracked. */
function bracketGroups(text) {
    const groups = [], stack = [];
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '(' || c === '[') stack.push(i);
        else if (c === ')' || c === ']') {
            if (!stack.length) continue;
            const open = stack.pop();
            if (i - open - 1 <= 220) groups.push({ open, close: i, content: text.slice(open + 1, i) });
        } else if (c === BREAK || c === '\n' && stack.length > 3) stack.length = 0;
    }
    return groups.sort((a, b) => a.open - b.open);
}

/** Bracket content without a lead-in ("i.e.", "hereafter"), split at ";" and ", ". */
function splitBracketContent(content) {
    const c = content.replace(/\s+/g, ' ').trim().replace(LEAD_IN, '');
    const parts = c.split(/\s*;\s*|,\s+/).map(s => s.trim()).filter(Boolean);
    return { whole: c, parts };
}

// Brackets that give examples or point elsewhere define nothing: "(e.g., CD8, CD25)".
var NOT_A_DEFINITION = /^\s*(?:e\.?\s?g\.?|for\s+example|such\s+as|see|cf\.?|compare|including)[\s,:]/i;

/**
 * Brackets that belong to an equation rather than to a sentence:
 *   - right after an operator, "exp(−t/τ) × (ER)", or after an operator and
 *     a symbol, "y = 1 + s (DFE)". That operator must stand on its own: the
 *     plus of "Na+ ion (NI)" and "CD4+ T (CDT)" is part of a name;
 *   - glued to a symbol of one to three letters, a variable or a function
 *     applied to an argument or subscript: "P(AB)", "E(HOMO)", "S(KL)",
 *     "D(RD)", "ln(KD)". A hyphenated name ("anti-CD3(OKT3)") is not a symbol.
 * Returns 'operator', 'symbol' or ''.
 */
function mathBracket(text, open) {
    const before = text.slice(Math.max(0, open - 12), open);
    if (/[=+\u2212\u00d7\u00b7\u00f7*\/^<>\u2264\u2265\u2248\u221d\u2211\u220f\u222b]\s*$/.test(before)) return 'operator';
    if (/\s[=+\u2212\u00d7\u00b7\u00f7*<>\u2264\u2265\u2248\u221d]\s+\p{L}[\p{L}\p{N}]{0,2}['\u2032]?\s+$/u.test(before)) return 'operator';
    if (/(?:^|[^\p{L}\p{N}\-\u2010\u2011.])\p{L}[\p{L}\p{N}]{0,2}['\u2032]?$/u.test(before)) return 'symbol';
    return '';
}

/** Candidate definitions from brackets: forward, inside and reverse. */
function bracketCandidates(text, add) {
    for (const g of bracketGroups(text)) {
        if (NOT_A_DEFINITION.test(g.content)) continue;
        const { whole, parts } = splitBracketContent(g.content);
        if (!whole || !parts.length) continue;      // "(;)"
        const math = mathBracket(text, g.open);
        if (math === 'operator') continue;
        const first = parts[0], last = parts[parts.length - 1];
        // forward: long form (SF) / (SF, Fig. 1) / (MgAl2O4, PS) / (SF: ...)
        // "(SF: 20 mM Tris, ...)" gives the composition after the short form.
        const forward = new Set([whole, first, first.split(/:\s/)[0]]);
        if (parts.length > 1) forward.add(last);
        let window = null;
        // A symbol's argument or subscript defines nothing; "SF(long form)"
        // with the space lost in extraction is still read below.
        if (math === 'symbol') forward.clear();
        for (const sf of forward) {
            if (!looksLikeShortForm(sf)) continue;
            if (window === null) window = windowBefore(text, g.open);
            add(sf, window, 'end', 'forward', g.open, whole);
        }
        // inside: (long form, SF)
        if (!math && parts.length > 1 && looksLikeShortForm(last)) {
            const lf = parts.slice(0, -1).join(', ').replace(LEAD_IN, '');
            if (/\p{L}{3}/u.test(lf)) add(last, lf, 'both', 'inside', g.open);
        }
        // reverse: SF (long form)
        const before = text.slice(Math.max(0, g.open - 24), g.open);
        const tok = /(?:^|[\s(\[,;:])([\p{L}\p{N}][\p{L}\p{N}\-\u2010\u2011/.]*[\p{L}\p{N}])\s?$/u.exec(before);
        if (tok && looksLikeShortForm(tok[1]) && !looksLikeShortForm(whole) && /\p{L}{3}/u.test(whole)) {
            add(tok[1], whole, 'both', 'reverse', g.open);
            if (parts.length > 1 && first !== whole) add(tok[1], first, 'both', 'reverse', g.open);
        }
    }
}

/** "long form, hereafter SF", "... abbreviated as SF", "... termed SF", "..., or SF". */
function phraseCandidates(text, add) {
    PHRASE_LINK.lastIndex = 0;
    let m;
    while ((m = PHRASE_LINK.exec(text))) {
        const sf = m[1].replace(/\.$/, '');
        if (!looksLikeShortForm(sf)) continue;
        add(sf, windowBefore(text, m.index), 'end', 'phrase', m.index);
    }
}

/** Table and figure keys: "SF = long form" (", SF = ...", "SF = ...; "). */
function keyCandidates(text, add) {
    const re = /(?:^|[\s(;,.])([\p{L}\p{N}][\p{L}\p{N}\-\u2010\u2011/]{0,18}[\p{L}\p{N}])\s?=\s?(?=\p{L})/gu;
    let m;
    while ((m = re.exec(text))) {
        const sf = m[1];
        if (!looksLikeShortForm(sf)) continue;
        const from = m.index + m[0].length;
        let lf = text.slice(from, from + 160);
        const stop = lf.search(/[;\n\u2029]|\.\s|,\s?[\p{L}\p{N}][\p{L}\p{N}\-/]{0,18}\s?=|\s[\p{L}\p{N}][\p{L}\p{N}\-/]{0,18}\s=/u);
        if (stop >= 0) lf = lf.slice(0, stop);
        if (/\p{L}{3}/u.test(lf)) add(sf, lf, 'start', 'key', m.index);
    }
}

// "Abbreviations:" anywhere, or an "Abbreviations" heading at the start of a line.
var LIST_HEADER = /(?:^|\n)[ \t]*(?:Table\s+\d+\s*[|.:]\s*)?(?:(?:the\s+)?list\s+of\s+abbreviations|(?:non-?standard\s+)?abbreviations?(?![a-z])(?:\s+and\s+(?:acronyms|symbols))?(?:\s+used)?)[ \t]*[:.\-\u2013\u2014]?[ \t]*\n?[ \t]*(?=\S)|\b(?:abbreviations?|abbreviation\s+key)(?:\s+used(?:\s+in\s+this\s+(?:paper|study|article|work))?(?:\s+are)?)?[ \t]*:[ \t]*/gi;

var LIST_END = /\n[ \t]*\n|[\u0000-\u0008\u000B\u000C\u000E-\u001F\u2029]|\u00a9|www\.|https?:\/\/|\b(?:METHODS|RESULTS|INTRODUCTION|DISCUSSION|References|Declarations|Supplementary\s+Information)\b/;

function splitAbbreviationEntries(block) {
    // Journals use several layouts for an abbreviation list:
    //   "BA, bile acids; CHD, coronary heart disease"      (comma)
    //   "TE: Trolox equivalent; SNP: sodium nitroprusside"  (colon)
    //   "AAV adeno-associated virus, Ab Antibody"           (space)
    //   "circRNAs Circular RNAs\nRBPs RNA-binding proteins" (one per line)
    // Every layout is parsed and the one with the most entries wins. A list
    // is contiguous: reading stops where two chunks in a row are not entries,
    // or after an entry that runs on into prose (it is trimmed later).
    const text = String(block || '').trim();
    if (!text) return [];
    const clean = v => String(v || '').replace(/\s+/g, ' ').replace(/^[\s,;:.]+|[\s,;:.]+$/g, '').trim();
    const isEntry = (abbr, term) => looksLikeShortForm(abbr, true) && term.length >= 2 && /\p{L}{2}/u.test(term);
    const entry = (abbr, term) => isEntry(abbr, term) ? [{ abbr, term }] : [];
    // "SF, long form" or "SF: long form" (several colon entries may share a chunk).
    const delimited = chunk => {
        const ci = chunk.indexOf(':'), mi = chunk.indexOf(',');
        if (ci !== -1 && (mi === -1 || ci < mi)) {
            const re = /(?:^|\s)([\p{L}\p{N}Α-ω][\p{L}\p{N}\-\u2010-\u2015/.]{0,23})\s*:\s*/gu;
            const marks = [];
            let m;
            while ((m = re.exec(chunk))) marks.push({ abbr: m[1], start: m.index, end: re.lastIndex });
            return marks.flatMap((mk, i) =>
                entry(mk.abbr, clean(chunk.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : chunk.length))));
        }
        return mi === -1 ? [] : entry(chunk.slice(0, mi).trim(), clean(chunk.slice(mi + 1)));
    };
    // "SF long form": with nothing between them, the letters have to agree,
    // or prose and every line of a contents page would be entries ("PCR and
    // blotting"). Between commas, it is enough that most of the list does
    // ("AMED Japan Agency for Medical Research and Development").
    // Nothing this long is an entry, and aligning it would take seconds.
    const fit = (abbr, term) => term.length > 400 ? 0 : (alignLongForm(abbr, term, 'start') || { quality: 0 }).quality;
    const mostlyFit = list => list.filter(e => fit(e.abbr, e.term) >= 1).length * 2 >= list.length ? list : [];
    const spaced = chunk => {
        const c = chunk.replace(/\s+/g, ' ');
        const sp = c.indexOf(' ');
        if (sp < 1) return [];
        const abbr = c.slice(0, sp).replace(/[,:]$/, ''), term = clean(c.slice(sp + 1));
        return /\p{L}{3}/u.test(term) ? entry(abbr, term) : [];
    };
    const spacedFit = line => spaced(line).filter(e => fit(e.abbr, e.term) >= 1);
    // One entry per line, where a long one may run on into the next line
    // ("DdRp DNA-dependent" / "RNA polymerase").
    const perLine = () => {
        const out = [], lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);
        let misses = 0;
        for (let i = 0; i < lines.length && misses < 2; i++) {
            const alone = spacedFit(lines[i]);
            const joined = i + 1 < lines.length && !spacedFit(lines[i + 1]).length ? spacedFit(lines[i] + ' ' + lines[i + 1]) : [];
            const better = joined.length && (!alone.length || fit(joined[0].abbr, joined[0].term) > fit(alone[0].abbr, alone[0].term));
            const found = better ? joined : alone;
            if (better) i++;
            if (found.length) misses = 0;
            else if (out.length) misses++;
            out.push(...found);
            if (found.length && lines[i].length > 200) break;
        }
        return out;
    };
    const read = (separator, parse) => {
        const out = [];
        let misses = 0;
        for (const raw of text.split(separator)) {
            const chunk = raw.trim();
            if (!chunk) continue;
            const found = parse(chunk);
            if (found.length) {
                out.push(...found);
                misses = 0;
                if (chunk.length > 200) break;
            } else if (out.length && ++misses >= 2) break;
        }
        return out;
    };
    const layouts = [
        read(/;+/, delimited), read(/,\s*(?=[\p{Lu}\p{N}])/u, delimited),
        mostlyFit(read(/,\s*(?=[\p{L}\p{N}])/u, spaced)), mostlyFit(read(/;+/, spaced)), perLine()
    ];
    return layouts.reduce((best, l) => l.length > best.length ? l : best, []);
}

/** Bound a long form taken from a list, where it follows the short form. */
function trimListLongForm(abbr, term) {
    let t = String(term || '').replace(/\s+/g, ' ').trim();
    const sentence = t.search(/\.\s+[\p{Lu}“"(\[]/u);
    if (sentence > 0) t = t.slice(0, sentence);
    t = t.replace(/\.\s+\d{1,4}$/, '');         // the page number after a list
    t = t.replace(/\s*\[\d+(?:\s*[,\u2013-]\s*\d+)*\]\s*$/, '').replace(/\s*\([^)]{8,}\)\s*$/, '').trim();
    // A run-on into body text: when the short form aligns with the start and
    // more than two words follow its last aligned word, cut there. One or two
    // ("... sulfonic acid", "... Triton X100") belong to the term.
    const aligned = alignLongForm(abbr, t, 'start');
    if (aligned && aligned.quality >= 1.5) {
        const words = t.split(/\s+/);
        if (words.length - (aligned.lastWord + 1) > 2) t = words.slice(0, aligned.lastWord + 1).join(' ');
    }
    const units = (String(abbr).match(/[\p{L}\p{N}]/gu) || []).length;
    const maxWords = Math.max(6, Math.min(units + 5, units * 2));
    const words = t.split(/\s+/);
    if (words.length > maxWords) t = words.slice(0, maxWords).join(' ');
    if (t.length > 120) t = t.slice(0, 120);
    return t.replace(/[\s,;:]+$/, '').replace(/\s+(?:and|or|of|the|a|an|to|in|for|with|all)$/i, '').trim();
}

/** Entries of explicit abbreviation lists ("Abbreviations: ..."). */
function listCandidates(text, add) {
    LIST_HEADER.lastIndex = 0;
    let m;
    while ((m = LIST_HEADER.exec(text))) {
        const rest = text.slice(LIST_HEADER.lastIndex, LIST_HEADER.lastIndex + 6000);
        const endAt = rest.search(LIST_END);
        const block = (endAt >= 0 ? rest.slice(0, endAt) : rest).replace(/\b\d{2,4}\s*$/, '');
        const entries = splitAbbreviationEntries(block);
        if (entries.length < 2) continue;       // a list has more than one entry
        for (const e of entries) {
            const lf = trimListLongForm(e.abbr, e.term);
            if (!lf) continue;
            // "but", "with", "who": prose read as a list. A lowercase short
            // form must align with its long form to count.
            if (!/[\p{Lu}\d]/u.test(e.abbr)) {
                const a = alignLongForm(e.abbr, lf, 'start');
                if (!a || a.quality < 1) continue;
            }
            add(e.abbr, lf, null, 'list', m.index);
        }
    }
}

// Runs of key entries under tables and in figure legends (inlineKeyCandidates).
var KEY_SF = '[\\p{L}\\p{N}][\\p{L}\\p{N}\\-\\u2010\\u2011/]{0,15}[\\p{L}\\p{N}]?';

var KEY_RUNS = [
    // "SF, long form; SF, long form"
    { re: new RegExp('(?:^|[.;:]\\s|\\n)((?:' + KEY_SF + ',\\s[^;,\\n]{3,80}?;\\s)+' + KEY_SF + ',\\s[^;\\n]{3,80}?)(?=[.;\\n]|$)', 'gu'),
      entries: /;\s/, link: ', ' },
    // "SF: long form, SF: long form" (or with ";")
    { re: new RegExp('(?:^|[.;(]\\s?|\\n)((?:' + KEY_SF + ':\\s[^;,:\\n]{3,80}?[;,]\\s)+' + KEY_SF + ':\\s[^;:\\n]{3,80}?)(?=[.;)\\n]|$)', 'gu'),
      entries: /[;,]\s(?=[\p{L}\p{N}][^\s:]{0,17}:\s)/u, link: ': ' }
];

/**
 * A run of key entries without a heading, as under tables and in figure
 * legends: "INS, insertions; DEL, deletions; CNV, copy-number variants" or
 * "Bsu: Bacillus subtilis, Mtu: Mycobacterium tuberculosis".
 */
function inlineKeyCandidates(text, add) {
    for (const { re, entries, link } of KEY_RUNS) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(text))) {
            for (const entry of m[1].split(entries)) {
                const at = entry.indexOf(link);
                if (at < 1) continue;
                const sf = entry.slice(0, at).trim(), lf = entry.slice(at + link.length).trim();
                if (looksLikeShortForm(sf)) add(sf, lf, 'start', 'key', m.index);
            }
        }
    }
}
