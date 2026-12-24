/*
 * The reader's right-click menu: correcting or ignoring an abbreviation where it
 * is seen, and no longer ignoring it.
 */

Object.assign(AbbreviationHelper, {
    // The reader opens one menu over the page and another over a highlight.
    READER_MENUS: ['createViewContextMenu', 'createAnnotationContextMenu'],

    // How long the word under a right-click stays the menu's subject. The
    // reader builds its menu straight after the click; this only keeps a
    // menu opened another way (the keyboard, the sidebar) from naming an old word.
    CONTEXT_MS: 2000,
    // What was right-clicked last, { at, reader } and either { abbr, meaning }
    // or, for an abbreviation on the ignore list, { ignored: [its entries there] }.
    _contextAbbr: null,
    _readerMenuHandler: null,

    /**
     * Add "Edit “SF”…" and "Ignore “SF”" to the reader's own context menu
     * when the word right-clicked has a meaning, so a wrong one can be
     * corrected or dropped where it is seen, and "Stop Ignoring “SF”" when it is
     * on the ignore list. All are kept in the abbreviations file and can be
     * taken back in the Settings window too.
     */
    registerReaderMenu() {
        try {
            this._readerMenuHandler = (event) => this._onReaderMenu(event);
            for (const menu of this.READER_MENUS) {
                Zotero.Reader.registerEventListener(menu, this._readerMenuHandler, this.id);
            }
        } catch (e) {
            this.log('Could not add to the reader\'s context menu: ' + e);
        }
    },

    unregisterReaderMenu() {
        try {
            for (const menu of this.READER_MENUS) Zotero.Reader.unregisterEventListener(menu, this._readerMenuHandler);
        } catch (e) {}
        this._readerMenuHandler = null;
        this._contextAbbr = null;
    },

    /** A right-click on the page: remember the abbreviation under it, if any. */
    _onReaderContextMenu(doc, event) {
        this._clearContextAbbr();
        if (this._stopped || !event || !this._useMeaningsOf(doc)) return;
        let found = null;
        try {
            const token = this._wordAtPoint(doc, event.clientX, event.clientY);
            if (token) found = this._meaningToCorrect(token) || this._ignoredIn(token, this._wordPlace);
        } catch (e) {
            this.log('Could not read the word under a right-click: ' + e);
        }
        if (found) this._contextAbbr = { ...found, at: Date.now(), reader: this._docReader.get(doc) };
        // The menu covers the tooltip; it would otherwise linger under it.
        this._forgetHover(doc);
    },

    /** The short form in a word and its meaning, { abbr, meaning }, or null. */
    _meaningToCorrect(word) {
        const entry = this._lookupHover(word);
        if (!entry) return null;
        // The meaning of the short form itself: over "anti-EV" the tooltip
        // says "anti–extracellular vesicle", which is not what EV means.
        const itself = this.activeHoverMap.get(entry.abbr) || entry;
        return { abbr: entry.abbr, meaning: this._meaningAndOrigin(itself.term, itself.certainty).meaning };
    },

    /**
     * The entries of the ignore list for a word at a place in a text, as
     * { ignored }, or null. An ignored abbreviation has no meaning to look up, so
     * the text is searched for it, in every spelling. It may be only a part of the
     * word ("EV-mediated"), or go on beyond it ("Pol II").
     */
    _ignoredIn(word, { text, at }) {
        const start = text.lastIndexOf(word, at), end = start + word.length;
        const ignored = this._ignoreList().filter(abbr => {
            const pattern = usesPattern(abbr, plural => isNameOfItsOwn(plural, abbr, this.dictionaries));
            return pattern && [...text.matchAll(pattern)].some(m => m.index < end && m.index + m[0].length > start);
        });
        return ignored.length ? { ignored } : null;
    },

    _clearContextAbbr() {
        this._contextAbbr = null;
    },

    /** The reader is building one of its menus: add ours to it. */
    _onReaderMenu(event) {
        const c = this._contextAbbr;
        this._clearContextAbbr();
        if (!c || this._stopped || !event || !event.reader || typeof event.append !== 'function') return;
        if (Date.now() - c.at > this.CONTEXT_MS) return;
        if (c.reader.itemID !== event.reader.itemID) return;
        const { abbr, meaning, ignored } = c;
        const window = event.reader._window || Zotero.getMainWindow();
        if (ignored) {
            event.append({
                label: 'Stop Ignoring \u201c' + ignored[0] + '\u201d (Abbreviation Helper)',
                onCommand: () => this._stopIgnoringFromReader(ignored, window)
            });
            return;
        }
        // Given together, the two sit together, in one group of the menu.
        event.append({
            label: 'Edit \u201c' + abbr + '\u201d\u2026 (Abbreviation Helper)',
            onCommand: () => this._editFromReader(abbr, meaning, window).catch(e => this.log('Edit failed: ' + e))
        }, {
            label: 'Ignore \u201c' + abbr + '\u201d (Abbreviation Helper)',
            onCommand: () => this._ignoreFromReader(abbr, window)
        });
    },

    /**
     * Ask for the meaning of a short form, starting from the one shown, and
     * keep it as one of the user's own definitions, used in every paper.
     * Emptying the field takes an own definition back, so the meaning the
     * plugin finds shows again.
     */
    async _editFromReader(abbr, meaning, window) {
        // The own definitions this meaning comes from: the one of this short
        // form, or, where it has none, the one it gets as another spelling
        // ("EVs" for "EV"). That one is changed, not a second one added.
        const defs = this._userDefinitions(), same = Object.keys(defs).filter(key => sameShortForm(key, abbr));
        const from = Object.hasOwn(defs, abbr) ? abbr : same.every(key => sameMeaning(defs[key], defs[same[0]])) ? same[0] : null;
        const mine = same.filter(key => from !== null && sameMeaning(defs[key], defs[from]));
        const field = { value: meaning };
        const ok = Services.prompt.prompt(window, 'Abbreviation Helper',
            'What does \u201c' + abbr + '\u201d mean? Your meaning is used in every paper.'
            + (mine.length ? ' Leave it empty to go back to the meaning found for each paper.' : ''),
            field, null, {});
        const entered = String(field.value || '').trim();
        if (!ok || entered === meaning) return;
        try {
            if (entered) for (const key of mine.length ? mine : [abbr]) await this._setUserDefinition(key, entered);
            else for (const key of mine) await this._removeUserDefinition(key);
        } catch (e) {
            this._alertNotSaved(window, e);
        }
    },

    async _ignoreFromReader(abbr, window) {
        try {
            await this._ignoreAbbreviation(abbr);
        } catch (e) {
            this._alertNotSaved(window, e);
        }
    },

    async _stopIgnoringFromReader(ignored, window) {
        try {
            for (const abbr of ignored) await this._stopIgnoring(abbr);
        } catch (e) {
            this._alertNotSaved(window, e);
        }
    }
});
