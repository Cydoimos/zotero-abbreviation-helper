# Abbreviation Helper

A Zotero plugin that expands **acronyms, initialisms and other abbreviations** while you
read. It finds where a paper defines each short form and shows the meaning when you hover
over it — so you can skim a PDF without scrolling back to hunt for the first use.

![Hovering over "EV" in a paper shows "extracellular vesicles — defined in this paper"](docs/demo.gif)

<sub>Paper shown: [Hinestrosa et al., *Commun. Med.* 2, 29 (2022)](https://doi.org/10.1038/s43856-022-00088-6),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).</sub>

It can also offer database lookup links (gene, protein, cell line, chemical) for the
name under the pointer, and list where any word is used in the paper, so you can jump to
its first use.

Works on **macOS, Windows and Linux**. Requires **Zotero 7 or newer**
(tested in Zotero 7, 8, 9, 10 and 11).

---

## Install

1. Download `abbreviation-helper-<version>.xpi` from the
   [latest release](https://github.com/Cydoimos/zotero-abbreviation-helper/releases/latest).
2. In Zotero: **Tools → Plugins → gear icon → Install Plugin From File…**
3. Select the `.xpi`. No restart needed.

> **Using Firefox?** Right-click the download link and choose **Save Link As…**
> Firefox recognises the `.xpi` extension and tries to install the file as a
> *Firefox* plugin, which then fails. Saving it to disk first avoids this.
> Other browsers download it normally, and Zotero's own automatic updates are
> unaffected.

## Use

Open a PDF in the Zotero reader. The plugin scans it in the background. Only the PDF in
the reader tab you are looking at is scanned, and switching tabs switches the meanings
with it. Everything also works in Zotero's Reading Mode for PDFs.

The plugin shows three kinds of tooltips: **meanings**, **database links** and **where a
word is used**. Only meanings are on at first; switch the others on in the settings. Each
is switched on and off on its own and appears the same way: while you point at a word, or
while you hold a key over it (you choose which), and it goes when you move away or let go
of the key.

Tooltips that appear at the same moment, because they share a key or need none, are one
tooltip. Set all three to the same key to see everything about a word at once.

### 1 · Meanings

Point at an abbreviation to see its meaning. Under it, the tooltip can say how sure the
meaning is:

| Line in the tooltip                                           | Where the meaning comes from                                                                                                                        |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Defined in this paper                                         | The paper defines it, and the abbreviation's letters match the words                                                                                |
| Probable meaning: the words before the bracketed abbreviation | The paper introduces the abbreviation in brackets, but the letters don't match the words before it ("a rich medium (YPDA)") |
| From X other papers in your library                           | The paper doesn't define it; your other papers do                                                                                                   |
| Common term; no definition found in this paper                | The paper doesn't define it; the plugin's own short list of common abbreviations does                                                               |
| Usual meaning in PubMed; no definition found in this paper    | The paper doesn't define it; most papers in PubMed that use it, in fields like this paper's, mean this                                              |
| Your own definition                                           | You defined it in Settings                                                                                                                          |

**Say where each meaning comes from** in the settings (on by default) turns this line on
or off.

### 2 · Database links

Once switched on in the settings, hold **Shift** (by default) over a gene, protein, cell
line or chemical name for links to look it up: on their own for a word without a meaning,
or under a meaning. The links are one numbered row, named after their database. If you
used 2.1.0 with database links on, they stay on after the update. Built in:
HGNC, UniProt, GeneCards, NCBI Gene, Cellosaurus, ATCC and PubChem are on; Ensembl,
InterPro, RCSB PDB, RNAcentral and Addgene are available and off until you tick them in
the settings.

### 3 · Where a word is used

Once switched on in the settings, hold **Ctrl** (or **Cmd** on macOS; by default) over
any word, and the tooltip lists the word's first uses in the paper: the page, and the
sentence around each one. It works on every word, and is most useful for an abbreviation
the plugin found no meaning for, since its first use usually defines it. Choose a use to
go there: the reader turns to the page and marks the word for a moment, in the green of a
search match (Ctrl/Cmd+F), and its Back button takes you back. In Reading Mode the jump
goes to the page.

To choose, press a number while still holding the key, or move the pointer onto the
list and click. The key can be Shift, Ctrl/Cmd or Alt (it cannot be "Always": a
list under every word you point at would bury the page), and the list can show 1, 3, 5
or 10 uses. If you updated from 2.1.0 with Ctrl/Cmd set for meanings or database links,
it takes Shift or Alt instead, so that tooltip looks as it did; choose Ctrl/Cmd yourself
to have the two together.

### Settings

Everything is in **Zotero Settings → Abbreviation Helper** (or **Tools → Abbreviation
Helper → Settings…**), in the same order: one section for each of the three tooltips,
each starting with its on/off switch and, on the same line, a **Show:** choice of what
brings it up, with its options indented under it; then the appearance they share and the
abbreviations file. Your own abbreviations and the ignore list are under Meanings,
editable in place with no JSON to hand-edit. Changes apply immediately.

Definitions you add there are authoritative: they are shown even when a paper defines
the short form differently. A definition or ignore entry covers the singular and the
plural ("EV" also covers "EVs"), and spellings with and without a hyphen before a number
or a Greek letter ("IL-6" also covers "IL6").

To correct a wrong meaning, right-click the abbreviation in the reader and choose
**Edit “…”… (Abbreviation Helper)**. What you enter becomes one of your own
definitions, used in every paper; edit it again and leave it empty to take it back.
To drop the abbreviation altogether, choose **Ignore “…” (Abbreviation Helper)**; a
right-click on it then offers **Stop Ignoring “…”**.
Both lists are under Meanings in the settings.

![Right-clicking "MCED" in a paper offers Edit "MCED" and Ignore "MCED"; once it is ignored, its meaning no longer appears](docs/ignore.gif)

<sub>Paper shown: [Hinestrosa et al., *Commun. Med.* 2, 29 (2022)](https://doi.org/10.1038/s43856-022-00088-6),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).</sub>

**Use definitions from my other papers** (on by default) remembers the definitions in
the papers you open and offers them for papers that use an abbreviation without
defining it. Researchers tend to read many papers from one field, where an abbreviation
usually means the same thing. A meaning from your library is only used when the paper
mentions what it is about, and never where the paper defines the abbreviation itself.
Not learned is a definition whose letters do not fit, or one of an abbreviation to which
the paper gives two meanings.
Papers in other Zotero libraries, such as group libraries, count too; untick **Also from
my other libraries** to use only those in the same library as the paper you are reading.
Turning the setting off stops both remembering and using. **Forget learned definitions**,
under it, clears what was learned so far; the papers open at that moment are learned from
again once you have closed and reopened them. What a paper taught goes when you delete it
from Zotero. A paper's supplement counts as the same paper.

### Tools menu

**Tools → Abbreviation Helper** holds the actions, and the settings in the same order as
the Settings window:

| Menu item | What it does |
|---|---|
| Settings… | Opens the pane above |
| Scan This PDF and Copy List | Read the PDF in the reader (or, in the library, the selected item's PDF) again and copy the full list to the clipboard |
| 1 · Meanings | Off, Always or a key; where each meaning comes from; definitions from your other papers and other libraries |
| 2 · Database Links | Off, Always or a key; links under a meaning; which databases |
| 3 · Where a Word Is Used | Off or a key; how many uses are listed |
| Tooltip Appearance | Text size, theme, and how long the pointer rests before a tooltip shows |
| Ignore an Abbreviation… | Suppress a wrong detection |
| Ignored Abbreviations (n) | Click any entry to stop ignoring it |
| Open Abbreviations File… | Opens your settings file |
| Reload Abbreviations File | Apply edits without restarting Zotero |

A tooltip's options are greyed out while it is off. On Windows and Linux the menu stays
open while you change several settings; **on macOS it always closes after each one**,
because the menu bar there is a native `NSMenu` and macOS dismisses those on selection
— no plugin can override it. The Settings window is the easier place for several
changes.

**On macOS the Ctrl setting also accepts ⌘ Command**, and the menu labels it that way (and
Alt as ⌥ Option). One saved preference therefore behaves correctly on every platform,
which matters if your Zotero profile is moved between machines. On Windows and Linux only
Ctrl counts: the Windows or Super key opens the Start menu or the desktop's overview when
let go.

## The abbreviations file

Most people will never need this — abbreviations, the ignore list and the databases
are all editable in the settings pane. It is here for bulk edits, for backing up your
entries, and for adding lookup databases of your own.

Everything is stored in one JSON file inside your Zotero data directory:

```
<Zotero data directory>/abbreviation-helper/abbreviations.json
```

It is created empty on first run — the bundled dictionary is *not* copied into it, so your
entries stay easy to find and you still receive improvements to the shipped defaults.

```json
{
  "userDefs": { "MSA": "mannitol salt agar" },
  "ignore": ["NEB"],
  "databases": [
    { "group": "Gene/protein databases", "label": "UniProt",
      "url": "https://www.uniprot.org/uniprotkb?query={q}", "enabled": true }
  ]
}
```

- `userDefs`: your own definitions. These win over whatever the paper says.
- `ignore`: never show a meaning for these.
- `databases`: lookup links. `{q}` is the name the way gene databases list it, a symbol
  without its hyphens (`IL6`), `{raw}` the name with them (`IL-6`). A non-empty list here
  **replaces** the built-in databases.

A database address has to be a web address, starting with `https://` or `http://`, without a
user name or password in it.

The file must be valid JSON, so it cannot contain comments. If it has a mistake, the
plugin says so in the settings pane, leaves the file untouched, and uses only the
built-in dictionary until you fix it. If only a part of it cannot be understood, the pane
names that part and the rest is used. Before every change it makes, the plugin keeps the
last version beside the file, as `abbreviations.json.bak`; without that copy, it changes
nothing. So something you have just removed is still in the copy until the next change. To
start over, delete both. A change you save in a text editor at the same moment is kept.

Use **Reload from file** in the settings pane (or **Reload Abbreviations File** in the
Tools menu) after editing; no restart required.

## How detection works

Detection extends the [Schwartz–Hearst algorithm](https://psb.stanford.edu/psb-online/proceedings/psb03/schwartz.pdf)
(Biocomputing 2003). A short form is paired with the words next to it, and the pair is
kept only if the short form's letters appear, in order, in those words. Where the
original takes the shortest stretch of text containing the letters, every possible
stretch is scored here: a letter at the start of a word scores most, and a word that
contributes no letter counts against it. So "mitochondrial inner membrane potential
(MMP)" keeps all four words. The same scorer judges every way papers define
abbreviations:

- long form (SF), long form [SF], (long form, SF) and SF (long form);
- "long form, hereafter SF", "abbreviated as SF", "termed SF";
- table and figure keys: "SF = long form" and "SF, long form; SF, long form";
- author-written "Abbreviations" lists (comma-, colon-, space- and line-delimited).

Brackets that belong to an equation are skipped: one glued to a variable, which holds its
argument or subscript ("P(AB)", "E(HOMO)"), and one right after an operator ("1 + s (DFE)").

Before that, reference-list lines are dropped one by one, so Methods sections placed
after the references are still read. Running page headers and footers are removed too,
so a definition split across two pages is still found.

What the letters cannot confirm is filled in afterwards, less certain at each step and
marked as such in the tooltip:

1. **The words before the bracket.** When a paper introduces an abbreviation in brackets
   on its first use and uses it again, the noun phrase just before the bracket is offered
   as its probable meaning.
2. **Your other papers.** For an abbreviation a paper uses at least twice without
   defining it, the meaning your other papers define, if the paper mentions what that
   meaning is about.
3. **The curated glossary** of well-known abbreviations. Entries whose meaning depends
   on the field (EM, NTA, MHC, ER, TCA) appear only when words from their field occur in
   the paper; there, your other papers decide which of the glossary's meanings applies.
   None appears where the paper writes out another meaning instead: DLS is not dynamic light
   scattering in a paper on the dorsolateral striatum.
4. **The PubMed glossary**: 22,000 abbreviations with the meanings papers in PubMed give
   them, how often each is used, and in which fields. Many have several: RT is mostly
   radiotherapy, but in chemistry room temperature. The abbreviations a paper does define
   show which fields it belongs to, and a meaning is shown only if that leaves little
   doubt. For an abbreviation used only once, it has to leave almost none; a meaning that
   certain also replaces the words before a bracket from step 1.

A definition the paper gives always wins. If it gives two, for two different things ("RT"
for reverse transcription and room temperature), both are shown. A meaning from your
library, a field-dependent glossary entry or the PubMed glossary never appears where the
paper defines the abbreviation itself, even in words the detector cannot read, unless the
paper also writes that meaning out.

Everything runs locally. No network requests are made except when you click a database
link.

### Where the glossaries come from

The curated glossary, `data/abbreviations.json`, was written by hand for this
project. It holds about 250 common scientific abbreviations (DNA, PCR, ELISA and
similar), each marked as unambiguous across fields or as field-dependent, with the
words that identify its field. A small set of other terms is used only to normalise
definitions a paper already provides.

The PubMed glossary, `data/glossary.json`, is made from
[Allie](http://allie.dbcls.jp/), which lists the abbreviations defined in all PubMed
abstracts: *From Allie (http://allie.dbcls.jp/), a database developed by Integrated
Database Project, MEXT, Japan.* It is used under
[CC BY 2.1 JP](https://creativecommons.org/licenses/by/2.1/jp/), and derives from
MEDLINE/PubMed, a database of the U.S. National Library of Medicine. It was changed: it
keeps the abbreviations defined in 100 papers or more, counts different wordings of one
meaning together, and groups the research fields. How it is made, and how often it is
right, is in `eval/glossary/README.md`.

Allie is described in: Yamamoto Y, Yamaguchi A, Bono H, Takagi T. Allie: a database and
a search service of abbreviations and long forms. *Database* 2011, bar013.
[doi:10.1093/database/bar013](https://doi.org/10.1093/database/bar013)

The detection method extends the published Schwartz–Hearst algorithm, cited
above; the implementation here is original.

### Accuracy

Measured with the benchmark in `eval/benchmark/`, which has its own labelling rules
(`GUIDELINES.md`). The dev set was used while developing the detector. The test set is
39 open-access papers drawn at random from 37 journals, and it was not used for tuning.

| | dev (36 papers) | test (39 papers) |
|---|---|---|
| Defined in the paper: listed | 91.7 % | 91.2 % (87.2–94.7) |
| … with the right meaning, of those listed | 93.4 % | 94.4 % (91.7–97.1) |
| Never defined: listed, through the glossaries | 95.0 % | 75.6 % (67.0–83.1) |
| … with the right meaning, of those listed | 97.6 % | 96.9 % (93.9–99.2) |
| Listed, but not in the reference labels | 2.2 % | 6.9 % (4.0–10.2) |

The ranges are 95 % intervals from resampling papers. Taken together, 86 % of the
abbreviations the test papers define, and 73 % of those they do not, are listed with the
right meaning; with version 2.2.0 it is 84 % and 51 %. Right means in the same words: a
meaning with a word too many or too few does not count, unless the extra word only names the
kind ("protein", "disease"). The dev figures flatter this version: the curated glossary was
extended from dev misses, and the dev labels were checked against this detector's output.

The last row says which abbreviations are listed, not whether their meanings are right.
Nor are all meanings checked: a quarter of what is listed in the test papers is on the
labels' ignore lists (names, units and the like). (Up to 2.2.0, this table gave the rest of
the last row, 94 %, as "outputs that are right". It never measured that.)

The PubMed glossary gives 260 meanings in the test papers, most of them not covered by the
table. Read one by one, 252 of them (97 %) are right.

These figures leave out definitions from other papers, which need a library.

Known limitations: long forms that do not contain the short form's letters in order
("dissociation constant (KD)", "NRF2 (NFE2L2)"), names in other languages ("Zentrum für
Molekulare Biologie (ZMBH)"), and undefined abbreviations with several meanings, none of
them clearly the likeliest. The PubMed glossary knows the life sciences and medicine best,
and physics or computer science much less. Definitions
that only describe ("a rich medium (YPDA)") are offered as
probable meanings only. The ignore list deals with wrong ones case by case.

## Privacy

Zotero plugins run with full access to your computer, so it is fair to ask what
this one does:

- PDF text is extracted and analysed **entirely on your machine**. Nothing is
  uploaded, and no analytics or telemetry of any kind are collected.
- The plugin makes **no network requests at all** during normal use. The only
  network activity is Zotero's own periodic check of `update_url`, and a request
  to a database site when *you* click one of its links.
- It writes three files, all in `<Zotero data directory>/abbreviation-helper/`: your
  settings file, `abbreviations.json`; its last version, `abbreviations.json.bak`, which
  still holds what your latest change removed; and `library-definitions.json`, the
  abbreviations and meanings defined in the papers you opened (with each paper's
  Zotero item key), used by **Use definitions from my other papers**. Nothing else
  from your papers is stored. The first and the last are written through a temporary file
  that then takes their place, so a crash cannot leave them half-written; if that fails, the
  change is not saved and the old file stays. Turning **Use definitions from my other papers** off keeps
  the last one until you press **Forget learned definitions**.

## Development

The code is in `src/`, without a build step:

- `bootstrap.js` is what Zotero starts. It lists the other scripts and loads them in that
  order into one shared scope. A new file only has to be added to that list; the tests,
  the benchmark and `build.sh` read it too.
- `text/` finds the abbreviations: functions that take text and return data, and know
  nothing of Zotero. Each file uses only the ones before it. The entry point is
  `detectAbbreviations()` in `text/detector.js`.
- `plugin/` is everything that deals with Zotero: one object, `AbbreviationHelper`, created
  in `plugin/main.js`. Each other file adds one subject to it, such as the tooltip, the
  keys or the abbreviations file. A value is changed only by the file that declares it.
- `settings.xhtml`, `settings.js` and `settings.css` are the Settings pane, which Zotero
  loads on its own.

```
node test/test-runaway.js    # long-form runaway guards
node test/test-peptides.js   # peptide-sequence filtering
node test/test-prefs.js      # preference persistence
node test/test-hover.js      # tooltip rendering (mock DOM)
node test/test-userdict.js   # user dictionary, end to end
node test/test-features.js   # menu features, modifiers, cross-platform paths
node test/test-menu.js       # Tools menu structure and wording (fake XUL DOM)
node test/test-settings.js   # Settings pane wiring, parsed from settings.xhtml
node test/test-fixes.js      # active tab, settings file safety, background scan, tooltips
node test/test-certainty.js  # probable meanings, definitions from other papers, tooltip origin line
node test/test-review.js     # singular/plural entries, hovered words, the library store
node test/test-lifecycle.js  # startup and shutdown through bootstrap.js
node test/test-upgrade.js    # updating from 2.1.0: settings and abbreviations file carry over
node test/test-uses.js       # where a word is used: finding uses, the held key, the list and the jump
node test/test-glossary.js   # the PubMed glossary: the file, choosing a meaning, what counts as a use
node test/test-definitions.js # which definition wins, and every spelling of a short form
node test/test-papers.js     # several papers at once, learning, forgetting, stopping
node test/test-files.js      # the abbreviations file when things go wrong, and the Settings window
node test/test-scoring.js    # the rules behind the accuracy figures
node test/test-structure.js  # the layout above: the list, the order, who changes what

node eval/benchmark/score.js dev <dir>   # accuracy on the benchmark (needs the texts)
node eval/benchmark/intervals.js dev <dir>   # 95 % intervals, and old-vs-new differences
node eval/glossary/reliability.js <dir>      # how often the PubMed glossary is right, by its score
node eval/difftest.js <src A> <src B> <dir>  # what a change does to what is listed
```

`score.js` and `intervals.js` can also run another version of the plugin: give them its
`src` folder. Both stop if a paper of the set is missing.

### A note on the Tools menu

Zotero 8 added `Zotero.MenuManager.registerMenu()`, and plugins are encouraged to
use it instead of injecting menu items directly. This plugin still injects its
own menu, deliberately: `MenuData` currently supports only `menuType`, `l10nID`,
`icon` and event hooks — there are no checkable or radio items, and no plain
`label` (Fluent IDs only, with `l10nFiles` commented out in the Zotero source).
The settings menu here is almost entirely checkboxes and radio groups, so
migrating today would mean losing them. Worth revisiting when the API grows
checkable items.

### Reproducing the accuracy figures

The paper texts are copyrighted and are **not** included here. Export them from
Zotero as described in `eval/benchmark/README.md`, then run
`node eval/benchmark/score.js dev|test <folder with the texts>`.

## Building

```
./build.sh           # validate, package, print the SHA-256 for update.json
./build.sh --check   # the above, then every test on the files in the package
```

The same `--check` run happens on GitHub for every push and pull request
(`.github/workflows/test.yml`). It only tests; it never publishes anything.

## Packaging notes

Two things that are easy to get wrong when building the `.xpi`:

- **`update_url` is required.** Zotero refuses to install a plugin whose
  `applications.zotero` block has no `update_url`, with the unhelpful message
  *"could not be installed. It may be incompatible with this version of Zotero."*
  It is not optional, even for a plugin distributed manually.
- Zip the files **at the archive root** (`manifest.json` at top level, not inside
  a folder):

```
  zip -X -9 abbreviation-helper-<version>.xpi \
      manifest.json install.rdf bootstrap.js prefs.js text/*.js plugin/*.js \
      settings.xhtml settings.js settings.css \
      icon32.png icon48.png icon96.png data/abbreviations.json data/glossary.json \
      data/NOTICE.txt LICENSE
```

  All are in `src/` except `LICENSE`; `./build.sh` puts them together.

`update.json` in the repo root is what `update_url` points at; bump the version
and the release link there when you publish a new version. Everyone who has the
plugin installed reads this file from the `main` branch, so change it only when a
release is actually published.

Take `update_hash` from the exact `.xpi` you upload. The SHA-256 depends on the
`zip` program that built the archive, so rebuilding the same version on another
machine gives a different hash, and Zotero refuses an update whose hash does not
match.

## Licence

MIT — see `LICENSE`. The data in `src/data/glossary.json` comes from Allie, under CC BY 2.1 JP
(see [Where the glossaries come from](#where-the-glossaries-come-from)).
