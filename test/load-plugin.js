'use strict';
/*
 * Loads the plugin's scripts for the tests and the benchmark, in the order
 * src/bootstrap.js lists them and each on its own, as Zotero does.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..', 'src');

/**
 * The scripts of the version in `src`. Before 2.3.0 it was a single file, next to
 * the three that have a fixed name.
 */
function scriptsOf(src = SRC) {
  const scope = {};
  vm.runInNewContext(fs.readFileSync(path.join(src, 'bootstrap.js'), 'utf8'), scope);
  return scope.SCRIPTS || fs.readdirSync(src).filter(f => /\.js$/.test(f) && !['bootstrap.js', 'prefs.js', 'settings.js'].includes(f));
}

/**
 * Run them in a sandbox (made into a context if it is none yet), which then
 * holds every function and AbbreviationHelper, and return that object.
 */
function loadPlugin(sandbox, src = SRC) {
  if (!vm.isContext(sandbox)) vm.createContext(sandbox);
  for (const script of scriptsOf(src)) {
    const file = path.join(src, script);
    vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
  }
  return sandbox.AbbreviationHelper;
}

/** The text of all scripts, for the few tests that look at the code itself. */
const sourceOf = (src = SRC) => scriptsOf(src).map(script => fs.readFileSync(path.join(src, script), 'utf8')).join('\n');

module.exports = { SRC, scriptsOf, loadPlugin, sourceOf };
