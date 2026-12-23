/*
 * The settings, mirrored from Zotero's preferences.
 *
 * They are stored under extensions.abbreviation-helper.* through Zotero.Prefs, so
 * they survive restarts (defaults in prefs.js). They are read at startup and
 * whenever one changes (see _watchPrefs); written by the Tools menu and the
 * Settings window.
 */

Object.assign(AbbreviationHelper, {
    // Settings, mirrored from preferences by _loadPrefs (defaults in prefs.js).
    // Three tooltips, each switched on or off and shown with its own key
    // ('none': no key, while pointing). Only meanings are on at first, shown
    // without a key; database links ask for Shift once switched on, so
    // ordinary reading stays uncluttered. Tooltips sharing a key show as one.
    hoverEnabled: true,
    tooltipModifier: 'none',
    databaseLinksModifier: 'shift',
    tooltipFontSize: 12,
    tooltipTheme: 'dark',
    // The line under a meaning saying where it comes from ("Defined in this
    // paper", "Common term; ..."). Switching it off leaves the meaning alone.
    showMeaningSource: true,
    // "Where a word is used": while this modifier is held over any word, the
    // tooltip lists the word's first uses in the paper. Never 'none': a list
    // under every word pointed at would bury the page. Ctrl also means Cmd.
    usesEnabled: false,
    usesModifier: 'ctrl',
    usesCount: 3,          // how many uses the list shows
    // Whether a tooltip for a defined abbreviation also carries database links.
    databaseLinksOnAbbreviations: true,
    // Master switch for the whole database-link layer. When false, no lookup
    // links are offered at all. Unchecking every database individually has
    // the same effect, but this is the switch people look for. Off for a new
    // install; kept on for those updating from 2.1.0 (see _keepOlderDefaults).
    databaseLinksEnabled: false,
    // Fill in abbreviations a paper uses without defining them with the
    // meanings the user's other papers define (see learned-definitions.js).
    useLibraryDefinitions: true,
    // Whether those may be in another Zotero library than the paper being read
    // (My Library, a group library).
    useOtherLibraries: true,
    // How many milliseconds the pointer has to rest on a word before its
    // tooltip comes (see _trackHoverIntent). 0, the default, shows it at once.
    hoverDelay: 0,

    PREF_BRANCH: 'extensions.abbreviation-helper.',
    _prefBranch: null,
    _prefObserver: null,

    // What can show a tooltip, as the settings store it: no key, or a key held.
    MODIFIERS: ['none', 'shift', 'ctrl', 'alt'],

    // Kept in step with the same lists in settings.xhtml.
    USES_COUNTS: [1, 3, 5, 10],
    FONT_SIZES: [
        { id: 10, label: 'Very small' }, { id: 12, label: 'Small' }, { id: 14, label: 'Medium' },
        { id: 16, label: 'Large' }, { id: 20, label: 'Very large' }
    ],
    HOVER_DELAYS: [0, 100, 250, 500],

    _getPref(name, fallback) {
        try {
            const val = Zotero.Prefs.get(this.PREF_BRANCH + name, true);
            return (val === undefined || val === null) ? fallback : val;
        } catch (e) {
            return fallback;
        }
    },

    _setPref(name, value) {
        try {
            Zotero.Prefs.set(this.PREF_BRANCH + name, value, true);
        } catch (e) {
            this.log('Could not save preference ' + name + ': ' + e);
        }
    },

    /** Change a setting, here and in Zotero's preferences. */
    _setOption(name, value) {
        this[name] = value;
        this._setPref(name, value);
    },

    /** Has this setting been changed from its default (and saved)? */
    _prefIsSet(name) {
        try { return Services.prefs.prefHasUserValue(this.PREF_BRANCH + name); }
        catch (e) { return this._getPref(name, null) !== null; }
    },

    _loadPrefs() {
        // A value no version of the plugin writes (a hand-edited preference)
        // falls back to the default rather than hiding a tooltip for good.
        const oneOf = (name, allowed, fallback) => {
            const value = this._getPref(name, fallback);
            return allowed.includes(value) ? value : fallback;
        };
        this.hoverEnabled = this._getPref('hoverEnabled', this.hoverEnabled);
        this.tooltipModifier = oneOf('tooltipModifier', this.MODIFIERS, 'none');
        this.databaseLinksModifier = oneOf('databaseLinksModifier', this.MODIFIERS, 'shift');
        this.databaseLinksOnAbbreviations = this._getPref('databaseLinksOnAbbreviations', this.databaseLinksOnAbbreviations);
        this.databaseLinksEnabled = this._getPref('databaseLinksEnabled', this.databaseLinksEnabled);
        this.useLibraryDefinitions = this._getPref('useLibraryDefinitions', this.useLibraryDefinitions);
        this.useOtherLibraries = this._getPref('useOtherLibraries', this.useOtherLibraries);
        this.showMeaningSource = this._getPref('showMeaningSource', this.showMeaningSource);
        this.usesEnabled = this._getPref('usesEnabled', this.usesEnabled);
        this.usesModifier = oneOf('usesModifier', this.MODIFIERS.filter(m => m !== 'none'), 'ctrl');
        this.tooltipTheme = oneOf('tooltipTheme', ['dark', 'light'], 'dark');
        // A menulist in the preference pane stores a number as a string, the
        // Tools menu as a number.
        const oneOfNumbers = (name, allowed, fallback) => {
            const value = Number(this._getPref(name, fallback));
            return allowed.includes(value) ? value : fallback;
        };
        this.usesCount = oneOfNumbers('usesCount', this.USES_COUNTS, 3);
        this.tooltipFontSize = oneOfNumbers('tooltipFontSize', this.FONT_SIZES.map(size => size.id), 12);
        this.hoverDelay = oneOfNumbers('hoverDelay', this.HOVER_DELAYS, 0);
    },

    /**
     * Watch the preference branch so changes made in the Settings window take
     * effect immediately. Without this the pane would write a preference that
     * the running plugin only notices at the next restart.
     */
    _watchPrefs() {
        if (this._prefObserver) return;
        try {
            if (typeof Services === 'undefined' || !Services.prefs) return;
            const branch = Services.prefs.getBranch(this.PREF_BRANCH);
            const self = this;
            this._prefObserver = {
                observe(subject, topic, data) {
                    if (topic !== 'nsPref:changed' || self._stopped) return;
                    try {
                        const papersUsed = () => self.useLibraryDefinitions + ' ' + self.useOtherLibraries, before = papersUsed();
                        self._loadPrefs();
                        // Meanings change for every paper.
                        if (papersUsed() !== before) self._redetect();
                        self._resetHoverTooltips();
                        if (!self._anyTooltipOn()) {
                            self._removeHoverListeners();
                            return;
                        }
                        self._refreshHoverFromLastState(null);
                        // A tooltip may just have been switched on in Settings.
                        self._autoScanActiveReader().catch(e => self.log('Auto-scan failed: ' + e));
                    } catch (e) {
                        self.log('Applying a changed preference failed: ' + e);
                    }
                }
            };
            branch.addObserver('', this._prefObserver, false);
            this._prefBranch = branch;
        } catch (e) {
            this.log('Could not observe preferences: ' + e);
        }
    },

    _unwatchPrefs() {
        try {
            if (this._prefBranch && this._prefObserver) {
                this._prefBranch.removeObserver('', this._prefObserver);
            }
        } catch (e) {}
        this._prefBranch = null;
        this._prefObserver = null;
    },

    /**
     * Keep "where a word is used" off a key another tooltip already uses.
     * Version 2.1.0 offered Ctrl for meanings and database links, and Ctrl is
     * also this tooltip's default: once switched on, holding Ctrl would add
     * the uses to what that key showed before the update. Until you pick
     * this key yourself, it moves to the first free one, saved so the
     * settings show it. A key you picked is kept: sharing a key is how the
     * tooltips are shown together. Run at startup only, so the key never
     * changes under an open Settings window.
     */
    _settleUsesKey() {
        if (this._prefIsSet('usesModifier')) return;
        const taken = [this.tooltipModifier, this.databaseLinksModifier];
        if (!taken.includes(this.usesModifier)) return;
        // Shift before Alt: on Windows, letting go of Alt alone opens the menu bar.
        const free = ['ctrl', 'shift', 'alt'].find(key => !taken.includes(key));
        this._setOption('usesModifier', free);
    },

    /**
     * Database links were on by default up to 2.1.0; from 2.2.0 only
     * meanings are. Someone updating keeps the links they had: the first
     * time this version runs, if the abbreviations file an older version
     * made on its first run is there, links never switched off are saved as
     * on. A new install has no such file and starts with the new defaults.
     * The version that ran last is recorded, so this happens only once.
     */
    async _keepOlderDefaults() {
        const last = this._getPref('lastVersion', '');
        if (!last && !this._prefIsSet('databaseLinksEnabled')) {
            const file = this._userDictionaryPath();
            if (file && await (await this._getIOUtils()).exists(file)) {
                this._setOption('databaseLinksEnabled', true);
            }
        }
        // Recorded only once that check has run: if it failed, it runs again
        // at the next start.
        const now = String(this.version || '');
        if (now && last !== now) this._setPref('lastVersion', now);
    },

    /** Is at least one of the three tooltips switched on? */
    _anyTooltipOn() {
        return !!(this.hoverEnabled || this.databaseLinksEnabled || this.usesEnabled);
    },

    /**
     * Switch one of the three tooltips on or off, by its setting's name
     * (the Tools menu). Switching one on reads the PDF in the reader quietly
     * and listens to its pages; with all three off, the pages are left alone.
     */
    _setTooltipOn(name, on) {
        this._setOption(name, !!on);
        if (!this._anyTooltipOn()) {
            this._removeHoverListeners();
            return;
        }
        this._refreshHoverFromLastState(null);
        this._autoScanActiveReader().catch(e => this.log('Auto-scan failed: ' + e));
    },

    /**
     * The modifier choices for the Tools menu and the Settings pane, in
     * display order, phrased to complete the heading they sit under
     * ("Meanings: Always" / "Meanings: Only while holding Shift"). The ids
     * are what gets persisted and must not change. On macOS the Control
     * setting is labelled for Command, the key Mac users reach for (both are
     * accepted, see _modifierSatisfied), and Alt is called Option.
     */
    _modifierChoices() {
        const mac = this._isMac();
        const hold = (key) => 'Only while holding ' + key;
        return [
            { id: 'none', label: 'Always' },
            { id: 'shift', label: hold('Shift') },
            { id: 'ctrl', label: hold(mac ? '\u2318 Command (or Control)' : 'Ctrl') },
            { id: 'alt', label: hold(mac ? '\u2325 Option' : 'Alt') }
        ];
    },

    /** The choices for tooltip 3: those of the other two, except "Always". */
    _usesModifierChoices() {
        return this._modifierChoices().filter(c => c.id !== 'none');
    },

    /** How long the pointer rests on a word before its tooltip comes. */
    _hoverDelayChoices() {
        return [
            { id: 0, label: 'Instant' },
            { id: 100, label: 'Short pause (100 ms)' },
            { id: 250, label: 'Medium pause (250 ms)' },
            { id: 500, label: 'Long pause (500 ms)' }
        ];
    }
});
