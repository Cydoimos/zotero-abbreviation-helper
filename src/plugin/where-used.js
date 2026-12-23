/*
 * Tooltip 3: where a word is used in the paper, and going there.
 */

Object.assign(AbbreviationHelper, {
    // The last word looked up: { text, generation, word, count, result }.
    _usesMemo: null,
    // The paper whose text is being read again for this, by item id.
    _usesWaitFor: null,

    /**
     * The first uses of a word in the paper on screen (tooltip 3), as
     * findUses reports them. The paper's text is normally cached from the
     * scan; if not, it is read and the tooltip drawn again once it is there.
     * Null when there is nothing to show yet.
     */
    _usesOf(word) {
        const itemID = this.activeHoverItemID;
        if (!word || itemID == null) return null;
        const text = this.textCache.get(itemID);
        if (typeof text !== 'string') {
            this._readTextThenRedraw(itemID);
            return null;
        }
        // The last result is kept: pointing at the same word again is free.
        const memo = this._usesMemo, generation = this._mapGeneration;
        const result = memo && memo.text === text && memo.generation === generation && memo.word === word && memo.count === this.usesCount
            ? memo.result : findUses(text, word, Math.max(1, this.usesCount), 15,
                plural => isNameOfItsOwn(plural, word, this.dictionaries || {}), form => this._isAnotherEntry(form, word));
        this._usesMemo = { text, generation, word, count: this.usesCount, result };
        return result;
    },

    /** Has the paper a meaning for this form that is not the word's: EVs and EV, where it uses both? */
    _isAnotherEntry(form, word) {
        const entry = this.activeHoverMap.get(form), itself = this.activeHoverMap.get(word);
        return !!entry && !!itself && entry.abbr === form && entry !== itself && entry.term !== itself.term;
    },

    /**
     * Read a paper's text again (it was evicted), then redraw for the word
     * the pointer is on by then, if it is still in that paper.
     */
    _readTextThenRedraw(itemID) {
        if (this._usesWaitFor === itemID) return;
        this._usesWaitFor = itemID;
        Zotero.Items.getAsync(itemID)
            .then(async item => this._textForItem(item, await this._fileTime(item)))
            .catch(e => this.log('Could not read the text for where a word is used: ' + e))
            .then(() => {
                this._usesWaitFor = null;
                if (!this._stopped && this.lastHoverState && this.activeHoverItemID === itemID && this.textCache.has(itemID)) this._renderHoverFromState(this.lastHoverState);
            });
    },

    /**
     * Tooltip 3's part: how often the word is used, then its first uses,
     * each a choice that goes there. The word is named when it is not the
     * one in the heading (the uses of EV under "EVs", or under a database
     * phrase).
     */
    _addUses(doc, tip, result, word, heading) {
        const n = result.total, shown = result.uses.length;
        const count = !n ? 'Not found in the text of this PDF.'
            : 'Used ' + n + (n === 1 ? ' time' : ' times') + (shown < n ? '; the first ' + shown + ':' : ':');
        this._addNote(doc, tip, word === heading ? count : word + ': ' + count.charAt(0).toLowerCase() + count.slice(1));
        if (!shown) return;
        this._addChoices(doc, tip, result.uses.map(use => {
            const page = doc.createElement('span');
            page.textContent = 'p. ' + (use.pageIndex + 1) + ' · ';
            page.style.opacity = '0.7';
            const match = doc.createElement('strong');
            match.textContent = use.match;
            return {
                label: [page, use.before, match, use.after],
                choose: () => this._jumpToUse(doc, use, word).catch(e => this.log('Could not go to the use: ' + e))
            };
        }), false);
    },

    /**
     * Go to a use: the reader turns to its page, keeping the place you came
     * from for its Back button, then the word is marked for a moment.
     */
    async _jumpToUse(doc, use, word) {
        const reader = this._docReader.get(doc) || this._activeReader();
        this._forgetHover(this.hoverPinnedDoc || doc);
        if (!reader || typeof reader.navigate !== 'function') return;
        await reader.navigate({ pageIndex: use.pageIndex });
        await this._markUse(doc, use);
    },

    /**
     * Mark a use on its page for a moment and bring it to the middle of the
     * view, in the PDF view. The page may still be drawing after the jump, so
     * its text is waited for, up to 2 s. Reading Mode has no pages to search,
     * so there the jump to the page is all, as it is where the page's own text
     * does not say for certain which place was meant.
     */
    async _markUse(doc, use) {
        const selector = '.page[data-page-number="' + (use.pageIndex + 1) + '"] .textLayer';
        for (let i = 0; i < 20 && !this._stopped; i++) {
            let layer = null;
            try {
                if (!doc.querySelector('.page')) return;
                layer = doc.querySelector(selector);
            } catch (e) { return; }
            if (layer && layer.textContent.trim()) {
                const range = this._rangeOfUse(doc, layer, use);
                if (range) this._flashRange(doc, layer, range);
                return;
            }
            await new Promise(r => setTimeout(r, 100));
        }
    },

    /**
     * Where a use stands in the text a page is drawn with, or null. That text
     * comes in pieces that can end anywhere, also inside a word ("Pol " and
     * "II"), with ligatures, and with the page's headers, which findUses()
     * leaves out. So the pieces are joined, without spaces and hyphens, and the
     * place counts whose surroundings are most like those of the use.
     */
    _rangeOfUse(doc, layer, use) {
        const bare = s => plainSigns(s).normalize('NFD').replace(/[\s\p{M}…-]/gu, '');
        let page = '';
        const at = [];              // for each character of `page`: { node, start, end }
        const walker = doc.createTreeWalker(layer, 4 /* NodeFilter.SHOW_TEXT */);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            let start = 0;
            for (const sign of node.nodeValue) {
                const end = start + sign.length;
                for (const c of bare(sign)) {
                    page += c;
                    for (let i = 0; i < c.length; i++) at.push({ node, start, end });
                }
                start = end;
            }
        }
        const word = bare(use.match), before = bare(use.before), after = bare(use.after);
        if (!word) return null;
        const alike = (i) => {
            let left = 0, right = 0;
            while (left < before.length && page[i - 1 - left] === before[before.length - 1 - left]) left++;
            while (right < after.length && page[i + word.length + right] === after[right]) right++;
            return left + right;
        };
        const places = [];
        for (let i = page.indexOf(word); i >= 0; i = page.indexOf(word, i + 1)) places.push({ i, score: alike(i) });
        places.sort((a, b) => b.score - a.score);
        const [best, next] = places;
        if (!best || best.score < Math.min(6, before.length + after.length) || (next && next.score === best.score)) return null;
        const range = doc.createRange(), first = at[best.i], last = at[best.i + word.length - 1];
        range.setStart(first.node, first.start);
        range.setEnd(last.node, last.end);
        return range;
    },

    // The colour Zotero's reader gives the current match of a search
    // (Ctrl/Cmd+F), so a use you went to looks like a word you searched for:
    // green, stronger on a dark page. From zotero/reader, src/common/defines.js
    // (FIND_RESULT_COLOR_CURRENT_LIGHT and _DARK).
    FOUND_COLOR_LIGHT: 'rgba(0, 100, 0, 0.3)',
    FOUND_COLOR_DARK: 'rgba(0, 100, 0, 0.6)',

    /**
     * A short-lived mark over a range of a page's text, drawn as the reader
     * draws a search match: the match's own boxes, in its colour, with its
     * corners (5 device pixels).
     */
    _flashRange(doc, layer, range) {
        const page = (layer.closest && layer.closest('.page')) || layer.parentNode;
        const box = page.getBoundingClientRect();
        const color = this._pageIsDark(doc) ? this.FOUND_COLOR_DARK : this.FOUND_COLOR_LIGHT;
        let ratio = 1;
        try { ratio = (doc.defaultView && doc.defaultView.devicePixelRatio) || 1; } catch (e) {}
        const radius = Math.max(1, Math.round(5 / ratio)) + 'px';
        const marks = [];
        for (const r of range.getClientRects()) {
            const mark = doc.createElement('div');
            Object.assign(mark.style, {
                position: 'absolute', left: (r.left - box.left) + 'px', top: (r.top - box.top) + 'px',
                width: r.width + 'px', height: r.height + 'px', borderRadius: radius,
                background: color, pointerEvents: 'none', zIndex: '3', transition: 'opacity 0.6s'
            });
            marks.push(page.appendChild(mark));
        }
        const holder = range.startContainer.parentElement;
        if (holder && holder.scrollIntoView) holder.scrollIntoView({ block: 'center', inline: 'nearest' });
        setTimeout(() => { for (const m of marks) m.style.opacity = '0'; }, 1400);
        setTimeout(() => { for (const m of marks) if (m.parentNode) m.parentNode.removeChild(m); }, 2100);
    },

    /**
     * Is the page shown dark? The reader decides it the same way, from the
     * background of the page theme in use, which it puts on the page as
     * --background-color (a dark theme, or dark mode for PDFs). Without one,
     * as before page themes, the page is light.
     */
    _pageIsDark(doc) {
        try {
            const root = doc.documentElement;
            const value = doc.defaultView.getComputedStyle(root).getPropertyValue('--background-color').trim();
            let rgb = null;
            const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
            if (hex) {
                const h = hex[1].length === 3 ? hex[1].replace(/./g, c => c + c) : hex[1];
                rgb = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
            } else {
                const m = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(value);
                if (m) rgb = m.slice(1, 4).map(Number);
            }
            if (!rgb) return !!(root.dataset && root.dataset.colorScheme === 'dark');
            // Relative luminance, as the reader computes it.
            const [r, g, b] = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.3;
        } catch (e) {
            return false;
        }
    }
});
