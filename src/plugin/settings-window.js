/*
 * The plugin's pane in Zotero's Settings window: registering it, opening it and
 * telling it when something it lists has changed. The pane itself is
 * settings.xhtml, settings.js and settings.css.
 */

Object.assign(AbbreviationHelper, {
    // Called whenever something the Settings window lists has changed: each
    // open pane adds itself (see settings.js).
    settingsPanes: new Set(),
    _prefPaneID: null,
    // Settled once Zotero has registered the pane, or has failed to.
    _paneRegistered: null,

    /**
     * Register the pane in Zotero's Settings window. Optional: if the API is
     * missing or registration fails, the plugin carries on and the Tools menu
     * remains the way to change settings.
     */
    registerPreferencePane() {
        this._paneRegistered = this._registerPane();
        return this._paneRegistered;
    },

    async _registerPane() {
        try {
            if (!Zotero.PreferencePanes || !Zotero.PreferencePanes.register) {
                this.log('PreferencePanes API unavailable; using the Tools menu only');
                return null;
            }
            // Note the filenames: `prefs.js` in the plugin root is reserved by
            // Zotero for default preferences and is parsed as pref() calls, so
            // the pane's own script must not be called that.
            const id = await Zotero.PreferencePanes.register({
                pluginID: this.id,
                src: 'settings.xhtml',
                scripts: ['settings.js'],
                stylesheets: ['settings.css'],
                label: 'Abbreviation Helper'
            });
            this._prefPaneID = id;
            // Switched off again before Zotero had finished.
            if (this._stopped) this.unregisterPreferencePane();
            return this._prefPaneID;
        } catch (e) {
            this.log('Could not register the preference pane: ' + e);
            return null;
        }
    },

    unregisterPreferencePane() {
        try {
            if (this._prefPaneID && Zotero.PreferencePanes && Zotero.PreferencePanes.unregister) {
                Zotero.PreferencePanes.unregister(this._prefPaneID);
            }
        } catch (e) {
            this.log('Could not unregister the preference pane: ' + e);
        }
        this._prefPaneID = null;
    },

    /**
     * Open this plugin's pane in Zotero's Settings window. Falls back to
     * opening Settings at whatever pane it defaults to, which is still more
     * useful than doing nothing. Right after Zotero starts, the pane may not be
     * registered yet; that is waited for.
     */
    async _openSettings(window) {
        if (!this._prefPaneID) await this._paneRegistered;
        try {
            const pane = this._prefPaneID || undefined;
            if (window && typeof window.openPreferences === 'function') {
                window.openPreferences(pane);
                return;
            }
            if (Zotero.Utilities && Zotero.Utilities.Internal
                && Zotero.Utilities.Internal.openPreferences) {
                Zotero.Utilities.Internal.openPreferences(pane);
                return;
            }
            this.log('No way to open Settings on this Zotero version');
        } catch (e) {
            this.log('Could not open Settings: ' + e);
        }
    },

    _tellSettings() {
        for (const refresh of this.settingsPanes) {
            // The window it belonged to is gone.
            try { refresh(); } catch (e) { this.settingsPanes.delete(refresh); }
        }
    }
});
