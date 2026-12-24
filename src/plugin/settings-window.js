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
     * Register the pane in Zotero's Settings window. If that fails, the plugin
     * carries on, and the Tools menu remains the way to change settings.
     */
    registerPreferencePane() {
        this._paneRegistered = this._registerPane();
        return this._paneRegistered;
    },

    async _registerPane() {
        try {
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
            if (this._prefPaneID) Zotero.PreferencePanes.unregister(this._prefPaneID);
        } catch (e) {
            this.log('Could not unregister the preference pane: ' + e);
        }
        this._prefPaneID = null;
    },

    /**
     * Open Zotero's Settings window at this plugin's pane, or where Zotero opens
     * it when the pane could not be registered. Right after Zotero starts, it may
     * not be registered yet; that is waited for.
     */
    async _openSettings() {
        if (!this._prefPaneID) await this._paneRegistered;
        try {
            Zotero.Utilities.Internal.openPreferences(this._prefPaneID || undefined);
        } catch (e) {
            this.log('Could not open Settings: ' + e);
        }
    },

    /** Something the pane lists has changed. */
    _tellSettings() {
        for (const refresh of this.settingsPanes) {
            // The window it belonged to is gone.
            try { refresh(); } catch (e) { this.settingsPanes.delete(refresh); }
        }
    }
});
