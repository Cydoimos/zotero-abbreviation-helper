/*
 * The abbreviations file, <data folder>/abbreviation-helper/abbreviations.json:
 * the user's own definitions, ignore list and databases.
 *
 * Everything that changes it goes through _editUserConfig(), whether it comes from
 * the Settings window, the Tools menu or the reader, so no change can lose
 * another one or write over a file that could not be read.
 */

Object.assign(AbbreviationHelper, {
    // The abbreviations file as it was before the plugin last changed it is
    // kept beside it, under its name and this ending.
    BACKUP: '.bak',
    // The last edit, for the next one to wait for (see _editUserConfig).
    _configQueue: Promise.resolve(),

    /** Absolute path to the user-editable dictionary, or null if unavailable. */
    _userDictionaryPath() {
        return this._dataPath('abbreviations.json');
    },

    /** Ensure the user dictionary file exists (creating it), returning its path. */
    async _ensureUserDictionaryFile() {
        const file = this._userDictionaryPath();
        if (!file) return null;
        try {
            if (!(await IOUtils.exists(file))) {
                await IOUtils.makeDirectory(this._dataPath(), { ignoreExisting: true });
                // Never over a file that has appeared since.
                await IOUtils.writeUTF8(file, JSON.stringify(this._starterUserConfig(), null, 2), { mode: 'create' });
                this.log('Created editable user dictionary at ' + file);
            }
        } catch (e) {
            this.log('Could not ensure user dictionary file: ' + e);
        }
        return file;
    },

    /**
     * The file created on first run. Deliberately EMPTY rather than a copy of
     * the bundled dictionary: a copy would bury the user's own entries and
     * would permanently shadow later improvements to the shipped defaults.
     */
    _starterUserConfig() {
        return {
            _comment: [
                'Your Abbreviation Helper settings. Most of this can be edited in',
                'Zotero Settings -> Abbreviation Helper. If you edit here instead,',
                'save the file and then use Reload from file in that pane.',
                'userDefs:   "ABC": "your meaning"  - always shown, wins over the paper.',
                'ignore:     ["NEB"]                - never show these.',
                'databases:  [{"group":"Gene/protein databases","label":"UniProt",',
                '             "url":"https://www.uniprot.org/uniprotkb?query={q}","enabled":true}]',
                '            {q} = symbol without hyphens (IL6), {raw} = with them (IL-6).',
                '            A non-empty list here REPLACES the built-in databases.'
            ].join(' '),
            userDefs: {},
            ignore: [],
            databases: []
        };
    },

    /**
     * Read the user dictionary at <dataDir>/abbreviation-helper/abbreviations.json,
     * creating an empty starter file on first run. Returns parsed dictionaries
     * or null. Throws if the file exists but cannot be read, so the caller
     * falls back to the bundled defaults.
     */
    async _loadOrCreateUserDictionary() {
        const file = this._userDictionaryPath();
        if (!file) return null;
        if (await IOUtils.exists(file)) return this._normaliseDictionaries((await this._readUserConfig(file)).config);
        await this._ensureUserDictionaryFile();
        return null;
    },

    /**
     * The abbreviations file: its `text`, and what that says (`config`, an
     * object). If it cannot be read or is not a JSON object, this throws with
     * the reason in words for the user (`why`), so nothing ever writes over a
     * file it could not read. A file that is empty although the last version
     * kept beside it was not (a disk that was full, a crash of the computer) is
     * read from that version.
     */
    async _readUserConfig(file) {
        let text, used;
        try {
            text = used = await IOUtils.readUTF8(file);
            const backup = file + this.BACKUP;
            if (!text.trim() && await IOUtils.exists(backup)) {
                used = await IOUtils.readUTF8(backup);
                this.log('The abbreviations file is empty; using the version before the last change');
            }
        } catch (e) {
            throw this._fileProblem('It could not be opened (' + String((e && e.message) || e) + ').');
        }
        let config = {};
        try {
            if (used.trim()) config = JSON.parse(used);
        } catch (e) {
            throw this._fileProblem('It is not valid JSON (' + String((e && e.message) || e) + '). Comments are not allowed in JSON.');
        }
        if (!config || typeof config !== 'object' || Array.isArray(config)) {
            throw this._fileProblem('It must contain a JSON object, starting with { and ending with }.');
        }
        return { text, config };
    },

    /** An error whose reason is told to the user, with what to do about it. */
    _fileProblem(why, whatToDo = 'Open the file, correct it, then reload it.') {
        return Object.assign(new Error('Abbreviations file: ' + why), { why, whatToDo });
    },

    /**
     * Change one section of the abbreviations file. `change` receives the
     * section as it is on disk now (empty if it is missing) and returns the
     * new one, or null when there is nothing to change; the file is then not
     * written. Everything else in the file is kept as it is.
     *
     * Every edit starts from the file rather than from memory, and edits run
     * one at a time, so two changes made in quick succession both survive. So
     * does one made in a text editor meanwhile: if the file is no longer what
     * was read, the change is made again, to what it is now. A file or section
     * that cannot be read is never written: the promise rejects, as it does when
     * saving fails, and the file stays exactly as it was. Resolves true once the
     * change is saved, false if there was none.
     */
    _editUserConfig(section, change) {
        const run = async () => {
            const file = await this._ensureUserDictionaryFile();
            if (!file) throw new Error('No Zotero data directory');
            for (let attempt = 0; attempt < 5; attempt++) {
                const { text, config } = await this._readUserConfig(file);
                const why = sectionProblem(section, config[section]);
                if (why) throw this._fileProblem(why);
                const starter = this._starterUserConfig();
                const changed = change(config[section] == null ? starter[section] : config[section]);
                if (changed === null) return false;
                const edited = Object.assign(starter, config, { [section]: changed });
                if (await this._writeUserConfig(file, text, edited)) return true;
            }
            throw this._fileProblem('Another program keeps changing it.', 'Try again in a moment.');
        };
        const result = this._configQueue.then(run, run);
        this._configQueue = result.catch(() => {});
        return result;
    },

    /**
     * Write the abbreviations file through a temporary file that is then moved
     * into place, so a crash part-way through cannot leave it half-written.
     * There is no other way to write it: if this fails, the change is not
     * saved and the old file is still there. The version before the change
     * (`text`) is kept first, and without that nothing is changed. False, and
     * nothing written, when the file is not that version any more.
     */
    async _writeUserConfig(file, text, config) {
        if (text.trim()) {
            try { await IOUtils.copy(file, file + this.BACKUP); }
            catch (e) {
                throw this._fileProblem('The copy of its last version, abbreviations.json.bak, could not be made ('
                    + String((e && e.message) || e) + ').', 'Close whatever has that copy open, or delete it, then try again.');
            }
        }
        if (await IOUtils.readUTF8(file) !== text) return false;
        await IOUtils.writeUTF8(file, JSON.stringify(config, null, 2), { tmpPath: file + '.tmp', flush: true });
        return true;
    },

    /** One sentence saying why a change was not saved, for alerts and the Settings pane. */
    _saveFailedMessage(error) {
        const problem = error && error.why ? error : this.userFileError && this._fileProblem(this.userFileError);
        return problem ? 'Nothing was saved, because of a problem with your abbreviations file. ' + problem.why + ' ' + problem.whatToDo
            : 'Could not save the change; your abbreviations file is as it was. See the Zotero log for details.';
    },

    /** Tell the user that a change made in a menu was not saved. */
    _alertNotSaved(window, error) {
        this.log('Could not save the change: ' + error);
        try { Zotero.alert(window, 'Abbreviation Helper', this._saveFailedMessage(error)); } catch (e) {}
    },

    /**
     * Open the user dictionary so it can be edited. Reveals it in the OS file
     * manager (most reliable for choosing an editor); falls back to launching
     * the file directly, then to showing the path.
     */
    async _openUserDictionary(window) {
        try {
            try { await this._dictionariesReady; } catch (e) {}
            const file = await this._ensureUserDictionaryFile();
            if (!file) {
                Zotero.alert(window, 'Abbreviation Helper',
                    'Could not locate the Zotero data directory to create the abbreviations file.');
                return;
            }
            try {
                // Asynchronous in every supported Zotero, so it must be awaited
                // for a failure to reach the fallbacks below.
                await Zotero.File.reveal(file);
                return;
            } catch (e) {
                this.log('reveal failed, trying launchFile: ' + e);
            }
            try {
                Zotero.launchFile(file);
                return;
            } catch (e) {
                this.log('launchFile failed: ' + e);
            }
            Zotero.alert(window, 'Abbreviation Helper',
                'Your abbreviations file is here:\n\n' + file +
                '\n\nOpen it in any text editor, add entries, then choose "Reload from file" in Settings.');
        } catch (e) {
            this.log('Could not open the abbreviations file: ' + e);
        }
    },

    /** Current ignore list (bundled defaults plus the user's own entries). */
    _ignoreList() {
        return ((this.dictionaries && this.dictionaries.ignore) || []).slice();
    },

    /** Replace the ignore list in your file and apply it immediately. */
    async _setIgnoreList(list) {
        await this._editUserConfig('ignore', () => [...new Set((list || []).filter(Boolean))]);
        await this._reloadDictionaries(null);
    },

    /** Add one short form to the ignore list. */
    async _ignoreAbbreviation(abbr) {
        const name = String(abbr || '').trim();
        if (!name) return false;
        if (this._ignoreList().includes(name)) return true;
        await this._editUserConfig('ignore', list => (list.includes(name) ? null : list.concat([name])));
        await this._reloadDictionaries(null);
        return true;
    },

    /**
     * Remove one entry from the ignore list in your file. Works on the file's
     * own list, so entries shipped with the plugin are never copied into it.
     */
    async _stopIgnoring(abbr) {
        const is = sf => String(sf).trim() === abbr;        // as typed by hand
        await this._editUserConfig('ignore', list => (list.some(is) ? list.filter(sf => !is(sf)) : null));
        await this._reloadDictionaries(null);
    },

    /** Empty the ignore list in your file, after asking: it can be long, and typed by hand. */
    async _stopIgnoringAll(window) {
        const ignored = this._ignoreList(), n = ignored.length;
        const question = n === 1 ? 'Stop ignoring \u201c' + ignored[0] + '\u201d?'
            : 'Stop ignoring all ' + n + ' abbreviations? This empties the list.';
        if (n && Services.prompt.confirm(window, 'Abbreviation Helper', question)) await this._setIgnoreList([]);
    },

    /** The user's own definitions, as a plain {short form: meaning} object. */
    _userDefinitions() {
        return Object.assign({}, (this.dictionaries && this.dictionaries.userDefs) || {});
    },

    /**
     * Add or replace one of the user's definitions. These are authoritative:
     * they override whatever the paper says.
     */
    async _setUserDefinition(abbr, term) {
        const name = String(abbr || '').trim();
        const meaning = String(term || '').trim();
        if (!name || !meaning) return false;
        // One typed by hand with a space around it would stand in its way.
        await this._editUserConfig('userDefs', defs => Object.assign(
            Object.fromEntries(Object.entries(defs).filter(([sf]) => sf === name || sf.trim() !== name)), { [name]: meaning }));
        await this._reloadDictionaries(null);
        return true;
    },

    async _removeUserDefinition(abbr) {
        const removed = await this._editUserConfig('userDefs', defs => {
            const kept = Object.entries(defs).filter(([sf]) => sf.trim() !== abbr);
            return kept.length < Object.keys(defs).length ? Object.fromEntries(kept) : null;
        });
        if (removed) await this._reloadDictionaries(null);
        return removed;
    }
});
