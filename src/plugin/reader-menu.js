/*
 * The reader's right-click menu: correcting or ignoring an abbreviation where it
 * is seen.
 */

Object.assign(AbbreviationHelper, {
    // The reader opens one menu over the page and another over a highlight.
    READER_MENUS: ['createViewContextMenu', 'createAnnotationContextMenu'],

    // How long the word under a right-click stays the menu's subject. The
    // reader builds its menu straight after the click; this only keeps a
    // menu opened another way (the keyboard, the sidebar) from naming an old word.
    CONTEXT_MS: 2000,
    // The abbreviation right-clicked last: { abbr, meaning, at, reader }.
    _contextAbbr: null,
    _readerMenuHandler: null,

    /**
     * Add "Edit “SF”…" and "Ignore “SF”" to the reader's own context menu
     * when the word right-clicked has a meaning, so a wrong one can be
     * corrected or dropped where it is seen. Optional: without the Reader API
     * the Settings window and the Tools menu do the same. Both are kept in the
     * abbreviations file and can be taken back in the Settings window.
     */
    registerReaderMenu() {
        try {
            if (!Zotero.Reader || typeof Zotero.Reader.registerEventListener !== 'function') return false;
            this._readerMenuHandler = (event) => this._onReaderMenu(event);
            for (const menu of this.READER_MENUS) {
                Zotero.Reader.registerEventListener(menu, this._readerMenuHandler, this.id);
            }
            return true;
        } catch (e) {
            this.log('Could not add to the reader\'s context menu: ' + e);
            return false;
        }
    },

    unregisterReaderMenu() {
        try {
            if (this._readerMenuHandler && Zotero.Reader && typeof Zotero.Reader.unregisterEventListener === 'function') {
                for (const menu of this.READER_MENUS) {
                    Zotero.Reader.unregisterEventListener(menu, this._readerMenuHandler);
                }
            }
        } catch (e) {}
        this._readerMenuHandler = null;
        this._contextAbbr = null;
    },

    /** A right-click on the page: remember the abbreviation under it, if any. */
    _onReaderContextMenu(doc, event) {
        this._clearContextAbbr();
        if (this._stopped || !event || !this._useMeaningsOf(doc)) return;
        let entry = null;
        try {
            const token = this._wordAtPoint(doc, event.clientX, event.clientY);
            entry = token ? this._lookupHover(token) : null;
        } catch (e) {}
        if (entry && entry.abbr) {
            // The meaning of the short form itself: over "anti-EV" the tooltip
            // says "anti–extracellular vesicle", which is not what EV means.
            const own = this.activeHoverMap.get(entry.abbr) || entry;
            const { meaning } = this._meaningAndOrigin(own.term, own.certainty);
            this._contextAbbr = { abbr: entry.abbr, meaning, at: Date.now(), reader: this._docReader.get(doc) };
        }
        // The menu covers the tooltip; it would otherwise linger under it.
        this._forgetHover(doc);
    },

    _clearContextAbbr() {
        this._contextAbbr = null;
    },

    /** The reader is building one of its menus: add ours to it. */
    _onReaderMenu(event) {
        const c = this._contextAbbr;
        this._clearContextAbbr();
        if (!c || this._stopped || !event || typeof event.append !== 'function') return;
        if (Date.now() - c.at > this.CONTEXT_MS) return;
        if (c.reader && event.reader && c.reader.itemID !== event.reader.itemID) return;
        const { abbr, meaning } = c;
        const window = this._windowOfReader(event.reader);
        // Given together, the two sit together, in one group of the menu.
        event.append({
            label: 'Edit \u201c' + abbr + '\u201d\u2026 (Abbreviation Helper)',
            onCommand: () => {
                this._editFromReader(abbr, meaning, window).catch(err => this.log('Edit failed: ' + err));
            }
        }, {
            label: 'Ignore \u201c' + abbr + '\u201d (Abbreviation Helper)',
            onCommand: () => {
                this._ignoreFromReader(abbr, window).catch(err => this.log('Ignore failed: ' + err));
            }
        });
    },

    /** The window a reader is in: its own when opened in one, or the main window. */
    _windowOfReader(reader) {
        try { if (reader && reader._window) return reader._window; } catch (e) {}
        return Zotero.getMainWindow ? Zotero.getMainWindow() : null;
    },

    /**
     * Ask for the meaning of a short form, starting from the one shown, and
     * keep it as one of the user's own definitions, used in every paper.
     * Emptying the field takes an own definition back, so the meaning the
     * plugin finds shows again.
     */
    async _editFromReader(abbr, meaning, window) {
        // An own definition may be under the other number ("EVs" for "EV"):
        // that one is changed, not a second one added. The last one counts.
        const own = Object.keys(this._userDefinitions()).filter(key => sameShortForm(key, abbr));
        const field = { value: meaning };
        const ok = Services.prompt.prompt(window, 'Abbreviation Helper',
            'What does \u201c' + abbr + '\u201d mean? Your meaning is used in every paper.'
            + (own.length ? ' Leave it empty to go back to the meaning found for each paper.' : ''),
            field, null, {});
        const entered = String(field.value || '').trim();
        if (!ok || entered === meaning) return;
        try {
            if (entered) await this._setUserDefinition(own.length ? own[own.length - 1] : abbr, entered);
            else for (const key of own) await this._removeUserDefinition(key);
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

    _alertNotSaved(window, error) {
        this.log('Could not save the change: ' + error);
        try { Zotero.alert(window, 'Abbreviation Helper', this._saveFailedMessage(error)); } catch (e) {}
    }
});
