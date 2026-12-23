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
    z.stop.remove = new Error('locked');
    let failed = false;
    await H._forgetLibrary().catch(() => { failed = true; });
    check('a file that cannot be deleted is reported', failed && H._libraryPaperCount() === 0);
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
