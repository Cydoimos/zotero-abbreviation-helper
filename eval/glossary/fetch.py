"""Fetches from Allie what groups.py and build.js need, as CSV files.

    python3 eval/glossary/fetch.py <folder>

Allie (http://allie.dbcls.jp/) lists the abbreviations of all PubMed abstracts
with their long forms. This asks its public SPARQL service, which returns at
most 10,000 sorted rows per query, so everything is read in slices of
frequency. It takes about ten minutes.

    pairs.csv        pair, short form, long form, papers    (20 papers or more)
    totals.csv       short form, papers, number of meanings (20 papers or more)
    fieldnames.csv   research field, its name
    pairfield.csv    pair, research field
    cooccurring.csv  pair, a short form its papers also define (a sample)
"""
import csv
import io
import subprocess
import sys
import time
from pathlib import Path

ENDPOINT = 'https://data.allie.dbcls.jp/sparql'
PREFIXES = ('PREFIX allie: <http://purl.org/allie/ontology/201108#> '
            'PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> ')
# Limits of the slices, each holding fewer than 10,000 rows.
PAIR_SLICES = [10**9, 1500, 700, 450, 330, 250, 200, 165, 140, 120, 104, 92, 82, 74, 67, 61, 56, 52, 48, 44, 41, 38,
               35, 33, 31, 29, 27, 26, 25, 24, 23, 22, 21, 20]
TOTAL_SLICES = [10**9, 900, 380, 220, 150, 112, 90, 74, 62, 54, 47, 42, 38, 34, 31, 28, 26, 24, 22, 21, 20]
# Which pairs are asked for their co-occurring short forms: those with exactly
# this many papers.
SAMPLED = [21, 23, 24, 27, 31, 36, 43, 52, 64, 80, 101, 130]
SAMPLE_LIMIT = 200000


def ask(query):
    """The rows a query returns, without the header."""
    for _ in range(3):
        run = subprocess.run(['curl', '-sS', '--fail', '-m', '170', '-G', ENDPOINT, '-H', 'Accept: text/csv',
                              '--data-urlencode', 'query=' + PREFIXES + query], capture_output=True, text=True)
        if run.returncode == 0:
            time.sleep(0.7)     # a public service: one query at a time, unhurried
            return list(csv.reader(io.StringIO(run.stdout)))[1:]
        print('again:', run.stderr.strip()[:200])
        time.sleep(5)
    sys.exit('Allie did not answer.')


def sliced(limits, query):
    """The rows of a query with {low} and {high}, over all slices."""
    rows = []
    for high, low in zip(limits, limits[1:]):
        part = ask(query.format(low=low, high=high))
        if len(part) >= 10000:
            sys.exit(f'Slice {low}-{high} was cut off; make it smaller.')
        rows += part
        print(f'  {low}-{high}: {len(part)}', flush=True)
    return rows


def main(folder):
    folder.mkdir(parents=True, exist_ok=True)

    def save(name, rows):
        with open(folder / name, 'w', newline='', encoding='utf8') as f:
            csv.writer(f).writerows(rows)
        print(name, len(rows), flush=True)

    in_slice = 'filter(xsd:integer(?f) >= {low} && xsd:integer(?f) < {high}'
    save('pairs.csv', sliced(PAIR_SLICES, (
        'select ?p ?sf ?lf ?f where {{ ?p a allie:PairCluster ; allie:frequency ?f ; '
        'allie:hasShortFormRepresentationOf ?a ; allie:hasLongFormRepresentationOf ?b . '
        '?a rdfs:label ?sf . ?b rdfs:label ?lf . ' + in_slice + ' && lang(?lf) = "en") }}')))
    save('totals.csv', sliced(TOTAL_SLICES, (
        'select ?sf (sum(xsd:integer(?f)) as ?t) (count(*) as ?n) where {{ ?p a allie:PairCluster ; '
        'allie:frequency ?f ; allie:hasShortFormRepresentationOf ?a . ?a rdfs:label ?sf }} group by ?sf '
        'having (sum(xsd:integer(?f)) >= {low} && sum(xsd:integer(?f)) < {high})')))
    save('fieldnames.csv', ask(
        'select distinct ?a ?l where { ?p allie:inResearchAreaOf ?a . ?a rdfs:label ?l . filter(lang(?l) = "en") }'))
    save('pairfield.csv', sliced(PAIR_SLICES, (
        'select ?p ?a where {{ ?p a allie:PairCluster ; allie:frequency ?f ; allie:inResearchAreaOf ?a . '
        + in_slice + ') }}')))
    together = []
    for f in SAMPLED:
        part = ask(f'select ?p ?l where {{ ?p a allie:PairCluster ; allie:frequency "{f}" ; allie:cooccursWith ?c . '
                   f'?c allie:hasMemberOf ?m . ?m rdfs:label ?l }} limit {SAMPLE_LIMIT}')
        if len(part) >= SAMPLE_LIMIT:
            sys.exit(f'The sample of pairs with {f} papers was cut off; take another number.')
        together += part
    save('cooccurring.csv', together)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]))
