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
     * "Scan This PDF and Copy List" in the Tools menu: read the PDF again, copy
     * the list to the clipboard and show a preview.
     */
    async scanCurrent() {
        const item = await this._pdfInReader() || await this._selectedPdf();
        if (!item) {
            Zotero.alert(null, 'Abbreviation Helper', 'Please open a PDF in the Zotero reader or select an item with a PDF attachment.');
            return;
        }
        await this._dictionariesReady;
        if (this._stopped) return;
        const pairs = await this._pairsForItem(item, true);
        if (this._stopped) return pairs;
        // Another paper may be on screen by now, or the library.
        if (this._activeReaderItemID() === item.id) this._setActiveHoverPairs(item.id, pairs);
        this._installHoverForAllWindows();
        this._showDialog(pairs);
        return pairs;
    },

    /** The PDF open in the selected reader tab, or null: the library, an EPUB, a web page. */
    async _pdfInReader() {
        const itemID = this._activeReaderItemID();
        return itemID === null ? null : this._asPdf(await Zotero.Items.getAsync(itemID));
    },

    /** The PDF selected in the library, or the first one of the selected item, or null. */
    async _selectedPdf() {
        const pane = Zotero.getActiveZoteroPane();
        const [item] = (pane && pane.getSelectedItems()) || [];
        if (!item) return null;
        if (item.isAttachment()) return this._asPdf(item);
        for (const id of item.isRegularItem() ? item.getAttachments() : []) {
            const pdf = this._asPdf(await Zotero.Items.getAsync(id));
            if (pdf) return pdf;
        }
        return null;
    },

    /** The item itself if it is a PDF whose file is known, else null. */
    _asPdf(item) {
        return item && item.isPDFAttachment() && item.getFilePath() ? item : null;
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
     * The full text of a PDF, from Zotero's own PDF worker, with a form feed
     * between pages: the detector uses those to find running headers and footers.
     * A PDF without a text layer gives '', and so no abbreviations.
     */
    async _extractTextForItem(item) {
        const result = await Zotero.PDFWorker.getFullText(item.id);
        return (result && result.text) || '';
    },

    /**
     * Abbreviation/definition pairs for a paper's text. The detection itself
     * is the pure function detectAbbreviations() in text/detector.js; this
     * adds the loaded dictionaries (bundled defaults merged with the user's)
     * and, when the setting is on, the definitions of the user's other papers.
     * It changes nothing; learning from the result is a step of its own (see
     * _learnFrom). `item` is the PDF, so that its own definitions are not taken
     * for those of another paper; without it, no other papers are used.
     */
    _detectAbbreviations(text, item) {
        const dicts = this.dictionaries || {};
        if (!this.useLibraryDefinitions || !item) return detectAbbreviations(text, dicts);
        return detectAbbreviations(text, Object.assign({}, dicts, { library: this._libraryDefinitions(this._libraryKey(item)) }));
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
