'use strict';
/*
 * A small stand-in for Zotero, for the suites that open several papers or
 * break files on purpose: reader tabs and windows with their pages, a PDF
 * worker, preferences and an in-memory disk, each of which can be told to
 * fail or to wait. The plugin that runs in it is the real one.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..', 'src');
const CODE = fs.readFileSync(SRC + '/abbreviation.js', 'utf8');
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
  const { papers = {}, files = {}, prefs = {}, dataFolder = true } = options || {};
  const disk = Object.assign({}, files), writes = [], alerts = [], launched = [], observers = new Set();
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
    Prefs: { get: name => prefs[name.split('.').pop()], set: (name, v) => { prefs[name.split('.').pop()] = v; } },
    launchURL(url) { if (!/^https?:/.test(url)) throw new Error('not http(s)'); launched.push(url); },
    getMainWindow: () => mainWindow, getMainWindows: () => [mainWindow],
    getActiveZoteroPane: () => ({ getSelectedItems: () => selection }),
    Items: { getAsync: async id => items[id] || null },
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
    globalThis: {}, console, IOUtils, Zotero, setTimeout, clearTimeout, setInterval, clearInterval,
    fetch: async url => ({ ok: true, json: async () => DATA(url.split('/').pop()) })
  };
  vm.createContext(sandbox);
  vm.runInContext(CODE + '\n;this.helper = AbbreviationHelper;', sandbox);
  const H = sandbox.helper;
  H._wordAtPoint = doc => doc.word;       // hit testing has a suite of its own
  return {
    H, sandbox, Zotero, disk, writes, alerts, launched, stop, items, readers, papers, changed, tabs, prefs,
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

module.exports = { makeZotero, suite, gate, wait, USER, LIBRARY, SRC };
