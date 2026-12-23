/*
 * Reading the paper on screen ahead of time: as soon as its tab is selected, and
 * by a timer that catches whatever Zotero does not announce.
 */

Object.assign(AbbreviationHelper, {
    autoScanTimer: null,
    autoScanFirstRun: null,
    autoScanInProgress: false,
    _autoScanAgain: false,      // asked for while one was in progress
    _tabObserverID: null,
    // PDFs that could not be read (no file yet, a password, ...), and when.
    _scanFailures: new Map(),

    /**
     * Start the background scan: right away when a reader tab is selected,
     * plus a check every 2.5 s as a safety net and to attach hover listeners
     * to reader pages that finish rendering later.
     */
    _startAutoScanTimer() {
        if (this.autoScanTimer) return;
        this.autoScanTimer = setInterval(() => {
            this._autoScanActiveReader().catch(e => this.log('Auto-scan failed: ' + e));
        }, 2500);
        // Try once shortly after startup/window injection. Tracked so that
        // disabling the plugin within the first second cannot leave a pending
        // scan that runs after shutdown.
        this.autoScanFirstRun = setTimeout(() => {
            this.autoScanFirstRun = null;
            this._autoScanActiveReader().catch(e => this.log('Initial auto-scan failed: ' + e));
        }, 1200);
        this._watchTabs();
    },

    _stopAutoScanTimer() {
        if (this.autoScanTimer) {
            clearInterval(this.autoScanTimer);
            this.autoScanTimer = null;
        }
        if (this.autoScanFirstRun) {
            clearTimeout(this.autoScanFirstRun);
            this.autoScanFirstRun = null;
        }
        this._unwatchTabs();
        this.autoScanInProgress = false;
        this._autoScanAgain = false;
    },

    /**
     * Rescan as soon as the user switches to (or loads) a reader tab, and let
     * go of whatever the last one was showing. Zotero announces tab changes
     * through its notifier in every supported version; if this cannot be set
     * up, the 2.5 s timer still catches up. It announces deleted items too
     * (see _forgetDeleted).
     */
    _watchTabs() {
        if (this._tabObserverID) return;
        try {
            if (!Zotero.Notifier || typeof Zotero.Notifier.registerObserver !== 'function') return;
            this._tabObserverID = Zotero.Notifier.registerObserver({
                notify: (event, type, ids, details) => {
                    if (this._stopped) return;
                    if (type === 'item' && event === 'delete') this._forgetDeleted(ids, details);
                    if (type !== 'tab' || (event !== 'select' && event !== 'load')) return;
                    if (event === 'select') this._letGo();
                    // Read the new tab once Zotero has finished switching to it.
                    setTimeout(() => {
                        this._installHoverOnceDrawn().catch(e => this.log('Failed to install hover in a tab: ' + e));
                        this._autoScanActiveReader().catch(e => this.log('Auto-scan after a tab change failed: ' + e));
                    }, 100);
                }
            }, ['tab', 'item'], 'abbreviationHelper');
        } catch (e) {
            this._tabObserverID = null;
            this.log('Could not watch tab changes; relying on the timer: ' + e);
        }
    },

    _unwatchTabs() {
        try {
            if (this._tabObserverID && Zotero.Notifier && Zotero.Notifier.unregisterObserver) {
                Zotero.Notifier.unregisterObserver(this._tabObserverID);
            }
        } catch (e) {}
        this._tabObserverID = null;
    },

    /**
     * Read the PDF in the selected reader tab ahead of time, and put its
     * meanings in use. Only the reader counts: browsing the library never
     * starts a scan. Called by the timer, on tab changes and after settings
     * change.
     */
    async _autoScanActiveReader() {
        if (this._stopped || !this._anyTooltipOn()) return;
        // One scan at a time; a request that arrives meanwhile (a quick second
        // tab switch, say) runs once the current scan has finished.
        if (this.autoScanInProgress) {
            this._autoScanAgain = true;
            return;
        }
        this.autoScanInProgress = true;
        let itemID = null;
        try {
            try { await this._dictionariesReady; } catch (e) {}
            if (this._stopped) return;
            this._learnAgainOnceClosed();
            // Pages of the reader may have been drawn since the last time.
            this._installHoverForAllWindows();
            let info = null;
            try {
                info = await this._getCurrentAttachment({ readerOnly: true });
            } catch (e) {
                this.log('Could not inspect active reader for auto-scan: ' + e);
                return;
            }
            if (this._stopped) return;
            if (!info || !info.item) {
                // An EPUB or a web page: no PDF's meanings belong there. In the
                // library, those of a paper still open may stay, but not those
                // of one that was closed: it is looked at anew when opened again.
                const leave = this._activeReaderItemID() != null ? this._pointerInAnotherReader()
                    : this._openItemIDs().has(this.activeHoverItemID);
                if (!leave && this.activeHoverItemID !== null) this._setActiveHoverPairs(null, []);
                return;
            }

            itemID = info.item.id;
            // Already showing this paper (even if it defines nothing), or the
            // pointer is in one open in a window of its own.
            if (itemID === this.activeHoverItemID || this._pointerInAnotherReader()) return;
            // Until this paper is read, no meanings are in use rather than
            // those of the last one, and they stay so if it cannot be read.
            this._setActiveHoverPairs(null, []);
            if (this._failedLately(itemID)) return;

            // The tab may have changed after each wait.
            const use = pairs => {
                if (!this._stopped && this._activeReaderItemID() === itemID && !this._pointerInAnotherReader()) this._setActiveHoverPairs(itemID, pairs);
            };
            // What was found before is there at once, also when it is looked for
            // again because of what other papers have taught since.
            const before = await this._pairsFoundBefore(info.item);
            if (before) use(before);
            const pairs = await this._pairsForItem(info.item);
            if (this._stopped) return;
            this._scanFailures.delete(itemID);
            if (pairs !== before) use(pairs);
            this._installHoverForAllWindows();
        } catch (e) {
            if (itemID != null) this._scanFailures.set(itemID, Date.now());
            this.log('Auto-scan extraction/detection failed: ' + e);
        } finally {
            this.autoScanInProgress = false;
            if (this._autoScanAgain && !this._stopped) {
                this._autoScanAgain = false;
                this._autoScanActiveReader().catch(e => this.log('Auto-scan failed: ' + e));
            }
        }
    },

    /**
     * Read a paper that is not the selected tab's (see _useMeaningsOf), or look
     * whether what was found in it before still holds.
     */
    async _readPaper(itemID) {
        if (this._textReads.has(itemID) || this._failedLately(itemID)) return;
        const known = this.cache.get(itemID);
        try {
            await this._dictionariesReady;
            const info = await this._pdfAttachmentInfo(await Zotero.Items.getAsync(itemID));
            if (!info || this._stopped) return;
            const pairs = await this._pairsForItem(info.item);
            if (known && pairs !== known.pairs && this.activeHoverItemID === itemID) this._setActiveHoverPairs(itemID, pairs);
        } catch (e) {
            this._scanFailures.set(itemID, Date.now());
            throw e;
        }
    },

    /** Such a PDF is tried again after 30 s rather than all the time. */
    _failedLately(itemID) {
        return Date.now() - (this._scanFailures.get(itemID) || 0) < 30000;
    }
});
