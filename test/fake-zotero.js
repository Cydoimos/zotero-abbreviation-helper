'use strict';
/*
 * A small stand-in for Zotero, for the suites that open several papers or
 * break files on purpose: reader tabs and windows with their pages, a PDF
 * worker, preferences and an in-memory disk, each of which can be told to
 * fail or to wait. The plugin that runs in it is the real one.
 */
const fs = require('fs'), vm = require('vm');
const { SRC, loadPlugin } = require('./load-plugin.js');
const DATA = name => JSON.parse(fs.readFileSync(SRC + '/data/' + name, 'utf8'));

const FOLDER = '/zotero/abbreviation-helper/';
const USER = FOLDER + 'abbreviations.json', LIBRARY = FOLDER + 'library-definitions.json';
const wait = ms => new Promise(r => setTimeout(r, ms));

/** A promise and the function that fulfils it. */
function gate() {
  let open;
  const wall = new Promise(r => { open = r; });
  return { wall, open };
}

/**
 * Zotero's preferences: `values` by full name, and as `prefs` the service that
 * tells of every change, which is how the plugin learns of its own changes too.
 */
function makePrefs(values = new Map()) {
  const observers = new Set(), defaults = new Map(), setDefault = (name, value) => defaults.set(name, value);
  return {
    defaults,
    Prefs: {
      get: name => values.has(name) ? values.get(name) : defaults.get(name),
      set(name, value) {
        if (values.get(name) === value) return;
        values.set(name, value);
        for (const o of [...observers]) o.observe();
      }
    },
    prefs: {
      getBranch: () => ({ addObserver: (name, o) => observers.add(o), removeObserver: (name, o) => observers.delete(o) }),
      getDefaultBranch: () => ({ setBoolPref: setDefault, setIntPref: setDefault, setStringPref: setDefault }),
      prefHasUserValue: name => values.has(name)
    }
  };
}

/**
 * What bootstrap.js loads the plugin's files with. As strict as newer versions of
 * Firefox, and never from the cache, which may hold those of the last version.
 */
const makeLoader = sandbox => ({
  loadSubScriptWithOptions(url, { target, ignoreCache, allowUnsafeURL }) {
    if (!ignoreCache || !allowUnsafeURL) throw new Error('Trying to load untrusted URI.: ' + url);
    const code = fs.readFileSync(SRC + '/' + url.replace('r://', ''), 'utf8');
    if (url.endsWith('prefs.js')) vm.runInNewContext(code, target);
    else if (target === vm.runInContext('globalThis', sandbox)) vm.runInContext(code, sandbox);
    else throw new Error('loaded into another scope');
  }
});

/** A reader page with enough DOM for listeners and the tooltip. `word` is what the pointer is on. */
function makePage() {
  const ids = {}, listeners = {};
  const element = tag => ({
    tagName: tag, style: {}, dataset: {}, childNodes: [], own: '', parentNode: null,
    get textContent() { return this.own + this.childNodes.map(c => c.textContent).join(''); },
    set textContent(v) { this.own = String(v); this.childNodes = []; },
    get firstChild() { return this.childNodes[0] || null; },
    appendChild(c) { c.parentNode = this; this.childNodes.push(c); if (c.id) ids[c.id] = c; return c; },
    removeChild(c) { this.childNodes = this.childNodes.filter(x => x !== c); c.parentNode = null; return c; },
    setAttribute() {}, addEventListener() {}, removeEventListener() {},
    remove() { if (this.parentNode) this.parentNode.removeChild(this); },
    contains(t) { return t === this || this.childNodes.some(c => c.contains && c.contains(t)); },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 200, bottom: 40, width: 200, height: 40 })
  });
  const doc = {
    word: '', listeners,
    defaultView: { innerWidth: 1200, innerHeight: 800, addEventListener() {}, removeEventListener() {} },
    body: element('body'), documentElement: element('html'),
    createElement: element, createTextNode: t => Object.assign(element('#text'), { own: String(t) }),
    getElementById: id => (ids[id] && ids[id].parentNode ? ids[id] : null),
    querySelector: sel => (sel.includes('textLayer') ? {} : null), querySelectorAll: () => [],
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    send(t, event) { for (const f of (listeners[t] || []).slice()) f(Object.assign({ clientX: 10, clientY: 10, target: doc.body }, event)); },
    /** The tooltip's text, '' when none is shown. */
    get tooltip() {
      const tip = doc.getElementById('abbreviation-helper-tooltip');
      return tip && tip.style.display !== 'none' && tip.style.opacity !== '0' ? tip.textContent : '';
    }
  };
  return doc;
}

/**
 * @param {{ papers?: Object<number, string>, files?: Object<string, string>,
 *           prefs?: Object, dataFolder?: boolean }} options the text of each PDF by
 *   item id, what is on the disk, preferences by short name, and false for a
 *   Zotero without a data folder.
 */
function makeZotero(options) {
  const { papers = {}, files = {}, dataFolder = true } = options || {};
  const BRANCH = 'extensions.abbreviation-helper.', prefs = new Map(Object.entries((options || {}).prefs || {}).map(([k, v]) => [BRANCH + k, v]));
  const service = makePrefs(prefs);
  const disk = Object.assign({}, files), writes = [], alerts = [], launched = [], opened = [], observers = new Set();
  // Set to an Error to make that step fail, or to a promise to make it wait.
  const stop = { read: null, write: null, remove: null, copy: null, text: {} };
  const passes = async what => { const s = stop[what]; if (s instanceof Error) throw s; if (s) await s; };
  const IOUtils = {
    async exists(p) { return p in disk; },
    async makeDirectory() {},
    async readUTF8(p) {
      if (!(p in disk)) throw new Error('No such file');
      const text = disk[p];
      await passes('read');
      return text;
    },
    async writeUTF8(p, text, how) {
      writes.push({ path: p, how: how || {} });
      await passes('write');
      if (how && how.mode === 'create' && p in disk) throw new Error('File exists');
      disk[p] = text;
    },
    async copy(from, to) { await passes('copy'); disk[to] = disk[from]; },
    async remove(p) { await passes('remove'); delete disk[p]; }
  };

  const items = {}, readers = [], changed = {};
  for (const [id, text] of Object.entries(papers)) {
    papers[id] = text;
    items[id] = {
      id: Number(id), key: 'KEY' + id, libraryID: 1, title: 'Paper ' + id,
      isAttachment: () => true, isPDFAttachment: () => true, getFilePath: () => '/' + id + '.pdf',
      get attachmentModificationTime() { return Promise.resolve(changed[id] || 1); }
    };
  }
  const tabs = { selectedType: 'library', selectedID: 'zotero-pane' };
  const mainWindow = {
    document: { getElementById: () => null, querySelectorAll: () => [] }, Zotero_Tabs: tabs, ZoteroPane: {},
    addEventListener() {}, removeEventListener() {}
  };
  let selection = [], reads = 0;
  const Zotero = {
    debug() {}, logError() {}, alert: (w, title, message) => alerts.push(message),
    DataDirectory: dataFolder ? { dir: '/zotero' } : null,
    Prefs: service.Prefs,
    launchURL(url) { if (!/^https?:/.test(url)) throw new Error('not http(s)'); launched.push(url); },
    getMainWindow: () => mainWindow, getMainWindows: () => [mainWindow],
    getActiveZoteroPane: () => ({ getSelectedItems: () => selection }),
    Items: { getAsync: async id => items[id] || null },
    Utilities: { Internal: { openPreferences(pane) { opened.push(pane || 'any'); }, copyTextToClipboard() {} } },
    Reader: { _readers: readers, getByTabID: id => readers.find(r => r.tabID === id) || null, registerEventListener() {}, unregisterEventListener() {} },
    Notifier: { registerObserver(o) { observers.add(o); return o; }, unregisterObserver(o) { observers.delete(o); } },
    PDFWorker: {
      async getFullText(id) {
        reads++;
        const s = stop.text[id];
        if (s instanceof Error) throw s;
        if (s) await s;
        return { text: papers[id] };
      }
    }
  };
  const sandbox = {
    globalThis: {}, console, IOUtils, Zotero, Services: { prefs: service.prefs }, setTimeout, clearTimeout, setInterval, clearInterval,
    fetch: async url => ({ ok: true, json: async () => DATA(url.split('/').pop()) })
  };
  const H = loadPlugin(sandbox);
  H._wordAtPoint = doc => {               // hit testing has a suite of its own
    H._wordPlace = { text: doc.word, at: 1 };
    return doc.word;
  };
  return {
    H, sandbox, Zotero, disk, writes, alerts, launched, opened, stop, items, readers, papers, changed, tabs,
    set: (name, value) => service.Prefs.set(BRANCH + name, value),
    get reads() { return reads; },
    /** Open a PDF in a tab, or in a window of its own, and return its reader; `page` is what it shows. */
    open(id, inWindow) {
      const page = makePage();
      const reader = { itemID: Number(id), tabID: inWindow ? null : 'tab-' + id, page, _window: inWindow ? { addEventListener() {}, removeEventListener() {}, document: { getElementById: () => null } } : mainWindow,
        _iframeWindow: { document: page }, navigate: async () => {} };
      readers.push(reader);
      return reader;
    },
    close(reader) { readers.splice(readers.indexOf(reader), 1); reader.page.defaultView = null; },
    /** Select a tab (null: the library) and tell the plugin, as Zotero does. */
    show(reader) {
      Object.assign(tabs, reader ? { selectedType: 'reader', selectedID: reader.tabID } : { selectedType: 'library', selectedID: 'zotero-pane' });
      for (const o of observers) o.notify('select', 'tab', [tabs.selectedID], {});
    },
    select(id) { selection = id ? [items[id]] : []; },
    remove(id) { for (const o of observers) o.notify('delete', 'item', [Number(id)], { [id]: { libraryID: 1, key: items[id].key } }); },
    /** Move the pointer onto a word of a reader's page. */
    async point(reader, word) {
      reader.page.word = word;
      reader.page.send('mousemove');
      await wait(5);
      return reader.page.tooltip;
    },
    async start() {
      H.init({ id: 'abbreviation-helper@cydoimos.github.io', version: 'test', rootURI: 'r://' });
      await H._dictionariesReady;
      await H._libraryReady;
      return H;
    }
  };
}

/** check(name, condition, detail) prints a line; done() ends the suite. */
function suite(title) {
  let ok = true;
  return {
    check(name, condition, detail) {
      console.log((condition ? 'PASS' : 'FAIL') + ' - ' + name + (detail !== undefined ? '  ' + detail : ''));
      if (!condition) ok = false;
    },
    done() {
      console.log('\n' + (ok ? 'ALL ' + title + ' TESTS PASSED' : 'SOME TESTS FAILED'));
      process.exit(ok ? 0 : 1);
    }
  };
}

module.exports = { makePrefs, makeLoader, makeZotero, suite, gate, wait, USER, LIBRARY, SRC };
