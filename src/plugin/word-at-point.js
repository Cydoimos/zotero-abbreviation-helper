/*
 * The word under the pointer, as it is written on the page.
 */

Object.assign(AbbreviationHelper, {
    // Where the word under the pointer is drawn, and where the pointer is in
    // the text around it, { text, at } (see _wordAtPoint).
    _wordBox: null,
    _wordPlace: null,

    /**
     * The word under (x, y) in a reader page, or ''. Of several names in one
     * word ("CD4/CD8", "EGFR-TKI") it is the one under the pointer, unless the
     * whole word means something itself ("LC-MS/MS"). Short forms with a space
     * or a sign ("Pol II") are read as one. Where the word is drawn is left in
     * _wordBox, for placing its tooltip, and where in which text the pointer
     * is in _wordPlace, for the words around it.
     */
    _wordAtPoint(doc, x, y) {
        this._wordBox = this._wordPlace = null;
        const WORD_CHAR = new RegExp('[' + WORD_SIGNS + ']', 'u');
        const WORDS = new RegExp(WORD_CHAR.source + '+', 'gu');

        // Is (x, y) on the rendered text from start to end? Text layers can
        // return the nearest text even over blank space, so every word is
        // checked against where it is drawn. A few pixels of tolerance absorb
        // text-layer rounding; `exact` drops it when choosing between neighbours.
        const isUnder = (node, start, end, exact) => {
            const padX = exact ? 0 : 3, padY = exact ? 0 : 4;
            try {
                const range = doc.createRange();
                range.setStart(node, start);
                range.setEnd(node, end);
                for (const r of range.getClientRects()) {
                    if (x >= r.left - padX && x <= r.right + padX && y >= r.top - padY && y <= r.bottom + padY) return r;
                }
            } catch (e) {}
            return null;
        };
        // The word around a character offset in a text node.
        const wordAt = (node, offset) => {
            const text = node.nodeValue || '';
            let start = Math.max(0, Math.min(offset, text.length)), end = start;
            while (start > 0 && WORD_CHAR.test(text[start - 1])) start--;
            while (end < text.length && WORD_CHAR.test(text[end])) end++;
            const at = Math.min(Math.max(offset, start), end);
            this._wordPlace = { text, at };
            // Narrow the word to a stretch of it, and its place with it.
            const take = (from, to) => {
                if (from >= to) return;
                this._wordBox = isUnder(node, from, to) || this._boxOf(doc, node, from, to) || this._wordBox;
                start = from;
                end = to;
            };
            // Narrow it to what stands between two of these signs.
            const between = (signs) => {
                let from = start, to = end;
                for (const m of text.slice(start, end).matchAll(signs)) {
                    const i = start + m.index;
                    if (i >= at) { to = i; break; }
                    from = i + 1;
                }
                take(from, to);
            };

            // "Pol II", "3'UTR": the pointer may be on either piece, or on the
            // rest of a compound ("Pol II-dependent") that explains nothing.
            for (const { key, re } of this._signedForms) {
                re.lastIndex = 0;
                let m;
                while ((m = re.exec(text)) && m.index <= end) {
                    const to = m.index + m[0].length;
                    const on = offset >= m.index && offset <= to;
                    if (!on && (to <= start || this._lookupHover(text.slice(start, end)))) continue;
                    if (!isUnder(node, Math.min(start, m.index), Math.max(end, to))) continue;
                    this._wordBox = isUnder(node, m.index, to) || this._boxOf(doc, node, m.index, to);
                    return key;
                }
            }

            const box = start < end ? isUnder(node, start, end) : null;
            if (!box) return '';
            this._wordBox = box;
            // Some signs put words side by side rather than make one of them:
            // a slash, a dash between clauses ("EVs—which"), and a minus that
            // says negative ("CD45−CD31", "Atg5−/−").
            const now = () => text.slice(start, end);
            if (now().includes('//')) return now();
            if (now().includes('/') && !this._lookupWhole(now())) between(/\//g);
            if (!this._entryFor(this._trimToken(now()))) between(/—/g);
            if (!this._lookupWhole(now())) between(/−(?=\p{Lu}|$)/gu);
            if (this._lookupWhole(now())) return now();

            // A full stop does so too, unless it is inside a name ("Arg3.1").
            let parts = this._partsOf(now());
            if (parts.length && now().includes('.') && !parts.some(p => p.text.includes('.'))) {
                between(/\./g);
                parts = this._lookupWhole(now()) ? [] : this._partsOf(now());
            }
            if (parts.length > 1) {
                const off = p => Math.max(start + p.start - at, at - (start + p.end), 0);
                const near = parts.reduce((best, p) => off(p) < off(best) ? p : best);
                take(start + near.start, start + near.end);
            }
            return now();
        };

        // The caret position under the pointer: the usual case.
        try {
            const pos = doc.caretPositionFromPoint ? doc.caretPositionFromPoint(x, y) : null;
            const node = pos ? pos.offsetNode : null;
            if (node && node.nodeType === 3) {
                const word = wordAt(node, pos.offset);
                if (word) return word;
            }
        } catch (e) {}

        // Something laid over the words hides them from the caret: in Reading
        // Mode (and EPUB and snapshot views) each highlight is a clickable box
        // over its text. Then the word is found by position, in the text of
        // the elements under the pointer, topmost first.
        try {
            for (const el of doc.elementsFromPoint ? doc.elementsFromPoint(x, y) : []) {
                if (el.closest && el.closest('#abbreviation-helper-tooltip')) continue;
                for (const node of el.childNodes || []) {
                    if (node.nodeType !== 3 || !node.nodeValue.trim()) continue;
                    if (!isUnder(node, 0, node.nodeValue.length, true)) continue;
                    WORDS.lastIndex = 0;
                    let m;
                    while ((m = WORDS.exec(node.nodeValue))) {
                        if (!isUnder(node, m.index, m.index + m[0].length, true)) continue;
                        let offset = m.index;
                        for (let i = m.index; i < m.index + m[0].length; i++) {
                            if (isUnder(node, i, i + 1, true)) { offset = i; break; }
                        }
                        return wordAt(node, offset);
                    }
                }
            }
        } catch (e) {}
        return '';
    },

    /** Where a stretch of a text node is drawn (its first line). */
    _boxOf(doc, node, start, end) {
        try {
            const range = doc.createRange();
            range.setStart(node, start);
            range.setEnd(node, end);
            return range.getClientRects()[0] || null;
        } catch (e) {
            return null;
        }
    }
});
