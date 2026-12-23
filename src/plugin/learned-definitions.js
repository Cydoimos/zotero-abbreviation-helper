/*
 * Definitions from the user's other papers.
 *
 * Researchers read many papers from one field, where an abbreviation usually
 * means the same thing. So the definitions each paper gives (only those the
 * letters confirm) are kept, per PDF, in library-definitions.json next to the
 * abbreviations file, and offered for papers that use an abbreviation without
 * defining it, marked as coming from the library. Nothing is kept or used while
 * the setting is off, and nothing is kept while meanings are not shown at all.
 * Only papers that are opened (or scanned from the Tools menu) are read; the
 * library is never scanned as a whole. What a paper gave goes when the paper is
 * deleted.
 */

Object.assign(AbbreviationHelper, {
    // { items: { "library/paper/attachment": { short form: meaning } } }, as in
    // the file, and settled once that has been read.
    libraryStore: { items: {} },
    _libraryReady: null,
    // The same by short form, worked out when first needed (see _indexOfLibrary):
    // { library, index }, for one of Zotero's libraries or, with null, for all.
    _libraryIndex: null,
    // Grows with every change to the learned definitions.
    _learnedState: 0,
    // How often "Forget" was pressed. A paper being read at that moment is not
    // learned from when it is done (see _pairsForItem).
    _forgets: 0,
    // Papers open while their definitions were forgotten; they are learned
    // from again once they have been closed.
    _notLearnedFrom: new Set(),
    // Papers and attachments deleted since Zotero started, as "library/key".
    _deleted: new Set(),
    // The file is there but could not be read: nothing is written over it.
    _libraryUnread: false,
    // The file could not be deleted, so "Forget" is not done yet (for Settings).
    forgetFailed: false,
    _librarySaveTimer: null,
    _libraryWrites: null,       // the last write, for the next one to wait for
    LIBRARY_SAVE_DELAY: 2000,

    _libraryPath() {
        let dataDir;
        try { dataDir = Zotero.DataDirectory && Zotero.DataDirectory.dir; } catch (e) {}
        return dataDir ? this._joinPath(dataDir, 'abbreviation-helper', 'library-definitions.json') : null;
    },

    /**
     * A PDF's key in the store, stable across sessions and sync:
     * "library/paper/attachment". The paper is the parent item, so a paper's
     * supplement counts as the same paper, not as another one.
     */
    _libraryKey(item) {
        if (!item) return null;
        if (!item.key) return item.id != null ? 'id:' + item.id : null;
        return (item.libraryID != null ? item.libraryID : '') + '/' + (item.parentKey || item.key) + '/' + item.key;
    },

    /** The paper a store key belongs to: "library/paper"; any other key is its own paper. */
    _paperOfKey(key) {
        const parts = String(key || '').split('/');
        return parts.length === 3 ? parts[0] + '/' + parts[1] : String(key || '');
    },

    /** The Zotero library (My Library, a group) a store key belongs to. */
    _libraryOfKey(key) {
        return String(key || '').split('/')[0];
    },

    _startLibrary() {
        this._libraryReady = this._loadLibrary();
    },

    async _loadLibrary() {
        // Filled in through this name: "Forget" may put a new store in place meanwhile.
        const store = this.libraryStore = { items: {} };
        try {
            store.items = await this._readLibraryFile();
            this._libraryUnread = false;
        } catch (e) {
            this._libraryUnread = true;
            this.log('Could not read the library definitions; tried again before anything is saved: ' + e);
        }
        this._learnedChanged();
    },

    /**
     * What is on disk, { store key: definitions }. Throws when the file cannot
     * be read. One that can, but holds something else, only costs the meanings
     * learned so far.
     */
    async _readLibraryFile() {
        const file = this._libraryPath(), io = await this._getIOUtils();
        if (!file || !(await io.exists(file))) return {};
        const text = await io.readUTF8(file);
        try {
            return this._plainObject(this._plainObject(JSON.parse(text)).items);
        } catch (e) {
            this.log('The library definitions are damaged; starting afresh: ' + e);
            return {};
        }
    },

    /**
     * What the papers of one library define, or those of all (null):
     * short form -> spelling-independent meaning -> { term, papers }.
     */
    _indexOfLibrary(library) {
        if (this._libraryIndex && this._libraryIndex.library === library) return this._libraryIndex.index;
        const index = new Map();
        for (const [key, defs] of Object.entries(this.libraryStore.items || {})) {
            if (library !== null && this._libraryOfKey(key) !== library) continue;
            const paper = this._paperOfKey(key);
            for (const [abbr, term] of Object.entries(defs || {})) {
                if (typeof term !== 'string') continue;
                const sf = singularShortForm(abbr) || abbr;
                const id = flatten(term).replace(/s$/, '');
                if (!index.has(sf)) index.set(sf, new Map());
                const byMeaning = index.get(sf);
                if (!byMeaning.has(id)) byMeaning.set(id, { term, papers: new Set() });
                byMeaning.get(id).papers.add(paper);
            }
        }
        this._libraryIndex = { library, index };
        return index;
    },

    /**
     * Meanings the user's other papers define, as detectAbbreviations()
     * expects them: short form -> [{ term, papers }], counting papers rather
     * than PDFs and leaving out the paper `exceptKey` belongs to. Papers in
     * other Zotero libraries than that one count too, unless switched off.
     */
    _libraryDefinitions(exceptKey) {
        const thisPaper = this._paperOfKey(exceptKey);
        const index = this._indexOfLibrary(this.useOtherLibraries ? null : this._libraryOfKey(exceptKey));
        const out = {};
        for (const [sf, byMeaning] of index) {
            const options = [];
            for (const m of byMeaning.values()) {
                const papers = m.papers.size - (m.papers.has(thisPaper) ? 1 : 0);
                if (papers > 0) options.push({ term: m.term, papers });
            }
            if (options.length) out[sf] = options;
        }
        return out;
    },

    /** How many papers definitions have been learned from (for Settings). */
    _libraryPaperCount() {
        const items = (this.libraryStore && this.libraryStore.items) || {};
        return new Set(Object.keys(items).map(k => this._paperOfKey(k))).size;
    },

    /** Learn the definitions a paper gives, for the user's other papers. */
    _learnFrom(item, pairs) {
        if (this._stopped || !this.useLibraryDefinitions || !this.hoverEnabled || this._notLearnedFrom.has(item.id)) return;
        const key = this._libraryKey(item);
        if (key && !this._isDeleted(key)) this._rememberDefinitions(key, pairs);
    },

    /** Has the paper of a store key, or the attachment, been deleted from Zotero? */
    _isDeleted(key) {
        const [library, paper, attachment] = key.split('/');
        return this._deleted.has(library + '/' + paper) || this._deleted.has(library + '/' + attachment);
    },

    /**
     * Keep the definitions a paper gives: not those that are `unsure` (see
     * detectAbbreviations), and no short form it uses for two things (EVs and
     * EV, say).
     */
    _rememberDefinitions(key, pairs) {
        const defined = (pairs || []).filter(p => p.certainty === 'defined'), times = new Map(), defs = {};
        for (const p of defined) times.set(shortFormKey(p.abbr), (times.get(shortFormKey(p.abbr)) || 0) + 1);
        for (const p of defined) if (!p.unsure && times.get(shortFormKey(p.abbr)) === 1) defs[p.abbr] = p.term;
        const items = this.libraryStore.items;
        if (JSON.stringify(items[key] || {}) === JSON.stringify(defs)) return;
        if (Object.keys(defs).length) items[key] = defs;
        else delete items[key];
        this._learnedChanged();
        this._scheduleLibrarySave();
    },

    /** The learned definitions changed: what was worked out from them is out of date. */
    _learnedChanged() {
        this._libraryIndex = null;
        this._learnedState++;
        this._tellSettings();
    },

    /**
     * Forget every definition learned so far, in memory and on disk, then
     * detect again in the open paper. The papers open now are learned from
     * again only once they have been closed and opened again: asking to
     * forget and finding one paper learned at once looks like it failed.
     * Deleting the file by hand while Zotero runs would not be enough: the
     * copy in memory would be saved again. Rejects when the file stays as it
     * was, neither deleted nor emptied; "Forget" can then be pressed again.
     */
    async _forgetLibrary() {
        if (this._librarySaveTimer) clearTimeout(this._librarySaveTimer);
        this._librarySaveTimer = null;
        this._forgets++;
        this.libraryStore = { items: {} };
        this._libraryUnread = false;
        this._learnedChanged();
        this._notLearnedFrom = this._openItemIDs();
        try {
            await this._queueLibraryWrite(async () => {
                const file = this._libraryPath();
                if (!file) return;
                const io = await this._getIOUtils();
                if (!(await io.exists(file))) return;
                try { await io.remove(file); } catch (e) { await this._writeLibraryFile(io, file); }
            });
            this.forgetFailed = false;
        } catch (e) {
            this.forgetFailed = true;
            throw e;
        } finally {
            await this._redetect();
        }
    },

    /** Papers that were open when everything was forgotten count again once closed. */
    _learnAgainOnceClosed() {
        if (!this._notLearnedFrom.size) return;
        const open = this._openItemIDs();
        for (const id of [...this._notLearnedFrom]) if (!open.has(id)) this._notLearnedFrom.delete(id);
    },

    /**
     * Items were deleted from Zotero for good: so is what they taught, and
     * every meaning shown because of it. `details` is what Zotero tells about
     * them, by id: { libraryID, key }.
     */
    _forgetDeleted(ids, details) {
        const items = this.libraryStore.items;
        for (const id of ids || []) {
            const { libraryID, key } = (details && details[id]) || {};
            if (key) this._deleted.add((libraryID != null ? libraryID : '') + '/' + key);
            this._dropPaper(id);
        }
        const obsolete = Object.keys(items).filter(key => this._isDeleted(key));
        if (!obsolete.length) return;
        for (const key of obsolete) delete items[key];
        this._learnedChanged();
        this._scheduleLibrarySave();
        this._redetect();
    },

    /** Save a moment after the last change, so opening papers in a row writes once. */
    _scheduleLibrarySave() {
        if (this._stopped) return;
        if (this._librarySaveTimer) clearTimeout(this._librarySaveTimer);
        this._librarySaveTimer = setTimeout(() => {
            this._librarySaveTimer = null;
            this._saveLibrary().catch(e => this.log('Could not save the library definitions: ' + e));
        }, this.LIBRARY_SAVE_DELAY);
    },

    /** Save now if a save is pending (at shutdown); resolves once it is saved. */
    _flushLibrary() {
        if (!this._librarySaveTimer) return Promise.resolve();
        clearTimeout(this._librarySaveTimer);
        this._librarySaveTimer = null;
        return this._saveLibrary().catch(e => this.log('Could not save the library definitions: ' + e));
    },

    /**
     * Run writes to the library file one after another, so a save at
     * shutdown or after "Forget" never overlaps one already under way.
     */
    _queueLibraryWrite(write) {
        const run = this._libraryWrites ? this._libraryWrites.then(write, write) : write();
        this._libraryWrites = run.catch(() => {});
        return run;
    },

    _saveLibrary() {
        return this._queueLibraryWrite(async () => {
            const file = this._libraryPath();
            if (!file) return;
            const io = await this._getIOUtils();
            if (this._libraryUnread) {
                // Read at last, or nothing is written; what was learned since counts.
                const store = this.libraryStore, onDisk = Object.entries(await this._readLibraryFile());
                store.items = Object.assign(Object.fromEntries(onDisk.filter(([key]) => !this._isDeleted(key))), store.items);
                this._libraryUnread = false;
                this._learnedChanged();
            }
            await io.makeDirectory(this._joinPath(Zotero.DataDirectory.dir, 'abbreviation-helper'), { ignoreExisting: true });
            await this._writeLibraryFile(io, file);
            if (!this.forgetFailed) return;
            this.forgetFailed = false;
            this._tellSettings();
        });
    },

    /** Write what is learned now, through a temporary file that then takes its place. */
    async _writeLibraryFile(io, file) {
        const text = JSON.stringify({
            _comment: 'Definitions read in the papers you opened, used for papers that do not define an '
                + 'abbreviation. Kept by Abbreviation Helper; forget them in its settings.',
            version: 1,
            items: this.libraryStore.items
        });
        await io.writeUTF8(file, text, { tmpPath: file + '.tmp' });
    }
});
