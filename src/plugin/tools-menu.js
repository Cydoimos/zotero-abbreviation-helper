/*
 * Tools > Abbreviation Helper, in every main window of Zotero: the actions, and
 * the settings in the same order as in the Settings window.
 */

Object.assign(AbbreviationHelper, {
    addedElementIDs: [],

    /**
     * Insert the Abbreviation Helper menu into the Tools menu of a Zotero
     * window. Does nothing if it is already there.
     *
     * @param {Window} window The Zotero window to modify.
     */
    addToWindow(window) {
        const doc = window.document;
        try {
            const toolsPopup = doc.getElementById('menu_ToolsPopup') || doc.getElementById('menu_toolsMenuPopup');
            if (!toolsPopup) {
                this.log('Could not locate Tools menu to insert menu item');
                return;
            }
            // Startup retries and the window hooks can both register UI for the
            // same window; if the menu is already there, do nothing.
            if (doc.getElementById('abbreviation-helper-menu')) return;

            const rootMenu = doc.createXULElement('menu');
            rootMenu.id = 'abbreviation-helper-menu';
            rootMenu.setAttribute('label', 'Abbreviation Helper');
            const rootPopup = doc.createXULElement('menupopup');
            rootMenu.appendChild(rootPopup);

            /* ---- small builders so the menu below reads as a layout ---- */
            /* Ticked or not, greyed out or not. Up to Zotero 10 only the value
             * "true" counts; from Zotero 11 on, any value does, "false" too. So
             * it is "true" or not there at all. */
            const flag = (item, name, on) => on ? item.setAttribute(name, 'true') : item.removeAttribute(name);
            const sep = (parent) => parent.appendChild(doc.createXULElement('menuseparator'));
            const header = (parent, label) => {
                const item = doc.createXULElement('menuitem');
                item.setAttribute('label', label);
                item.setAttribute('disabled', 'true');
                item.setAttribute('style', 'font-weight: bold; opacity: 0.85;');
                return parent.appendChild(item);
            };
            /* XUL dismisses the whole menu on every command. Settings are
             * usually changed several at a time, so anything that toggles a
             * setting stays open; anything that performs an action (scan, open
             * a file) still closes, because that is what you expect after
             * asking for something to happen.
             *
             * If a Zotero build ever stops honouring `closemenu`, the menu
             * simply closes as it used to — nothing breaks. */
            const keepOpen = (item) => { item.setAttribute('closemenu', 'none'); return item; };

            const action = (parent, id, label, onCommand, stayOpen) => {
                const item = doc.createXULElement('menuitem');
                if (id) item.id = id;
                item.setAttribute('label', label);
                if (stayOpen) keepOpen(item);
                item.addEventListener('command', () => onCommand(item));
                return parent.appendChild(item);
            };
            const checkbox = (parent, id, label, checked, onCommand) => {
                const item = doc.createXULElement('menuitem');
                if (id) item.id = id;
                item.setAttribute('label', label);
                item.setAttribute('type', 'checkbox');
                flag(item, 'checked', checked);
                keepOpen(item);
                item.addEventListener('command', () => onCommand(item));
                return parent.appendChild(item);
            };
            const submenu = (parent, label) => {
                const menu = doc.createXULElement('menu');
                menu.setAttribute('label', label);
                const popup = doc.createXULElement('menupopup');
                menu.appendChild(popup);
                parent.appendChild(menu);
                return popup;
            };
            /* A set of radio items sharing one group name. Returns the items
             * so a caller can enable or disable them as a block. */
            const radioGroup = (parent, groupName, choices, current, onPick) => {
                const items = [];
                for (const choice of choices) {
                    const item = doc.createXULElement('menuitem');
                    item.setAttribute('type', 'radio');
                    item.setAttribute('name', groupName);
                    item.setAttribute('label', choice.label);
                    flag(item, 'checked', choice.id === current);
                    keepOpen(item);
                    item.addEventListener('command', () => onPick(choice.id, item));
                    parent.appendChild(item);
                    items.push(item);
                }
                return items;
            };

            /* ---------------------------------------------------------------
             * Layout.
             *
             * Ordered by how often something is used. Actions you take
             * repeatedly (scan, correcting a wrong detection) stay at the top
             * level. The settings follow the Settings window: a submenu for
             * each of the three tooltips, starting with what shows it (Off,
             * Always or a key) and then its own options, greyed out while it
             * is off; then the appearance they share. Separators carry the
             * grouping, so no bold pseudo-headers are needed out here.
             *
             * Every reference to the settings file uses the same words —
             * "abbreviations file" — because there is only one of them.
             *
             * The menu is rebuilt each time it opens rather than once at
             * startup, so every control reflects the current settings, which
             * the Settings window may have changed meanwhile.
             * ------------------------------------------------------------- */
            const buildMenu = () => {
            while (rootPopup.firstChild) rootPopup.removeChild(rootPopup.firstChild);

            /* ---- Settings ---- */
            // macOS renders this menu as a native NSMenu, which always closes
            // on selection — there is no way to keep it open while changing
            // several settings. The Settings window has no such limit, so it
            // is the recommended route and sits first.
            action(rootPopup, 'abbreviation-helper-settings', 'Settings…', () => {
                this._openSettings(window);
            });
            sep(rootPopup);

            /* ---- Scan ---- */
            action(rootPopup, 'abbreviation-helper-scan', 'Scan This PDF and Copy List', () => {
                this.scanCurrent().catch(err => {
                    this.log('Error during scan: ' + err);
                    Zotero.alert(window, 'Abbreviation Helper', 'An error occurred while scanning the PDF. See the Zotero log for details.');
                });
            });
            sep(rootPopup);

            /* ---- The three tooltips ---- */
            // One submenu each. Its first choices switch it off or say which
            // key shows it, in one radio group; its options follow, greyed out
            // while it is off, so no visible control silently does nothing.
            const tooltipMenu = (id, label, onName, keyName, groupName, keys, addOptions) => {
                const popup = submenu(rootPopup, label);
                popup.parentNode.id = id;
                const options = [];
                // An option may need another setting to be on as well (`needs`).
                const option = (item, needs) => options.push({ item, needs });
                const sync = () => {
                    for (const { item, needs } of options) {
                        flag(item, 'disabled', !this[onName] || (needs && !this[needs]));
                    }
                };
                radioGroup(popup, groupName, [{ id: '', label: 'Off' }, ...keys],
                    this[onName] ? this[keyName] : '', (key) => {
                        if (key) {
                            this._setOption(keyName, key);
                        }
                        if (!!key !== this[onName]) this._setTooltipOn(onName, !!key);
                        else this._refreshHoverFromLastState(doc);
                        sync();
                    });
                sep(popup);
                addOptions(popup, option, sync);
                sync();
            };

            tooltipMenu('abbreviation-helper-meanings', '1 · Meanings', 'hoverEnabled', 'tooltipModifier',
                'abbrev-tooltip-mod', this._modifierChoices(), (popup, option, sync) => {
                    option(checkbox(popup, 'abbreviation-helper-source',
                        'Say where each meaning comes from', this.showMeaningSource, (item) => {
                            this._setOption('showMeaningSource', !this.showMeaningSource);
                            flag(item, 'checked', this.showMeaningSource);
                            this._refreshHoverFromLastState(doc);
                        }));
                    option(checkbox(popup, 'abbreviation-helper-library',
                        'Use definitions from my other papers', this.useLibraryDefinitions, (item) => {
                            this._setOption('useLibraryDefinitions', !this.useLibraryDefinitions);
                            flag(item, 'checked', this.useLibraryDefinitions);
                            sync();
                            this._redetect();
                        }));
                    option(checkbox(popup, 'abbreviation-helper-other-libraries',
                        'Also from my other libraries, such as group libraries', this.useOtherLibraries, (item) => {
                            this._setOption('useOtherLibraries', !this.useOtherLibraries);
                            flag(item, 'checked', this.useOtherLibraries);
                            this._redetect();
                        }), 'useLibraryDefinitions');
                });

            tooltipMenu('abbreviation-helper-links', '2 · Database Links', 'databaseLinksEnabled',
                'databaseLinksModifier', 'abbrev-db-mod', this._modifierChoices(), (popup, option) => {
                    option(checkbox(popup, 'abbreviation-helper-db-on-abbr',
                        'Also show them under a meaning', this.databaseLinksOnAbbreviations, (item) => {
                            this._setOption('databaseLinksOnAbbreviations', !this.databaseLinksOnAbbreviations);
                            flag(item, 'checked', this.databaseLinksOnAbbreviations);
                            this._refreshHoverFromLastState(doc);
                        }));
                    const dbPopup = submenu(popup, 'Databases');
                    dbPopup.parentNode.id = 'abbreviation-helper-databases';
                    option(dbPopup.parentNode);
                    // Rebuilt on open rather than at startup, so databases added to
                    // the abbreviations file show up as soon as it is reloaded
                    // instead of waiting for a Zotero restart.
                    dbPopup.addEventListener('popupshowing', () => {
                        while (dbPopup.firstChild) dbPopup.removeChild(dbPopup.firstChild);
                        const all = (this.dictionaries && this.dictionaries.databases) || [];
                        let firstGroup = true;
                        for (const groupLabel of this._databaseGroups()) {
                            if (!firstGroup) sep(dbPopup);
                            firstGroup = false;
                            header(dbPopup, groupLabel);
                            for (const db of all.filter(d => (d.group || 'Databases') === groupLabel)) {
                                checkbox(dbPopup, null, db.label, this._isDatabaseOn(db), (item) => {
                                    // Derive the new value from stored state, never from
                                    // the item's `checked` attribute: XUL has already
                                    // flipped that by the time this runs, so reading it
                                    // yields the old value and the click undoes itself.
                                    const nowOn = !this._isDatabaseOn(db);
                                    this._setDatabaseEnabled(db.label, nowOn);
                                    flag(item, 'checked', nowOn);
                                    this._hideHoverTooltip(doc);
                                });
                            }
                        }
                        if (firstGroup) {
                            const none = doc.createXULElement('menuitem');
                            none.setAttribute('label', '(none configured)');
                            none.setAttribute('disabled', 'true');
                            dbPopup.appendChild(none);
                        }
                        sep(dbPopup);
                        action(dbPopup, null, 'Edit in Abbreviations File\u2026', () => {
                            this._openUserDictionary(window).catch(e => this.log('Open file failed: ' + e));
                        });
                    });
                });

            tooltipMenu('abbreviation-helper-uses', '3 · Where a Word Is Used', 'usesEnabled', 'usesModifier',
                'abbrev-uses-mod', this._usesModifierChoices(), (popup, option) => {
                    header(popup, 'Uses listed');
                    for (const item of radioGroup(popup, 'abbrev-uses-count',
                        this.USES_COUNTS.map(n => ({ id: n, label: String(n) })), this.usesCount, (n) => {
                            this._setOption('usesCount', n);
                            this._refreshHoverFromLastState(doc);
                        })) option(item);
                });

            const lookPopup = submenu(rootPopup, 'Tooltip Appearance');
            header(lookPopup, 'Text size');
            radioGroup(lookPopup, 'abbrev-font', this.FONT_SIZES, this.tooltipFontSize, (id) => {
                this._setOption('tooltipFontSize', id);
                this._resetHoverTooltips();
            });
            sep(lookPopup);
            header(lookPopup, 'Theme');
            radioGroup(lookPopup, 'abbrev-theme',
                [{ id: 'dark', label: 'Dark' }, { id: 'light', label: 'Light' }],
                this.tooltipTheme, (id) => {
                    this._setOption('tooltipTheme', id);
                    this._resetHoverTooltips();
                });
            sep(lookPopup);
            header(lookPopup, 'Show after the pointer rests');
            radioGroup(lookPopup, 'abbrev-delay',
                // Kept in step with the same list in settings.xhtml.
                this._hoverDelayChoices(), Number(this.hoverDelay), (id) => {
                    this._setOption('hoverDelay', id);
                    this._clearHoverIntent();
                });

            /* ---- Correcting detections ---- */
            sep(rootPopup);
            action(rootPopup, 'abbreviation-helper-ignore', 'Ignore an Abbreviation\u2026', () => {
                this._promptIgnoreAbbreviation(window).catch(err => this.log('Ignore failed: ' + err));
            });
            // Built fresh each time it opens, so it always reflects the current
            // list; clicking an entry stops ignoring it.
            const ignoredMenu = doc.createXULElement('menu');
            ignoredMenu.id = 'abbreviation-helper-ignored-menu';
            ignoredMenu.setAttribute('label', 'Ignored Abbreviations');
            const ignoredPopup = doc.createXULElement('menupopup');
            ignoredMenu.appendChild(ignoredPopup);
            rootPopup.appendChild(ignoredMenu);
            // Rebuilt on open, and again after each removal: the list stays
            // open so several entries can be cleared in one visit, which means
            // it has to redraw itself rather than leaving stale rows behind.
            const buildIgnored = () => {
                while (ignoredPopup.firstChild) ignoredPopup.removeChild(ignoredPopup.firstChild);
                const list = this._ignoreList();
                if (!list.length) {
                    const none = doc.createXULElement('menuitem');
                    none.setAttribute('label', '(none ignored)');
                    none.setAttribute('disabled', 'true');
                    ignoredPopup.appendChild(none);
                    return;
                }
                header(ignoredPopup, 'Click to stop ignoring');
                for (const abbr of list) {
                    action(ignoredPopup, null, abbr, () => {
                        this._stopIgnoring(abbr)
                            .then(() => buildIgnored())
                            .catch(e => this._alertNotSaved(window, e));
                    }, true);
                }
                sep(ignoredPopup);
                action(ignoredPopup, null, 'Stop Ignoring All', () => {
                    this._setIgnoreList([])
                        .then(() => buildIgnored())
                        .catch(e => this._alertNotSaved(window, e));
                }, true);
            };
            ignoredPopup.addEventListener('popupshowing', buildIgnored);

            /* ---- The abbreviations file ---- */
            sep(rootPopup);
            action(rootPopup, 'abbreviation-helper-open-dictionary', 'Open Abbreviations File\u2026', () => {
                this._openUserDictionary(window).catch(err => {
                    this.log('Error opening abbreviations file: ' + err);
                    Zotero.alert(window, 'Abbreviation Helper', 'Could not open the abbreviations file. See the Zotero log for details.');
                });
            });
            action(rootPopup, 'abbreviation-helper-reload-dictionary', 'Reload Abbreviations File', () => {
                this._reloadDictionaries(window).catch(err => this.log('Error reloading: ' + err));
            });

            // The count is part of the label, so it is set as the menu is
            // built; every other control was just drawn from current state.
            const n = this._ignoreList().length;
            ignoredMenu.setAttribute('label',
                n ? 'Ignored Abbreviations (' + n + ')' : 'Ignored Abbreviations');
            }; /* end buildMenu */

            // Rebuilding on open replaces the old re-sync patching: settings
            // are shared between windows and can be changed from the Settings
            // window at any time, so the menu re-reads preferences and redraws
            // rather than trusting what it drew at startup.
            rootPopup.addEventListener('popupshowing', (event) => {
                if (event.target !== rootPopup) return;
                this._loadPrefs();
                buildMenu();
            });
            buildMenu();

            toolsPopup.appendChild(rootMenu);
            if (this.addedElementIDs.indexOf(rootMenu.id) === -1) this.addedElementIDs.push(rootMenu.id);
        } catch (e) {
            this.log('Failed to add menu item: ' + e);
        }
    },

    /**
     * Insert UI into all currently open Zotero windows.
     */
    addToAllWindows() {
        let windows = Zotero.getMainWindows();
        for (let win of windows) {
            if (!win.ZoteroPane) continue;
            this.addToWindow(win);
        }
        this._startAutoScanTimer();
    },

    /**
     * Remove UI from a single Zotero window.
     */
    removeFromWindow(window) {
        let doc = window.document;
        for (let id of this.addedElementIDs) {
            let elem = doc.getElementById(id);
            if (elem) elem.remove();
        }
    },

    /**
     * Remove UI from all open windows and clear stored element IDs.
     */
    removeFromAllWindows() {
        let windows = Zotero.getMainWindows();
        for (let win of windows) {
            if (!win.ZoteroPane) continue;
            this.removeFromWindow(win);
        }
        this._removeHoverListeners();
        this._stopAutoScanTimer();
        this.addedElementIDs = [];
    },

    /**
     * Ask for an abbreviation to suppress and add it to the ignore list. The
     * token last hovered is offered as the default, which is usually the
     * false positive the user just saw.
     */
    async _promptIgnoreAbbreviation(window) {
        const suggestion = this.lastHoveredToken
            || (this.lastHoverState && this.lastHoverState.token) || '';
        const value = { value: suggestion };
        let ok = false;
        try {
            ok = Services.prompt.prompt(window, 'Abbreviation Helper',
                'Never show a meaning for which abbreviation?', value, null, {});
        } catch (e) {
            this.log('Prompt unavailable: ' + e);
            Zotero.alert(window, 'Abbreviation Helper',
                'Add unwanted abbreviations to the "ignore" list in your custom abbreviations file.');
            return;
        }
        const abbr = ok && value.value ? String(value.value).trim() : '';
        if (!abbr) return;
        try {
            await this._ignoreAbbreviation(abbr);
        } catch (e) {
            this._alertNotSaved(window, e);
            return;
        }
        Zotero.alert(window, 'Abbreviation Helper', '\u201c' + abbr + '\u201d will no longer be shown.');
    },

    /**
     * Copy the detected pairs to the clipboard and show a preview of the
     * first 35 in an alert. If nothing was detected, say so instead.
     *
     * @param {Array<{ abbr: string, term: string }> } pairs Array of
     * abbreviation-definition objects
     */
    _showDialog(pairs) {
        if (!pairs || !pairs.length) {
            Zotero.alert(null, 'Abbreviation Helper', 'No abbreviation definitions were detected.');
            return;
        }
        const lines = pairs.map(p => `${p.abbr} — ${p.term}`);
        const fullMessage = lines.join('\n');

        // Long Zotero alerts are hard to scroll and copy.  Always copy the
        // full abbreviation list to the system clipboard, then show only a
        // preview in the alert.  This keeps the UI usable for papers with
        // dozens of abbreviations.
        let copied = false;
        try {
            const clipboard = Components.classes['@mozilla.org/widget/clipboardhelper;1']
                .getService(Components.interfaces.nsIClipboardHelper);
            clipboard.copyString(fullMessage);
            copied = true;
        } catch (e) {
            try {
                Zotero.Utilities.Internal.copyTextToClipboard(fullMessage);
                copied = true;
            } catch (e2) {
                this.log('Could not copy abbreviations to clipboard: ' + e2);
            }
        }

        const maxLines = 35;
        let preview = lines.slice(0, maxLines).join('\n');
        if (lines.length > maxLines) {
            preview += `\n\n… ${lines.length - maxLines} more entries not shown here.`;
        }
        const header = `${pairs.length} abbreviation definitions found.` +
            (copied ? '\nFull list copied to clipboard.' : '\nFull list could not be copied automatically.');
        Zotero.alert(null, 'Abbreviation Helper', header + '\n\n' + preview);
    }
});
