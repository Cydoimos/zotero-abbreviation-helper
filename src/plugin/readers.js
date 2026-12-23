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
        let win = null;
        try { win = Zotero.getMainWindow ? Zotero.getMainWindow() : null; } catch (e) {}
        const tabs = win && win.Zotero_Tabs;
        if (!tabs || tabs.selectedType !== 'reader') return null;
        return (Zotero.Reader && typeof Zotero.Reader.getByTabID === 'function')
            ? Zotero.Reader.getByTabID(tabs.selectedID) || null : null;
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
        let windows = [];
        try { windows = Zotero.getMainWindows(); } catch (e) { windows = []; }
        for (const win of windows) {
            try { this._followKeysIn(win); } catch (e) { this.log('Failed to follow the keys in a window: ' + e); }
        }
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
        for (let doc of docs) {
            if (!doc || !doc.body) continue;
            this._docReader.set(doc, reader);
            if (this.hoverDocs.some(rec => rec.doc === doc)) continue;
            if (!this._showsPdfText(doc)) continue;
            this._dropIfReplaced(reader.itemID).catch(e => this.log('Could not check the file of a paper: ' + e));
            const move = (event) => this._onReaderMouseMove(doc, event);
            const out = (event) => this._onReaderMouseLeave(doc, event);
            const scroll = (event) => this._onReaderScroll(doc, event);
            const click = (event) => this._onReaderClick(doc, event);
            const keydown = (event) => this._onReaderKeyDown(doc, event);
            const keyup = (event) => this._onReaderKeyUp(doc, event);
            const blur = () => this._onReaderBlur(doc);
            const contextmenu = (event) => this._onReaderContextMenu(doc, event);
            // Key-up is listened for on the window only: it sees every key-up
            // the document does, so listening on both ran the handler twice.
            const keyTarget = doc.defaultView || doc;
            doc.addEventListener('mousemove', move, true);
            doc.addEventListener('mouseleave', out, true);
            doc.addEventListener('scroll', scroll, true);
            doc.addEventListener('click', click, true);
            doc.addEventListener('contextmenu', contextmenu, true);
            doc.addEventListener('keydown', keydown, true);
            keyTarget.addEventListener('keyup', keyup, true);
            try { if (doc.defaultView) doc.defaultView.addEventListener('blur', blur, true); } catch (e) {}
            this.hoverDocs.push({ doc, move, out, scroll, click, contextmenu, keydown, keyup, keyTarget, blur });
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

    _getReaderDocuments(window) {
        const docs = [];
        function addDoc(doc) {
            if (doc && docs.indexOf(doc) === -1) docs.push(doc);
        }
        function walkDoc(doc, depth) {
            if (!doc || depth > 3) return;
            addDoc(doc);
            let nodes = [];
            try { nodes = doc.querySelectorAll('iframe, frame, browser'); } catch (e) { nodes = []; }
            for (let node of nodes) {
                try {
                    if (node.contentDocument) walkDoc(node.contentDocument, depth + 1);
                    else if (node.contentWindow && node.contentWindow.document) walkDoc(node.contentWindow.document, depth + 1);
                } catch (e) {
                    // Cross-context reader frames may deny access. Ignore them.
                }
            }
        }
        try { walkDoc(window.document, 0); } catch (e) {}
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
        for (let rec of this.hoverDocs || []) {
            try {
                rec.doc.removeEventListener('mousemove', rec.move, true);
                rec.doc.removeEventListener('mouseleave', rec.out, true);
                rec.doc.removeEventListener('scroll', rec.scroll, true);
                if (rec.click) rec.doc.removeEventListener('click', rec.click, true);
                if (rec.contextmenu) rec.doc.removeEventListener('contextmenu', rec.contextmenu, true);
                if (rec.keydown) rec.doc.removeEventListener('keydown', rec.keydown, true);
                if (rec.keyup) (rec.keyTarget || rec.doc).removeEventListener('keyup', rec.keyup, true);
                try { if (rec.doc.defaultView && rec.blur) rec.doc.defaultView.removeEventListener('blur', rec.blur, true); } catch (e) {}
                this._hideHoverTooltip(rec.doc);
                // Take the tooltip out of the page too, so nothing of the
                // plugin is left behind once hover is off or it is disabled.
                const tip = rec.doc.getElementById('abbreviation-helper-tooltip');
                if (tip && tip.parentNode) tip.parentNode.removeChild(tip);
            } catch (e) {}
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
