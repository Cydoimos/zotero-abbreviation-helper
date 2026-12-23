# The PubMed glossary

`src/data/glossary.json` is generated, never edited by hand. It is made from
[Allie](http://allie.dbcls.jp/), which lists every abbreviation defined in a PubMed
abstract with its long forms. To rebuild it:

```
python3 eval/glossary/fetch.py  <folder>    # asks Allie's public query service, about ten minutes
python3 eval/glossary/groups.py <folder>    # needs numpy and scikit-learn
node    eval/glossary/build.js  <folder>    # writes src/data/glossary.json
```

The current file was fetched in December 2026: 22,317 abbreviations under 23,480
spellings (NF-kB and NFkB are two). `sources.json` records the size and checksum of
every file it was made from.

## What is in it

```
"SPF":"55c specific pathogen-free|17f sun protection factor|..."
```

55 % of the papers that define SPF give it this meaning; `c` is the group of research
fields the meaning belongs to. `fields` tells how much more often than by chance the
abbreviations of two groups are defined in the same paper.

## How it is made

- Kept are abbreviations defined in at least 100 papers, and up to six meanings with at
  least 3 % of the uses. The shares are close to, but not exactly, shares of papers: a
  paper that defines an abbreviation in two wordings counts twice.
- Hyphens next to digits and Greek letters do not count (IL-6, IL6; TNF-α, TNFα), and a
  plural counts with its singular.
- Different wordings of one meaning are counted together. Otherwise they compete and make
  each other look doubtful. Not merged are meanings that differ in a number, a Greek letter
  or a word that makes another thing of it, such as receptor, inhibitor or vaccine. A gene
  and its protein are merged, since they share their name. `merged.csv`, written next to the
  sources, lists every merge and its reason.
- A meaning must fit the letters of the abbreviation, as in the detector. This drops the
  long forms Allie cut short ("mass spectrometry" for MS/MS). 135 good ones that fail it
  (VHL, von Hippel-Lindau) were checked by hand; `reviewed.json` lists each with the meaning
  that was checked. `left-out.csv`, also next to the sources, lists the usual meanings that
  are dropped.
- Spellings the plugin could never find in a sentence are dropped.

## How it is used

`chooseMeaning()` in `src/text/glossary.js` weighs how common each meaning is against the
fields of the abbreviations the paper defines itself, and favours one the paper writes out.
The result is a score from 0 to 1 that ranks the meanings of one abbreviation. It is not a
probability. How often it was right at each score, on the dev papers of the benchmark:

| Score | 2 letters | 3 letters | 4 letters | 5 or more | All |
|---|---|---|---|---|---|
| under 0.50 | 16 % of 67 | 31 % of 108 | 23 % of 13 | 1 of 1 | 26 % of 189 |
| 0.50–0.70 | 30 % of 10 | 69 % of 45 | 50 % of 8 | 1 of 2 | 60 % of 65 |
| 0.70–0.80 | 17 % of 6 | 69 % of 32 | 80 % of 5 | 2 of 2 | 64 % of 45 |
| 0.80–0.90 | 67 % of 9 | 85 % of 20 | 88 % of 17 | 11 of 11 | 86 % of 57 |
| 0.90–0.95 | 2 of 2 | 91 % of 33 | 6 of 6 | 5 of 5 | 93 % of 46 |
| 0.95–1 | 6 of 6 | 92 % of 50 | 96 % of 82 | 44 of 44 | 96 % of 182 |

`howSure()` therefore shows a meaning from 0.8 on (0.9 for two letters, 0.95 for a single
use). Of those, 95 % were right; without the paper's fields, 91 % would be, and fewer would
be shown. The table hides each definition a paper gives and lets the glossary guess it
(`node eval/glossary/reliability.js <texts>`). The limits were set on these same papers, so
expect somewhat less elsewhere.

## Licence

From Allie (http://allie.dbcls.jp/), a database developed by Integrated Database Project,
MEXT, Japan, licensed under [CC BY 2.1 JP](https://creativecommons.org/licenses/by/2.1/jp/).
Derived from MEDLINE/PubMed, a database of the U.S. National Library of Medicine.
