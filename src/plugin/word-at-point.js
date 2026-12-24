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
        const point = { doc, x, y };
        for (const find of ['_caretAt', '_coveredTextAt']) {
            try {
                const at = this[find](point);
                const word = at ? this._wordAround(point, at) : '';
                if (word) return word;
            } catch (e) {}      // a page that is just being drawn anew
        }
        return '';
    },

    /** The text node and offset under a point, as the browser finds a caret position: the usual case. */
    _caretAt({ doc, x, y }) {
        const caret = doc.caretPositionFromPoint(x, y);
        const node = caret && caret.offsetNode;
        return node && node.nodeType === 3 ? { node, offset: caret.offset } : null;
    },

    /**
     * The same where something laid over the words hides them from the caret: in
     * Reading Mode (and EPUB and snapshot views) each highlight is a clickable
     * box over its text. Then the word is found by position, in the text of the
     * elements under the point, topmost first.
     */
    _coveredTextAt(point) {
        const isUnder = (node, start, end) => !!this._boxUnder(point, node, start, end, true);
        for (const el of point.doc.elementsFromPoint(point.x, point.y)) {
            if (el.closest('#abbreviation-helper-tooltip')) continue;
            for (const node of el.childNodes) {
                if (node.nodeType !== 3 || !node.nodeValue.trim() || !isUnder(node, 0, node.nodeValue.length)) continue;
                for (const { 0: word, index } of node.nodeValue.matchAll(new RegExp('[' + WORD_SIGNS + ']+', 'gu'))) {
                    if (!isUnder(node, index, index + word.length)) continue;
                    let offset = index;
                    while (offset < index + word.length && !isUnder(node, offset, offset + 1)) offset++;
                    return { node, offset: offset < index + word.length ? offset : index };
                }
            }
        }
        return null;
    },

    /** The word around a place in a text node, if the point is on it; else ''. */
    _wordAround(point, { node, offset }) {
        const text = node.nodeValue || '', isWordSign = new RegExp('[' + WORD_SIGNS + ']', 'u');
        let start = Math.max(0, Math.min(offset, text.length)), end = start;
        while (start > 0 && isWordSign.test(text[start - 1])) start--;
        while (end < text.length && isWordSign.test(text[end])) end++;
        const at = Math.min(Math.max(offset, start), end);
        this._wordPlace = { text, at };

        const signed = this._signedFormAt(point, node, offset, start, end);
        if (signed) return signed;
        this._wordBox = start < end ? this._boxUnder(point, node, start, end) : null;
        if (!this._wordBox) return '';

        // From here on, the word is narrowed to a stretch of it.
        const now = () => text.slice(start, end);
        const take = (from, to) => {
            if (from >= to) return;
            this._wordBox = this._boxUnder(point, node, from, to) || this._boxOf(point.doc, node, from, to) || this._wordBox;
            start = from;
            end = to;
        };
        /** To what stands between two of these signs. */
        const between = (signs) => {
            let from = start, to = end;
            for (const m of now().matchAll(signs)) {
                const i = start + m.index;
                if (i >= at) { to = i; break; }
                from = i + 1;
            }
            take(from, to);
        };

        // Some signs put words side by side rather than make one of them:
        // a slash, a dash between clauses ("EVs—which"), and a minus that
        // says negative ("CD45−CD31", "Atg5−/−").
        if (now().includes('//')) return now();         // a web address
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
            const distance = p => Math.max(start + p.start - at, at - (start + p.end), 0);
            const nearest = parts.reduce((best, p) => distance(p) < distance(best) ? p : best);
            take(start + nearest.start, start + nearest.end);
        }
        return now();
    },

    /**
     * The short form with a space or a sign that a place in a text belongs to
     * ("Pol II", "3'UTR"), or ''. The pointer may be on either piece of it, or on
     * the rest of a compound ("Pol II-dependent") that explains nothing. `start`
     * and `end` are those of the word at the place.
     */
    _signedFormAt(point, node, offset, start, end) {
        const text = node.nodeValue || '';
        for (const { key, re } of this._signedForms) {
            for (const { 0: found, index: from } of text.matchAll(re)) {
                if (from > end) break;
                const to = from + found.length, isOn = offset >= from && offset <= to;
                if (!isOn && (to <= start || this._lookupHover(text.slice(start, end)))) continue;
                if (!this._boxUnder(point, node, Math.min(start, from), Math.max(end, to))) continue;
                this._wordBox = this._boxUnder(point, node, from, to) || this._boxOf(point.doc, node, from, to);
                return key;
            }
        }
        return '';
    },

    /**
     * Where a stretch of a text node is drawn, if the point is on it. A caret
     * position can be that of the nearest text even over blank space, so every
     * word is checked against where it is drawn. A few pixels of tolerance absorb
     * the rounding of a text layer; `exact` drops it, to tell neighbours apart.
     */
    _boxUnder({ doc, x, y }, node, start, end, exact) {
        const padX = exact ? 0 : 3, padY = exact ? 0 : 4;
        return this._boxesOf(doc, node, start, end).find(r => x >= r.left - padX && x <= r.right + padX
            && y >= r.top - padY && y <= r.bottom + padY) || null;
    },

    /** Where a stretch of a text node is drawn (its first line). */
    _boxOf(doc, node, start, end) {
        return this._boxesOf(doc, node, start, end)[0] || null;
    },

    /** One box for each line a stretch of a text node is on. */
    _boxesOf(doc, node, start, end) {
        try {
            const range = doc.createRange();
            range.setStart(node, start);
            range.setEnd(node, end);
            return [...range.getClientRects()];
        } catch (e) {
            return [];
        }
    }
});
