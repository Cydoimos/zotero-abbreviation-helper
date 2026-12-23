/*
 * Following the pointer: which word it is on, how long it has to rest there, and
 * what to show for it.
 */

Object.assign(AbbreviationHelper, {
    // The word last pointed at and where, while its tooltip may be shown.
    lastHoverState: null,
    // The last abbreviation whose meaning was shown; "Ignore an
    // Abbreviation…" offers it as the default.
    lastHoveredToken: '',

    // How long the pointer may spend heading for a tooltip with choices before
    // whatever is under it counts again.
    CORRIDOR_MS: 350,
    _corridorTimer: null,
    _pendingHover: null,
    // What the visible tooltip was drawn for (see _hoverSignature).
    _renderedSig: null,

    // Hover intent: with a pause set (hoverDelay), a tooltip comes only once
    // the pointer has rested on a word for that long, moving slower than
    // HOVER_SPEED (pixels per millisecond). A pointer passing over a word on
    // its way elsewhere brings nothing up.
    HOVER_SPEED: 0.1,
    HOVER_SAMPLE_MS: 50,
    _intent: null,

    _onReaderMouseMove(doc, event) {
        if (!this._anyTooltipOn() || this._stopped) return;
        this._updateModifierState(event);
        const x = event.clientX, y = event.clientY;

        // Over the tooltip itself. Only a tooltip with choices can be under
        // the pointer (a plain one lets the mouse pass through), and it stays
        // open, even when its key is let go, so a choice can be made.
        if (this._notePointerOnTooltip(doc, event)) {
            this._cancelHoverHide();
            this._clearCorridor();
            return;
        }
        if (!this._useMeaningsOf(doc)) return;
        // On the way from the word to a tooltip with links: hold it still for
        // a moment so the pointer can reach it across other words.
        if (this._inTooltipCorridor(doc, x, y)) {
            this._cancelHoverHide();
            this._pendingHover = { doc, x, y, target: event.target || null };
            if (!this._corridorTimer) {
                this._corridorTimer = setTimeout(() => {
                    this._corridorTimer = null;
                    const p = this._pendingHover;
                    this._pendingHover = null;
                    if (p && !this._stopped) this._hoverAt(p.doc, p.x, p.y, p.target);
                }, this.CORRIDOR_MS);
            }
            return;
        }
        this._clearCorridor();
        const target = event.target || null;
        if (!(this.hoverDelay > 0)) {
            this._clearHoverIntent();
            this._hoverAt(doc, x, y, target);
            return;
        }
        // Still on the word last hovered (its tooltip shown, or waiting for a
        // key): follow it at once. Off any word: hide at once, as before.
        const token = this._wordAtPoint(doc, x, y);
        const state = this.lastHoverState;
        if (!token || (state && state.doc === doc && state.token === token)) {
            this._clearHoverIntent();
            this._hoverAt(doc, x, y, target, token);
            return;
        }
        // On another word: the tooltip for the last one goes, and the new
        // one waits until the pointer rests (see _checkHoverIntent).
        this.lastHoverState = null;
        if (this._isHoverTooltipVisible(doc)) this._fadeHoverTooltip(doc, this.FADE_MS);
        this._trackHoverIntent(doc, x, y, target);
    },

    /**
     * The pointer left an element. Only leaving the reader page itself (no
     * element to go to) closes the tooltip; moving between words, or onto a
     * tooltip with links, is handled by the mouse-move handler.
     */
    _onReaderMouseLeave(doc, event) {
        if (event && event.relatedTarget) return;
        if (this._inUse(doc)) this._forgetHover(doc);
    },

    /** Scrolling moves the word away; not when it is the tooltip's own list, or another page. */
    _onReaderScroll(doc, event) {
        if (this._inUse(doc) && !this._eventInTooltip(doc, event)) this._forgetHover(doc);
    },

    /**
     * Follow the pointer until it rests: sampled every HOVER_SAMPLE_MS, it
     * must move slower than HOVER_SPEED for hoverDelay in a row. A faster
     * sample starts the wait again. Adapted from the hover-intent technique
     * described at javascript.info/task/hoverintent.
     */
    _trackHoverIntent(doc, x, y, target) {
        const p = this._intent;
        if (p && p.doc === doc) {
            p.x = x; p.y = y; p.target = target;
            return;
        }
        this._clearHoverIntent();
        this._intent = { doc, x, y, target, px: x, py: y, slow: 0, timer: null };
        this._intent.timer = setTimeout(() => this._checkHoverIntent(), this._hoverSample());
    },

    _hoverSample() {
        return Math.min(this.HOVER_SAMPLE_MS, this.hoverDelay);
    },

    _checkHoverIntent() {
        const p = this._intent;
        if (!p || this._stopped) return;
        p.timer = null;
        const ms = this._hoverSample();
        const speed = Math.hypot(p.x - p.px, p.y - p.py) / ms;
        p.slow = speed < this.HOVER_SPEED ? p.slow + ms : 0;
        p.px = p.x; p.py = p.y;
        if (p.slow >= this.hoverDelay) {
            this._intent = null;
            // The tab may have been closed meanwhile.
            try { if (p.doc.defaultView) this._hoverAt(p.doc, p.x, p.y, p.target); } catch (e) {}
            return;
        }
        p.timer = setTimeout(() => this._checkHoverIntent(), ms);
    },

    _clearHoverIntent() {
        if (this._intent && this._intent.timer) clearTimeout(this._intent.timer);
        this._intent = null;
    },

    _clearCorridor() {
        if (this._corridorTimer) {
            clearTimeout(this._corridorTimer);
            this._corridorTimer = null;
        }
        this._pendingHover = null;
    },

    /** Show, keep or hide the tooltip for whatever is under (x, y). */
    _hoverAt(doc, x, y, target, knownToken) {
        if (!this._useMeaningsOf(doc)) return;
        const token = knownToken !== undefined ? knownToken : this._wordAtPoint(doc, x, y);
        if (!token) {
            this.lastHoverState = null;
            this._fadeHoverTooltip(doc, this.FADE_MS);
            return;
        }
        // Still on the word the tooltip already shows: it stays where it is.
        // The same word written again nearby has a place of its own.
        const box = this._wordBox;
        const state = this.lastHoverState;
        if (state && state.doc === doc && state.token === token && state.target === target
            && this._sameBox(state.box, box)
            && this._renderedSig === this._hoverSignature(token) && this._isHoverTooltipVisible(doc)) {
            this._cancelHoverHide();
            state.x = x;
            state.y = y;
            // The way to a tooltip with choices starts where the pointer is now.
            this._setHoverAnchor(x, y);
            return;
        }

        this.lastHoverState = { doc, x, y, token, box, target, place: this._wordPlace };
        this._renderHoverFromState(this.lastHoverState);
    },

    /** The same place, give or take the rounding of a text layer. */
    _sameBox(a, b) {
        if (!a || !b) return a === b;
        return Math.abs(a.left - b.left) < 2 && Math.abs(a.top - b.top) < 2;
    },

    /** What the visible tooltip depends on besides position. */
    _hoverSignature(token) {
        const m = this.modifierState || {};
        return [token, !!m.shift, !!m.ctrl, !!m.alt, !!m.meta, this._mapGeneration].join('|');
    },

    /**
     * Draw the tooltip for the word under the pointer. Each of the three
     * tooltips counts on its own: switched on, and its key held (or none
     * needed). Those that count show together, in one tooltip, so tooltips
     * that share a key, or that need none, add up rather than replace one
     * another.
     */
    _renderHoverFromState(state) {
        if (!state || !state.doc || !state.token || !this._useMeaningsOf(state.doc)) return;
        const doc = state.doc;
        const token = state.token;
        const meaningOn = this.hoverEnabled && this._modifierSatisfied(this.tooltipModifier);
        const linksOn = this._databaseLinksCurrentlyAllowed();
        const usesOn = this.usesEnabled && this._modifierSatisfied(this.usesModifier);
        if (!meaningOn && !linksOn && !usesOn) {
            // The key was let go: fading, not cut off, so a key that is not
            // held down firmly does not make the tooltip blink.
            this._renderedSig = null;
            this._fadeHoverTooltip(doc, this.FADE_MS);
            return;
        }

        // Looked up now rather than when the mouse moved, so a tooltip redrawn
        // later (a modifier key pressed, a setting changed) uses the current
        // meanings. Where a word is used looks a word with a meaning up by its
        // short form, so "EVs" and "anti-EV" find the uses of EV.
        const entry = this._lookupHover(token);
        const meaning = meaningOn ? entry : null;
        const usesWord = entry ? entry.abbr : this._trimToken(token);

        // The name around the word ("RNA polymerase") is only worked out when
        // links may actually be shown, then remembered for this word.
        let links = null;
        if (linksOn && (!meaning || this.databaseLinksOnAbbreviations)) {
            if (state.moleculeName === undefined) {
                state.moleculeName = state.place ? moleculeNameAt(state.place.text, state.place.at) : '';
            }
            links = this._lookupDatabaseLinks(token, state.moleculeName);
        }
        const uses = usesOn ? this._usesOf(usesWord) : null;

        if (!meaning && !links && !uses) {
            this._renderedSig = null;
            this._fadeHoverTooltip(doc, this.FADE_MS);
            return;
        }
        // The short form as detected, not as hovered ("DNA." at the end of a
        // sentence), so ignoring it matches the paper's entry.
        if (meaning) this.lastHoveredToken = meaning.abbr;
        this._showTooltip(doc, state.x, state.y, {
            word: meaning ? meaning.part || this._trimToken(token) : links ? links.symbol : usesWord,
            meaning: meaning && { term: meaning.term, certainty: meaning.certainty },
            links: links && links.groups, linksFor: links && links.symbol,
            uses, usesWord
        }, state.box);
        this._renderedSig = this._hoverSignature(token);
    },

    _refreshHoverFromLastState(docHint) {
        const state = this.lastHoverState;
        if (state && state.doc) {
            this._renderHoverFromState(state);
        } else if (docHint) {
            this._hideHoverTooltip(docHint);
        }
    },

    /** Is a tooltip shown, or about to be, in this page? */
    _inUse(doc) {
        return [this.hoverPinnedDoc, (this.lastHoverState || {}).doc, (this._intent || {}).doc, (this._pendingHover || {}).doc].includes(doc);
    },

    /**
     * Hide the tooltip and forget the word it was for, so pressing a modifier
     * key or changing a setting later cannot bring it back at a stale place.
     */
    _forgetHover(doc) {
        this._clearHoverIntent();
        this.lastHoverState = null;
        this._hideHoverTooltip(doc);
    },

    /** Drop whatever a tooltip, a waiting hover or a right-click was about. */
    _letGo() {
        this._clearContextAbbr();
        this._forgetHover(this.hoverPinnedDoc || (this.lastHoverState && this.lastHoverState.doc));
    }
});
