"""Groups Allie's research fields by how often their abbreviations share a paper.

    python3 eval/glossary/groups.py <folder written by fetch.py>

Writes groups.json, which build.js reads: the group of each field, and the
affinity of every two groups (how many times more often than by chance their
abbreviations occur in one paper). Twelve groups; six or thirty choose the
meanings of the benchmark's dev papers about equally well. Needs numpy and
scikit-learn.
"""
import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import sklearn
from sklearn.cluster import KMeans

GROUPS = 12


def main(folder):
    def rows(name):
        with open(folder / name, newline='', encoding='utf8') as f:
            return list(csv.reader(f))

    def mapping(name):
        table = rows(name)
        found = dict(table)
        if len(found) != len(table):
            sys.exit(f'{name} gives something two values; decide which one counts.')
        return found

    name = mapping('fieldnames.csv')
    field_of = {pair: name.get(field, field) for pair, field in mapping('pairfield.csv').items()}
    total = {sf: int(papers) for sf, papers, _ in rows('totals.csv')}
    papers_in, usual_field = Counter(), {}
    for pair, sf, _, papers in rows('pairs.csv'):
        if pair not in field_of:
            continue
        papers_in[field_of[pair]] += int(papers)
        if int(papers) >= 0.75 * max(total.get(sf, int(papers)), 1):    # an abbreviation with one main meaning
            usual_field[sf] = field_of[pair]

    # The field of a pair, against the fields of the abbreviations next to it.
    together = defaultdict(Counter)
    for pair, sf in rows('cooccurring.csv'):
        if pair in field_of and sf in usual_field:
            together[field_of[pair]][usual_field[sf]] += 1
    fields = [f for f, _ in papers_in.most_common() if sum(together[f].values()) >= 150]
    at = {f: i for i, f in enumerate(fields)}
    counts = np.zeros((len(fields), len(fields)))
    for a in fields:
        for b, n in together[a].items():
            if b in at:
                counts[at[a], at[b]] += n
                counts[at[b], at[a]] += n

    def against_chance(m):
        return m.sum(1, keepdims=True) * m.sum(0, keepdims=True) / m.sum()

    closeness = np.maximum(np.log((counts + 1) / (against_chance(counts) + 1)), 0)
    u, s, _ = np.linalg.svd(closeness)
    points = u[:, :20] * np.sqrt(s[:20])
    points /= np.linalg.norm(points, axis=1, keepdims=True) + 1e-9
    weight = np.sqrt([papers_in[f] for f in fields])
    label = KMeans(GROUPS, n_init=20, random_state=1).fit(points, sample_weight=weight).labels_

    grouped = np.zeros((GROUPS, GROUPS))
    for a in fields:
        for b in fields:
            grouped[label[at[a]], label[at[b]]] += counts[at[a], at[b]]
    members = {k: [f for f in fields if label[at[f]] == k] for k in range(GROUPS)}
    for k, own in members.items():
        print(chr(97 + k), ', '.join(own[:8]))
    with open(folder / 'groups.json', 'w', encoding='utf8') as f:
        json.dump({'group': {f: int(label[at[f]]) for f in fields},
                   'affinity': (grouped / against_chance(grouped)).round(3).tolist(),
                   'made_with': {'numpy': np.__version__, 'scikit-learn': sklearn.__version__}}, f)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]))
