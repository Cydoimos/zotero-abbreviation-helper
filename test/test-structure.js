'use strict';
/*
 * The plugin is made of many scripts that share one scope and build one object.
 * Nothing in JavaScript keeps them apart, so this does: each script is listed and
 * shipped, nothing is defined twice, the functions in text/ depend on nothing
 * but the ones before them, and every value of AbbreviationHelper is changed
 * only by the file it belongs to.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const { SRC, scriptsOf, loadPlugin } = require('./load-plugin.js');
const { suite } = require('./fake-zotero.js');
const { check, done } = suite('STRUCTURE');

const scripts = scriptsOf(), text = scripts.filter(s => s.startsWith('text/')), plugin = scripts.filter(s => s.startsWith('plugin/'));
/** A script without its comments and the contents of its quotes. */
const codeOf = script => fs.readFileSync(path.join(SRC, script), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
  .replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''");
const list = items => (items.length ? items.slice(0, 8).join(', ') : undefined);

// ---------- the files ----------
const onDisk = ['text', 'plugin'].flatMap(folder => fs.readdirSync(path.join(SRC, folder)).map(f => folder + '/' + f));
check('bootstrap.js loads every script there is, once', onDisk.sort().join() === scripts.slice().sort().join()
  && new Set(scripts).size === scripts.length, scripts.length + ' scripts');
check('the functions come first, then the object, then its parts', scripts.join() === [...text, ...plugin].join() && plugin[0] === 'plugin/main.js');

// ---------- nothing twice ----------
const definedIn = new Map(), twice = [];
for (const script of scripts) {
  for (const [, name] of codeOf(script).matchAll(/^(?:async )?(?:function|var|let|const|class) (\w+)/gm)) {
    if (definedIn.has(name)) twice.push(name + ' in ' + definedIn.get(name) + ' and ' + script);
    definedIn.set(name, script);
  }
}
/** What a script adds to AbbreviationHelper. */
const membersOf = script => {
  const scope = vm.createContext({ AbbreviationHelper: {} });
  for (const s of text) vm.runInContext(fs.readFileSync(path.join(SRC, s), 'utf8'), scope);
  vm.runInContext(fs.readFileSync(path.join(SRC, script), 'utf8'), scope);
  return scope.AbbreviationHelper;
};
const parts = new Map(plugin.map(script => [script, membersOf(script)])), ownerOf = new Map();
for (const [script, members] of parts) {
  for (const name of Object.keys(members)) {
    if (ownerOf.has(name)) twice.push(name + ' in ' + ownerOf.get(name) + ' and ' + script);
    ownerOf.set(name, script);
  }
}
check('no function, table or method is defined in two files', !twice.length, list(twice));

// ---------- text/: pure, and in order ----------
{
  const bare = vm.createContext({});          // no Zotero, no page, no timers
  for (const script of text) vm.runInContext(fs.readFileSync(path.join(SRC, script), 'utf8'), bare);
  const found = vm.runInContext("detectAbbreviations('Extracellular vesicles (EVs) and PCR. EVs again, PCR again.',"
    + " { commonKnownDefs: { PCR: [{ term: 'polymerase chain reaction', ambiguity: 'low' }] } })", bare);
  check('the detector works by itself, without Zotero', found.map(p => p.abbr).join() === 'EVs,PCR', JSON.stringify(found));
  const early = [];
  text.forEach((script, i) => {
    const names = new Set(codeOf(script).match(/(?<![.\w])[A-Za-z_]\w*/g));
    for (const [name, where] of definedIn) if (names.has(name) && scripts.indexOf(where) > i) early.push(script + ' uses ' + name + ' of ' + where);
    if (/\bthis\.|\bZotero\b/.test(codeOf(script))) early.push(script + ' reaches for the plugin');
  });
  check('each file in text/ uses only the ones before it', !early.length, list(early));
}

// ---------- plugin/: every value has one owner ----------
{
  const H = loadPlugin({ Zotero: { debug() {} } }), unknown = [], strangers = [];
  // this.x = ..., this.x.y = ..., this.x[y] = ..., this.x++, delete this.x, this.x.push(...) and so on
  const WRITES = [/\b(?:this|self)\.(\w+)(?:\.\w+|\[[^\]]*\])*\s*(?:=(?![=>])|[-+*/|&?]{1,2}=|\+\+|--)/g, /(?:\+\+|--|\bdelete )(?:this|self)\.(\w+)/g,
    /\b(?:this|self)\.(\w+)\.(?:set|add|delete|clear|push|pop|shift|unshift|splice|sort|reverse|fill)\(/g];
  for (const script of plugin) {
    const code = codeOf(script);
    for (const [, name] of code.matchAll(/\b(?:this|self)\.(\w+)/g)) if (!(name in H)) unknown.push(script + ': ' + name);
    for (const pattern of WRITES) {
      for (const [, name] of code.matchAll(pattern)) if (ownerOf.get(name) !== script) strangers.push(script + ' changes ' + name + ' of ' + ownerOf.get(name));
    }
  }
  check('everything the parts use of the object exists', !unknown.length, list([...new Set(unknown)]));
  check('and is changed only by the file that declares it', !strangers.length, list([...new Set(strangers)]));
  // The check itself has to notice, or it proves nothing.
  const notices = code => WRITES.some(pattern => [...code.matchAll(pattern)].some(([, name]) => name === 'cache'));
  check('(the check notices every way of changing one)', ['this.cache = 1', 'this.cache.a = 1', 'this.cache[a] = 1', 'this.cache++', '++this.cache', 'this.cache += 1',
    'delete this.cache', 'this.cache.clear()', 'self.cache = 1'].every(notices) && !['if (this.cache === 1) x', 'this.cache.get(1)', 'x = this.cache', 'this.cache => 1'].some(notices));
}
done();
