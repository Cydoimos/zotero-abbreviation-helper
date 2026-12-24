/*
 * The dictionaries in use: what ships with the plugin (data/), with the user's
 * abbreviations file on top.
 */

// The sections of an abbreviations file.
var SECTIONS = { userDefs: 'entries', ignore: 'list', databases: 'list', staticDefs: 'entries', commonKnownDefs: 'entries' };

/** What is wrong with the shape of one of these sections, in words, or ''. A missing one is fine. */
function sectionProblem(name, value) {
    if (value == null) return '';
    const isList = Array.isArray(value);
    if (SECTIONS[name] === 'list') return isList ? '' : '"' + name + '" has to be a list in square brackets, such as ["NEB"].';
    return typeof value === 'object' && !isList ? '' : '"' + name + '" has to have its entries in braces, such as { "ABC": "meaning" }.';
}

// The address of a database: http(s), then a host without a name or password
// before it, and with nothing in it that a host cannot hold.
var WEB_ADDRESS = /^https?:\/\/(?:[\p{L}\p{N}_](?:[\p{L}\p{N}._-]*[\p{L}\p{N}_])?|\[[\da-f:.]+\])(?::\d{1,5})?(?:[/?#]|$)/iu;

Object.assign(AbbreviationHelper, {
    // Abbreviation dictionaries, loaded from the bundled data/abbreviations.json
    // and data/glossary.json, plus an optional user-editable file in the Zotero
    // data directory.
    dictionaries: null,
    _dictionariesReady: null,
    // Why the abbreviations file could not be read, or null when it is fine.
    // While it is set, nothing writes to the file.
    userFileError: null,
    _latestLoad: 0,             // counts the loads, see _loadDictionaries
    _bundled: null,             // what ships with the plugin, once read

    /**
     * Start with a small built-in fallback, so the plugin still works if the
     * bundled JSON cannot be read, then load the full and user dictionaries
     * asynchronously. Scans await _dictionariesReady before detecting.
     * An older version's defaults are settled first: that looks for the
     * abbreviations file before loading creates it.
     */
    _startDictionaries() {
        this.dictionaries = this._embeddedFallbackDictionaries();
        this._dictionariesReady = this._keepOlderDefaults()
            .catch(e => this.log('Could not check for an older version: ' + e))
            .then(() => this._loadDictionaries())
            .catch(e => {
                this.log('Dictionary load failed; using built-in fallback: ' + e);
                return this.dictionaries;
            });
    },

    /**
     * Load the bundled dictionary, then merge an optional user-editable copy
     * from the Zotero data directory over it. Never throws: any failure falls
     * back to whatever has loaded so far, and one in the user's file is kept
     * in userFileError, for Settings. When a second load starts before the
     * first is done, the second counts: it read the file later.
     */
    async _loadDictionaries() {
        const load = ++this._latestLoad;
        let dicts = await this._bundledDictionaries(), problem = null;

        // The user-editable file in the Zotero data directory. It is created
        // on first run; its entries extend/override the defaults.
        try {
            const userDicts = await this._loadOrCreateUserDictionary();
            if (userDicts) dicts = this._mergeDictionaries(dicts, userDicts);
        } catch (e) {
            problem = e.why || String(e);
            this.log('Could not read user dictionary: ' + e);
        }
        if (load !== this._latestLoad) return this.dictionaries;

        this.userFileError = problem;
        this.dictionaries = dicts;
        // Drop any results found before the full dictionary was ready.
        this._dropResults();
        this._tellSettings();
        this.log('Dictionaries ready: ' + Object.keys(dicts.staticDefs).length +
            ' static, ' + Object.keys(dicts.commonKnownDefs).length + ' curated and ' +
            Object.keys((dicts.pubmed || {}).terms || {}).length + ' PubMed glossary entries.');
        return dicts;
    },

    /** What ships inside the plugin, read once: the defaults and the PubMed glossary. */
    async _bundledDictionaries() {
        if (this._bundled) return this._bundled;
        const read = async name => {
            const resp = await fetch(this.rootURI + 'data/' + name);
            return resp && resp.ok ? resp.json() : null;
        };
        let dicts = null, pubmed = null;
        try {
            dicts = this._normaliseDictionaries(await read('abbreviations.json'));
        } catch (e) {
            this.log('Could not read bundled dictionary: ' + e);
        }
        try {
            // Drawn from PubMed (see eval/glossary).
            const { terms, fields } = await read('glossary.json') || {};
            if (terms && fields) pubmed = { terms, fields };
        } catch (e) {
            this.log('Could not read the PubMed glossary: ' + e);
        }
        const all = Object.assign(dicts || this._embeddedFallbackDictionaries(), { pubmed });
        if (dicts && pubmed) this._bundled = all;
        return all;
    },

    /**
     * Minimal general-purpose fallback used only if both the bundled JSON and
     * the user dictionary fail to load. Locally defined abbreviations are still
     * detected without any dictionary; this only preserves a few very common
     * glossary lookups so hover never comes up completely empty.
     */
    _embeddedFallbackDictionaries() {
        return {
            userDefs: {},
            ignore: [],
            databases: [],
            staticDefs: {},
            commonKnownDefs: {
                'DNA': [{ term: 'deoxyribonucleic acid', ambiguity: 'low' }],
                'RNA': [{ term: 'ribonucleic acid', ambiguity: 'low' }],
                'PCR': [{ term: 'polymerase chain reaction', ambiguity: 'low' }],
                'ELISA': [{ term: 'enzyme-linked immunosorbent assay', ambiguity: 'low' }],
                'PBS': [{ term: 'phosphate buffered saline', ambiguity: 'low' }],
                'DMSO': [{ term: 'dimethyl sulfoxide', ambiguity: 'low' }],
                'BSA': [{ term: 'bovine serum albumin', ambiguity: 'low' }],
                'FBS': [{ term: 'fetal bovine serum', ambiguity: 'low' }]
            }
        };
    },

    /**
     * The sections of an abbreviations file in the shape the plugin works
     * with, or null for no file. What cannot be understood (a section or an
     * entry typed by hand in another shape) is left out and named in
     * `leftOut`; the rest is used.
     */
    _normaliseDictionaries(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const leftOut = [];
        const section = name => {
            const problem = sectionProblem(name, raw[name]);
            if (problem) leftOut.push(problem);
            return problem || raw[name] == null ? (SECTIONS[name] === 'list' ? [] : {}) : raw[name];
        };
        const filled = v => typeof v === 'string' && !!v.trim();
        // A named section's usable entries, each as `read` returns it (null: not usable).
        const entries = (name, read) => {
            const usable = new Map();
            for (const [written, value] of Object.entries(section(name))) {
                const sf = written.trim(), entry = sf ? read(value, sf) : null;
                if (entry === null) {
                    leftOut.push('"' + written + '" in "' + name + '" has no meaning in quotes.');
                    continue;
                }
                // "EV" and "EV ": the one written without spaces counts.
                if (usable.has(sf)) leftOut.push('"' + sf + '" is in "' + name + '" twice, once with a space before or after it.');
                if (!usable.has(sf) || written === sf) usable.set(sf, entry);
            }
            return Object.fromEntries(usable);
        };
        const meaning = v => (filled(v) ? v : null);
        // A glossary meaning is { term, ambiguity, context }; a plain text counts
        // too. An empty context would be found in every paper.
        const option = (v, sf) => {
            if (filled(v)) return { term: v, ambiguity: 'low' };
            if (!v || !filled(v.term)) return null;
            const all = [].concat(v.context || []), context = all.filter(filled);
            if (context.length < all.length) leftOut.push('The "context" of "' + sf + '" has an entry that is not a text.');
            return Object.assign({}, v, { context });
        };
        const options = (v, sf) => {
            const all = [].concat(v).map(one => option(one, sf));
            return all.includes(null) ? null : all;
        };
        return {
            staticDefs: entries('staticDefs', meaning),
            commonKnownDefs: entries('commonKnownDefs', options),
            // Your own definitions. Unlike staticDefs these are authoritative:
            // they are shown even when the paper defines the term differently.
            userDefs: entries('userDefs', meaning),
            // Abbreviations to never display, for suppressing false positives.
            ignore: section('ignore').map(sf => String(sf || '').trim()).filter(Boolean),
            // Database lookup links.
            databases: section('databases').filter(d => {
                if (!d || !filled(d.label)) return false;
                const ok = WEB_ADDRESS.test(String(d.url).replace(/\{(?:q|raw)\}/g, 'x'));
                if (!ok) leftOut.push('The address of the database "' + d.label + '" has to be a web address, starting with https:// or http://, without a user name or password.');
                return ok;
            }).map(d => Object.assign({}, d, { group: d.group || 'Databases' })),
            leftOut
        };
    },

    /** Shallow-merge two dictionaries; entries in `extra` win. */
    _mergeDictionaries(base, extra) {
        base = base || {}; extra = extra || {};
        // A user-supplied database list replaces the defaults outright, so
        // entries can be removed and not just added to.
        const databases = (extra.databases && extra.databases.length)
            ? extra.databases : (base.databases || []);
        return {
            staticDefs: Object.assign({}, base.staticDefs, extra.staticDefs),
            commonKnownDefs: Object.assign({}, base.commonKnownDefs, extra.commonKnownDefs),
            userDefs: Object.assign({}, base.userDefs, extra.userDefs),
            ignore: [].concat(base.ignore || [], extra.ignore || []),
            databases,
            pubmed: base.pubmed,
            leftOut: extra.leftOut || []
        };
    },

    /** Re-read the dictionaries from disk and refresh the active reader. */
    async _reloadDictionaries(window) {
        try {
            this._dictionariesReady = this._loadDictionaries();
            await this._dictionariesReady;
            await this._redetect();
            if (window && this.userFileError) {
                Zotero.alert(window, 'Abbreviation Helper',
                    'Your abbreviations file could not be read, so your own entries are not in use.\n\n'
                    + this.userFileError + '\n\nOpen the file, correct it, then reload it. '
                    + 'The plugin will not change the file until then.');
            } else if (window) {
                const leftOut = this.dictionaries.leftOut || [], mine = Object.keys(this._userDefinitions()).length;
                Zotero.alert(window, 'Abbreviation Helper',
                    'Abbreviations file reloaded: ' + mine + (mine === 1 ? ' abbreviation' : ' abbreviations') + ' of your own, '
                    + this._ignoreList().length + ' ignored.'
                    + (leftOut.length ? '\n\nPart of it is not in use:\n' + leftOut.slice(0, 10).join('\n') : ''));
            }
        } catch (e) {
            this.log('Reload failed: ' + e);
            if (window) Zotero.alert(window, 'Abbreviation Helper', 'Could not reload the abbreviations file. See the Zotero log for details.');
        }
    }
});
