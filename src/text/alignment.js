/*
 * Do the letters of a short form fit a long form, and how well?
 *
 * This follows Schwartz & Hearst (2003): a pair is kept only if the short
 * form's letters can be found, in order, in the words of the long form. Where
 * the original takes the shortest span that contains the letters, every possible
 * span is scored here and the best one wins: a letter at the start of a word
 * scores most, a letter inside a word less, and a word that contributes no letter
 * counts against the span. So "mitochondrial inner membrane potential (MMP)"
 * keeps all four words and "Translocase of the Outer Membrane (TOM)" no longer
 * matches T to "the". The entry point is alignLongForm().
 */

// A digit in a short form may stand for a number word in the long form:
// 5HT five-helix tile, SH2 Src homology two, PIP3 ...trisphosphate,
// IC50 half maximal inhibitory concentration.
var NUMBER_WORDS = {
    1: ['one', 'first', 'mono', 'single', 'uni'],
    2: ['two', 'second', 'di', 'bi', 'double', 'dual'],
    3: ['three', 'third', 'tri'],
    4: ['four', 'fourth', 'tetra', 'quadr'],
    5: ['five', 'fifth', 'penta'],
    6: ['six', 'sixth', 'hexa'],
    7: ['seven', 'hepta'],
    8: ['eight', 'octa'],
    9: ['nine', 'nona'],
    10: ['ten', 'deca'],
    50: ['half']
};

// X stands for "cross" (DX double-crossover, XL crosslinker) or "trans".
var X_WORDS = ['cross', 'trans'];

// "in vitro", "in vivo": here "in" is part of the term (IVT, IVIS).
var LATIN_AFTER_IN = new Set(['vitro', 'vivo', 'situ', 'silico', 'utero', 'ovo', 'planta', 'cellulo']);

// Words that introduce a long form and are never its first word.
var LEADING_NOISE = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'for', 'in', 'on', 'at',
    'to', 'by', 'with', 'from', 'as', 'using', 'including', 'namely', 'such', 'its', 'their',
    'our', 'this', 'these', 'via', 'called', 'termed', 'named', 'both', 'between']);

/** The pieces of a short form that must be found in its long form. */
function shortFormUnits(sf) {
    const s = String(sf).normalize('NFC');
    const units = [];
    for (let i = 0; i < s.length;) {
        const ch = s[i];
        if (/\d/.test(ch)) {
            let j = i + 1;
            while (j < s.length && /\d/.test(s[j])) j++;
            units.push({ kind: 'number', text: s.slice(i, j) });
            i = j;
            continue;
        }
        const lower = ch.toLowerCase().replace('\u00b5', '\u03bc');
        if (GREEK_NAMES[lower]) units.push({ kind: 'greek', text: lower });
        else if (/\p{L}/u.test(ch)) units.push({ kind: 'letter', text: lower });
        i++;
    }
    return units;
}

/**
 * Split candidate long-form text into words. A bracketed group set off by
 * spaces ("TNF (Tumor Necrosis Factor) Receptor 1") is optional: its words
 * may supply letters but cost nothing when they do not, and an unused group
 * is left out of the result.
 */
function tokenizeLongForm(text) {
    const words = [];
    const re = /\S+/g;
    let m;
    while ((m = re.exec(text))) {
        words.push({ text: m[0], optional: false, group: -1 });
    }
    // Mark space-delimited bracket groups.
    let depth = 0, groupStart = -1, groups = 0;
    for (let i = 0; i < words.length; i++) {
        const w = words[i].text;
        const opens = (w.match(/[([]/g) || []).length;
        const closes = (w.match(/[)\]]/g) || []).length;
        if (depth === 0 && /^[([]/.test(w) && opens > closes) { groupStart = i; depth = opens - closes; continue; }
        if (depth === 0 && /^[([].*[)\]][,;:.]?$/.test(w) && opens === closes) {
            words[i].optional = true; words[i].group = groups++;     // "(23)", "(TNF)"
            continue;
        }
        if (depth > 0) {
            depth += opens - closes;
            if (depth <= 0) {
                depth = 0;
                if (/[)\]][,;:.]?$/.test(w)) {
                    for (let k = groupStart; k <= i; k++) { words[k].optional = true; words[k].group = groups; }
                    groups++;
                }
                groupStart = -1;
            }
        }
    }
    for (const w of words) {
        const bare = w.text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase();
        w.bare = bare;
        w.empty = bare === '';
        w.commaAfter = /[,;]$/.test(w.text);
    }
    words.forEach((w, i) => {
        // "in vitro", "in vivo": the "in" belongs to the term (IVT, IVIS).
        const latin = w.bare === 'in' && i + 1 < words.length && LATIN_AFTER_IN.has(words[i + 1].bare);
        // Quantities ("10 mM", "0.5×") are as neutral as function words.
        w.functionWord = (FUNCTION_WORDS.has(w.bare) || isQuantity(w.text)) && !latin;
        // A capitalised function word in a capitalised name may supply its
        // initial ("The Cancer Genome Atlas", "A Disintegrin And Metalloproteinase").
        w.titled = w.functionWord && /^[^\p{L}]*\p{Lu}/u.test(w.text);
        // Words that introduce a long form are never its first word.
        w.noStart = LEADING_NOISE.has(w.bare) && !latin && !w.titled;
    });
    return words;
}

/** "10", "0.5×", "25%", "mM": a number or unit, not a word of a long form. */
function isQuantity(word) {
    const w = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%×]+$/gu, '');
    return /^[\d.,]*\d(?:[a-zμµ]{1,3}|%|×)?$/i.test(w) || UNITS.has(w);
}

/** Character positions in the words where a short-form unit could match. */
function longFormChars(words) {
    const chars = [];
    words.forEach((w, wi) => {
        const t = w.text.normalize('NFC');
        for (let j = 0; j < t.length; j++) {
            const c = t[j];
            const prev = j ? t[j - 1] : ' ';
            const isLetter = /\p{L}/u.test(c);
            const partStart = /[\p{L}\p{N}]/u.test(c) && (
                j === 0 || !/[\p{L}\p{N}]/u.test(prev) ||
                (isLetter && /\p{Lu}/u.test(c) && /\p{Ll}/u.test(prev)) ||
                (isLetter && /\d/.test(prev)));
            chars.push({ c: c.toLowerCase(), word: wi, partStart, wordText: t, offset: j });
        }
        chars.push({ c: ' ', word: wi, partStart: false, wordText: t, offset: t.length });
    });
    return chars;
}

/** Every way one short-form unit can be matched in the long-form characters. */
function unitMatches(unit, chars, words) {
    const out = [];
    // A letter inside an optional bracketed group is weaker evidence than one
    // in the running text, so ties go to the running text.
    const at = (p, len, base, initial) => out.push({
        p, len, initial, word: chars[p].word,
        base: base - (words[chars[p].word].optional ? ALIGN_IN_BRACKETS : 0)
    });
    const startsWith = (p, s) => {
        const ch = chars[p];
        return ch.wordText.slice(ch.offset).toLowerCase().startsWith(s);
    };
    for (let p = 0; p < chars.length; p++) {
        const ch = chars[p];
        if (ch.c === ' ') continue;
        const fw = words[ch.word].functionWord && !words[ch.word].titled;
        if (unit.kind === 'letter' || unit.kind === 'greek') {
            if (ch.c === unit.text) {
                if (ch.partStart) at(p, 1, fw ? 0.5 : 3, !fw);
                else at(p, 1, 0, false);
            }
            if (!ch.partStart || fw) continue;
            if (unit.kind === 'greek' && startsWith(p, GREEK_NAMES[unit.text])) at(p, GREEK_NAMES[unit.text].length, 3, true);
            if (unit.text === '\u03bc' && startsWith(p, 'micro')) at(p, 5, 3, true);        // µTAS
            if (unit.text === 'x' && X_WORDS.some(x => startsWith(p, x))) at(p, 1, 2.5, true);
        } else {
            // A number: the same digits (not inside a longer number), or a
            // number word at the start of a word part.
            const n = unit.text;
            if (ch.c === n[0] && (p === 0 || !/\d/.test(chars[p - 1].c))) {
                let ok = true;
                for (let k = 1; k < n.length; k++) if (!chars[p + k] || chars[p + k].c !== n[k]) { ok = false; break; }
                if (ok && !(chars[p + n.length] && /\d/.test(chars[p + n.length].c))) at(p, n.length, ch.partStart ? 2 : 1, ch.partStart);
            }
            if (ch.partStart && !fw) {
                for (const word of NUMBER_WORDS[parseInt(n, 10)] || []) {
                    if (startsWith(p, word)) at(p, word.length, 2.5, true);
                }
            }
        }
    }
    return out;
}

var ALIGN_UNMATCHED_WORD = 2;     // a word of the long form that supplies no letter
var ALIGN_COMMA = 1;              // a comma crossed inside the long form
var ALIGN_SKIPPED_NUMBER = 0.5;   // a number of the short form with nothing to match
var ALIGN_SPAN_WORD = 0.1;        // every content word of the span: shorter spans win ties
var ALIGN_IN_BRACKETS = 0.25;     // a letter found inside an optional bracketed group

/**
 * Best alignment of a short form with long-form words.
 *
 * mode 'end'  : the long form must end at the last word (text before a
 *               bracket); where it starts is chosen by the score.
 * mode 'start': the long form must start at the first word (text after
 *               "SF =" or inside brackets); where it ends is chosen.
 * mode 'both' : the long form is exactly the given words.
 *
 * Returns null, or { longForm, quality, unmatched, words, firstWord,
 * lastWord, ... }: quality is the score per matched short-form unit (about 3
 * when every unit starts a word), unmatched the number of content words that
 * supply no letter, words the number of content words in the long form.
 */
function alignLongForm(sf, text, mode) {
    const base = singularShortForm(sf) || sf;
    const allUnits = shortFormUnits(base);
    if (!allUnits.some(u => u.kind !== 'number')) return null;
    const words = tokenizeLongForm(text);
    if (!words.length) return null;
    const chars = longFormChars(words);

    // Prefix sums: content words and commas up to each word index.
    const content = [0], commas = [0];
    words.forEach((w, i) => {
        content.push(content[i] + (w.optional || w.functionWord || w.empty ? 0 : 1));
        commas.push(commas[i] + (w.commaAfter && !w.optional ? 1 : 0));
    });
    const contentBetween = (a, b) => b > a + 1 ? content[b] - content[a + 1] : 0;   // words strictly between
    const commasBetween = (a, b) => b > a ? commas[b] - commas[a] : 0;              // commas after words a..b-1

    // Number units may go unmatched (IC50 -> inhibitory concentration).
    const numberIdx = allUnits.length - allUnits.filter(u => u.kind === 'number').length >= 2
        ? allUnits.map((u, i) => u.kind === 'number' ? i : -1).filter(i => i >= 0) : [];
    let best = null;
    for (let mask = 0; mask < (1 << Math.min(numberIdx.length, 3)); mask++) {
        const skipped = new Set(numberIdx.filter((_, k) => mask & (1 << k)));
        const units = allUnits.filter((_, i) => !skipped.has(i));
        const r = alignUnits(units, words, chars, mode, content, contentBetween, commasBetween);
        if (!r) continue;
        r.score -= ALIGN_SKIPPED_NUMBER * skipped.size;
        // Quality is measured over the units that were matched.
        r.units = units.length;
        if (!best || r.score > best.score) best = r;
    }
    if (!best) return null;
    best.quality = best.score / best.units;
    best.longForm = renderLongForm(words, best);
    if (!best.longForm) return null;
    return best;
}

function alignUnits(units, words, chars, mode, content, contentBetween, commasBetween) {
    const n = units.length;
    if (!n) return null;
    const lastWord = words.length - 1;
    const matches = units.map(u => unitMatches(u, chars, words));
    if (matches.some(m => !m.length)) return null;
    // score[k][j]: best score with unit k at its j-th match; from[k][j]: predecessor.
    const score = [], from = [];
    for (let k = 0; k < n; k++) {
        score.push(new Array(matches[k].length).fill(-Infinity));
        from.push(new Array(matches[k].length).fill(-1));
    }
    matches[0].forEach((m, j) => {
        // The long form starts at the word of the first unit, at its start.
        if (!m.initial && !(chars[m.p].partStart && units[0].kind !== 'letter')) return;
        if (words[m.word].noStart || words[m.word].optional) return;
        // In 'start' and 'both' modes nothing but function words may precede it.
        if (mode !== 'end' && content[m.word] > 0) return;
        score[0][j] = m.base;
        if (mode === 'end') score[0][j] -= ALIGN_SPAN_WORD * (content[lastWord + 1] - content[m.word]);
    });
    for (let k = 1; k < n; k++) {
        for (let j = 0; j < matches[k].length; j++) {
            const b = matches[k][j];
            for (let i = 0; i < matches[k - 1].length; i++) {
                const prev = score[k - 1][i];
                if (prev === -Infinity) continue;
                const a = matches[k - 1][i];
                if (b.p < a.p + a.len) continue;
                let s = b.base;
                // A letter inside a word: worth something when it continues
                // the previous letter (DNA from "DNA"), a little when it is in
                // the same word (phosphoenolpyruvate PEP). A new word that
                // supplies only an inner letter counts as contributing nothing
                // ("medium containing" for Met).
                if (!chars[b.p].partStart) {
                    if (b.word !== a.word) s -= ALIGN_UNMATCHED_WORD;
                    else s += b.p === a.p + a.len ? 1.5 : 0.5;
                }
                s -= ALIGN_UNMATCHED_WORD * contentBetween(a.word, b.word);
                s -= ALIGN_COMMA * commasBetween(a.word, b.word);
                if (prev + s > score[k][j]) { score[k][j] = prev + s; from[k][j] = i; }
            }
        }
    }
    let bestJ = -1, bestScore = -Infinity, bestEnd = lastWord;
    matches[n - 1].forEach((m, j) => {
        if (score[n - 1][j] === -Infinity) return;
        let end = lastWord, s = score[n - 1][j];
        if (mode === 'start') {
            // The long form may stop after its last matched word; dropping the
            // words beyond it costs a little, so a longer good span still wins.
            end = m.word;
            s -= 0.25 * contentBetween(m.word, lastWord + 1) + ALIGN_SPAN_WORD * content[m.word + 1];
        } else {
            s -= ALIGN_UNMATCHED_WORD * contentBetween(m.word, lastWord + 1);
            s -= ALIGN_COMMA * commasBetween(m.word, lastWord);
        }
        if (s > bestScore) { bestScore = s; bestJ = j; bestEnd = end; }
    });
    if (bestJ < 0) return null;
    // Walk back to recover the matched words.
    const used = new Set(), touched = new Set(), usedGroups = new Set();
    let firstWord = 0, firstOffset = 0, j = bestJ;
    for (let k = n - 1; k >= 0; k--) {
        const m = matches[k][j];
        touched.add(m.word);
        if (chars[m.p].partStart) used.add(m.word);
        if (words[m.word].group >= 0) usedGroups.add(words[m.word].group);
        firstWord = m.word;
        firstOffset = chars[m.p].offset;
        j = from[k][j];
    }
    let unmatched = 0, total = 0;
    for (let w = firstWord; w <= bestEnd; w++) {
        const wd = words[w];
        if ((wd.optional && !usedGroups.has(wd.group)) || wd.functionWord || wd.empty) continue;
        total++;
        if (!used.has(w)) unmatched++;
    }
    return { score: bestScore, firstWord, lastWord: bestEnd, unmatched, words: total, usedGroups, touched, firstOffset };
}

/** The long form as written, without unused bracket groups or edge noise. */
function renderLongForm(words, { firstWord: first, lastWord: last, usedGroups, touched, firstOffset }) {
    // Trailing words that supply nothing and mean nothing on their own (page
    // and line numbers, "of") are not part of the long form.
    while (last > first && (words[last].functionWord || words[last].empty) && !touched.has(last)) last--;
    const parts = [];
    for (let i = first; i <= last; i++) {
        const w = words[i];
        if (w.optional && !usedGroups.has(w.group)) continue;
        // An affiliation mark glued to the first word: "1Interdisciplinary", "dInstitut".
        if (i === first && firstOffset > 0 && /^(?:\d+|\p{Ll})$/u.test(w.text.slice(0, firstOffset)) &&
            /^\p{Lu}\p{Ll}{4}/u.test(w.text.slice(firstOffset))) {
            parts.push(w.text.slice(firstOffset));
            continue;
        }
        parts.push(w.text);
    }
    let out = parts.join(' ');
    // Quotes and trailing punctuation are typography, not part of the term.
    out = out.replace(/^[\s"“”‘’'«»,;:=]+|[\s"“”‘’'«»,;:.=]+$/g, '');
    // Unbalanced brackets at the edges: "(Tumor Necrosis" -> "Tumor Necrosis".
    const opens = (out.match(/[([]/g) || []).length, closes = (out.match(/[)\]]/g) || []).length;
    if (opens > closes) out = out.replace(/^[([]\s*/, '');
    if (closes > opens) out = out.replace(/\s*[)\]]$/, '');
    return out.trim();
}
