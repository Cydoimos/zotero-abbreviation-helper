/*
 * A paper's text, made ready: without page headers and the reference list, as
 * pages, and as counted words.
 */

// Features of a bibliography entry. A line dense in them is part of a
// reference list (or a running header such as "eLife 2022;11:e81856. DOI:").
var CITATION_FEATURES = [
    /\b\d{1,4}\s*[,:]\s*(?:\d{1,5}\s*[\u2013\u2014-]\s*)?\d{1,6}\s*\(\s*(?:19|20)\d{2}[a-z]?\s*\)/g,
    /\(\s*(?:19|20)\d{2}[a-z]?\s*\)\s*[A-Z]/g,
    /\b(?:19|20)\d{2}[a-z]?\s*[;,]\s*\d{1,4}\s*(?:\(\s*[\w-]+\s*\))?\s*[:,]\s*\w*\d+/g,
    /\b\d{1,4}\s*\(\s*[\w\u2013-]{1,6}\s*\)\s*:\s*[e\d]/g,
    /\bdoi\b|\bhttps?:\/\/doi\.org|\bPMID\b|\[CrossRef\]|\[PubMed\]|\[Google Scholar\]/gi,
    /\b\p{Lu}[\p{L}'’-]+,\s(?:\p{Lu}\.[\s-]?){1,3}(?=[,&]|\s(?:&|and)\s)/gu,
    /\b\p{Lu}[\p{L}'’-]+\s\p{Lu}{1,3}(?:,\s|\s\(|\.\s)(?=\p{Lu})/gu,
    /\bet al\.\s*(?:\(\s*)?(?:19|20)\d{2}/g
];

function isReferenceLine(line) {
    let n = 0;
    for (const re of CITATION_FEATURES) {
        re.lastIndex = 0;
        const m = line.match(re);
        if (m) n += m.length;
    }
    return n >= 2 && n * 400 >= line.length;
}

// Put where text was removed (reference lines): long forms never cross it.
var BREAK = '\u2029';

/**
 * Running headers and footers ("ACCEPTED MANUSCRIPT", "Page 3 of 12") sit
 * next to page breaks (form feeds) and interrupt sentences that run across
 * pages. A line (up to a long licence footer) found near three or more page
 * breaks is one. Returns the indices of those lines.
 */
function runningHeaderLines(lines) {
    const NEAR = 4;                     // non-empty lines on either side of a break
    const shape = l => l.replace(/\f/g, '').trim().replace(/\d+/g, '#');
    const filled = [];
    lines.forEach((l, i) => { if (l.trim()) filled.push(i); });
    const near = new Set();
    filled.forEach((i, k) => {
        if (!lines[i].includes('\f')) return;
        for (let d = Math.max(0, k - NEAR); d <= Math.min(filled.length - 1, k + NEAR); d++) near.add(filled[d]);
    });
    const count = new Map();
    for (const i of near) count.set(shape(lines[i]), (count.get(shape(lines[i])) || 0) + 1);
    const headers = new Set();
    for (const i of near) {
        const s = shape(lines[i]);
        if (s && s.length <= 250 && count.get(s) >= 3) headers.add(i);
    }
    return headers;
}

/** The lines without running headers; a removed line keeps its page break. */
function dropRunningHeaders(lines) {
    const headers = runningHeaderLines(lines);
    return lines.flatMap((l, i) => !headers.has(i) ? [l] : l.includes('\f') ? ['\f'] : []);
}

/**
 * Undo extraction artefacts: soft hyphens, odd spaces, ligatures, and running
 * page headers. Expects the text with a form feed between pages, as Zotero's
 * PDF worker returns it.
 */
function cleanText(text) {
    const cleaned = fixCharacters(text);
    // Page breaks (form feeds) locate the headers. Then the blank lines around
    // a page break are dropped, since a list or paragraph continues on the
    // next page, and the break itself becomes a space.
    const out = [];
    let gap = [], gapHasBreak = false;
    for (const line of dropRunningHeaders(cleaned.split('\n'))) {
        if (!line.replace(/\f/g, '').trim()) {
            gap.push(line);
            gapHasBreak = gapHasBreak || line.includes('\f');
            continue;
        }
        // Three blank lines say as much as thousands, and are read faster.
        if (!gapHasBreak && !line.includes('\f')) out.push(...gap.slice(0, 3));
        gap = [];
        gapHasBreak = false;
        out.push(line);
    }
    return out.join('\n').replace(/\f/g, ' ');
}

/**
 * Drop bibliography lines, leaving a BREAK where they were. The rest of the
 * paper is kept: Methods sections often come after the reference list.
 */
function dropReferences(text) {
    const lines = text.split('\n');
    const kind = lines.map(l => l.length < 40 ? null : isReferenceLine(l));
    // A run of short lines (headings, page numbers) belongs to the references
    // when the lines before and after it do.
    for (let i = 0; i < lines.length; i++) {
        if (kind[i] !== null) continue;
        let end = i;
        while (end < lines.length && kind[end] === null) end++;
        kind.fill(i > 0 && end < lines.length && kind[i - 1] && kind[end], i, end);
        i = end;
    }
    const out = [];
    for (let i = 0; i < lines.length; i++) {
        if (!kind[i]) out.push(lines[i]);
        else if (out[out.length - 1] !== BREAK) out.push(BREAK);
    }
    return out.join('\n');
}

/**
 * How often each word-like token occurs, computed once per paper: `alone`
 * counts tokens as written, `inCompounds` the runs of parts inside compounds
 * ("LC-MS/MS" contains LC-MS and MS, "ATP-dependent" contains ATP). A
 * compound is not split when it is an abbreviation in its own right
 * ("SDS-PAGE"), or when it contains one the paper defines itself
 * ("6HBC-PBS-mature"): its parts may mean something else there, and the
 * paper's own definition already explains them.
 */
function countTokens(text, isAbbreviation, isDefinedHere) {
    const alone = new Map(), inCompounds = new Map();
    const bump = (map, t) => map.set(t, (map.get(t) || 0) + 1);
    const re = /[\p{L}\p{N}](?:[\p{L}\p{N}\p{M}'\u2019\u2032]|[-\u2010\u2011/.](?=[\p{L}\p{N}]))*/gu;
    let m;
    while ((m = re.exec(text))) {
        const token = m[0];
        bump(alone, token);
        const parts = token.split(/([-\u2010\u2011/'\u2019\u2032])/);
        if (parts.length < 3 || parts.length > 11) continue;
        // Every run of parts: single parts ("ATP") and multi-part runs ("LC-MS").
        const pieces = [], multi = [];
        for (let i = 0; i < parts.length; i += 2) {
            for (let j = i; j < parts.length; j += 2) {
                const piece = parts.slice(i, j + 1).join('');
                pieces.push(piece);
                if (j > i) multi.push(piece);
            }
        }
        if (isAbbreviation(token) || multi.some(isDefinedHere)) continue;
        for (const piece of pieces) if (piece && piece !== token) bump(inCompounds, piece);
    }
    return { alone, inCompounds };
}

/**
 * The text of each page (index 0 is the PDF's first page), cleaned as for
 * detection: running headers and footers removed, all whitespace single
 * spaces. A word broken over two lines keeps its hyphen. The last text's pages
 * are kept: one word after another is looked up in the same paper.
 */
function pageTexts(text) {
    if (lastPages.text === text) return lastPages.pages;
    const lines = fixCharacters(text).split('\n');
    const headers = runningHeaderLines(lines);
    // A header line goes, but its page breaks stay, so page numbers hold.
    const pages = lines.map((l, i) => headers.has(i) ? l.replace(/[^\f]/g, '') : l).join('\n')
        .split('\f')
        .map(page => page.replace(/-\n(?=\p{Ll})/gu, '-').replace(/\s+/g, ' ').trim());
    lastPages = { text, pages };
    return pages;
}

var lastPages = { text: null, pages: [] };
