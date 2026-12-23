'use strict';
/*
 * The abbreviations file is the user's own work. Whatever goes wrong (a full
 * disk, a typing mistake, two changes at once), nothing already in it may be
 * lost, and the plugin may not say that something was saved when it was not.
 */
const fs = require('fs'), vm = require('vm');
const { makeZotero, suite, gate, wait, USER, LIBRARY, SRC } = require('./fake-zotero.js');
const { check, done } = suite('FILE');

const MINE = { userDefs: { EV: 'my vesicle' }, ignore: ['NEB'], databases: [], notes: 'kept for myself' };
const withFile = content => makeZotero({ files: { [USER]: typeof content === 'string' ? content : JSON.stringify(content) } });
const onDisk = z => JSON.parse(z.disk[USER]);
/** The error an edit ends with, or null. */
const failure = promise => promise.then(() => null, e => e);

(async () => {
  // ---------- a normal change ----------
  {
    const z = withFile(MINE);
    const H = await z.start();
    await Promise.all([H._setUserDefinition('ABC', 'new one'), H._ignoreAbbreviation('PBS')]);
    check('changes made at the same time are both saved, and everything else is kept',
      onDisk(z).userDefs.ABC === 'new one' && onDisk(z).userDefs.EV === 'my vesicle' && onDisk(z).ignore.join() === 'NEB,PBS' && onDisk(z).notes === MINE.notes);
    check('every change goes through a temporary file', z.writes.every(w => w.path !== USER || w.how.tmpPath === USER + '.tmp'));
    await H._removeUserDefinition('EV');
    check('the version before the last change is kept beside it', JSON.parse(z.disk[USER + '.bak']).userDefs.EV === 'my vesicle');
  }

  // ---------- a disk that fails ----------
  {
    const z = withFile(MINE);
    const H = await z.start(), before = z.disk[USER];
    z.stop.write = new Error('No space left on device');
    const e = await failure(H._setUserDefinition('ABC', 'new one'));
    check('when saving fails, the file stays as it was and nothing is written past the temporary file',
      e && z.disk[USER] === before && z.writes.filter(w => w.path === USER).every(w => w.how.tmpPath));
    check('and the user is told that it was not saved', /Could not save.*as it was/.test(H._saveFailedMessage(e)), H._saveFailedMessage(e));
    z.stop.write = null;
    z.stop.copy = new Error('No permission');
    const f = await failure(H._setUserDefinition('ABC', 'new one'));
    check('without a copy of the last version nothing is changed either', f && z.disk[USER] === before);
    check('and the user is told which file is in the way', /abbreviations\.json\.bak, could not be made \(No permission\).*or delete it/.test(H._saveFailedMessage(f)), H._saveFailedMessage(f));
    z.stop.copy = null;
    await H._setUserDefinition('ABC', 'new one');
    check('then it works again', onDisk(z).userDefs.ABC === 'new one');
  }

  // ---------- changed by another program at the same moment ----------
  {
    const z = withFile(MINE);
    const H = await z.start();
    // A text editor saves between the reading and the writing.
    const outside = JSON.stringify({ userDefs: { EV: 'typed in the editor' }, ignore: [] });
    const copy = z.sandbox.IOUtils.copy;
    let saves = 1;
    z.sandbox.IOUtils.copy = async (from, to) => { await copy(from, to); if (saves-- > 0) z.disk[USER] = outside; };
    await H._setUserDefinition('ABC', 'new one');
    check('a change made in a text editor meanwhile is kept, and so is this one', onDisk(z).userDefs.EV === 'typed in the editor' && onDisk(z).userDefs.ABC === 'new one', z.disk[USER].slice(-120));
    check('the last version is then the editor\'s', z.disk[USER + '.bak'] === outside);
    let n = 0;
    saves = Infinity;
    z.sandbox.IOUtils.copy = async (from, to) => { await copy(from, to); z.disk[USER] = JSON.stringify({ ignore: ['N' + n++] }); };
    const e = await failure(H._setUserDefinition('DEF', 'never'));
    check('a file that never stands still is left alone, and that is said', /Another program keeps changing it/.test(H._saveFailedMessage(e)) && !/DEF/.test(z.disk[USER]) && n === 5, H._saveFailedMessage(e));
  }

  // ---------- an empty file ----------
  {
    const z = makeZotero({ files: { [USER]: '', [USER + '.bak']: JSON.stringify(MINE) } });
    const H = await z.start();
    check('a file emptied by accident is read from the last version', H._userDefinitions().EV === 'my vesicle');
    await H._setUserDefinition('ABC', 'new one');
    check('and the next change brings everything back', onDisk(z).userDefs.EV === 'my vesicle' && onDisk(z).userDefs.ABC === 'new one');
    check('without losing the last version', JSON.parse(z.disk[USER + '.bak']).userDefs.EV === 'my vesicle');
    const fresh = makeZotero({ files: { [USER]: '' } });
    await (await fresh.start())._setUserDefinition('ABC', 'new one');
    check('an empty file without one is a fresh start', onDisk(fresh).userDefs.ABC === 'new one');
  }

  // ---------- the first start ----------
  {
    const z = makeZotero();
    await z.start();
    check('the first start makes the file, never over one that has just appeared',
      !!z.disk[USER] && z.writes.find(w => w.path === USER).how.mode === 'create');
    const none = makeZotero({ dataFolder: false });
    const H = await none.start();
    check('without a data folder a change is refused, not called saved', !!(await failure(H._setUserDefinition('ABC', 'new one'))));
  }

  // ---------- valid JSON in the wrong shape ----------
  {
    const z = withFile({ userDefs: [{ EV: 'keep this' }], ignore: ['NEB'] });
    const H = await z.start(), before = z.disk[USER];
    const e = await failure(H._setUserDefinition('ABC', 'new one'));
    check('a section of another shape is never written over', e && z.disk[USER] === before);
    check('the message names it and shows the right shape', /"userDefs" has to have its entries in braces, such as \{/.test(H._saveFailedMessage(e)), H._saveFailedMessage(e));
    check('the other sections still work', H._ignoreList().includes('NEB'));
    await H._ignoreAbbreviation('PBS');
    check('and can be changed', onDisk(z).ignore.join() === 'NEB,PBS' && onDisk(z).userDefs[0].EV === 'keep this');
  }
  {
    const z = withFile({ ignore: 'NEB, EV' });
    const H = await z.start(), before = z.disk[USER];
    const errors = [await failure(H._ignoreAbbreviation('PBS')), await failure(H._stopIgnoring('NEB')), await failure(H._setIgnoreList([]))];
    check('nor is an ignore list written as text', errors.every(Boolean) && z.disk[USER] === before);
    await H._setUserDefinition('ABC', 'new one');
    check('which stays when something else is changed', onDisk(z).ignore === 'NEB, EV' && onDisk(z).userDefs.ABC === 'new one');
  }
  {
    const z = withFile({ userDefs: { EV: 'my vesicle', AB: 5, CD: ' ' },
      commonKnownDefs: { XQA: 'plain text', XQB: ['one', { term: 'two', ambiguity: 'low' }], XQC: 7, XQD: { term: 'by field', ambiguity: 'high', context: 'botany' } } });
    const H = await z.start();
    const of = (text, abbr) => (H._detectAbbreviations(text).find(p => p.abbr === abbr) || {}).term || '';
    check('entries that are no meanings are left out, the rest is used', Object.keys(H._userDefinitions()).join() === 'EV');
    check('a glossary meaning can be plain text or a list', /^plain text \(/.test(of('XQA and XQA.', 'XQA')) && /^one \/ two \(/.test(of('XQB and XQB.', 'XQB')));
    check('or one that needs its field', /^by field \(/.test(of('In botany, XQD and XQD.', 'XQD')) && !of('XQD and XQD.', 'XQD'));
    check('what is left out is named', ['"AB" in "userDefs"', '"CD" in "userDefs"', '"XQC" in "commonKnownDefs"']
      .every(name => H.dictionaries.leftOut.join(' ').includes(name)), H.dictionaries.leftOut.join(' '));
    await H._setUserDefinition('ABC', 'new one');
    check('and stays in the file', onDisk(z).userDefs.AB === 5);
  }

  {
    const z = withFile({ ignore: ['NEB ', ' PBS'], userDefs: { 'EV ': 'my vesicle', GFP: 'green' } });
    const H = await z.start();
    const listed = H._detectAbbreviations('NEB, PBS and EV. NEB, PBS and EV.').map(p => p.abbr + '=' + p.term).join();
    check('spaces around an entry typed by hand do not matter', listed === 'EV=my vesicle', listed);
    await H._stopIgnoring('NEB'); await H._removeUserDefinition('EV');
    check('and it can be removed', onDisk(z).ignore.join() === ' PBS' && Object.keys(onDisk(z).userDefs).join() === 'GFP');
    const twice = withFile({ userDefs: { 'EV ': 'with a space', EV: 'without', ' EV': 'with another', GFP: 'green' } });
    const T = await twice.start();
    check('of the same entry with and without a space, the one without counts, and it is said', T._userDefinitions().EV === 'without'
      && T.dictionaries.leftOut.every(line => /"EV" is in "userDefs" twice/.test(line)) && T.dictionaries.leftOut.length === 2, T.dictionaries.leftOut.join(' '));
    await T._setUserDefinition('EV', 'changed');
    check('changing it leaves one', T._userDefinitions().EV === 'changed' && Object.keys(onDisk(twice).userDefs).sort().join() === 'EV,GFP' && !T.dictionaries.leftOut.length);
  }

  {
    const z = withFile({ commonKnownDefs: { ZZT: [{ term: 'unrelated', ambiguity: 'high', context: ['', ' ', 5] }], ZZU: [{ term: 'by hint', ambiguity: 'high', context: ['', 'zinc'] }] } });
    const H = await z.start();
    const found = text => H._detectAbbreviations(text).map(p => p.abbr).join();
    check('an empty hint is found in no paper, one with a word in it still works', found('A ZZT and ZZU. ZZT and ZZU again.') === '' && found('Zinc: a ZZT and ZZU. ZZT and ZZU again.') === 'ZZU');
    check('and it is named', H.dictionaries.leftOut.join(' ').includes('The "context" of "ZZT"'), H.dictionaries.leftOut.join(' '));
  }

  // ---------- databases ----------
  {
    const z = withFile({ databases: [
      { label: 'Lab', url: 'http://lab.local/?q={q}' }, { label: 'A|B', url: 'https://ab.org/{q}' },
      { label: 'Trick', url: 'javascript:alert(1)' }, { label: 'File', url: 'file:///etc/passwd' }, { label: 'None' }] });
    const H = await z.start();
    H.databaseLinksEnabled = true;
    check('a database needs a web address', H.dictionaries.databases.map(d => d.label).join() === 'Lab,A|B', H.dictionaries.leftOut.join(' '));
    const web = url => H._normaliseDictionaries({ databases: [{ label: 'X', url }] }).databases.length === 1;
    const good = ['https://ab.org', 'http://localhost:8080/?q={q}', 'http://10.0.0.7/{raw}', 'https://[::1]/{q}', 'https://m\u00fcller.de/s?x={q}&y=a b', 'https://{q}.wiki.org/', 'HTTPS://AB.ORG/#{q}'];
    const bad = ['https://invalid host/path', 'https://', 'https:///x', 'https://user:secret@ab.org/', 'https://ab.org@evil.org/', 'https://-/', 'ab.org', '//ab.org', ' https://ab.org', 'https://a\\b.org/', 'https://ab.org:port/'];
    check('an address needs a host, without a name or a password before it', good.every(web) && !bad.some(web), good.filter(u => !web(u)).concat(bad.filter(web)).join(' '));
    check('the built-in databases all have one', H._bundled.databases.length > 5 && H._bundled.databases.every(d => web(d.url)));
    H._setDatabaseEnabled('A|B', false);
    check('one with a | in its name can be switched off', H._enabledDatabases().map(d => d.label).join() === 'Lab');
    H._openExternalURL('javascript:alert(1)');
    H._openExternalURL('https://ab.org/');
    check('only web pages are opened', z.launched.join() === 'https://ab.org/');
  }

  // ---------- reading again ----------
  {
    const z = withFile(MINE);
    const H = await z.start();
    z.stop.read = new Error('No permission');
    await H._reloadDictionaries({});
    check('"Reload from file" does not claim success when the file cannot be read',
      z.alerts.length === 1 && /could not be read/.test(z.alerts[0]) && /No permission/.test(z.alerts[0]), z.alerts.join());
    z.stop.read = null;
    await H._reloadDictionaries({});
    check('and works again afterwards', H.userFileError === null && H._userDefinitions().EV === 'my vesicle');

    const slow = gate();
    z.stop.read = slow.wall;
    const old = H._reloadDictionaries(null);
    await wait(5);
    z.stop.read = null;
    await H._setUserDefinition('EV', 'changed since');
    slow.open(); await old;
    check('a slow reading does not undo a newer change', H._userDefinitions().EV === 'changed since', H._userDefinitions().EV);
  }

  // ---------- the Settings window ----------
  {
    const element = () => ({ textContent: '', value: '', style: {}, childNodes: [], attributes: {}, on: {}, checked: true,
      get firstChild() { return this.childNodes[0] || null; },
      appendChild(c) { this.childNodes.push(c); return c; }, removeChild(c) { this.childNodes = this.childNodes.filter(x => x !== c); },
      setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k]; },
      addEventListener(t, f) { this.on[t] = f; }, querySelector: () => null, querySelectorAll: () => [], classList: { add() {} } });
    const openSettings = z => {
      const parts = {}, unload = [];
      const document = { getElementById: id => parts[id] || (parts[id] = element()), createElementNS: element, createXULElement: element,
        defaultView: { addEventListener: (t, f) => unload.push(f) } };
      const sb = { document, Zotero: z.Zotero, setInterval, clearInterval, Services: { prompt: { confirm: () => true } } };
      vm.createContext(sb);
      vm.runInContext(fs.readFileSync(SRC + '/settings.js', 'utf8') + ';this.pane = AbbrevSettings;', sb);
      const names = () => parts['abbrev-settings-def-list'].childNodes.map(tr => tr.childNodes[0].textContent).join();
      return { parts, names, pane: sb.pane, close: () => unload.forEach(f => f()) };
    };
    const z = withFile(MINE), slow = gate();
    z.stop.read = slow.wall;
    const starting = z.start();
    const s = openSettings(z);
    const early = s.names();
    slow.open(); await starting; await wait(5);
    z.stop.read = null;
    check('opened while the file is still being read, Settings fills in when it is there', early !== 'EV' && s.names() === 'EV', early + ' → ' + s.names());
    await z.H._setUserDefinition('ABC', 'from the reader');
    check('a change made in the reader shows at once', s.names() === 'ABC,EV', s.names());

    const abbr = s.parts['abbrev-settings-def-abbr'], term = s.parts['abbrev-settings-def-term'];
    abbr.value = 'QRS'; term.value = 'first entry';
    s.pane._addDefinition();
    abbr.value = 'TU'; term.value = '';
    await wait(20);
    check('a second entry begun while the first is saved is not cleared', abbr.value === 'TU' && s.names().includes('QRS'), abbr.value);

    const forget = s.parts['abbrev-settings-library-forget'];
    z.H._rememberDefinitions('1/A/A', [{ abbr: 'TRX', term: 'tunable resistor xylophone', certainty: 'defined' }]);
    clearTimeout(z.H._librarySaveTimer);
    s.parts['abbrev-settings-hover'].checked = false; s.pane._syncDependents();
    check('learned definitions can be forgotten while meanings are off', forget.disabled === false);
    await z.H._saveLibrary();
    z.stop.remove = z.stop.write = new Error('locked');
    s.pane._forgetLibrary(); await wait(20);
    const told = () => s.parts['abbrev-settings-library-error'].textContent;
    check('a file that cannot be deleted is mentioned', /could not be deleted/.test(told()));
    s.pane.refresh();
    check('for as long as it is there, and Forget can be pressed again', /could not be deleted/.test(told()) && !forget.disabled);
    z.stop.remove = z.stop.write = null;
    s.pane._forgetLibrary(); await wait(20);
    check('which then deletes it', !told() && forget.disabled && !(LIBRARY in z.disk));

    z.disk[USER] = JSON.stringify({ userDefs: { EV: 'my vesicle' }, ignore: 'NEB' });
    await z.H._reloadDictionaries(null);
    check('a part of the file that is not in use is named', /Part of your abbreviations file is not in use\. "ignore" has to be a list/
      .test(s.parts['abbrev-settings-file-error'].textContent) && s.names() === 'EV', s.parts['abbrev-settings-file-error'].textContent);
    s.close();
    check('a closed window is no longer told', z.H.settingsPanes.size === 0);
  }

  // ---------- opening the Settings window ----------
  {
    const z = makeZotero(), slow = gate(), opened = [];
    const H = await z.start(), window = { openPreferences: pane => opened.push(pane || 'any') };
    z.Zotero.PreferencePanes = { register: () => slow.wall.then(() => 'pane-1'), unregister() {} };
    H.registerPreferencePane();
    H._openSettings(window);
    await wait(5);
    const early = opened.length;
    slow.open(); await wait(5);
    check('"Settings\u2026" right after the start waits for the pane', early === 0 && opened.join() === 'pane-1', opened.join());
    H._openSettings(window);
    check('later it opens at once', opened.join() === 'pane-1,pane-1');
    H.unregisterPreferencePane();
    z.Zotero.PreferencePanes = { register: async () => { throw new Error('no'); } };
    await H.registerPreferencePane();
    await H._openSettings(window);
    check('without a pane, Settings opens where it was', opened.at(-1) === 'any');
  }

  // ---------- preferences ----------
  {
    const z = makeZotero({ prefs: { tooltipFontSize: '900', usesCount: '77', hoverDelay: '3' } });
    const H = await z.start();
    check('a number no version offers falls back to the default', H.tooltipFontSize === 12 && H.usesCount === 3 && H.hoverDelay === 0);
    Object.assign(z.prefs, { tooltipFontSize: '16', usesCount: '10', hoverDelay: '250' });
    H._loadPrefs();
    check('the ones offered count, also written as text', H.tooltipFontSize === 16 && H.usesCount === 10 && H.hoverDelay === 250);
  }

  done();
})().catch(e => { console.error(e); process.exit(1); });
