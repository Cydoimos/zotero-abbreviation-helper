/*
 * The plugin as Zotero sees it: starting, stopping, and a few helpers every part
 * needs.
 *
 * AbbreviationHelper is one object, made of the files in plugin/: this one
 * creates it, and each of the others adds the methods of its subject and the
 * values that belong to them. Every value is changed only by the file that
 * declares it; the others read it or call a method (test/test-structure.js
 * checks this). The Settings window reaches the object through
 * Zotero.AbbreviationHelper.
 */

var AbbreviationHelper = {
    id: null,
    version: null,
    rootURI: null,
    initialized: false,
    // Marks the tooltip elements this copy of the plugin creates, so a tooltip
    // left in a reader page by an earlier version is replaced rather than
    // reused (see _ensureHoverTooltip).
    _instanceToken: '',

    // Set when the plugin shuts down. Work that was already under way (a scan
    // waiting for Zotero's PDF worker, say) checks it before touching the
    // reader, so a disabled or updated plugin leaves nothing behind.
    _stopped: false,

    /** Start the plugin, once. */
    init({ id, version, rootURI }) {
        if (this.initialized) return;
        this.id = id;
        this.version = version;
        this.rootURI = rootURI;
        this._instanceToken = 'ah-' + Date.now() + '-' + Math.random().toString(36).slice(2);
        this._loadPrefs();
        this._watchPrefs();
        this._settleUsesKey();
        this._startDictionaries();
        this._startLibrary();
        // The preference pane runs in the Settings window, a separate document
        // with no reference to this scope. Zotero is the one object both can
        // see, so the pane reaches the plugin through it.
        Zotero.AbbreviationHelper = this;
        this.initialized = true;
    },

    /**
     * Called first when the plugin shuts down. Marks it stopped, so a scan
     * still waiting on Zotero's PDF worker shows, learns and saves nothing
     * when it finishes, and stops the background scan and the tab watcher.
     * Resolves when what was already being saved is saved, or after 3 s;
     * Zotero waits for it before it starts another version or quits.
     */
    stop() {
        this._stopped = true;
        const saved = this._flushLibrary();
        this._stopAutoScanTimer();
        this._letGo();
        let timer = null;
        return Promise.race([
            Promise.allSettled([saved, this._configQueue, this._libraryWrites]),
            new Promise(resolve => { timer = setTimeout(resolve, 3000); })
        ]).finally(() => clearTimeout(timer));
    },

    /** Write to Zotero's debug log. */
    log(msg) {
        Zotero.debug("Abbreviation Helper: " + msg);
    },

    /** macOS has other names for the keys, and Command where others have Ctrl. */
    _isMac() {
        return !!Zotero.isMac;
    },

    /**
     * The folder for the plugin's own files, or, with a name, a file in it; null
     * if Zotero has no data folder.
     */
    _dataPath(name) {
        let base = null;
        try { base = Zotero.DataDirectory.dir; } catch (e) {}
        if (!base) return null;
        const separator = base.includes('\\') ? '\\' : '/';
        return [base.replace(/[\\/]+$/, ''), 'abbreviation-helper'].concat(name || []).join(separator);
    },

    /** `v` if it is a plain object, otherwise a new empty one. */
    _plainObject(v) {
        return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
    }
};
