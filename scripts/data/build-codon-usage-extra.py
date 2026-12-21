#!/usr/bin/env python3
"""Fetch extra host codon-usage tables from the Kazusa Codon Usage Database (Nakamura et al. 2000).
Writes src/data/codon-usage-extra.json in the same shape as codon-usage.json.
Usage: python3 scripts/data/build-codon-usage-extra.py"""
import json, re, sys, urllib.request

SPECIES = {  # key: (taxid, label)
    'dmelanogaster': (7227, 'Drosophila melanogaster (S2 / fly)'),
    'mouse': (10090, 'Mus musculus (mouse)'),
    'cho': (10029, 'Cricetulus griseus (CHO)'),
    'pichia': (4922, 'Komagataella pastoris (Pichia pastoris)'),
    'bsubtilis': (1423, 'Bacillus subtilis'),
    'athaliana': (3702, 'Arabidopsis thaliana'),
    'celegans': (6239, 'Caenorhabditis elegans'),
    'zebrafish': (7955, 'Danio rerio (zebrafish)'),
    'xenopus': (8355, 'Xenopus laevis'),
    'spombe': (4896, 'Schizosaccharomyces pombe'),
    'tobacco': (4097, 'Nicotiana tabacum'),
}
ROW = re.compile(r'([ACGU]{3})\s+(\S)\s+([\d.]+)\s+([\d.]+)\s+\(\s*(\d+)\)')

def fetch(taxid):
    url = f'https://www.kazusa.or.jp/codon/cgi-bin/showcodon.cgi?species={taxid}&aa=1&style=N'
    html = urllib.request.urlopen(url, timeout=60).read().decode('latin-1')
    title = re.search(r'<STRONG>(.*?)</STRONG>', html, re.S).group(1)
    table = {}
    for codon, aa, frac, freq, n in ROW.findall(html):
        table[codon.replace('U', 'T')] = {'aa': aa, 'fraction': float(frac), 'frequencyPerThousand': float(freq)}
    assert len(table) == 64, (taxid, len(table))
    return re.sub(r'<[^>]+>', '', title).strip(), table

out = {'_source': 'Kazusa DNA Research Institute Codon Usage Database (Nakamura et al. 2000, Nucleic Acids Res 28:292), fetched by scripts/data/build-codon-usage-extra.py', 'labels': {}, 'headers': {}, 'tables': {}}
for key, (taxid, label) in SPECIES.items():
    header, table = fetch(taxid)
    out['labels'][key] = label; out['headers'][key] = header; out['tables'][key] = table
    print(key, header, file=sys.stderr)
json.dump(out, open('src/data/codon-usage-extra.json', 'w'), indent=1)
