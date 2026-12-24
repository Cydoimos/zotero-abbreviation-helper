/*
 * Tools > Abbreviation Helper, in every main window of Zotero: the actions, and
 * the settings in the same order as in the Settings window.
 *
 * The menu is built anew each time it opens, so it shows the settings as they
 * are, wherever they were changed. Its entries only write a setting; what
 * follows from that is in preferences.js (see _applyPrefs).
 */

/**
 * The parts of a menu, so that the code below reads as its layout. An entry that
 * does something closes the menu. One that changes a setting leaves it open, since
 * settings are usually changed several at a time; not on macOS, though, where the
 * system draws this menu and always closes it.
 */
function menuParts(doc) {
    const add = (parent, tag, label, id) => {
        const el = doc.createXULElement(tag);
        if (id) el.id = id;
        if (label) el.setAttribute('label', label);
        return parent.appendChild(el);
    };
    /*
     * Ticked or not, greyed out or not. Up to Zotero 10 only the value "true"
     * counts; from Zotero 11 on, any value does, "false" too. So it is "true" or
     * not there at all.
     */
    const flag = (el, name, on) => on ? el.setAttribute(name, 'true') : el.removeAttribute(name);
    const action = (parent, id, label, onCommand, staysOpen) => {
        const item = add(parent, 'menuitem', label, id);
        if (staysOpen) item.setAttribute('closemenu', 'none');
        item.addEventListener('command', () => onCommand(item));
        return item;
    };
    /** An entry with a tick: a "checkbox" by itself, or a "radio", one of a group. */
    const choice = (parent, type, id, label, on, onCommand) => {
        const item = action(parent, id, label, onCommand, true);
        item.setAttribute('type', type);
        flag(item, 'checked', on);
        return item;
    };
    /** A line that says something and cannot be chosen. */
    const note = (parent, text) => {
        const item = add(parent, 'menuitem', text);
        flag(item, 'disabled', true);
        return item;
    };
    return {
        flag, action, note,
        clear: (popup) => { while (popup.firstChild) popup.removeChild(popup.firstChild); },
        separator: (parent) => add(parent, 'menuseparator'),
        heading: (parent, text) => note(parent, text).setAttribute('style', 'font-weight: bold; opacity: 0.85;'),
        submenu: (parent, id, label) => add(add(parent, 'menu', label, id), 'menupopup'),
        checkbox: (parent, id, label, on, onCommand) => choice(parent, 'checkbox', id, label, on, onCommand),
        /** One of several `choices`, each { id, label }; returns their entries. */
        radioGroup: (parent, name, choices, current, onPick) => choices.map(({ id, label }) => {
            const item = choice(parent, 'radio', null, label, id === current, () => onPick(id));
            item.setAttribute('name', name);
            return item;
        })
    };
}

Object.assign(AbbreviationHelper, {
    MENU_ID: 'abbreviation-helper-menu',

    /** Add the menu to the Tools menu of a main window, unless it is there already. */
    addToWindow(window) {
        const doc = window.document;
        try {
            const tools = doc.getElementById('menu_ToolsPopup');
            if (!tools) {
                this.log('No Tools menu to add to yet');
                return;
            }
            if (doc.getElementById(this.MENU_ID)) return;
            const menu = doc.createXULElement('menu');
            menu.id = this.MENU_ID;
            menu.setAttribute('label', 'Abbreviation Helper');
            const popup = menu.appendChild(doc.createXULElement('menupopup'));
            popup.addEventListener('popupshowing', (event) => {
                if (event.target === popup) this._buildMenu(popup, window);         // not for a submenu
            });
            this._buildMenu(popup, window);
            tools.appendChild(menu);
        } catch (e) {
            this.log('Could not add the menu: ' + e);
        }
    },

    /** Add the menu to every main window, and start reading the paper on screen. */
    addToAllWindows() {
        for (const win of Zotero.getMainWindows()) if (win.ZoteroPane) this.addToWindow(win);
        this._startAutoScanTimer();
    },

    removeFromWindow(window) {
        const menu = window.document.getElementById(this.MENU_ID);
        if (menu) menu.remove();
    },

    /** Take the menu, and the listeners in the reader's pages, out of every window. */
    removeFromAllWindows() {
        for (const win of Zotero.getMainWindows()) this.removeFromWindow(win);
        this._removeHoverListeners();
        this._stopAutoScanTimer();
    },

    /** The whole menu, from top to bottom. */
    _buildMenu(popup, window) {
        const ui = menuParts(window.document);
        ui.clear(popup);
        // First, since several settings are quicker to change there.
        ui.action(popup, 'abbreviation-helper-settings', 'Settings…', () => this._openSettings());
        ui.separator(popup);
        ui.action(popup, 'abbreviation-helper-scan', 'Scan This PDF and Copy List', () => {
            this.scanCurrent().catch(e => {
                this.log('Error during scan: ' + e);
                Zotero.alert(window, 'Abbreviation Helper', 'An error occurred while scanning the PDF. See the Zotero log for details.');
            });
        });
        ui.separator(popup);
        this._addMeaningsMenu(ui, popup);
        this._addLinksMenu(ui, popup, window);
        this._addUsesMenu(ui, popup);
        this._addAppearanceMenu(ui, popup);
        ui.separator(popup);
        ui.action(popup, 'abbreviation-helper-ignore', 'Ignore an Abbreviation…', () => {
            this._promptIgnoreAbbreviation(window).catch(e => this.log('Ignore failed: ' + e));
        });
        this._addIgnoredMenu(ui, popup, window);
        ui.separator(popup);
        ui.action(popup, 'abbreviation-helper-open-dictionary', 'Open Abbreviations File…', () => this._openUserDictionary(window));
        ui.action(popup, 'abbreviation-helper-reload-dictionary', 'Reload Abbreviations File', () => this._reloadDictionaries(window));
    },

    /**
     * The submenu of one of the three tooltips. It starts with what shows the
     * tooltip, or "Off" (`onName` and `keyName` are the two settings behind that);
     * its options follow, greyed out while it is off. `addOptions` adds them, each
     * through one of:
     *   setting(id, label, name, needs)  a setting that is on or off
     *   option(item)                     any other entry
     * `needs` names another setting that has to be on as well.
     */
    _addTooltipMenu(ui, parent, { id, label, onName, keyName, group, keys }, addOptions) {
        const popup = ui.submenu(parent, id, label), options = [];
        const option = (item, needs) => options.push({ item, needs });
        const greyOut = () => {
            for (const { item, needs } of options) ui.flag(item, 'disabled', !this[onName] || (needs && !this[needs]));
        };
        const setting = (itemID, text, name, needs) => option(ui.checkbox(popup, itemID, text, this[name], (item) => {
            // From the setting, not from the tick, which has changed already.
            this._setPref(name, !this[name]);
            ui.flag(item, 'checked', this[name]);
            greyOut();
        }), needs);
        ui.radioGroup(popup, group, [{ id: '', label: 'Off' }, ...keys], this[onName] ? this[keyName] : '', (key) => {
            if (key) this._setPref(keyName, key);
            this._setPref(onName, !!key);
            greyOut();
        });
        ui.separator(popup);
        addOptions({ setting, option }, popup);
        greyOut();
    },

    _addMeaningsMenu(ui, parent) {
        this._addTooltipMenu(ui, parent, {
            id: 'abbreviation-helper-meanings', label: '1 · Meanings',
            onName: 'hoverEnabled', keyName: 'tooltipModifier', group: 'abbrev-tooltip-mod', keys: this._modifierChoices()
        }, ({ setting }) => {
            setting('abbreviation-helper-source', 'Say where each meaning comes from', 'showMeaningSource');
            setting('abbreviation-helper-library', 'Use definitions from my other papers', 'useLibraryDefinitions');
            setting('abbreviation-helper-other-libraries', 'Also from my other libraries, such as group libraries',
                'useOtherLibraries', 'useLibraryDefinitions');
        });
    },

    _addLinksMenu(ui, parent, window) {
        this._addTooltipMenu(ui, parent, {
            id: 'abbreviation-helper-links', label: '2 · Database Links',
            onName: 'databaseLinksEnabled', keyName: 'databaseLinksModifier', group: 'abbrev-db-mod', keys: this._modifierChoices()
        }, ({ setting, option }, popup) => {
            setting('abbreviation-helper-db-on-abbr', 'Also show them under a meaning', 'databaseLinksOnAbbreviations');
            const list = ui.submenu(popup, 'abbreviation-helper-databases', 'Databases');
            option(list.parentNode);
            for (const group of this._databaseGroups()) {
                ui.heading(list, group);
                for (const db of this.dictionaries.databases.filter(d => d.group === group)) {
                    ui.checkbox(list, null, db.label, this._isDatabaseOn(db), (item) => {
                        this._setDatabaseEnabled(db.label, !this._isDatabaseOn(db));
                        ui.flag(item, 'checked', this._isDatabaseOn(db));
                    });
                }
                ui.separator(list);
            }
            if (!list.firstChild) ui.note(list, '(none configured)');
            ui.action(list, null, 'Edit in Abbreviations File…', () => this._openUserDictionary(window));
        });
    },

    _addUsesMenu(ui, parent) {
        this._addTooltipMenu(ui, parent, {
            id: 'abbreviation-helper-uses', label: '3 · Where a Word Is Used',
            onName: 'usesEnabled', keyName: 'usesModifier', group: 'abbrev-uses-mod', keys: this._usesModifierChoices()
        }, ({ option }, popup) => {
            ui.heading(popup, 'Uses listed');
            ui.radioGroup(popup, 'abbrev-uses-count', this.USES_COUNTS.map(n => ({ id: n, label: String(n) })), this.usesCount,
                n => this._setPref('usesCount', n)).forEach(item => option(item));
        });
    },

    _addAppearanceMenu(ui, parent) {
        const popup = ui.submenu(parent, null, 'Tooltip Appearance');
        ui.heading(popup, 'Text size');
        ui.radioGroup(popup, 'abbrev-font', this.FONT_SIZES, this.tooltipFontSize, size => this._setPref('tooltipFontSize', size));
        ui.separator(popup);
        ui.heading(popup, 'Theme');
        ui.radioGroup(popup, 'abbrev-theme', [{ id: 'dark', label: 'Dark' }, { id: 'light', label: 'Light' }],
            this.tooltipTheme, theme => this._setPref('tooltipTheme', theme));
        ui.separator(popup);
        ui.heading(popup, 'Show after the pointer rests');
        ui.radioGroup(popup, 'abbrev-delay', this._hoverDelayChoices(), this.hoverDelay, ms => this._setPref('hoverDelay', ms));
    },

    /** The ignored abbreviations; clicking one stops ignoring it, and the list stays open for the next. */
    _addIgnoredMenu(ui, parent, window) {
        const popup = ui.submenu(parent, 'abbreviation-helper-ignored-menu', 'Ignored Abbreviations');
        const change = (promise) => promise.then(fill).catch(e => this._alertNotSaved(window, e));
        const fill = () => {
            const ignored = this._ignoreList();
            ui.clear(popup);
            popup.parentNode.setAttribute('label', 'Ignored Abbreviations' + (ignored.length ? ' (' + ignored.length + ')' : ''));
            if (!ignored.length) {
                ui.note(popup, '(none ignored)');
                return;
            }
            ui.heading(popup, 'Click to stop ignoring');
            for (const abbr of ignored) ui.action(popup, null, abbr, () => change(this._stopIgnoring(abbr)), true);
            ui.separator(popup);
            ui.action(popup, null, 'Stop Ignoring All…', () => change(this._stopIgnoringAll(window)));
        };
        fill();
    },

    /**
     * Ask for an abbreviation to add to the ignore list. The one last pointed at
     * is offered, which is usually the wrong one just seen.
     */
    async _promptIgnoreAbbreviation(window) {
        const field = { value: this.lastHoveredToken || (this.lastHoverState && this.lastHoverState.token) || '' };
        const ok = Services.prompt.prompt(window, 'Abbreviation Helper',
            'Never show a meaning for which abbreviation?', field, null, {});
        const abbr = ok && field.value ? String(field.value).trim() : '';
        if (!abbr) return;
        try {
            await this._ignoreAbbreviation(abbr);
        } catch (e) {
            this._alertNotSaved(window, e);
            return;
        }
        Zotero.alert(window, 'Abbreviation Helper', '“' + abbr + '” will no longer be shown.');
    },

    /**
     * Copy a list of abbreviations to the clipboard and show its beginning; a long
     * alert is hard to scroll, and nothing can be copied from it.
     */
    _showDialog(pairs) {
        if (!pairs.length) {
            Zotero.alert(null, 'Abbreviation Helper', 'No abbreviation definitions were detected.');
            return;
        }
        const PREVIEW = 35, lines = pairs.map(p => p.abbr + ' — ' + p.term), more = lines.length - PREVIEW;
        let copied = 'Full list copied to clipboard.';
        try {
            Zotero.Utilities.Internal.copyTextToClipboard(lines.join('\n'));
        } catch (e) {
            this.log('Could not copy the list: ' + e);
            copied = 'Full list could not be copied automatically.';
        }
        Zotero.alert(null, 'Abbreviation Helper', pairs.length + ' abbreviation definitions found.\n' + copied
            + '\n\n' + lines.slice(0, PREVIEW).join('\n') + (more > 0 ? '\n\n… ' + more + ' more entries not shown here.' : ''));
    }
});
