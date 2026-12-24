/*
 * The open readers and their pages.
 *
 * Several papers can be open: in tabs, and in windows of their own. One set of
 * meanings is in use at a time, and it has to be that of the paper under the
 * pointer. So every page knows its reader, and before anything is looked up for
 * a page, the meanings of its paper are put in use, or nothing is shown
 * (_useMeaningsOf).
 */

Object.assign(AbbreviationHelper, {
    hoverDocs: [],
    // The reader each page with listeners belongs to (see _useMeaningsOf).
    _docReader: new WeakMap(),
    // Main windows that follow the modifier keys too (see _followKeysIn).
    keyWindows: [],

    /**
     * Every open reader, in a tab or in a window. Zotero keeps them in a list
     * without a public name, the same in every version from 7 to 11; null
     * should it ever be missing.
     */
    _openReaders() {
        try {
            const readers = Zotero.Reader && Zotero.Reader._readers;
            return readers ? Array.from(readers).filter(r => r && r.itemID != null) : null;
        } catch (e) {
            return null;
        }
    },

    /** The items open in a reader now. */
    _openItemIDs() {
        const ids = new Set((this._openReaders() || []).map(r => r.itemID));
        const active = this._activeReaderItemID();
        return active == null ? ids : ids.add(active);
    },

    /** The reader in the selected tab, or null when the library is showing. */
    _activeReader() {
        const win = Zotero.getMainWindow(), tabs = win && win.Zotero_Tabs;
        return tabs && tabs.selectedType === 'reader' ? Zotero.Reader.getByTabID(tabs.selectedID) || null : null;
    },

    /**
     * Item id of the attachment open in the selected reader tab, or null when
     * the library (or anything other than a reader) is selected.
     *
     * Zotero_Tabs belongs to the main window. A plugin's own scope is a
     * sandbox that does not contain it, so it is read from the window.
     */
    _activeReaderItemID() {
        const reader = this._activeReader();
        return (reader && reader.itemID) || null;
    },

    /**
     * Put the meanings of the paper a page shows in use. False while that
     * paper has not been read: it is then read, and nothing is shown until it
     * is, rather than what the abbreviation means in another paper. False also
     * for a page whose paper is not known.
     */
    _useMeaningsOf(doc) {
        const reader = this._docReader.get(doc);
        const itemID = reader ? reader.itemID : null;
        if (itemID == null) return false;
        if (itemID === this.activeHoverItemID) return true;
        const known = this.cache.get(itemID);
        if (known) this._setActiveHoverPairs(itemID, known.pairs);
        this._readPaper(itemID).catch(e => this.log('Could not read the paper under the pointer: ' + e));
        return !!known;
    },

    /** The Zotero window a page is shown in, if it is known. */
    _windowOf(doc) {
        const reader = doc && this._docReader.get(doc);
        return (reader && reader._window) || null;
    },

    /** Is the pointer on the paper in use, in a reader other than the selected tab? */
    _pointerInAnotherReader() {
        const reader = this.lastHoverState && this._docReader.get(this.lastHoverState.doc);
        if (!reader || reader.itemID !== this.activeHoverItemID || reader.itemID === this._activeReaderItemID()) return false;
        // Not where the pointer was before another tab was selected.
        const tabs = reader.tabID && reader._window && reader._window.Zotero_Tabs;
        return !tabs || tabs.selectedID === reader.tabID;
    },

    /**
     * Attach hover listeners to every reader page that shows PDF text (the
     * PDF view or its Reading Mode) and does not have them yet, in tabs and in
     * windows of their own. Listeners stay attached while the meanings change
     * (they always read the current map), so this never tears anything down
     * and is cheap to call often.
     */
    _installHoverForAllWindows() {
        if (this._stopped || !this._anyTooltipOn()) return;
        this._pruneHoverDocs();
        for (const win of Zotero.getMainWindows()) this._followKeysIn(win);
        // Without the list of readers, there is still the one in the selected tab.
        for (const reader of this._openReaders() || [this._activeReader()].filter(Boolean)) {
            try {
                if (!reader._iframeWindow) continue;        // still opening
                if (reader._window) this._followKeysIn(reader._window);
                this._installHoverIn(this._getReaderDocuments(reader._iframeWindow), reader);
            } catch (e) { this.log('Failed to install hover in a reader: ' + e); }
        }
    },

    /**
     * The same for the tab just selected, as soon as its page is drawn, which
     * takes a moment when it was only now opened. The timer would attach the
     * listeners too, but up to 2.5 s later.
     */
    async _installHoverOnceDrawn() {
        const reader = this._activeReader();
        const drawn = () => this.hoverDocs.some(rec => this._docReader.get(rec.doc) === reader);
        for (let tries = 0; reader && tries < 50 && !this._stopped && this._activeReader() === reader; tries++) {
            this._installHoverForAllWindows();
            if (drawn()) return;
            await new Promise(resolve => setTimeout(resolve, 200));
        }
    },

    _installHoverIn(docs, reader) {
        for (const doc of docs) {
            if (!doc || !doc.body || !doc.defaultView) continue;
            this._docReader.set(doc, reader);
            if (this.hoverDocs.some(rec => rec.doc === doc)) continue;
            if (!this._showsPdfText(doc)) continue;
            this._dropIfReplaced(reader.itemID).catch(e => this.log('Could not check the file of a paper: ' + e));
            const win = doc.defaultView;
            const listeners = [
                [doc, 'mousemove', event => this._onReaderMouseMove(doc, event)],
                [doc, 'mouseleave', event => this._onReaderMouseLeave(doc, event)],
                [doc, 'scroll', event => this._onReaderScroll(doc, event)],
                [doc, 'click', event => this._onReaderClick(doc, event)],
                [doc, 'contextmenu', event => this._onReaderContextMenu(doc, event)],
                [doc, 'keydown', event => this._onReaderKeyDown(doc, event)],
                // On the window, which also hears of a key let go outside the text.
                [win, 'keyup', event => this._onReaderKeyUp(doc, event)],
                [win, 'blur', () => this._onReaderBlur(doc)]
            ];
            for (const [target, type, listener] of listeners) target.addEventListener(type, listener, true);
            this.hoverDocs.push({ doc, listeners });
        }
    },

    /**
     * Follow the keys in a main window as well, ahead of everything else.
     *
     * Modifiers: with the keyboard focus outside the paper (the reader's
     * toolbar, the item pane), the reader's pages never see the key, and a
     * tooltip would not come when its key is pressed, or go when it is let
     * go, until the mouse moved. Reacting to one twice changes nothing.
     *
     * Numbers: a key pressed in the reader passes through the main window
     * first, on its way down to the page, and Zotero takes Ctrl/Cmd+1-9
     * there (to switch tabs) and the reader Alt+1-8 below it (its tools).
     * A number meant for the tooltip has to be taken here, before them (see
     * _chooseByNumber); the page's own listener then never sees it.
     */
    _followKeysIn(window) {
        this.keyWindows = this.keyWindows.filter(rec => { try { return !rec.win.closed; } catch (e) { return false; } });
        if (!window || this.keyWindows.some(rec => rec.win === window)) return;
        const down = (event) => {
            if (!event) return;
            if (this.MODIFIER_KEYS[event.key]) this._onModifierKey(null, event, true);
            else this._chooseByNumber(event, window);
        };
        const up = (event) => this._onReaderKeyUp(null, event);
        try {
            window.addEventListener('keydown', down, true);
            window.addEventListener('keyup', up, true);
            this.keyWindows.push({ win: window, down, up });
        } catch (e) {}
    },

    /**
     * Does this document show the text of a PDF? The PDF view has a text
     * layer. Reading Mode (Zotero 10 and later) shows the same paper reflowed
     * as HTML in a frame of its own: an article#sdt-content with the class
     * sdt-pdf when it comes from a PDF (Reading Mode for web snapshots lacks
     * that class, and the meanings found in a PDF do not apply there).
     */
    _showsPdfText(doc) {
        try {
            return !!doc.querySelector('.textLayer, [class*="textLayer"], #sdt-content.sdt-pdf');
        } catch (e) {
            return false;
        }
    },

    /** The document of a reader and those of the frames in it, which hold the pages. */
    _getReaderDocuments(window) {
        const docs = [];
        const walk = (doc, depth) => {
            if (!doc || depth > 3) return;
            docs.push(doc);
            for (const frame of doc.querySelectorAll('iframe')) {
                // A frame may deny access.
                try { walk(frame.contentDocument, depth + 1); } catch (e) {}
            }
        };
        try { walk(window.document, 0); } catch (e) {}
        return docs;
    },

    /** Forget reader pages that have gone away (a closed tab, a reloaded PDF). */
    _pruneHoverDocs() {
        const open = rec => { try { return !!(rec.doc && rec.doc.defaultView); } catch (e) { return false; } };
        const gone = this.hoverDocs.filter(rec => !open(rec));
        if (gone.some(rec => this._inUse(rec.doc))) this._letGo();
        this.hoverDocs = this.hoverDocs.filter(open);
    },

    _removeHoverListeners() {
        this._letGo();
        for (const { doc, listeners } of this.hoverDocs) {
            try {
                for (const [target, type, listener] of listeners) target.removeEventListener(type, listener, true);
                this._hideHoverTooltip(doc);
                // The tooltip too, so nothing of the plugin is left in the page.
                const tip = doc.getElementById('abbreviation-helper-tooltip');
                if (tip) tip.remove();
            } catch (e) {}      // a page that is gone
        }
        this.hoverDocs = [];
        for (const rec of this.keyWindows) {
            try {
                rec.win.removeEventListener('keydown', rec.down, true);
                rec.win.removeEventListener('keyup', rec.up, true);
            } catch (e) {}
        }
        this.keyWindows = [];
    }
});
