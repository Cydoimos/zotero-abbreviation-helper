/*
 * Entry point for the Abbreviation Helper plugin.  This file defines the
 * lifecycle hooks required by Zotero (install, uninstall, startup,
 * shutdown).  On startup it loads the scripts listed below and registers UI
 * elements.  On shutdown it cleans up any UI it added to Zotero windows.
 *
 * The plugin extracts abbreviations and their definitions from the PDF open
 * in the Zotero reader, so a paper can be skimmed without hunting for where
 * each term was defined.  Three kinds of tooltips appear over its words:
 *   1 - the meaning of an abbreviation,
 *   2 - database lookup links for names such as genes and cell lines,
 *   3 - where a word is used in the paper, to go there.
 */

// The scripts of the plugin, in the order they are loaded.  They share this
// file's scope, so what one defines the later ones can use.  The tests, the
// benchmark and build.sh read this list too: a new file only has to be added
// here.
var SCRIPTS = [
    // Pure functions: text and tables in, data out.
    "text/words.js",
    "text/short-forms.js",
    "text/alignment.js",
    "text/paper.js",
    "text/candidates.js",
    "text/glossary.js",
    "text/definitions.js",
    "text/detector.js",
    "text/symbols.js",
    "text/uses.js",
    // The plugin: one object, AbbreviationHelper, with a file for each subject.
    "plugin/main.js",
    "plugin/preferences.js",
    "plugin/dictionaries.js",
    "plugin/abbreviations-file.js",
    "plugin/learned-definitions.js",
    "plugin/reading.js",
    "plugin/readers.js",
    "plugin/background-scan.js",
    "plugin/meanings.js",
    "plugin/word-at-point.js",
    "plugin/pointer.js",
    "plugin/keys.js",
    "plugin/tooltip.js",
    "plugin/database-links.js",
    "plugin/where-used.js",
    "plugin/tools-menu.js",
    "plugin/reader-menu.js",
    "plugin/settings-window.js"
];

// Defined by plugin/main.js.
var AbbreviationHelper;

function log(msg) {
    // Prefix log messages so they can be filtered in the Zotero debug console.
    Zotero.debug("Abbreviation Helper: " + msg);
}

function install() {
    log("Installed");
}

function uninstall() {
    log("Uninstalled");
}

/**
 * Load the plugin's scripts into this scope, all of them or none: if one cannot
 * be read, this throws, and nothing half-loaded is left for the hooks below.
 *
 * ignoreCache: after an update, never a script of the old version next to new
 * ones.  allowUnsafeURL: newer versions of the script loader refuse a plugin's
 * jar: address without it (Mozilla bug 1974213), and older ones ignore it.
 * Zotero 11 still has the refusal switched off for older plugins, but asks for
 * scripts to be loaded this way.
 */
function loadScripts(rootURI) {
    try {
        for (const script of SCRIPTS) {
            Services.scriptloader.loadSubScriptWithOptions(rootURI + script,
                { target: globalThis, ignoreCache: true, allowUnsafeURL: true });
        }
    } catch (e) {
        AbbreviationHelper = undefined;
        throw e;
    }
}

/**
 * Set the defaults in prefs.js.  Zotero does this as well, but right after an
 * update, Zotero 7 and 8 read the old version's file from their cache.  Settings
 * that are new would then have no default, and show as off in the Settings window
 * until Zotero is started again.
 */
function loadDefaults(rootURI) {
    const pref = (name, value) => {
        try {
            const branch = Services.prefs.getDefaultBranch("");
            if (typeof value === "boolean") branch.setBoolPref(name, value);
            else if (typeof value === "number") branch.setIntPref(name, value);
            else branch.setStringPref(name, value);
        } catch (e) {
            log("Could not set the default of " + name + ": " + e);
        }
    };
    try {
        Services.scriptloader.loadSubScriptWithOptions(rootURI + "prefs.js",
            { target: { pref }, ignoreCache: true, allowUnsafeURL: true });
    } catch (e) {
        log("Could not read the default settings: " + e);
    }
}

/**
 * Called when the plugin is enabled in Zotero.  Loads the scripts and adds the
 * plugin's parts to Zotero.  rootURI is the address of the folder this file is in.
 */
async function startup({ id, version, rootURI }) {
    log("Starting");
    loadScripts(rootURI);
    loadDefaults(rootURI);
    AbbreviationHelper.init({ id, version, rootURI });

    // Not waited for: the menu should not depend on it.
    AbbreviationHelper.registerPreferencePane();
    // "Edit “SF”…" and "Ignore “SF”" in the reader's right-click menu.
    AbbreviationHelper.registerReaderMenu();

    // When Zotero itself starts, it can start the plugin before its main
    // window has a Tools menu, so that is waited for.  Windows opened later
    // get the menu through onMainWindowLoad below.
    addUIWhenReady().catch(e => log("Delayed UI registration failed: " + e));
}

/** Add the menu once a main window with a Tools menu exists (up to 20 s). */
async function addUIWhenReady() {
    for (let attempt = 0; attempt < 40; attempt++) {
        if (!AbbreviationHelper) return;
        try {
            AbbreviationHelper.addToAllWindows();
            if (Zotero.getMainWindows().some(win => win.document.getElementById('abbreviation-helper-menu'))) {
                log("UI registered");
                return;
            }
        } catch (e) {
            log("UI registration attempt failed: " + e);
        }
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    log("UI was not registered after waiting for Zotero windows");
}

/**
 * Called when the plugin is disabled or updated, or Zotero is shutting down.
 * Removes UI and unloads the main implementation.  Zotero waits for the
 * promise, so whatever was being saved is saved before an updated version
 * starts (stop() gives up after a few seconds).
 */
async function shutdown() {
    log("Shutting down");
    if (!AbbreviationHelper) return;
    const helper = AbbreviationHelper;
    AbbreviationHelper = undefined;
    // First, so a scan still waiting on Zotero's PDF worker cannot attach
    // listeners after everything below has been removed.
    const saved = helper.stop();
    helper.unregisterPreferencePane();
    helper.unregisterReaderMenu();
    helper._unwatchPrefs();
    helper.removeFromAllWindows();
    try { delete Zotero.AbbreviationHelper; } catch (e) {}
    await saved;
}

// Window hooks, called by Zotero 7+ for every main window opened or closed
// after startup (it watches the windows itself and calls these).

function onMainWindowLoad({ window }) {
    try {
        if (AbbreviationHelper && window) {
            AbbreviationHelper.addToWindow(window);
        }
    } catch (e) {
        log('onMainWindowLoad error: ' + e);
    }
}

function onMainWindowUnload({ window }) {
    try {
        if (AbbreviationHelper && window) {
            AbbreviationHelper.removeFromWindow(window);
        }
    } catch (e) {
        log('onMainWindowUnload error: ' + e);
    }
}
