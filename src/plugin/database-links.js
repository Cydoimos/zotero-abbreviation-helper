/*
 * Tooltip 2: links that look a name up in gene, protein, cell-line and chemical
 * databases. Nothing is sent anywhere until one is chosen.
 */

Object.assign(AbbreviationHelper, {
    /** Databases from the abbreviations file, minus any switched off. */
    _enabledDatabases() {
        // The master switch short-circuits everything downstream: link lookup,
        // the tooltip section, and the hover listener's early-out.
        if (!this.databaseLinksEnabled) return [];
        const all = (this.dictionaries && this.dictionaries.databases) || [];
        const off = this._disabledDatabaseLabels(), on = this._enabledDatabaseLabels();
        return all.filter(d => this._isDatabaseOn(d, off, on));
    },

    // The two preferences hold names separated by "|", which a name may contain.
    _storedLabel(label) { return String(label).replace(/\|/g, '/').trim(); },

    /**
     * Whether one database is currently on. The menu is authoritative: an
     * explicit choice made there outranks the `enabled` flag in the file, so
     * a database shipped as `enabled: false` can still be switched on rather
     * than being a checkbox that does nothing.
     */
    _isDatabaseOn(db, off = this._disabledDatabaseLabels(), on = this._enabledDatabaseLabels()) {
        if (!db || !db.label) return false;
        const label = this._storedLabel(db.label);
        if (off.has(label)) return false;
        if (on.has(label)) return true;
        return db.enabled !== false;
    },

    /** Labels switched off via the Tools menu (persisted as a preference). */
    _disabledDatabaseLabels() {
        return this._labelSet('disabledDatabases');
    },

    /** Labels switched on via the Tools menu, overriding the file's default. */
    _enabledDatabaseLabels() {
        return this._labelSet('enabledDatabases');
    },

    _labelSet(pref) {
        const raw = String(this._getPref(pref, '') || '');
        return new Set(raw.split('|').map(x => x.trim()).filter(Boolean));
    },

    _setDatabaseEnabled(label, enabled) {
        // Both lists are maintained so the two prefs can never disagree.
        const off = this._disabledDatabaseLabels();
        const on = this._enabledDatabaseLabels();
        const name = this._storedLabel(label);
        if (enabled) { off.delete(name); on.add(name); }
        else { on.delete(name); off.add(name); }
        this._setPref('disabledDatabases', [...off].join('|'));
        this._setPref('enabledDatabases', [...on].join('|'));
    },

    /** Distinct group names, in the order they appear in the config. */
    _databaseGroups() {
        const all = (this.dictionaries && this.dictionaries.databases) || [];
        const seen = [];
        for (const d of all) {
            const g = d.group || 'Databases';
            if (seen.indexOf(g) === -1) seen.push(g);
        }
        return seen;
    },

    /**
     * The database links for a word: { symbol, groups }, or null when there is
     * nothing in it to search for. `name` is the longer name the word is part
     * of on the page, if any (see moleculeNameAt).
     */
    _lookupDatabaseLinks(word, name) {
        const symbol = name || this._searchableSymbol(word);
        if (!symbol) return null;

        // {q} is the name the way gene databases list it, Greek letters by
        // their initial and no hyphens (TGFB1 for TGF-β1), and {raw} keeps the
        // hyphens. In a name with a word in it, both stay readable
        // (beta-catenin, HMG-CoA reductase).
        const wordy = /\p{Ll}{3}/u.test(symbol);
        const latin = symbol.replace(/[\u0370-\u03ff]/gu, letter => {
            const spelled = GREEK_NAMES[letter.toLowerCase()] || letter;
            return wordy ? spelled : spelled.charAt(0).toUpperCase();
        });
        const q = encodeURIComponent(wordy ? latin : latin.replace(/-/g, ''));
        const qRaw = encodeURIComponent(latin);
        const expand = (url) => String(url).replace(/\{q\}/g, q).replace(/\{raw\}/g, qRaw);

        const enabled = this._enabledDatabases();
        if (!enabled.length) return null;

        const groups = [];
        for (const groupLabel of this._databaseGroups()) {
            const links = enabled
                .filter(d => (d.group || 'Databases') === groupLabel)
                .map(d => ({ label: d.label, url: expand(d.url) }));
            if (links.length) groups.push({ groupLabel, links });
        }
        if (!groups.length) return null;
        return { symbol, groups };
    },

    /**
     * The symbol in a hovered word that is worth searching for, or ''. A word
     * the paper gives a meaning counts as one even in Title case (Akt); a word
     * of the paper that only happens to be in capitals does not.
     */
    _searchableSymbol(word) {
        const trimmed = this._trimToken(word), symbol = symbolIn(trimmed);
        const hasMeaning = !!this._entryFor(trimmed);
        if (!symbol) return hasMeaning && /^\p{Lu}\p{Ll}{2,}$/u.test(trimmed) ? trimmed : '';
        return hasMeaning || !this._isOrdinaryWord(symbol) ? symbol : '';
    },

    /**
     * Is a symbol just an ordinary word of the paper on screen (see
     * ordinaryWords)? Where the text is not known, as in an EPUB, only the
     * words that are ordinary in any text count: THE, AND, FIGURE.
     */
    _isOrdinaryWord(symbol) {
        const ordinary = this.ordinaryCache.get(this.activeHoverItemID);
        if (ordinary) return ordinary.has(symbol);
        const word = symbol.toLowerCase();
        return FUNCTION_WORDS.has(word) || NOT_SHORT_FORMS.has(word);
    },

    /**
     * Database links as one row of choices, in the order of their groups.
     * The group names stay in the settings: in the tooltip, a database's
     * name says what it holds.
     */
    _addLinkGroups(doc, tip, groups) {
        this._addChoices(doc, tip, [].concat(...groups.map(g => g.links)).map(link => ({
            label: link.label, href: link.url, choose: () => this._openExternalURL(link.url)
        })), true);
    },

    /** Open a page in the user's browser. Zotero refuses anything but http(s). */
    _openExternalURL(url) {
        try { Zotero.launchURL(url); } catch (e) { this.log('Could not open ' + url + ': ' + e); }
    }
});
