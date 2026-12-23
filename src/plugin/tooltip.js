/*
 * The tooltip: one element per reader page, filled, placed, faded and hidden
 * here.
 *
 * Meanings, database links and where a word is used are drawn alike: a heading
 * (the word in bold, a dash, what the tooltip says about it), quieter lines under
 * it, and, when there is something to choose, numbered choices. Every choice is
 * taken the same way: click it, or press its number (1-9, then 0). Tooltips shown
 * at the same moment (sharing a key, or needing none) are one tooltip, in parts.
 */

Object.assign(AbbreviationHelper, {
    hoverPinnedDoc: null,
    // Whether the open tooltip has choices (database links, uses). Such a
    // tooltip stays while the pointer travels from the word to it, and can be
    // clicked; one with only a meaning goes as soon as the pointer leaves the
    // word, and lets clicks through to the page.
    hoverInteractiveTooltip: false,
    // Whether the pointer is on the tooltip itself; it then stays as it is
    // when a modifier key goes up or down (see _onModifierKey).
    _pointerOnTooltip: false,
    // What each numbered choice of the open tooltip does (see _addChoices).
    activeChoices: [],
    hoverHideTimer: null,
    _fadingTip: null,
    // The place the tooltip was opened from and its box, to recognise the way
    // from one to the other (see _inTooltipCorridor).
    hoverAnchor: null,
    _tipBox: null,

    // How long a tooltip takes to fade: off its word, and off the tooltip
    // itself, which gives more time to come back to its choices.
    FADE_MS: 100,
    FADE_LEFT_MS: 250,

    /**
     * The tooltip for a word, with whichever of its three parts are shown,
     * always in this order and each set off from the one before by a line:
     *   1. the meaning, in the heading, and where it comes from under it;
     *   2. database links, one numbered row;
     *   3. where the word is used, one numbered line per use.
     * Numbers run on from one part to the next, so each choice has its own.
     * parts: { word, meaning: { term, certainty }, links: groups, linksFor:
     *          the name they search for, uses: a findUses result, usesWord:
     *          the word looked up }.
     * box: where the word is drawn (see _wordAtPoint).
     */
    _showTooltip(doc, x, y, parts, box) {
        const { word, meaning, uses } = parts;
        const links = (parts.links || []).filter(g => g && g.links && g.links.length);
        const shown = meaning ? this._meaningAndOrigin(meaning.term, meaning.certainty) : null;
        const says = shown ? shown.meaning
            : links.length && uses ? 'look it up, or see where it is used'
            : links.length ? 'look it up in a database'
            : 'where it is used';
        const tip = this._startTooltip(doc, word, says);
        if (shown && this.showMeaningSource) this._addNote(doc, tip, shown.origin);
        let above = !!shown;
        if (links.length) {
            if (above) this._addDivider(doc, tip);
            // Said when the heading does not show it ("DNA helicase" under DNA).
            if (parts.linksFor && !plainSigns(word).includes(parts.linksFor)) this._addNote(doc, tip, 'Look up ' + parts.linksFor + ':');
            this._addLinkGroups(doc, tip, links);
            above = true;
        }
        if (uses) {
            if (above) this._addDivider(doc, tip);
            this._addUses(doc, tip, uses, parts.usesWord || word, word);
        }
        if (this.activeChoices.length) this._finishChoices(doc, tip);
        else this._finishPlain(tip);
        this._positionHoverTooltip(doc, tip, x, y, box);
    },

    /** Empty the tooltip and write its heading: "word — says". */
    _startTooltip(doc, word, says) {
        const tip = this._ensureHoverTooltip(doc);
        while (tip.firstChild) tip.removeChild(tip.firstChild);
        this.activeChoices = [];
        // Each part is built before it goes into the tooltip.
        const head = doc.createElement('div');
        const strong = doc.createElement('strong');
        strong.textContent = String(word || '');
        head.appendChild(strong);
        head.appendChild(doc.createTextNode(' — ' + says));
        tip.appendChild(head);
        return tip;
    },

    /** A quieter line: where a meaning comes from, a count, a group, a hint. */
    _addNote(doc, tip, text) {
        const div = doc.createElement('div');
        div.textContent = text;
        Object.assign(div.style, { fontSize: '0.85em', opacity: '0.7', marginTop: '3px' });
        return tip.appendChild(div);
    },

    /** A thin line between two parts of a tooltip. */
    _addDivider(doc, tip) {
        const line = doc.createElement('div');
        Object.assign(line.style, {
            height: '0', margin: '6px 0 4px', borderTop: '1px solid currentColor', opacity: '0.2'
        });
        return tip.appendChild(line);
    },

    /**
     * Numbered choices, each { label: text or nodes, choose(), href? }.
     * `inline` sets short labels side by side (database names); otherwise
     * each takes a line (a sentence of the paper). Numbers run on across the
     * lists of one tooltip. The keys reach ten, in the order of the number
     * row (1 to 9, then 0); a click reaches every one.
     */
    _addChoices(doc, tip, items, inline) {
        const light = this.tooltipTheme === 'light';
        const accent = light ? '#0b5fbf' : '#9ecbff';
        const hover = light ? 'rgba(11, 95, 191, 0.10)' : 'rgba(158, 203, 255, 0.16)';
        const box = doc.createElement('div');
        for (const item of items) {
            const n = this.activeChoices.push(item.choose);
            const el = doc.createElement(item.href ? 'a' : 'div');
            if (item.href) { el.href = item.href; el.target = '_blank'; el.rel = 'noopener noreferrer'; }
            Object.assign(el.style, {
                display: inline ? 'inline-block' : 'block', margin: inline ? '1px 4px 1px 0' : '2px 0',
                padding: '1px 4px', borderRadius: '4px', cursor: 'pointer', color: 'inherit', textDecoration: 'none'
            });
            // A line that wraps continues under the text, not under its number.
            if (!inline) Object.assign(el.style, { paddingLeft: 'calc(4px + 1.05em)', textIndent: '-1.05em' });
            const badge = el.appendChild(doc.createElement('span'));
            badge.textContent = n <= 9 ? String(n) : n === 10 ? '0' : '·';
            Object.assign(badge.style, { color: accent, fontWeight: '600', marginRight: '0.45em' });
            for (const part of [].concat(item.label)) {
                el.appendChild(typeof part === 'string' ? doc.createTextNode(part) : part);
            }
            el.addEventListener('mouseenter', () => { el.style.background = hover; });
            el.addEventListener('mouseleave', () => { el.style.background = ''; });
            el.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                item.choose();
            });
            box.appendChild(el);
        }
        return tip.appendChild(box);
    },

    /** Say how to choose, and let the tooltip be clicked and stay put. */
    _finishChoices(doc, tip) {
        this._addNote(doc, tip, 'Click one, or press its number.');
        tip.dataset.abbreviationHelperInteractive = 'true';
        tip.style.pointerEvents = 'auto';
        this.hoverInteractiveTooltip = true;
    },

    /** A tooltip with nothing to choose lets the mouse through to the page. */
    _finishPlain(tip) {
        tip.dataset.abbreviationHelperInteractive = 'false';
        tip.style.pointerEvents = 'none';
        this.hoverInteractiveTooltip = false;
    },

    _ensureHoverTooltip(doc) {
        let tip = doc.getElementById('abbreviation-helper-tooltip');
        // A tooltip made by another copy of the plugin (an earlier version
        // still open in a reader tab after an update) carries that copy's
        // event handlers and look, so it is replaced rather than reused.
        if (tip && tip.dataset && tip.dataset.abbreviationHelperOwner !== this._instanceToken) {
            if (tip.parentNode) tip.parentNode.removeChild(tip);
            tip = null;
        }
        if (!tip) {
            tip = doc.createElement('div');
            tip.id = 'abbreviation-helper-tooltip';
            tip.setAttribute('role', 'tooltip');
            tip.style.position = 'fixed';
            tip.style.zIndex = '2147483647';
            // Never larger than the page's window: a long list scrolls inside.
            Object.assign(tip.style, { boxSizing: 'border-box', maxWidth: 'min(480px, calc(100vw - 16px))',
                maxHeight: 'calc(100vh - 16px)', overflowY: 'auto', overscrollBehavior: 'contain', overflowWrap: 'anywhere' });
            tip.style.padding = '6px 8px';
            tip.style.borderRadius = '6px';
            const light = this.tooltipTheme === 'light';
            tip.style.background = light ? 'rgba(252, 252, 252, 0.98)' : 'rgba(32, 33, 36, 0.96)';
            tip.style.color = light ? '#1a1a1a' : 'white';
            tip.style.border = light ? '1px solid rgba(0,0,0,.18)' : 'none';
            // Font stack covers macOS, Windows and the common Linux defaults.
            tip.style.font = Number(this.tooltipFontSize || 12) + 'px -apple-system, BlinkMacSystemFont, '
                + '"Segoe UI", Cantarell, Ubuntu, "Liberation Sans", "DejaVu Sans", sans-serif';
            tip.style.lineHeight = '1.35';
            tip.style.boxShadow = '0 2px 8px rgba(0,0,0,.35)';
            // The mouse passes through by default. A tooltip with choices
            // switches this to 'auto' when shown (see _finishChoices)
            // so its links can be clicked; the handlers below then keep it
            // open while the pointer is over it.
            tip.style.pointerEvents = 'none';
            tip.style.whiteSpace = 'normal';
            tip.dataset.abbreviationHelperOwner = this._instanceToken;
            tip.addEventListener('mouseenter', () => {
                this._cancelHoverHide();
            });
            tip.addEventListener('mouseleave', () => {
                this._pointerOnTooltip = false;
                this._fadeHoverTooltip(doc, this.FADE_LEFT_MS);
            });
            doc.body.appendChild(tip);
        }
        return tip;
    },

    /**
     * Show the tooltip just under its word, starting where the word starts,
     * or above it when there is no room below. It stays there while the
     * pointer is on the word: a tooltip that follows the pointer slides over
     * the text and has to stop somewhere when the word ends.
     */
    _positionHoverTooltip(doc, tip, x, y, box) {
        this._cancelHoverHide();
        this.hoverPinnedDoc = doc || null;
        tip.style.display = 'block';
        const word = box || { left: x, right: x, top: y, bottom: y };
        const gap = 8, padding = 8, edge = 8;
        const vw = doc.defaultView ? doc.defaultView.innerWidth : 1000;
        const vh = doc.defaultView ? doc.defaultView.innerHeight : 800;
        // Measured at the left edge, where nothing squeezes its width.
        tip.style.left = edge + 'px';
        tip.style.top = edge + 'px';
        const { width, height } = tip.getBoundingClientRect();
        // The tooltip's text lines up with the word, not its border.
        const left = Math.max(edge, Math.min(word.left - padding, vw - edge - width));
        let top = word.bottom + gap;
        if (top + height > vh - edge) {
            const above = word.top - gap - height;
            top = above >= edge ? above : Math.max(edge, vh - edge - height);
        }
        tip.style.left = left + 'px';
        tip.style.top = top + 'px';
        this._tipBox = { doc, left, top, width, height };
        this._setHoverAnchor(x, y);
    },

    /** The way to a tooltip with choices starts at (x, y). */
    _setHoverAnchor(x, y) {
        this.hoverAnchor = { x, y };
    },

    /** Remember whether the pointer is on the tooltip itself, and say so. */
    _notePointerOnTooltip(doc, event) {
        this._pointerOnTooltip = this._eventInTooltip(doc, event);
        return this._pointerOnTooltip;
    },

    _isHoverTooltipVisible(doc) {
        try {
            const tip = doc && doc.getElementById ? doc.getElementById('abbreviation-helper-tooltip') : null;
            return !!(tip && tip.style.display !== 'none');
        } catch (e) {
            return false;
        }
    },

    _eventInTooltip(doc, event) {
        try {
            const tip = doc.getElementById('abbreviation-helper-tooltip');
            return !!(tip && event && event.target && tip.contains(event.target));
        } catch (e) {
            return false;
        }
    },

    /**
     * True when (x, y) lies on the way from the hovered word to a visible
     * tooltip with links: inside the triangle from the point where the word
     * was hovered to the tooltip's near edge, widened by 24 px on each side.
     */
    _inTooltipCorridor(doc, x, y) {
        if (!this.hoverInteractiveTooltip || this.hoverPinnedDoc !== doc) return false;
        const a = this.hoverAnchor, b = this._tipBox;
        if (!a || !b || b.doc !== doc || !this._isHoverTooltipVisible(doc)) return false;
        const edgeY = (b.top >= a.y) ? b.top : b.top + b.height;
        const left = b.left - 24, right = b.left + b.width + 24;
        const side = (px, py, qx, qy, rx, ry) => (px - rx) * (qy - ry) - (qx - rx) * (py - ry);
        const d1 = side(x, y, a.x, a.y, left, edgeY);
        const d2 = side(x, y, left, edgeY, right, edgeY);
        const d3 = side(x, y, right, edgeY, a.x, a.y);
        const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
        const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
        return !(hasNeg && hasPos);
    },

    /**
     * Fade the tooltip out, starting at once, and hide it when it is gone.
     * Coming back in time shows it in full again (_cancelHoverHide), so a slip
     * off the word does not make it blink.
     */
    _fadeHoverTooltip(doc, ms) {
        // Already fading: moving on must not start it over.
        if (this.hoverHideTimer && this._fadingTip) return;
        this._cancelHoverHide();
        try {
            const tip = doc.getElementById('abbreviation-helper-tooltip');
            if (tip && tip.style.display !== 'none') {
                this._fadingTip = tip;
                tip.style.transition = 'opacity ' + ms + 'ms ease-in';
                tip.style.opacity = '0';
            }
        } catch (e) {}
        this.hoverHideTimer = setTimeout(() => {
            this.hoverHideTimer = null;
            this._hideHoverTooltip(doc);
        }, ms);
    },

    /** Stop hiding the tooltip, and undo a fade that has begun. */
    _cancelHoverHide() {
        if (this.hoverHideTimer) {
            clearTimeout(this.hoverHideTimer);
            this.hoverHideTimer = null;
        }
        if (this._fadingTip) {
            try {
                this._fadingTip.style.transition = 'none';
                this._fadingTip.style.opacity = '1';
            } catch (e) {}
            this._fadingTip = null;
        }
    },

    _hideHoverTooltip(doc) {
        this._clearCorridor();
        this._pointerOnTooltip = false;
        this.hoverPinnedDoc = null;
        this.hoverInteractiveTooltip = false;
        this.activeChoices = [];
        this.hoverAnchor = null;
        try {
            const tip = doc.getElementById('abbreviation-helper-tooltip');
            if (tip) {
                tip.style.display = 'none';
                tip.style.pointerEvents = 'none';
                tip.dataset.abbreviationHelperInteractive = 'false';
            }
        } catch (e) {}
        // Last, so a tooltip that was fading is not seen in full again.
        this._cancelHoverHide();
    },

    /** Drop the tooltip element so appearance changes take effect next hover. */
    _resetHoverTooltips() {
        for (const rec of this.hoverDocs || []) {
            try {
                const tip = rec.doc.getElementById('abbreviation-helper-tooltip');
                if (tip && tip.parentNode) tip.parentNode.removeChild(tip);
            } catch (e) {}
        }
    }
});
