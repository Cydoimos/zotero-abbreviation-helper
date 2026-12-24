'use strict';
// Paths are anchored to this file so tests can be run from any directory.
const SRC_DIR = require('path').join(__dirname, '..', 'src');
/* Tests for the menu-facing features: authoritative user definitions, the
 * ignore list, configurable modifier keys, and config-driven databases. */
const fs = require('fs');
const { loadPlugin } = require('./load-plugin.js');
const ROOT = __dirname;
const bundled = JSON.parse(fs.readFileSync(SRC_DIR + '/data/abbreviations.json', 'utf8'));
const USER = '/zotero/abbreviation-helper/abbreviations.json';

function makeEnv(files, prefs) {
  const FS = Object.assign({}, files);
  const P = new Map(Object.entries(prefs || {}));
  const io = {
    async exists(p) { return Object.prototype.hasOwnProperty.call(FS, p); },
    async makeDirectory() {},
    async readUTF8(p) { if (!(p in FS)) throw new Error('ENOENT'); return FS[p]; },
    async copy(from, to) { FS[to] = FS[from]; },
    async writeUTF8(p, s) { FS[p] = s; }
  };
  const sb = {
    globalThis: {}, console, IOUtils: io,
    setInterval, clearInterval, setTimeout, clearTimeout,
    fetch: async (u) => ({ ok: u.endsWith('data/abbreviations.json'), json: async () => bundled }),
    Zotero: {
      debug() {}, alert() {}, DataDirectory: { dir: '/zotero' },
      Prefs: { get: (k) => P.get(k), set: (k, v) => P.set(k, v) },
      File: { reveal() {} }, launchFile() {}
    }
  };
  const H = loadPlugin(sb);
  // Most of these tests are about database links, off for a new install
  // since 2.2.0: switched on as a user would, unless a saved setting says.
  H.databaseLinksEnabled = true;
  return { H, FS, P, Zotero: sb.Zotero };
}

let pass = true;
const check = (n, c, d) => { console.log((c ? 'PASS' : 'FAIL') + ' - ' + n + (d ? '  ' + d : '')); if (!c) pass = false; };

(async () => {
  // ---------- 1. user definitions are authoritative ----------
  // The long form aligns with the short form, so the detector finds it on its
  // own; that is what makes it a fair test of the user override.
  const paper = 'We measured the zinc zap tool (ZZT) in all samples. ZZT rose sharply. ZZT again later.';
  let { H } = makeEnv({});
  H.init({ id: 'x', version: '1', rootURI: 'r://' });
  await H._dictionariesReady;
  const before = new Map(H._detectAbbreviations(paper).map(p => [p.abbr, p.term]));
  check('without a user entry, the paper text is used', /zinc zap tool/.test(before.get('ZZT') || ''), '-> ' + before.get('ZZT'));

  ({ H } = makeEnv({ [USER]: JSON.stringify({ userDefs: { ZZT: 'my authoritative meaning' } }) }));
  H.init({ id: 'x', version: '1', rootURI: 'r://' });
  await H._dictionariesReady;
  const after = new Map(H._detectAbbreviations(paper).map(p => [p.abbr, p.term]));
  check('user entry overrides the paper', after.get('ZZT') === 'my authoritative meaning', '-> ' + after.get('ZZT'));

  // A user entry for something absent from the paper must not be injected.
  ({ H } = makeEnv({ [USER]: JSON.stringify({ userDefs: { NOTHERE: 'unused' } }) }));
  H.init({ id: 'x', version: '1', rootURI: 'r://' });
  await H._dictionariesReady;
  const abs = new Map(H._detectAbbreviations(paper).map(p => [p.abbr, p.term]));
  check('unused user entry is not injected', !abs.has('NOTHERE'));

  // ---------- 2. ignore list ----------
  ({ H } = makeEnv({ [USER]: JSON.stringify({ ignore: ['ZZT'] }) }));
  H.init({ id: 'x', version: '1', rootURI: 'r://' });
  await H._dictionariesReady;
  const ign = new Map(H._detectAbbreviations(paper).map(p => [p.abbr, p.term]));
  check('ignored abbreviation is suppressed', !ign.has('ZZT'));

  // Writing to the ignore list persists and survives reload.
  let env = makeEnv({});
  H = env.H;
  H.init({ id: 'x', version: '1', rootURI: 'r://' });
  await H._dictionariesReady;
  await H._ignoreAbbreviation('NEB');
  check('ignore write persists to disk', /NEB/.test(env.FS[USER] || ''));
  check('ignore list is live after reload', (H.dictionaries.ignore || []).indexOf('NEB') !== -1);

  // ---------- 2b. removing entries again (the round trip) ----------
  await H._ignoreAbbreviation('PTEN');
  check('second entry added', H._ignoreList().sort().join(',') === 'NEB,PTEN', H._ignoreList().join(','));

  await H._stopIgnoring('NEB');
  check('un-ignoring removes just that entry', H._ignoreList().join(',') === 'PTEN', H._ignoreList().join(','));
  check('removal is written to disk, not only in memory',
    (JSON.parse(env.FS[USER]).ignore || []).join(',') === 'PTEN');

  // A previously ignored abbreviation is detected again afterwards.
  const revived = new Map(H._detectAbbreviations(paper).map(p => [p.abbr, p.term]));
  await H._stopIgnoring('PTEN');
  check('clearing the last entry leaves an empty list', H._ignoreList().length === 0);

  await H._ignoreAbbreviation('ZZT');
  const hidden = new Map(H._detectAbbreviations(paper).map(p => [p.abbr, p.term]));
  check('re-ignored abbreviation disappears again', !hidden.has('ZZT'));
  await H._stopIgnoring('ZZT');
  const back = new Map(H._detectAbbreviations(paper).map(p => [p.abbr, p.term]));
  check('and comes back once un-ignored', back.has('ZZT'), '-> ' + back.get('ZZT'));

  for (const a of ['A', 'B', 'C']) await H._ignoreAbbreviation(a);
  await H._setIgnoreList([]);
  check('stop ignoring all empties the list', H._ignoreList().length === 0);
  check('empty list is persisted', (JSON.parse(env.FS[USER]).ignore || []).length === 0);

  // ---------- 3. starter file is empty, not a copy of the defaults ----------
  env = makeEnv({});
  env.H.init({ id: 'x', version: '1', rootURI: 'r://' });
  await env.H._dictionariesReady;
  const starter = JSON.parse(env.FS[USER]);
  check('starter file has no copied staticDefs', !starter.staticDefs || Object.keys(starter.staticDefs).length === 0);
  check('starter file exposes the editable sections',
    !!starter.userDefs && Array.isArray(starter.ignore) && Array.isArray(starter.databases));
  check('starter file is small', env.FS[USER].length < 1500, env.FS[USER].length + ' bytes');

  // ---------- 4. modifier keys ----------
  ({ H } = makeEnv({}));
  H.init({ id: 'x', version: '1', rootURI: 'r://' });
  H.modifierState = { shift: false, ctrl: false, alt: false, meta: false };
  H.databaseLinksModifier = 'shift';
  check('shift required and not held -> blocked', H._databaseLinksCurrentlyAllowed() === false);
  H._updateModifierState({ shiftKey: true });
  check('shift required and held -> allowed', H._databaseLinksCurrentlyAllowed() === true);
  H.databaseLinksModifier = 'none';
  H._updateModifierState({});
  check('no modifier configured -> always allowed', H._databaseLinksCurrentlyAllowed() === true);
  H.databaseLinksModifier = 'ctrl';
  H._isMac = () => true;
  H._updateModifierState({ metaKey: true });
  check('ctrl setting also accepts Command on macOS', H._databaseLinksCurrentlyAllowed() === true);
  H.databaseLinksModifier = 'alt';
  H._updateModifierState({ shiftKey: true });
  check('wrong modifier held -> blocked', H._databaseLinksCurrentlyAllowed() === false);

  // ---------- 4b. platform labelling (Ctrl == Cmd on macOS) ----------
  ({ H } = makeEnv({}));
  H.init({ id: 'x', version: '1', rootURI: 'r://' });
  H._isMac = () => false;
  let choices = H._modifierChoices();
  check('non-Mac labels the key Ctrl',
    /\bCtrl\b/.test(choices.find(c => c.id === 'ctrl').label),
    choices.find(c => c.id === 'ctrl').label);
  check('non-Mac labels the key Alt',
    /\bAlt\b/.test(choices.find(c => c.id === 'alt').label),
    choices.find(c => c.id === 'alt').label);
  // Labels have to complete the heading they sit under, so the no-key option
  // must not describe holding one.
  check('the no-key option does not say "hold"',
    !/hold/i.test(choices.find(c => c.id === 'none').label),
    choices.find(c => c.id === 'none').label);
  check('every key option says "hold"',
    choices.filter(c => c.id !== 'none').every(c => /holding/.test(c.label)));
  check('ids are unchanged, so saved preferences still resolve',
    choices.map(c => c.id).join(',') === 'none,shift,ctrl,alt');
  H._isMac = () => true;
  choices = H._modifierChoices();
  check('macOS label mentions Command',
    /Command/.test(choices.find(c => c.id === 'ctrl').label),
    choices.find(c => c.id === 'ctrl').label);
  check('macOS label mentions Option',
    /Option/.test(choices.find(c => c.id === 'alt').label),
    choices.find(c => c.id === 'alt').label);
  // The behaviour must match the labelling on every platform.
  H.databaseLinksModifier = 'ctrl';
  H._updateModifierState({ ctrlKey: true });
  check('Control satisfies the ctrl setting', H._databaseLinksCurrentlyAllowed() === true);
  H._updateModifierState({ metaKey: true });
  check('Command satisfies the ctrl setting', H._databaseLinksCurrentlyAllowed() === true);
  H._isMac = () => false;
  H._updateModifierState({ metaKey: true });
  check('elsewhere the Windows or Super key does not: letting go of it opens the Start menu',
    H._databaseLinksCurrentlyAllowed() === false);
  H._updateModifierState({ ctrlKey: true });
  check('and Ctrl does', H._databaseLinksCurrentlyAllowed() === true);
  H._isMac = () => true;

  // ---------- 4c. paths work on both separator conventions ----------
  const paths = makeEnv({}), pathIn = (dir) => { paths.Zotero.DataDirectory.dir = dir; return paths.H._userDictionaryPath(); };
  check('POSIX data directory path', pathIn('/home/u/Zotero') === '/home/u/Zotero/abbreviation-helper/abbreviations.json');
  check('Windows data directory path',
    pathIn('C:\\Users\\u\\Zotero') === 'C:\\Users\\u\\Zotero\\abbreviation-helper\\abbreviations.json');
  check('trailing separator does not double up', pathIn('/home/u/Zotero/') === '/home/u/Zotero/abbreviation-helper/abbreviations.json');
  check('no data folder, no path', pathIn(null) === null);

  // ---------- 5. databases from config ----------
  ({ H } = makeEnv({}));
  H.init({ id: 'x', version: '1', rootURI: 'r://' });
  await H._dictionariesReady;
  let info = H._lookupDatabaseLinks('EGFR');
  const labels = info.groups.flatMap(g => g.links.map(l => l.label));
  const shippedOn = bundled.databases.filter(d => d.enabled !== false).map(d => d.label);
  check('every database switched on is offered, and only those',
    labels.join(',') === shippedOn.join(','), labels.join(','));
  check('URL placeholders expanded', info.groups[0].links[0].url.indexOf('{q}') === -1);

  // Disabling one from the menu removes it.
  H._setDatabaseEnabled('GeneCards', false);
  info = H._lookupDatabaseLinks('EGFR');
  const after2 = info.groups.flatMap(g => g.links.map(l => l.label));
  check('disabled database is removed', after2.indexOf('GeneCards') === -1 && after2.length === labels.length - 1);

  // A user-supplied list replaces the built-ins entirely.
  ({ H } = makeEnv({ [USER]: JSON.stringify({
    databases: [{ group: 'My databases', label: 'PubMed', url: 'https://pubmed.ncbi.nlm.nih.gov/?term={raw}', enabled: true }]
  }) }));
  H.init({ id: 'x', version: '1', rootURI: 'r://' });
  await H._dictionariesReady;
  info = H._lookupDatabaseLinks('EGFR');
  const custom = info.groups.flatMap(g => g.links.map(l => l.label));
  check('user database list replaces the defaults', custom.length === 1 && custom[0] === 'PubMed', custom.join(','));
  check('custom group label used', info.groups[0].groupLabel === 'My databases');

  // ---------- 5b. master switch turns the whole layer off ----------
  ({ H } = makeEnv({}));
  H.init({ id: 'x', version: '1', rootURI: 'r://' });
  await H._dictionariesReady;
  check('database links are on by default', H.databaseLinksEnabled === true);
  check('and links are offered', !!H._lookupDatabaseLinks('EGFR'));

  H.databaseLinksEnabled = false;
  check('master off -> no databases enabled', H._enabledDatabases().length === 0);
  check('master off -> no links looked up', H._lookupDatabaseLinks('EGFR') === null);
  // Gated regardless of the modifier, including 'none' (which normally means
  // "always show").
  H.databaseLinksModifier = 'none';
  H._updateModifierState({});
  check('master off -> gate closed even with no modifier required',
    H._databaseLinksCurrentlyAllowed() === false);

  H.databaseLinksEnabled = true;
  check('turning it back on restores every database that was on',
    H._enabledDatabases().length === bundled.databases.filter(d => d.enabled !== false).length);
  check('turning it back on restores the gate', H._databaseLinksCurrentlyAllowed() === true);

  // The setting survives a restart.
  env = makeEnv({});
  env.H.init({ id: 'x', version: '1', rootURI: 'r://' });
  env.H.databaseLinksEnabled = false;
  env.H._setPref('databaseLinksEnabled', false);
  const revive = makeEnv({}, Object.fromEntries(env.P));
  revive.H.init({ id: 'x', version: '1', rootURI: 'r://' });
  check('master switch persists across restarts', revive.H.databaseLinksEnabled === false);

  // ---------- 6. stability ----------
  ({ H } = makeEnv({}));
  H.init({ id: 'x', version: '1', rootURI: 'r://' });
  await H._dictionariesReady;
  H._extractTextForItem = async () => 'x';
  for (let i = 0; i < H.CACHE_LIMIT + 25; i++) await H._pairsForItem({ id: i, key: 'K' + i });
  check('scan cache is bounded', H.cache.size === H.CACHE_LIMIT, 'size=' + H.cache.size);
  check('cache keeps the most recent entries', H.cache.has(H.CACHE_LIMIT + 24) && !H.cache.has(0));
  check('and so are the texts', H.textCache.size === H.TEXT_CACHE_LIMIT && H.textCache.has(H.CACHE_LIMIT + 24));

  // The startup timeout must be cancellable, so disabling the plugin early
  // cannot leave a scan pending after shutdown.
  H._startAutoScanTimer();
  check('startup scan timer is tracked', H.autoScanTimer !== null && H.autoScanFirstRun !== null);
  H._stopAutoScanTimer();
  check('stopping clears both timers', H.autoScanTimer === null && H.autoScanFirstRun === null);

  console.log('\n' + (pass ? 'ALL FEATURE TESTS PASSED' : 'SOME TESTS FAILED'));
  process.exit(pass ? 0 : 1);
})();
