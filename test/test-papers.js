'use strict';
/*
 * Several papers at once. A tooltip, a right-click and a jump always belong to
 * the paper they were made in, whatever else is open, slow or unreadable; and
 * what the plugin learns from papers is kept, used and forgotten as it says.
 */
const { makeZotero, suite, gate, wait, LIBRARY } = require('./fake-zotero.js');
const { check, done } = suite('PAPER');

const VESICLES = 'We isolated extracellular vesicles (EVs). The EVs were small, and the EVs were round.';
const VALUES = 'The expected value (EV) was computed. A high EV is better than a low EV.';
const settle = () => wait(30);

(async () => {
  // ---------- two tabs, two meanings ----------
  {
    const z = makeZotero({ papers: { 1: VESICLES, 2: VALUES } });
    const H = await z.start();
    H._startAutoScanTimer();
    const a = z.open(1), b = z.open(2);
    z.show(a); await wait(200);
    check('the first paper has its meaning', /extracellular vesicle/.test(await z.point(a, 'EV')), a.page.tooltip);
    z.show(b);
    check('switching tabs takes its tooltip away at once', !a.page.tooltip);
    await wait(200);
    check('the second paper has its own', /expected value/.test(await z.point(b, 'EV')), b.page.tooltip);
    z.show(a); await wait(200);
    check('and back again, without reading anything twice', /extracellular vesicle/.test(await z.point(a, 'EV')) && z.reads === 2, z.reads + ' reads');
    H._stopAutoScanTimer();
  }

  // ---------- a page that is drawn a moment after its tab opened ----------
  {
    const z = makeZotero({ papers: { 1: VESICLES, 2: VALUES } });
    const H = await z.start();
    H._startAutoScanTimer();
    const a = z.open(1), drawn = a.page.querySelector;
    a.page.querySelector = () => null;
    z.show(a); await wait(350);
    const early = H.hoverDocs.length;
    a.page.querySelector = drawn; await wait(300);
    check('is listened to as soon as it is there, not when the timer comes round', early === 0 && /vesicle/.test(await z.point(a, 'EVs')), a.page.tooltip);
    // The tab is left before the page is drawn: nothing keeps looking for it.
    const b = z.open(2); let looks = 0;
    b.page.querySelector = () => { looks++; return null; };
    z.show(b); await wait(150); z.show(null); await wait(250);
    const then = looks; await wait(1000);
    check('and looked for only while its tab is selected', then > 0 && looks - then < 2, then + ' and ' + looks + ' looks');
    H._stopAutoScanTimer();
  }

  // ---------- a slow paper finishes after another tab was selected ----------
  {
    const z = makeZotero({ papers: { 1: VESICLES, 2: VALUES } });
    const H = await z.start();
    const a = z.open(1), b = z.open(2), slow = gate();
    z.stop.text[1] = slow.wall;
    z.show(a);
    const scan = H._autoScanActiveReader();
    await wait(5);
    z.show(b);
    slow.open();
    await scan; await settle();
    check('a scan that ends late does not put its meanings in the paper now on screen',
      H.activeHoverItemID !== 1 && !/vesicle/.test(await z.point(b, 'EV')), b.page.tooltip);
    await H._autoScanActiveReader();
    check('that paper then gets its own', /expected value/.test(await z.point(b, 'EV')), b.page.tooltip);
    check('and the slow one was read for nothing only once', await (async () => { z.show(a); await H._autoScanActiveReader(); return z.reads === 2; })(), z.reads + ' reads');
  }

  // ---------- a paper that cannot be read ----------
  {
    const z = makeZotero({ papers: { 1: VESICLES, 2: VALUES } });
    const H = await z.start();
    const a = z.open(1), b = z.open(2);
    z.show(a); await H._autoScanActiveReader();
    z.stop.text[2] = new Error('needs a password');
    z.show(b); await H._autoScanActiveReader();
    check('a paper that cannot be read shows nothing, not the last paper\'s meanings', !(await z.point(b, 'EV')), b.page.tooltip);
    await H._autoScanActiveReader(); await z.point(b, 'EVs');
    check('and is not read again on every tick or movement', z.reads === 2, z.reads + ' reads');
    z.show(a); await H._autoScanActiveReader();
    check('the readable one still works', /vesicle/.test(await z.point(a, 'EV')));
  }

  // ---------- a tab that is no PDF ----------
  {
    const z = makeZotero({ papers: { 1: VESICLES, 2: 'an EPUB' } });
    const H = await z.start();
    z.items[2].isPDFAttachment = () => false;
    z.show(z.open(1)); await H._autoScanActiveReader();
    z.show(z.open(2)); await H._autoScanActiveReader();
    check('an EPUB is left without the last PDF\'s meanings, and is not read', H.activeHoverMap.size === 0 && z.reads === 1);
  }

  // ---------- a paper in a window of its own ----------
  {
    const z = makeZotero({ papers: { 1: VESICLES, 2: VALUES } });
    const H = await z.start();
    const a = z.open(1), own = z.open(2, true);
    z.show(a); await H._autoScanActiveReader();
    check('a reader in a window of its own is served too', H.hoverDocs.length === 2, H.hoverDocs.length + ' pages');
    check('at first it is only read, and shows nothing of the tab\'s paper', !(await z.point(own, 'EV')), own.page.tooltip);
    await settle();
    check('then it shows its own meanings', /expected value/.test(await z.point(own, 'EV')), own.page.tooltip);
    await H._autoScanActiveReader();
    check('which the background scan of the tab leaves alone while the pointer is there', /expected value/.test(await z.point(own, 'EV')));
    own.page.send('mouseout');
    check('and the tab keeps its own', /vesicle/.test(await z.point(a, 'EV')), a.page.tooltip);
    const went = [];
    own.navigate = async p => { went.push(p.pageIndex); };
    a.navigate = async () => { went.push('wrong reader'); };
    await H._jumpToUse(own.page, { pageIndex: 3, match: 'EV', before: '', after: '' });
    check('a jump turns the page in its own reader', went.join() === '3', went.join());
    z.close(own); H._installHoverForAllWindows();
    check('a closed window is let go', H.hoverDocs.length === 1);
  }

  // ---------- right-clicks ----------
  {
    const z = makeZotero({ papers: { 1: VESICLES, 2: VALUES } });
    const H = await z.start();
    const a = z.open(1), b = z.open(2);
    z.show(b); await H._autoScanActiveReader();
    z.show(a); await H._autoScanActiveReader();
    const menuOf = reader => { const entries = []; H._onReaderMenu({ reader, append: (...e) => entries.push(...e) }); return entries; };
    a.page.word = 'EVs';
    a.page.send('contextmenu');
    check('a right-click in one paper adds nothing to the menu of another', menuOf(b).length === 0);
    a.page.send('contextmenu');
    check('and two entries to its own', menuOf(a).length === 2);
    a.page.send('contextmenu'); z.show(b);
    check('changing tabs forgets it', menuOf(b).length === 0 && !H._contextAbbr);
    // A page nobody knows the paper of, and a menu that does not say whose it is.
    z.show(a); await H._autoScanActiveReader();
    H._docReader.delete(a.page);
    a.page.send('contextmenu');
    check('a page of an unknown paper offers and shows nothing', menuOf(a).length === 0 && !(await z.point(a, 'EVs')), a.page.tooltip);
    H._docReader.set(a.page, a);
    a.page.send('contextmenu');
    check('nor does a menu without a reader get entries', menuOf(undefined).length === 0);
    // Should Zotero stop listing its readers, the selected tab still has one.
    delete z.Zotero.Reader._readers;
    H._removeHoverListeners(); H._docReader.delete(a.page); H._docReader.delete(b.page);
    await H._autoScanActiveReader();
    check('without a list of readers, the selected tab still works', /vesicle/.test(await z.point(a, 'EVs')) && !(await z.point(b, 'EV')), a.page.tooltip + b.page.tooltip);
  }

  // ---------- scrolling and leaving ----------
  {
    const z = makeZotero({ papers: { 1: VESICLES, 2: VALUES } });
    const H = await z.start();
    const a = z.open(1), b = z.open(2, true);
    z.show(a); await H._autoScanActiveReader();
    await z.point(a, 'EV');
    b.page.send('scroll');
    check('scrolling another paper leaves the tooltip', !!a.page.tooltip);
    a.page.send('scroll', { target: a.page.getElementById('abbreviation-helper-tooltip') });
    check('so does scrolling the tooltip\'s own list', !!a.page.tooltip);
    a.page.send('scroll');
    check('scrolling its page takes it away', !a.page.tooltip);
    H.hoverDelay = 100;
    a.page.word = 'EVs'; a.page.send('mousemove');
    const waiting = !!H._intent;
    H._removeHoverListeners();
    check('switching off cancels a tooltip that was about to come', waiting && !H._intent);
    await wait(150);
    check('so none comes', !a.page.tooltip);
  }

  // ---------- reading by hand, and files that change ----------
  {
    const z = makeZotero({ papers: { 1: VESICLES, 2: VALUES } });
    const H = await z.start();
    const a = z.open(1);
    z.show(a); await H._autoScanActiveReader();
    z.papers[1] = VALUES;
    const pairs = await H.scanCurrent({});
    check('"Scan for Abbreviations" reads the PDF again', /expected value/.test(JSON.stringify(pairs)) && /expected value/.test(await z.point(a, 'EV')));
    z.papers[1] = VESICLES; z.changed[1] = 2;
    z.show(null); H._setActiveHoverPairs(null, []); z.show(a); await H._autoScanActiveReader();
    check('a PDF replaced by another version is read again when it is next opened', /vesicle/.test(await z.point(a, 'EV')), a.page.tooltip);
    z.show(null); z.select(2);
    const before = H.activeHoverItemID;
    await H.scanCurrent({});
    check('scanning an item of the library changes nothing in the reader', H.activeHoverItemID === before);
  }

  // ---------- pointing at words while the text is read again ----------
  {
    const z = makeZotero({ papers: { 1: VESICLES }, prefs: { usesEnabled: true, usesModifier: 'shift' } });
    const H = await z.start();
    const a = z.open(1), slow = gate();
    z.show(a); await H._autoScanActiveReader();
    H.textCache.clear();
    z.stop.text[1] = slow.wall;
    a.page.word = 'EVs'; a.page.send('mousemove', { shiftKey: true });
    a.page.word = 'small'; a.page.send('mousemove', { shiftKey: true, clientX: 50 });
    slow.open(); await settle();
    check('the word the pointer is on by then is explained', /small/.test(a.page.tooltip) && /Used 1 time/.test(a.page.tooltip), a.page.tooltip);
    check('from one reading', z.reads === 2, z.reads + ' reads');
  }

  // ---------- keys ----------
  {
    const z = makeZotero({ papers: { 1: 'TP53 was mutated.' }, prefs: { databaseLinksEnabled: true, databaseLinksModifier: 'none' } });
    const H = await z.start();
    const a = z.open(1);
    z.show(a); await H._autoScanActiveReader();
    await z.point(a, 'TP53');
    const key = repeat => ({ key: '1', code: 'Digit1', repeat, preventDefault() {}, stopPropagation() {} });
    a.page.send('keydown', key(false)); a.page.send('keydown', key(true)); a.page.send('keydown', key(true));
    check('a number key held down opens one page, not one for every repeat', z.launched.length === 1, z.launched.length + '');
    {
      // A number typed in another window is not meant for this tooltip.
      const { down } = H.keyWindows.find(rec => rec.win === z.Zotero.getMainWindow());
      const press = (send) => { const n = z.launched.length, e = { key: '1', code: 'Digit1', target: {}, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} }; send(e); return (e.defaultPrevented ? 'taken' : 'left') + (z.launched.length - n); };
      const other = { addEventListener(t, f) { this[t] = f; }, removeEventListener() {} };
      H._followKeysIn(other);
      await z.point(a, 'TP53');
      const elsewhere = press(other.keydown), here = press(down);
      check('a number typed in another window is left alone, in its own it chooses', elsewhere === 'left0' && here === 'taken1', elsewhere + ' ' + here);
    }
    a.page.send('keydown', { key: 'Escape' });
    check('Escape takes the tooltip away', !a.page.tooltip);
  }

  // ---------- learning ----------
  const TUNING = 'The tunable resistor xylophone (TRX) was built. TRX was loud, and TRX was cheap.';
  const PLAYING = 'We tuned a xylophone with a tunable resistor. TRX sounded well, and TRX was louder than before.';
  const quiet = z => clearTimeout(z.H._librarySaveTimer);
  {
    const z = makeZotero({ papers: { 1: PLAYING, 2: TUNING } });
    const H = await z.start();
    H.dictionaries.pubmed = null;
    const a = z.open(1), b = z.open(2);
    z.show(a); await H._autoScanActiveReader();
    check('nothing to go by at first', !(await z.point(a, 'TRX')));
    z.show(b); await H._autoScanActiveReader();
    z.show(a); await H._autoScanActiveReader();
    check('what a paper read later teaches is used when this one is shown again', /tunable resistor xylophone/.test(await z.point(a, 'TRX')), a.page.tooltip);
    H._startAutoScanTimer();
    z.remove(2);
    H._stopAutoScanTimer();
    check('a paper deleted from Zotero is forgotten', H._libraryPaperCount() === 0 && !H.cache.has(2));
    quiet(z);
  }
  {
    const z = makeZotero({ papers: { 1: TUNING }, prefs: { hoverEnabled: false, databaseLinksEnabled: true } });
    const H = await z.start();
    z.show(z.open(1)); await H._autoScanActiveReader();
    check('nothing is learned while meanings are switched off', H._libraryPaperCount() === 0);
  }

  {
    const z = makeZotero({ papers: { 1: 'Extracellular vesicles (EVs) and the expected value (EV). EVs, EV. Green fluorescent protein (GFP). GFP.\n\n'
      + 'Abbreviations: RT, reverse transcription; WB, western blot; RT, room temperature.\n\nRT and WB.' } });
    const H = await z.start();
    z.show(z.open(1)); await H._autoScanActiveReader();
    check('a short form a paper uses for two things teaches nothing', Object.keys(H.libraryStore.items['1/KEY1/KEY1']).sort().join() === 'GFP,WB',
      Object.keys(H.libraryStore.items['1/KEY1/KEY1']).join());
    quiet(z);
  }

  // ---------- a file that is replaced while it is read ----------
  const EV1 = 'The extracellular vesicle (EV) was seen. EV yield rose.', EV2 = 'The electric vehicle (EV) was tested. EV use rose. EV batteries.';
  {
    const z = makeZotero({ papers: { 1: EV1 } });
    const H = await z.start();
    H.usesEnabled = true;
    const a = z.open(1), slow = gate();
    z.stop.text[1] = slow.wall.then(() => new Promise(r => { late = r; }));
    let late = null;
    z.show(a);
    const first = H._autoScanActiveReader(), shared = H._pairsForItem(z.items[1]);
    await wait(5);
    check('two requests for the same file share one reading', z.reads === 1, z.reads + '');
    z.stop.text[1] = null; z.papers[1] = EV2; z.changed[1] = 2;
    const again = await H.scanCurrent({ silent: true });
    check('a request made after the file was replaced reads the new one', again.find(p => p.abbr === 'EV').term === 'electric vehicle' && z.reads === 2, JSON.stringify(again));
    z.papers[1] = EV1;                  // what the first reading comes back with
    slow.open(); await wait(5); late();
    const joined = await shared; await first;
    check('whoever waited for the old one gets the new one too', joined.find(p => p.abbr === 'EV').term === 'electric vehicle');
    check('and it is what is shown and kept', /electric vehicle/.test(await z.point(a, 'EV')) && H.textCache.get(1) === EV2 && H._fileTimes.get(1) === '2', a.page.tooltip);
  }
  {
    const z = makeZotero({ papers: { 1: EV1 } });
    const H = await z.start();
    z.show(z.open(1)); await H._autoScanActiveReader();
    H.activeHoverItemID = 1;
    const old = H._usesOf('EV');
    z.papers[1] = EV2;
    await H.scanCurrent({ silent: true });
    await H.scanCurrent({ readerOnly: true });
    check('the uses are those of the text read last', old.total === 2 && H._usesOf('EV').total === 3);
    check('and pointing again is free', H._usesOf('EV') === H._usesOf('EV'));
  }
  {
    const z = makeZotero({ papers: { 1: EV1, 2: 'Nothing here.' } });
    const H = await z.start();
    let a = z.open(1);
    z.show(a); await H._autoScanActiveReader();
    z.show(null); await H._autoScanActiveReader();
    check('in the library, the meanings of a paper still open stay', H.activeHoverItemID === 1);
    z.close(a); await H._autoScanActiveReader();
    check('those of a closed one go', H.activeHoverItemID === null && H.activeHoverMap.size === 0);
    a = z.open(1); z.show(a); await H._autoScanActiveReader();
    check('an unchanged file is not read again', /vesicle/.test(await z.point(a, 'EV')) && z.reads === 1, z.reads + ' reads');
    z.close(a); z.show(null); await H._autoScanActiveReader();
    z.papers[1] = EV2; z.changed[1] = 2;
    a = z.open(1); z.show(a); await H._autoScanActiveReader();
    check('a replaced one is, also when nothing else was opened in between', /electric/.test(await z.point(a, 'EV')), a.page.tooltip);
    const own = z.open(2, true); await H._autoScanActiveReader();
    await z.point(own, 'EV'); await wait(10);
    z.close(own); await H._autoScanActiveReader();
    z.papers[2] = EV1; z.changed[2] = 5;
    const back = z.open(2, true); await H._autoScanActiveReader(); await wait(5);
    await z.point(back, 'EV'); await wait(10);
    check('the same in a window of its own', /vesicle/.test(await z.point(back, 'EV')), back.page.tooltip);
  }

  {
    // A paper in a window of its own, on a slow disk: many movements before anything is known.
    const z = makeZotero({ papers: { 1: 'x', 2: EV1 } });
    const H = await z.start(), slow = gate();
    z.show(z.open(1)); await H._autoScanActiveReader();
    const own = z.open(2, true); await H._autoScanActiveReader();
    let detections = 0;
    const detect = H._detectAbbreviations;
    H._detectAbbreviations = function (...args) { detections++; return detect.apply(this, args); };
    Object.defineProperty(z.items[2], 'attachmentModificationTime', { get: () => wait(20).then(() => 1) });
    z.stop.text[2] = slow.wall;
    for (let i = 0; i < 8; i++) { own.page.word = 'EV'; own.page.send('mousemove', { clientX: 10 + i }); }
    await wait(40); slow.open(); await wait(20);
    check('it is read and looked through once, however often the pointer moves', detections === 1 && z.reads === 2 && /vesicle/.test(await z.point(own, 'EV')), detections + ' detections, ' + z.reads + ' reads');
  }

  // ---------- deleting ----------
  {
    const z = makeZotero({ papers: { 1: TUNING, 2: PLAYING } });
    const H = await z.start(), slow = gate();
    H.dictionaries.pubmed = null;
    H._startAutoScanTimer();
    z.stop.text[1] = slow.wall;
    const a = z.open(1);
    z.show(a);
    const reading = H._autoScanActiveReader();
    await wait(5);
    z.close(a); z.show(null); z.remove(1);
    slow.open(); await reading;
    check('a paper deleted while it is read teaches nothing and is not kept', H._libraryPaperCount() === 0 && !H.cache.has(1) && !H.textCache.has(1));
    H._stopAutoScanTimer();
    quiet(z);
  }
  {
    const z = makeZotero({ papers: { 1: PLAYING, 2: TUNING, 3: 'Nothing.' } });
    const H = await z.start();
    H.dictionaries.pubmed = null;
    H._startAutoScanTimer();
    z.show(z.open(2)); await H._autoScanActiveReader();
    const a = z.open(1);
    z.show(a); await H._autoScanActiveReader();
    check('a meaning from another paper', /another paper/.test(await z.point(a, 'TRX')));
    z.remove(3); await wait(10);
    check('stays when a third one is deleted', /another paper/.test(await z.point(a, 'TRX')));
    z.remove(2); await wait(10);
    check('goes at once when that paper is deleted', !(await z.point(a, 'TRX')), a.page.tooltip);
    H._learnFrom(z.items[2], [{ abbr: 'TRX', term: 'tunable resistor xylophone', certainty: 'defined' }]);
    check('which teaches nothing any more', H._libraryPaperCount() === 0);
    H._stopAutoScanTimer();
    quiet(z);
  }
  {
    // Seven papers, of which five texts are kept; the last one teaches the first.
    const z = makeZotero({ papers: { 1: PLAYING, 2: 'a', 3: 'b', 4: 'c', 5: 'd', 6: 'e', 7: TUNING } });
    const H = await z.start();
    H.dictionaries.pubmed = null;
    const tabs = {};
    for (const id of [1, 2, 3, 4, 5, 6, 7]) { z.show(tabs[id] = z.open(id)); await H._autoScanActiveReader(); }
    check('the first text is no longer kept', !H.textCache.has(1) && H.cache.has(1));
    z.show(tabs[1]); await H._autoScanActiveReader();
    check('it is read again when another paper has taught something since', /another paper/.test(await z.point(tabs[1], 'TRX')) && z.reads === 8, z.reads + ' reads');
    z.show(tabs[2]); await H._autoScanActiveReader(); z.show(tabs[1]); await H._autoScanActiveReader();
    for (let i = 0; i < 5; i++) await z.point(tabs[1], 'TRX');
    check('once, not on every movement', z.reads === 9, z.reads + ' reads');
    quiet(z);
  }

  // ---------- other Zotero libraries ----------
  {
    // Papers 2 and 3 are in a group library, 4 in the same one as paper 1.
    const z = makeZotero({ papers: { 1: PLAYING, 2: TUNING, 3: TUNING, 4: TUNING } });
    z.items[2].libraryID = z.items[3].libraryID = 7;
    const H = await z.start();
    H.dictionaries.pubmed = null;
    const read = async id => { const r = z.open(id); z.show(r); await H._autoScanActiveReader(); return r; };
    await read(2); await read(3);
    const a = await read(1);
    check('a definition from another library is used at first', /2 other papers/.test(await z.point(a, 'TRX')), a.page.tooltip);
    H.useOtherLibraries = false; await H._redetect();
    check('not once that is switched off', !(await z.point(a, 'TRX')), a.page.tooltip);
    await read(4); z.show(a); await H._autoScanActiveReader();
    check('but one from the same library is', /From another paper/.test(await z.point(a, 'TRX')), a.page.tooltip);
    check('everything learned is kept', H._libraryPaperCount() === 3);
    H.useOtherLibraries = true; await H._redetect();
    check('and used when it is switched on again', /3 other papers/.test(await z.point(a, 'TRX')), a.page.tooltip);
    quiet(z);
  }

  // ---------- forgetting ----------
  {
    const z = makeZotero({ papers: { 1: TUNING } });
    const H = await z.start();
    let a = z.open(1);
    z.show(a); await H._autoScanActiveReader();
    await H._flushLibrary();
    check('a paper that is opened is learned from', H._libraryPaperCount() === 1 && !!z.disk[LIBRARY]);
    await H._forgetLibrary();
    check('"Forget" forgets it, also while the paper is still open', H._libraryPaperCount() === 0 && !(LIBRARY in z.disk));
    check('which keeps its meanings', /xylophone/.test(await z.point(a, 'TRX')), a.page.tooltip);
    H.cache.clear(); H._setActiveHoverPairs(null, []); await H._autoScanActiveReader();
    check('and is not learned from when its meanings are looked for again', H._libraryPaperCount() === 0);
    z.close(a); z.show(null); await H._autoScanActiveReader();
    a = z.open(1); z.show(a); await H._autoScanActiveReader();
    check('opened again later, it is learned from again', H._libraryPaperCount() === 1);
    check('and still explained', /xylophone/.test(await z.point(a, 'TRX')), a.page.tooltip);
    await H._flushLibrary();
    quiet(z);
    const forgotten = () => H._forgetLibrary().then(() => true, () => false);
    z.stop.remove = new Error('locked');
    check('a file that cannot be deleted is emptied', await forgotten() && !/xylophone/.test(z.disk[LIBRARY]));
    z.stop.write = new Error('locked');
    check('one that cannot be changed at all is reported', !(await forgotten()) && H.forgetFailed && H._libraryPaperCount() === 0);
  }

  {
    // Two papers are being read when "Forget" is pressed; the tab of one was closed.
    const z = makeZotero({ papers: { 1: TUNING, 2: EV1 } });
    const H = await z.start(), slow = gate();
    z.stop.text[1] = z.stop.text[2] = slow.wall;
    let a = z.open(1);
    z.show(a);
    const readings = [H._autoScanActiveReader()];
    await wait(5);
    readings.push(H._pairsForItem(z.items[2]));
    z.close(a); z.show(null);
    await H._forgetLibrary();
    slow.open(); await Promise.all(readings);
    check('nothing read before "Forget" is learned after it', H._libraryPaperCount() === 0, H._libraryPaperCount() + '');
    a = z.open(1); z.show(a); await wait(110); await H._autoScanActiveReader();
    check('a paper opened after it is', Object.keys(H.libraryStore.items).join() === '1/KEY1/KEY1', Object.keys(H.libraryStore.items).join());
    quiet(z);
  }

  // ---------- a store that cannot be read ----------
  {
    const history = JSON.stringify({ version: 1, items: { '1/OLD/OLD': { ZZT: 'zinc zap tool' }, '1/KEY2/KEY2': { TRX: 'x' } } });
    const z = makeZotero({ papers: { 1: TUNING, 2: 'x' }, files: { [LIBRARY]: history } });
    z.stop.read = new Error('No permission');
    const H = await z.start();
    z.stop.read = null;
    H._startAutoScanTimer();
    z.show(z.open(1)); await H._autoScanActiveReader();
    z.remove(2);
    z.stop.read = new Error('No permission');
    await H._flushLibrary();
    check('what was learned before is not written over while it cannot be read', z.disk[LIBRARY] === history);
    z.stop.read = null;
    H._scheduleLibrarySave(); await H._flushLibrary();
    check('once it can be, old and new are both kept, without what was deleted meanwhile',
      Object.keys(JSON.parse(z.disk[LIBRARY]).items).sort().join() === '1/KEY1/KEY1,1/OLD/OLD' && H._libraryPaperCount() === 2, z.disk[LIBRARY].slice(-160));
    H._stopAutoScanTimer();
    quiet(z);
  }
  {
    const z = makeZotero({ papers: { 1: TUNING }, files: { [LIBRARY]: '{"items": [' } });
    const H = await z.start();
    z.show(z.open(1)); await H._autoScanActiveReader(); await H._flushLibrary();
    check('a damaged one is started afresh', Object.keys(JSON.parse(z.disk[LIBRARY]).items).join() === '1/KEY1/KEY1');
  }

  // ---------- switching the plugin off ----------
  {
    const z = makeZotero({ papers: { 1: TUNING } });
    const H = await z.start();
    const a = z.open(1), slow = gate();
    z.stop.text[1] = slow.wall;
    z.show(a);
    const scan = H._autoScanActiveReader();
    await wait(5);
    await H.stop();
    slow.open(); await scan; await settle();
    check('a scan that ends after the plugin was stopped learns and saves nothing',
      H._libraryPaperCount() === 0 && !H._librarySaveTimer && !z.writes.some(w => w.path === LIBRARY));
  }
  {
    const z = makeZotero({ papers: { 1: TUNING } });
    const H = await z.start();
    z.show(z.open(1)); await H._autoScanActiveReader();
    const slow = gate();
    z.stop.write = slow.wall;
    let stopped = false;
    const stopping = H.stop().then(() => { stopped = true; });
    await wait(20);
    const early = stopped;
    slow.open(); await stopping;
    check('stopping waits for what is being saved', !early && !!z.disk[LIBRARY]);
  }

  done();
})().catch(e => { console.error(e); process.exit(1); });
