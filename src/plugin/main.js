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

    /**
     * Initialise the plugin.  Stores metadata and ensures we only
     * initialise once.
     */
    init({ id, version, rootURI }) {
        if (this.initialized) return;
        this.id = id;
        this.version = version;
        this.rootURI = rootURI;
        this._instanceToken = 'ah-' + Date.now() + '-' + Math.random().toString(36).slice(2);
        // Restore saved user preferences (hover mode, Shift behavior, enabled
        // database groups) so they persist across Zotero restarts.
        this._loadPrefs();
        this._settleUsesKey();
        this._startDictionaries();
        this._startLibrary();
        // The preference pane runs in the Settings window, a separate document
        // with no reference to this scope. Zotero is the one object both can
        // see, so the pane reaches the plugin through it.
        try { Zotero.AbbreviationHelper = this; } catch (e) {}
        this._watchPrefs();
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

    /**
     * Write a debug message prefaced with the plugin name.
     */
    log(msg) {
        Zotero.debug("Abbreviation Helper: " + msg);
    },

    /** True on macOS; used only to label keys the way the platform names them. */
    _isMac() {
        try {
            if (typeof Zotero !== 'undefined' && typeof Zotero.isMac === 'boolean') return Zotero.isMac;
        } catch (e) {}
        try { return /Mac/i.test(Services.appinfo.OS || ''); } catch (e) {}
        return false;
    },

    /** IOUtils, preferring the runtime global and falling back to the module. */
    async _getIOUtils() {
        if (typeof IOUtils !== 'undefined') return IOUtils;
        const mod = await ChromeUtils.importESModule('resource://gre/modules/IOUtils.sys.mjs');
        return mod.IOUtils;
    },

    /** Join path segments using the separator implied by the base path. */
    _joinPath(base, ...parts) {
        const sep = base && base.indexOf('\\') !== -1 ? '\\' : '/';
        let out = String(base).replace(/[\\\/]+$/, '');
        for (const p of parts) out += sep + p;
        return out;
    },

    /** `v` if it is a plain object, otherwise a new empty one. */
    _plainObject(v) {
        return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
    }
};
