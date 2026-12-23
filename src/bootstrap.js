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
 * Called when the plugin is enabled in Zotero.  Loads the scripts
 * and registers menu items for all open Zotero windows.  The rootURI
 * parameter points to the directory containing this bootstrap file and
 * other plugin resources.
 */
async function startup({ id, version, rootURI }) {
    log("Starting");
    loadScripts(rootURI);
    AbbreviationHelper.init({ id, version, rootURI });

    // Settings live in Zotero's Settings window. This is the only place they
    // can all be changed without the menu closing after each one — on macOS
    // the Tools menu is a native NSMenu and always dismisses on selection.
    // Not waited for: the menu should not depend on it.
    AbbreviationHelper.registerPreferencePane();
    // "Edit “SF”…" and "Ignore “SF”" in the reader's right-click menu.
    AbbreviationHelper.registerReaderMenu();

    // Main windows opened later get the menu through onMainWindowLoad below,
    // which Zotero calls for every one of them.
    //
    // During normal manual installation, the main Zotero window is already
    // ready, so addToAllWindows() works immediately. During app startup,
    // however, Zotero can start the add-on before ZoteroPane and the Tools
    // menu exist. In that case a single addToAllWindows() call silently
    // finds no usable window and the add-on appears to “disappear” until it
    // is reinstalled. Retry for a short period so restart-time startup is
    // reliable without changing any detector behavior.
    addUIWhenReady().catch(e => log("Delayed UI registration failed: " + e));
}

/** Add the menu once a main window with a Tools menu exists (up to 20 s). */
async function addUIWhenReady() {
    for (let attempt = 0; attempt < 40; attempt++) {
        if (!AbbreviationHelper) return;
        try {
            AbbreviationHelper.addToAllWindows();
            const wins = Zotero.getMainWindows ? Zotero.getMainWindows() : [];
            for (let win of wins) {
                if (!win || !win.document) continue;
                if (win.document.getElementById('abbreviation-helper-menu')) {
                    log("UI registered");
                    return;
                }
            }
        } catch (e) {
            log("UI registration attempt failed: " + e);
        }
        if (Zotero.Promise && Zotero.Promise.delay) {
            await Zotero.Promise.delay(500);
        } else {
            await new Promise(resolve => setTimeout(resolve, 500));
        }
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
            // Add the menu item to the newly opened window.  AbbreviationHelper
            // will perform its own checks to ensure the Tools menu exists.
            AbbreviationHelper.addToWindow(window);
        }
    } catch (e) {
        log('onMainWindowLoad error: ' + e);
    }
}

function onMainWindowUnload({ window }) {
    try {
        if (AbbreviationHelper && window) {
            // Remove the menu item from the closing window.
            AbbreviationHelper.removeFromWindow(window);
        }
    } catch (e) {
        log('onMainWindowUnload error: ' + e);
    }
}
