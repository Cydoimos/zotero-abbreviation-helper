/*
 * Reading a paper: from a PDF in Zotero to its abbreviations. What was read is
 * kept for a while, so changing a setting does not mean reading the PDF again.
 */

Object.assign(AbbreviationHelper, {
    // What was found in each attachment, by item id: { pairs, learned }, where
    // `learned` tells which state of the learned definitions was used. Bounded
    // so a long session with many PDFs cannot grow memory without limit;
    // oldest entries are evicted.
    cache: new Map(),
    CACHE_LIMIT: 50,
    // Extracted text per attachment, so a change to your definitions or the
    // ignore list can be re-detected without reading the PDF again. Texts are
    // large, so only a few are kept.
    textCache: new Map(),
    TEXT_CACHE_LIMIT: 5,
    // The date of the file all that is kept of an attachment was read from.
    _fileTimes: new Map(),
    // The newest reading under way, by item id: { file, newer, text }, where
    // `newer` is the reading that has replaced it (see _textForItem).
    _textReads: new Map(),
    // Per attachment, the ordinary words of its text that are written like a
    // symbol (see ordinaryWords). Few and small, so they outlive the text.
    ordinaryCache: new Map(),

    /**
     * Scan a PDF for abbreviation definitions: the one open in the active
     * reader tab, or, when the library is showing, the first PDF of the
     * selected item (options.readerOnly skips the library). Unless
     * options.silent is set, the list is copied to the clipboard and a preview
     * is shown. Asked for by hand, the PDF is read again.
     */
    async scanCurrent(options) {
        options = options || {};
        const info = await this._getCurrentAttachment({ readerOnly: !!options.readerOnly });
        if (!info) {
            if (!options.silent) {
                Zotero.alert(null, 'Abbreviation Helper', 'Please open a PDF in the Zotero reader or select an item with a PDF attachment.');
            }
            return;
        }
        // Ensure the full dictionary has loaded before detecting so results and
        // the per-item cache are computed with the complete dictionary.
        try { await this._dictionariesReady; } catch (e) {}
        if (this._stopped) return;
        let pairs;
        try {
            pairs = await this._pairsForItem(info.item, !options.silent);
        } catch (err) {
            this.log('Failed to extract text: ' + err);
            throw err;
        }
        if (this._stopped) return pairs;
        // Another paper may be on screen by now, or the library.
        if (this._activeReaderItemID() === info.item.id) this._setActiveHoverPairs(info.item.id, pairs);
        this._installHoverForAllWindows();
        if (!options.silent) this._showDialog(pairs);
        return pairs;
    },

    /**
     * Find the PDF to work on and return { item, path }, or null.
     *
     * The PDF open in the active reader tab comes first. Otherwise (the
     * library is showing, or the reader holds something other than a PDF)
     * the selected item is used, unless options.readerOnly is set: the
     * attachment itself, or the first PDF of a regular item. The background
     * scan passes readerOnly, so browsing the library never triggers a scan.
     *
     * @returns {Promise<{ item: _ZoteroTypes.Item, path: string }|null>}
     */
    async _getCurrentAttachment(options) {
        options = options || {};
        try {
            const itemID = this._activeReaderItemID();
            if (itemID) {
                const found = await this._pdfAttachmentInfo(await Zotero.Items.getAsync(itemID));
                if (found) return found;
            }
        } catch (e) {
            this.log('Could not read the active reader tab: ' + e);
        }
        if (options.readerOnly) return null;

        const pane = Zotero.getActiveZoteroPane();
        if (!pane) return null;
        const sel = pane.getSelectedItems();
        if (!sel || !sel.length) return null;
        const item = sel[0];
        if (item.isAttachment && item.isAttachment()) {
            const found = await this._pdfAttachmentInfo(item);
            if (found) return found;
        }
        const attachments = item.getAttachments ? item.getAttachments() : [];
        for (const id of attachments) {
            const found = await this._pdfAttachmentInfo(await Zotero.Items.getAsync(id));
            if (found) return found;
        }
        return null;
    },

    /** { item, path } for a PDF attachment whose file path is known, else null. */
    async _pdfAttachmentInfo(att) {
        if (!att || !att.isAttachment || !att.isAttachment()) return null;
        if (typeof att.isPDFAttachment === 'function' ? !att.isPDFAttachment()
            : !String(att.attachmentContentType || '').includes('pdf')) return null;
        let path;
        if (typeof att.getFilePath === 'function') path = att.getFilePath();
        if (!path && typeof att.getFilePathAsync === 'function') {
            try { path = await att.getFilePathAsync(); } catch (e) {}
        }
        return path ? { item: att, path } : null;
    },

    /**
     * Detected pairs for an attachment, from the cache when possible. They are
     * found again when the file has changed (or `fresh` is set) and when more
     * has been learned from other papers since. The one place where a result is
     * kept and learned from: only if the paper is still there, and nothing was
     * forgotten while it was read.
     */
    async _pairsForItem(item, fresh) {
        const forgets = this._forgets;
        try { await this._libraryReady; } catch (e) {}
        const file = await this._fileTime(item);
        const known = this._fileTimes.get(item.id) === file ? this.cache.get(item.id) : null;
        let pairs;
        if (!fresh && known && known.learned === this._learnedState) pairs = known.pairs;
        else {
            const text = await this._textForItem(item, file, fresh);
            if (text === null || this._stopped) return [];
            // Another request may have waited for the same text, and been first.
            const found = this.cache.get(item.id);
            if (found && found.learned === this._learnedState && this.textCache.get(item.id) === text) pairs = found.pairs;
            else {
                pairs = this._detectAbbreviations(text, item);
                this.log(`Scanned item ${item.id}: ${pairs.length} abbreviation definitions found.`);
            }
        }
        if (this._forgets === forgets) this._learnFrom(item, pairs);
        // Kept last: what the paper itself teaches changes nothing for it.
        keepRecent(this.cache, item.id, { pairs, learned: this._learnedState }, this.CACHE_LIMIT);
        return pairs;
    },

    /** What was found in this file before, although more may have been learned since; else null. */
    async _pairsFoundBefore(item) {
        const known = this.cache.get(item.id);
        return known && this._fileTimes.get(item.id) === await this._fileTime(item) ? known.pairs : null;
    },

    /** When an attachment's file was last changed, as text ('' when unknown). */
    async _fileTime(item) {
        try { return String(Number(await item.attachmentModificationTime) || ''); } catch (e) { return ''; }
    },

    /**
     * Full text of an attachment: the one kept, if it is of this file (`file`,
     * see _fileTime), or read from it. A reading under way is shared, unless the
     * file has changed since it began or `fresh` is set. The new reading then
     * counts for whoever waited for the old one as well. Null when the paper was
     * deleted meanwhile.
     */
    async _textForItem(item, file, fresh) {
        const kept = this._fileTimes.get(item.id) === file ? this.textCache.get(item.id) : null;
        if (!fresh && typeof kept === 'string') {
            keepRecent(this.textCache, item.id, kept, this.TEXT_CACHE_LIMIT);
            return kept;
        }
        let reading = this._textReads.get(item.id);
        if (fresh || !reading || reading.file !== file) {
            const newer = { file, newer: null, text: null };
            if (reading) reading.newer = newer;
            this._textReads.set(item.id, newer);
            newer.text = this._readText(item, newer);
            reading = newer;
        }
        return reading.text;
    },

    /** Read a text and keep it, with all that is worked out from it, if this reading still counts. */
    async _readText(item, reading) {
        let text = '', failure = null;
        try { text = await this._extractTextForItem(item); } catch (e) { failure = e; }
        if (reading.newer) return reading.newer.text;
        if (this._textReads.get(item.id) !== reading) return null;      // see _dropPaper
        this._textReads.delete(item.id);
        if (failure) throw failure;
        this.cache.delete(item.id);
        keepRecent(this._fileTimes, item.id, reading.file, this.CACHE_LIMIT);
        keepRecent(this.textCache, item.id, text, this.TEXT_CACHE_LIMIT);
        keepRecent(this.ordinaryCache, item.id, ordinaryWords(text), this.CACHE_LIMIT);
        return text;
    },

    /**
     * Extract the full text of a PDF attachment with Zotero's own PDF worker.
     * `Zotero.PDFWorker.getFullText(itemID)` exists in every supported version
     * (7 to 11) and returns { text, ... } with a form feed between pages.
     * A PDF with no text layer gives an empty string, which simply yields no
     * abbreviations.
     *
     * @param {_ZoteroTypes.Item} item Attachment item representing the PDF
     * @returns {Promise<string>} The full extracted text
     */
    async _extractTextForItem(item) {
        const worker = Zotero.PDFWorker;
        if (!worker || typeof worker.getFullText !== 'function') {
            throw new Error('Zotero.PDFWorker.getFullText is not available');
        }
        const result = await worker.getFullText(item.id);
        // Page breaks (form feeds) are kept: the detector uses them to find
        // running headers and footers.
        return (result && typeof result.text === 'string') ? result.text : '';
    },

    /**
     * Abbreviation/definition pairs for a paper's text. The detection itself
     * is the pure function detectAbbreviations() in text/detector.js; this
     * adds the loaded dictionaries (bundled defaults merged with the user's)
     * and, when the setting is on, the definitions of the user's other papers.
     * It changes nothing; learning from the result is a step of its own (see
     * _learnFrom).
     *
     * @param {string} text Text extracted from the PDF
     * @param {_ZoteroTypes.Item} [item] The PDF attachment, which identifies
     *   the paper in the library store; without it the library is not used.
     * @returns {Array<{abbr: string, term: string, source: string, certainty: string}>}
     */
    _detectAbbreviations(text, item) {
        const dicts = this.dictionaries || {};
        const key = item ? this._libraryKey(item) : null;
        if (!this.useLibraryDefinitions || !key) return detectAbbreviations(text, dicts);
        return detectAbbreviations(text, Object.assign({}, dicts, { library: this._libraryDefinitions(key) }));
    },

    /** Forget what was found in every paper, but keep the texts. */
    _dropResults() {
        this.cache.clear();
    },

    /** Forget everything read of one item, and a reading under way: it was deleted. */
    _dropPaper(itemID) {
        for (const map of [this.cache, this.textCache, this.ordinaryCache, this._fileTimes, this._textReads]) map.delete(itemID);
    },

    /**
     * A page of a paper has just been opened. If the paper's file is not the one
     * read before, what was found in that one is dropped, before the pointer
     * can ask for it.
     */
    async _dropIfReplaced(itemID) {
        if (!this._fileTimes.has(itemID)) return;
        const file = await this._fileTime(await Zotero.Items.getAsync(itemID));
        if (!this._fileTimes.has(itemID) || this._fileTimes.get(itemID) === file) return;
        for (const map of [this.cache, this.textCache, this.ordinaryCache, this._fileTimes]) map.delete(itemID);
        if (this.activeHoverItemID !== itemID) return;
        this._setActiveHoverPairs(null, []);
        await this._autoScanActiveReader();
    },

    /**
     * Detect again in every paper, after something detection depends on has
     * changed: the open paper at once (its text is cached, so the PDF is not
     * read again), the others when they are next opened.
     */
    _redetect() {
        this._dropResults();
        this._setActiveHoverPairs(null, []);
        return this._autoScanActiveReader().catch(e => this.log('Auto-scan failed: ' + e));
    }
});
