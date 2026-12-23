# The PubMed glossary

`src/data/glossary.json` is generated, never edited by hand. It is made from
[Allie](http://allie.dbcls.jp/), which lists every abbreviation defined in a PubMed
abstract with its long forms. To rebuild it:

```
python3 eval/glossary/fetch.py  <folder>    # asks Allie's public query service, about ten minutes
python3 eval/glossary/groups.py <folder>    # needs numpy and scikit-learn
node    eval/glossary/build.js  <folder>    # writes src/data/glossary.json
```

The current file was fetched in December 2026.

## What is in it

```
"SPF":"55c specific pathogen-free|17f sun protection factor|..."
```

55 % of the papers that define SPF give it this meaning; `c` is the group of research
fields the meaning belongs to. `fields` tells how much more often than by chance the
abbreviations of two groups are defined in the same paper.

## How it is made

- Kept are abbreviations defined in at least 100 papers, and up to six meanings with at
  least 3 % of the uses.
- Hyphens next to digits and Greek letters do not count (IL-6, IL6; TNF-α, TNFα), and a
  plural counts with its singular.
- Different wordings of one meaning are counted together. Otherwise they compete and make
  each other look doubtful.
- A meaning must fit the letters of the abbreviation, as in the detector. This drops the
  long forms Allie cut short ("mass spectrometry" for MS/MS). About 130 good ones that fail
  it (VHL, von Hippel-Lindau) are listed in `build.js` as reviewed. `build.js <folder> -v`
  prints the usual meanings that are left out, `-m` those that are merged.

## How it is used

`chooseMeaning()` in `src/abbreviation.js` weighs how common each meaning is against the
fields of the abbreviations the paper defines itself. Its two numbers and the limits in
`howSure()` were set on the dev papers of the benchmark, by hiding each definition a paper
gives and predicting it.

## Licence

From Allie (http://allie.dbcls.jp/), a database developed by Integrated Database Project,
MEXT, Japan, licensed under [CC BY 2.1 JP](https://creativecommons.org/licenses/by/2.1/jp/).
Derived from MEDLINE/PubMed, a database of the U.S. National Library of Medicine.
