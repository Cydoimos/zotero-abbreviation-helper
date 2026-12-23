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
    // When each attachment's file was last changed, to notice a new one.
    _fileTimes: new Map(),
    // Readings under way, by item id: a second request waits for the first.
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
     * found again when the file has changed (or `fresh` is set), and when more
     * has been learned from other papers since, as long as the text is still
     * at hand: detecting takes a moment, reading a PDF can take seconds.
     */
    async _pairsForItem(item, fresh) {
        const time = await this._fileTime(item);
        const known = this.cache.get(item.id), sameFile = !fresh && this._fileTimes.get(item.id) === time;
        if (known && sameFile && (known.learned === this._learnedState || !this.textCache.has(item.id))) return known.pairs;
        if (!sameFile) this.textCache.delete(item.id);
        const text = await this._textForItem(item);
        try { await this._libraryReady; } catch (e) {}
        if (this._stopped) return [];
        keepRecent(this._fileTimes, item.id, time, this.CACHE_LIMIT);
        const pairs = this._detectAbbreviations(text, item);
        this._learnFrom(item, pairs);
        this._cacheResult(item.id, pairs);
        this.log(`Scanned item ${item.id}: ${pairs.length} abbreviation definitions found.`);
        return pairs;
    },

    /** Store a scan result. */
    _cacheResult(itemID, pairs) {
        keepRecent(this.cache, itemID, { pairs, learned: this._learnedState }, this.CACHE_LIMIT);
    },

    /** When an attachment's file was last changed, as text ('' when unknown). */
    async _fileTime(item) {
        try { return String(Number(await item.attachmentModificationTime) || ''); } catch (e) { return ''; }
    },

    /** Full text of an attachment, kept for the few most recently used items. */
    async _textForItem(item) {
        let text = this.textCache.get(item.id);
        if (typeof text !== 'string') {
            let reading = this._textReads.get(item.id);
            if (!reading) {
                reading = this._extractTextForItem(item).finally(() => this._textReads.delete(item.id));
                this._textReads.set(item.id, reading);
            }
            text = await reading;
            keepRecent(this.ordinaryCache, item.id, ordinaryWords(text), this.CACHE_LIMIT);
        }
        keepRecent(this.textCache, item.id, text, this.TEXT_CACHE_LIMIT);
        return text;
    },

    /**
     * Extract the full text of a PDF attachment with Zotero's own PDF worker.
     * `Zotero.PDFWorker.getFullText(itemID)` exists in every supported version
     * (7.0 to 10) and returns { text, ... } with a form feed between pages.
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

    /** Forget everything read of one item. */
    _dropPaper(itemID) {
        for (const map of [this.cache, this.textCache, this.ordinaryCache, this._fileTimes]) map.delete(itemID);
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
