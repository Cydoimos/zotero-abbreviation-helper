'use strict';
/*
 * Script for the Abbreviation Helper pane in Zotero's Settings window.
 *
 * Most controls in settings.xhtml bind straight to a preference and need no
 * code. This file supplies the parts that cannot be static markup:
 *
 *   - the "Show:" lists: modifier keys, named for the platform (Command,
 *     Option on macOS)
 *   - forgetting the definitions learned from other papers
 *   - disabling a tooltip's options while it is switched off
 *   - your own abbreviations, editable in place
 *   - the ignore list, editable in place
 *   - the database list, which comes from the abbreviations file
 *
 * The last three live in the abbreviations file rather than in preferences, so
 * they cannot be expressed as `preference="..."` bindings.
 *
 * Nothing here may throw: a broken pane would make Zotero's whole Settings
 * window unusable, which is far worse than a missing control.
 */
var AbbrevSettings = {
    ROOT_ID: 'abbrev-settings-root',
    _initialised: false,

    /** The running plugin, published on the Zotero object when it starts (plugin/main.js). */
    get helper() {
        try { return Zotero.AbbreviationHelper || null; } catch (e) { return null; }
    },

    init() {
        if (this._initialised) return true;
        if (!document.getElementById(this.ROOT_ID)) return false;            // markup not inserted yet
        this._initialised = true;
        this.doc = document;
        // One part failing must not keep the others from working.
        for (const part of ['_fillModifierMenus', '_wireButtons', '_followPlugin', 'refresh']) {
            try { this[part](); } catch (e) { this._log('Settings pane, ' + part + ' failed: ' + e); }
        }
        return true;
    },

    /**
     * Redraw the lists whenever what they show changes while the pane is
     * open: the files are still being read when it opens right after Zotero
     * starts, and an abbreviation can be ignored from the reader.
     */
    _followPlugin() {
        const H = this.helper;
        if (!H) return;
        const refresh = () => this.refresh();
        H.settingsPanes.add(refresh);
        this.doc.defaultView.addEventListener('unload', () => H.settingsPanes.delete(refresh));
    },

    /** Rebuild everything driven by the abbreviations file. */
    refresh() {
        this._showFileStatus();
        this._showLibraryCount();
        this._buildDefinitionList();
        this._buildIgnoreList();
        this._buildDatabaseList();
        this._syncDependents();
    },

    /* ---- definitions learned from other papers --------------------------- */
    _showLibraryCount() {
        const H = this.helper, el = this._byId('abbrev-settings-library-count');
        if (!H || !el) return;
        const n = H._libraryPaperCount();
        el.textContent = n ? 'Learned from ' + n + (n === 1 ? ' paper' : ' papers') + ' so far.' : 'Nothing learned yet.';
        // Nothing learned, nothing to forget. What was learned can be
        // forgotten at any time, also while meanings are off.
        this._setDisabled('abbrev-settings-library-forget', !n && !H.forgetFailed);
        this._error('abbrev-settings-library-error', H.forgetFailed ? 'They are no longer used, but their file could not be deleted: '
            + 'library-definitions.json, next to your abbreviations file. Press the button again to try once more.' : '');
    },

    _forgetLibrary() {
        const H = this.helper;
        if (!H) return;
        const n = H._libraryPaperCount();
        const question = n ? 'Forget the definitions learned from ' + n + (n === 1 ? ' paper' : ' papers')
            + '? Papers you open from now on are learned from again while the setting is on.'
            : 'Delete the file with the definitions learned before?';
        if (!Services.prompt.confirm(this.doc.defaultView, 'Abbreviation Helper', question)) return;
        H._forgetLibrary()
            .catch(e => this._log('Could not delete the learned definitions: ' + e))
            .then(() => this._showLibraryCount());
    },

    /**
     * Say so when the abbreviations file cannot be read. The plugin then
     * leaves the file alone, so your entries are not in use until it is fixed.
     */
    _showFileStatus() {
        const H = this.helper;
        if (!H) return;
        const problem = H.userFileError, leftOut = H.dictionaries.leftOut || [];
        const whatToDo = 'Open it with "Open abbreviations file…" below, correct it, then press "Reload from file".';
        this._error('abbrev-settings-file-error', problem
            ? 'Your abbreviations file could not be read, so your own entries are not in use. '
                + problem + ' ' + whatToDo + ' The plugin will not change the file until then.'
            : leftOut.length ? 'Part of your abbreviations file is not in use. ' + leftOut.slice(0, 5).join(' ')
                + (leftOut.length > 5 ? ' (and ' + (leftOut.length - 5) + ' more)' : '') + ' ' + whatToDo : '');
    },

    /**
     * Make a change to the abbreviations file, and say below the list, in the
     * element `errorId`, if it could not be saved. When it is saved, the plugin
     * has the lists drawn again (see _followPlugin). True if it was.
     */
    async _save(errorId, change) {
        this._error(errorId, '');
        try {
            await change();
            return true;
        } catch (e) {
            this._log('Could not save a change: ' + e);
            this._error(errorId, this.helper ? this.helper._saveFailedMessage(e) : 'Could not save the change.');
            return false;
        }
    },

    _log(msg) {
        try { Zotero.debug('Abbreviation Helper: ' + msg); } catch (e) {}
    },

    _byId(id) { return this.doc.getElementById(id); },

    _html(tag) {
        return this.doc.createElementNS('http://www.w3.org/1999/xhtml', tag);
    },

    /* ---- what shows each tooltip ------------------------------------------ */
    /**
     * The "Show:" list of each tooltip, built here because its entries come
     * from the plugin: the modifier keys, named for the platform.
     */
    _fillModifierMenus() {
        const H = this.helper;
        if (!H) return;
        this._fillMenu('abbrev-settings-tooltip-modifier', H._modifierChoices());
        this._fillMenu('abbrev-settings-db-modifier', H._modifierChoices());
        this._fillMenu('abbrev-settings-uses-modifier', H._usesModifierChoices());
    },

    _fillMenu(id, choices) {
        const list = this._byId(id);
        const popup = list && list.querySelector('menupopup');
        if (!popup) return;
        while (popup.firstChild) popup.removeChild(popup.firstChild);
        for (const choice of choices) {
            const item = this.doc.createXULElement('menuitem');
            item.setAttribute('value', choice.id);
            item.setAttribute('label', choice.label);
            popup.appendChild(item);
        }
        // The preference binding ran before these items existed, so the
        // menulist has a value but nothing to show for it. Re-apply.
        const pref = list.getAttribute('preference');
        if (!pref) return;
        let current = null;
        try { current = Zotero.Prefs.get(pref, true); } catch (e) {}
        if (current === undefined || current === null) current = choices[0].id;
        list.value = String(current);
    },

    /* ---- your abbreviations ---------------------------------------------- */
    _buildDefinitionList() {
        const H = this.helper, body = this._emptied('abbrev-settings-def-list');
        if (!H || !body) return;
        const defs = H._userDefinitions(), names = Object.keys(defs).sort();
        if (!names.length) body.appendChild(this._emptyRow(3, 'You have not defined any abbreviations yet.'));
        for (const abbr of names) {
            body.appendChild(this._row(
                this._cell(abbr, 'abbrev-settings-short'),
                this._cell(defs[abbr]),
                this._actionCell('Remove', () => this._save('abbrev-settings-def-error', () => H._removeUserDefinition(abbr)))));
        }
    },

    async _addDefinition() {
        const H = this.helper, ERROR = 'abbrev-settings-def-error';
        const abbrEl = this._byId('abbrev-settings-def-abbr'), termEl = this._byId('abbrev-settings-def-term');
        if (!H) return;
        const abbr = abbrEl.value.trim(), term = termEl.value.trim();
        if (!abbr || !term) {
            this._error(ERROR, 'Enter both a short form and what it means.');
            return;
        }
        if (!await this._save(ERROR, () => H._setUserDefinition(abbr, term))) return;
        this._clearIfStill(abbrEl, abbr);
        this._clearIfStill(termEl, term);
    },

    /** Empty a field once its entry is saved, unless something else is being typed by then. */
    _clearIfStill(input, saved) {
        if (input.value.trim() === saved) input.value = '';
    },

    /* ---- ignore list ----------------------------------------------------- */
    _buildIgnoreList() {
        const H = this.helper, body = this._emptied('abbrev-settings-ignore-list');
        if (!H || !body) return;
        const ignored = H._ignoreList().sort();
        this._setDisabled('abbrev-settings-ignore-clear', !ignored.length);
        if (!ignored.length) body.appendChild(this._emptyRow(2, 'Nothing is being ignored.'));
        for (const abbr of ignored) {
            body.appendChild(this._row(
                this._cell(abbr, 'abbrev-settings-short'),
                this._actionCell('Remove', () => this._save('abbrev-settings-ignore-error', () => H._stopIgnoring(abbr)))));
        }
    },

    async _addIgnore() {
        const H = this.helper, ERROR = 'abbrev-settings-ignore-error', input = this._byId('abbrev-settings-ignore-input');
        if (!H) return;
        const abbr = input.value.trim();
        if (!abbr) {
            this._error(ERROR, 'Enter a short form to ignore.');
            return;
        }
        if (await this._save(ERROR, () => H._ignoreAbbreviation(abbr))) this._clearIfStill(input, abbr);
    },

    /* ---- databases ------------------------------------------------------- */
    _buildDatabaseList() {
        const H = this.helper, body = this._emptied('abbrev-settings-db-list');
        if (!H || !body) return;
        const { databases } = H.dictionaries;
        if (!databases.length) body.appendChild(this._emptyRow(2, 'No databases configured.'));
        for (const group of H._databaseGroups()) {
            const heading = body.appendChild(this._row(this._cell(group)));
            heading.classList.add('abbrev-settings-group-row');
            heading.firstChild.setAttribute('colspan', '2');
            for (const db of databases.filter(d => d.group === group)) {
                // A XUL checkbox, not an HTML one, so it matches the other
                // checkboxes in the pane and follows Zotero's theme.
                const box = this.doc.createXULElement('checkbox'), boxCell = this._cell('');
                box.setAttribute('native', 'true');
                if (H._isDatabaseOn(db)) box.setAttribute('checked', 'true');
                box.addEventListener('command', () => H._setDatabaseEnabled(db.label, box.checked));
                boxCell.appendChild(box);
                body.appendChild(this._row(boxCell, this._cell(db.label)));
            }
        }
    },

    /* ---- table helpers --------------------------------------------------- */
    /** An element, by id, without what was in it. */
    _emptied(id) {
        const el = this._byId(id);
        while (el && el.firstChild) el.removeChild(el.firstChild);
        return el;
    },

    _row(...cells) {
        const tr = this._html('tr');
        for (const cell of cells) tr.appendChild(cell);
        return tr;
    },

    _cell(text, className) {
        const td = this._html('td');
        td.textContent = text;
        if (className) td.classList.add(className);
        return td;
    },

    _actionCell(label, onClick) {
        const td = this._html('td');
        const button = this._html('button');
        button.textContent = label;
        button.addEventListener('click', onClick);
        td.appendChild(button);
        return td;
    },

    _emptyRow(columns, text) {
        const td = this._cell(text), tr = this._row(td);
        td.setAttribute('colspan', String(columns));
        tr.classList.add('abbrev-settings-empty');
        return tr;
    },

    /* ---- buttons --------------------------------------------------------- */
    _wireButtons() {
        const withPlugin = (action) => () => { if (this.helper) action(this.helper); };
        const openFile = withPlugin(H => H._openUserDictionary(this.doc.defaultView));

        this._onClick('abbrev-settings-def-add', () => this._addDefinition());
        this._onEnter('abbrev-settings-def-abbr', () => this._addDefinition());
        this._onEnter('abbrev-settings-def-term', () => this._addDefinition());

        this._onClick('abbrev-settings-ignore-add', () => this._addIgnore());
        this._onEnter('abbrev-settings-ignore-input', () => this._addIgnore());
        this._onClick('abbrev-settings-ignore-clear',
            withPlugin(H => this._save('abbrev-settings-ignore-error', () => H._stopIgnoringAll(this.doc.defaultView))));

        this._onClick('abbrev-settings-library-forget', () => this._forgetLibrary());
        this._onClick('abbrev-settings-db-edit', openFile);
        this._onClick('abbrev-settings-open-file', openFile);
        this._onClick('abbrev-settings-reload-file', withPlugin(H => H._reloadDictionaries(this.doc.defaultView)));

        for (const [masterId] of this.DEPENDENTS) {
            const master = this._byId(masterId);
            if (master) master.addEventListener('command', () => this._syncDependents());
        }
    },

    _onClick(id, fn) {
        const el = this._byId(id);
        if (el) el.addEventListener('click', fn);
    },

    /* Enter in a text field should do the obvious thing. */
    _onEnter(id, fn) {
        const el = this._byId(id);
        if (!el) return;
        el.addEventListener('keypress', (event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            fn();
        });
    },

    _setDisabled(id, state) {
        const el = this._byId(id);
        if (el) el.disabled = !!state;
    },

    _error(id, text) {
        const el = this._byId(id);
        if (!el) return;
        el.textContent = text || '';
        el.hidden = !text;
    },

    // Each tooltip's switch, with its "Show:" choice on the same line and
    // the options indented under it: they only apply while it is ticked. One
    // of the options has an option of its own; it stands after its tooltip.
    DEPENDENTS: [
        ['abbrev-settings-hover', ['abbrev-settings-hover-show', 'abbrev-settings-hover-dependent']],
        ['abbrev-settings-library', ['abbrev-settings-library-dependent']],
        ['abbrev-settings-db-enabled', ['abbrev-settings-db-show', 'abbrev-settings-db-dependent']],
        ['abbrev-settings-uses', ['abbrev-settings-uses-show', 'abbrev-settings-uses-dependent']]
    ],

    /**
     * Disable, and grey out, the controls that only apply while their tooltip
     * is switched on, so no visible control silently does nothing.
     */
    _syncDependents() {
        for (const [masterId, dependentIds] of this.DEPENDENTS) {
            const master = this._byId(masterId);
            if (!master) continue;
            const on = this._isTicked(masterId) && !master.disabled;
            for (const id of dependentIds) {
                const dependent = this._byId(id);
                if (!dependent) continue;
                // Greyed out once, not again inside a part that already is.
                dependent.style.opacity = on || master.disabled ? '' : '0.5';
                for (const control of this._controlsIn(dependent)) control.disabled = !on;
            }
        }
        // The forget button has a rule of its own.
        this._showLibraryCount();
    },

    /** The checkboxes, lists, buttons and fields inside an element. */
    _controlsIn(el) {
        try { return Array.from(el.querySelectorAll('checkbox, menulist, button, input')); }
        catch (e) { return []; }
    },

    _isTicked(id) {
        const el = this._byId(id);
        if (!el) return false;
        return (typeof el.checked === 'boolean') ? el.checked : el.getAttribute('checked') === 'true';
    }
};

/*
 * Start as soon as the markup is there: Zotero may run this script before or
 * after inserting it. An `onload` in the markup would not do: Zotero 11 does not
 * run handlers written there, and one that never fires left every control dead
 * in 1.5.0.
 */
(function startAbbrevSettings() {
    try {
        if (AbbrevSettings.init()) return;
        let tries = 0;
        const timer = setInterval(() => {
            if (AbbrevSettings.init() || ++tries > 60) clearInterval(timer);
        }, 50);
    } catch (e) {
        try { Zotero.debug('Abbreviation Helper: settings pane could not start: ' + e); } catch (e2) {}
    }
})();
