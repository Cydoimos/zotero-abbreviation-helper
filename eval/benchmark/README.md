# Abbreviation benchmark

Papers for measuring how well the plugin finds abbreviations and gets their
meaning right. Paper texts are never committed (they are copyrighted); this
folder holds the paper lists, the labels, and the scripts that export the
texts from Zotero and score the plugin against the labels.

## The two sets

- **dev**: for working on the detector; measure on it as often as you like.
  It holds the 22 papers of the first benchmark (the detector was tuned on
  them) plus 14 papers from the author's library, at
  most 2 per journal, research articles and reviews mixed: 36 in all.
- **test**: 39 open-access papers drawn at random from 37 journals, 21
  publishers and fields from microbiology to physics, plus one medRxiv and one
  arXiv preprint. Measure on it only before a release, never while tuning, so
  the numbers stay honest. See `test-papers.csv`. (The draw was 40; one paper
  was dropped, so a replacement can be drawn if the set should be exactly 40.)

## Getting the texts (once)

1. In Zotero, create two collections: `Abbreviation benchmark - test` and
   `Abbreviation benchmark - dev`.
2. Select the test collection, click the magic wand (Add Item by Identifier),
   paste all of `test-identifiers.txt` and press Enter. Zotero adds the papers
   and their PDFs. Do the same for the dev collection with
   `dev-identifiers.txt`, then drag in your own dev papers.
3. Tools → Developer → Run JavaScript, paste `export-from-zotero.js`, keep
   "Run as async function" ticked, press Run. When it has finished, the result
   appears in the "Return value" box (if no collection matched, it lists your
   collection names). The texts are saved in
   `<Zotero data directory>/abbreviation-benchmark/` and the folder opens in the
   Finder. Papers without a PDF are listed; for those, right-click →
   Find Full Text (or download the PDF in your browser and drag it onto the
   paper), then run the script again.

The script only reads your library. The text it saves is exactly what the
plugin sees, from Zotero's own PDF worker, unlike the old `pdftotext` corpus.

## Files

| File | What it is |
|---|---|
| `test-identifiers.txt`, `dev-identifiers.txt` | One DOI or arXiv ID per line, to paste into Zotero |
| `test-papers.csv`, `dev-papers.csv` | The same papers with field, journal, year and title |
| `export-from-zotero.js` | Saves the papers' text from Zotero |
| `attach-missing-pdfs.js` | Attaches open-access PDFs Zotero could not fetch by itself (run before exporting) |
| `labels/dev/`, `labels/test/` | The labels: one JSON file per paper, named after its DOI |
| `GUIDELINES.md` | The labelling rules |
| `reconciliation-dev.md`, `reconciliation-test.md` | Every label changed after the blind pass, and why |
| `candidates.js` | Lists every place a paper might define or use an abbreviation, for labelling by hand |
| `scoring.js` | The rules for comparing the plugin with the labels, shared by the next two |
| `score.js` | Scores the plugin against the labels, or another version if you give its `src` folder |
| `intervals.js` | 95 % intervals by resampling papers, and the difference between two versions |

## Reading the figures

- **listed**: the labelled abbreviations the plugin lists, whatever meaning it gives them.
- **right**: of those, the ones whose meaning is *exact* (the same words) or *close* (another
  order, or one word more that only says what kind of thing it is: protein, disease, cell,
  family, type). Any other word more or less makes it *partial*, which is not right: insulin
  resistance is not insulin. This also counts some that are the same in other words
  (localization signal for localization sequence) as not right.
- **both**: the share of all labels that are listed with the right meaning.
- **not in the labels**: outputs that are neither labelled nor on a paper's ignore list. Some
  are right, some are not. Outputs on an ignore list are counted apart; their meanings are
  not checked.

One output answers one label: the one written the same, if there is one. A singular and a
plural labelled apart are one label if they mean the same. CN (cranial nerve) and CNS (central
nervous system) are two.

Every paper of a set has to be there, or the scripts stop and name those that are missing;
`--some` goes on without them. These rules were made stricter in December 2026, after an
outside review, before the figures in the main README were run again for both versions.

The labels are frozen: since version 2.3.0 nothing is added to them or to the ignore lists
because the plugin lists it. The next release should get a fresh test set, since the results
on this one are known by now.
