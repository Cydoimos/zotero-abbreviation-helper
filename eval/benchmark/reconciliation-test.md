# Reconciliation log - test set

Step 2 of the labelling process (see GUIDELINES.md): after the blind pass the
detector was run once and every disagreement was re-checked against the paper.
Only the changes below were made. Nothing was changed to flatter the detector:
outputs that are correct and useful but that the rules do not cover (for
example an abbreviation that only ever appears inside a hyphenated compound)
were left counting as false positives.

Entries added here as `undefined` carry `"recon": true`, so glossary recall
can be reported with and without them.

- 10.1016/j.isci.2025.112363: ignore += Cas9  (ignore category the paper's list missed)
- 10.1016/j.xcrm.2024.101849: ignore += mg/L  (ignore category the paper's list missed)
- 10.1016/j.xcrm.2024.101849: ignore += IL-1a  (ignore category the paper's list missed)
- 10.1016/j.xcrm.2024.101849: ignore += IL-1b  (ignore category the paper's list missed)
- 10.1021/acscentsci.5c00939: ignore += nM  (ignore category the paper's list missed)
- 10.1021/acscentsci.5c00939: ignore += 3SA  (ignore category the paper's list missed)
- 10.1021/acscentsci.5c00939: ignore += 6SA  (ignore category the paper's list missed)
- 10.1021/acscentsci.5c00939: ignore += STEMCELL  (ignore category the paper's list missed)
- 10.1038/s42003-024-07383-z: ignore += IIa  (ignore category the paper's list missed)
- 10.1021/acsomega.5c03570: ignore += CCl  (ignore category the paper's list missed)
- 10.3390/polym16233296: ignore += ChiTuBox  (ignore category the paper's list missed)
- 10.1242/bio.062018: ignore += A-D  (ignore category the paper's list missed)
- 10.1371/journal.pcbi.1013471: ignore += C-D  (ignore category the paper's list missed)
- 10.1016/j.isci.2025.112363: undefined += DNA = deoxyribonucleic acid  (standard, used >=2x standalone, never defined; missed by the blind pass)
- 10.1016/j.isci.2025.112363: undefined += RNA = ribonucleic acid  (standard, used >=2x standalone, never defined; missed by the blind pass)
- 10.1016/j.isci.2025.112363: undefined += CRISPR = clustered regularly interspaced short palindromic repeats  (standard, used >=2x standalone, never defined; missed by the blind pass)
- 10.1016/j.isci.2025.112363: undefined += DMSO = dimethyl sulfoxide  (standard, used >=2x standalone, never defined; missed by the blind pass)
- 10.1016/j.isci.2025.112363: undefined += ANOVA = analysis of variance  (standard, used >=2x standalone, never defined; missed by the blind pass)
- 10.1016/j.xcrm.2024.101849: undefined += PCR = polymerase chain reaction  (standard, used >=2x standalone, never defined; missed by the blind pass)
- 10.1038/s44321-025-00298-0: undefined += DMEM = Dulbecco's Modified Eagle Medium  (standard, used >=2x standalone, never defined; missed by the blind pass)
- 10.1098/rsob.230270: undefined += DNA = deoxyribonucleic acid  (standard, used >=2x standalone, never defined; missed by the blind pass)
- 10.1098/rsob.230270: undefined += RNA = ribonucleic acid  (standard, used >=2x standalone, never defined; missed by the blind pass)
- 10.1098/rsob.230270: undefined += EGTA = ethylene glycol tetraacetic acid  (standard, used >=2x standalone, never defined; missed by the blind pass)
- 10.1098/rsob.230270: undefined += SDS-PAGE = sodium dodecyl sulfate polyacrylamide gel electrophoresis  (standard, used >=2x standalone, never defined; missed by the blind pass)
- 10.26508/lsa.202402671: undefined += GFP = green fluorescent protein  (standard, used >=2x standalone, never defined; missed by the blind pass)
- 10.26508/lsa.202402671: undefined += HPLC = high-performance liquid chromatography  (standard, used >=2x standalone, never defined; missed by the blind pass)

- 10.1186/s40168-024-01997-5: rRNA alt += "ribosomal RNA" (same meaning, written with the abbreviation RNA)
- 10.1098/rsob.230270: EGTA alt += the full IUPAC-style name (same compound)
- 10.26508/lsa.202402671: DTT alt += "1,4-dithiothreitol" (same compound)
- scorer: meanings are now compared spacing- and hyphen-blind, because PDF text
  extraction splits and glues words ("bone marrowderived", "deep neural net works");
  the label records the repaired meaning, so reproducing the damaged text counts as correct.

## The glossary drawn from PubMed (December 2026)

The new glossary explains abbreviations the labels had not met: gene and
protein names, which the rules ignore unless the paper spells them out, and
abbreviations a paper uses only once. Each new output was read in the text,
after the glossary and the rules for using it were final.
Those that are right went into `ignore`, not `undefined`, so that finding them
does not raise recall.

Added to `ignore`:

- 10.1002/advs.202414422: P3HT
- 10.1016/j.eclinm.2024.103028: QUADAS
- 10.1016/j.isci.2025.112363: TCM, CRISPR-Cas9, TEMPOL, FSP1, NCBI, mRNA, CNV, hTERT, FITC, HPLC, DTT
- 10.1016/j.xcrm.2024.101849: IL1, STAT3, JAK, PDGF, BMP7, IL1R1, NCBI, FITC, PDGFR, IgG1, qPCR, GEO, UPLC-MS, RNA-Seq, dsDNA, MSigDB
- 10.1021/acscentsci.5c00939: IHC, PD-L1, IL-17, SDSPAGE
- 10.1021/acsomega.5c03570: C-C
- 10.1038/s42003-024-07383-z: RNases, METTL3, AML, FLT3-ITD, WTAP, PDPN, EZH2, OSCC, LAMP1, ALKBH5, GSK3β, USP10, SPOP, HIF1A, SND1, SLC7A11, MEK, CCND1, NEDD8, LDHA, EGFR, PI3K, RIP, SOCS2
- 10.1038/s44321-025-00298-0: MAPK, HMGB1, M-CSF, HEK293T, GEF, GAP, TLR4
- 10.1039/D4SC04871G: EPR, CBS, BDE
- 10.1063/5.0266243: MIMIC, RNN
- 10.1098/rsob.230270: RING, NCBI
- 10.1103/w4p6-b9mp: TiC
- 10.1109/ACCESS.2024.3487851: XML, EPO, GFAP, SVM
- 10.1177/20503121241229847: PRISMA, IFN
- 10.1186/s12859-025-06063-x: KIRC
- 10.1186/s40168-024-01997-5: LC-MS, qPCR, ANOVA, GLP-1
- 10.1242/bio.062018: EGF
- 10.26508/lsa.202402671: GTPase, mTOR, STRING, CDK, GSK3, PKA, SDS-PAGE
- 10.3389/fmicb.2025.1704146: KEGG
- 10.3390/molecules29050999: TNF-α, HIV-1
- 10.48550/arXiv.2510.07489: GenAI, IEEE

Wrong, and left counting as false positives: MDA (malondialdehyde; the cell line
MDA-MB-231), CUB (codon usage bias; the CUB domain), IOP (intraocular pressure;
IOP Publishing), IDR (intrinsically disordered region; irreproducible discovery
rate) and NAc (nucleus accumbens; the end of O-GlcNAc). Wrong too, but already in
`ignore` and so not counted: OCT (optical coherence tomography; the embedding
medium) and US (ultrasound; United States).

A first reading was done before the last changes to the glossary (a plural counted
with its singular, abbreviations used once, compounds the paper defines in parts,
letter sequences, words in capitals only for stress). Those came from the dev papers
and the test pages, not from this list; the errors found here were left as they are.

In all, the PubMed glossary gives 259 meanings in the test papers, of which 8 are
wrong (these seven, and one of the 61 that are labelled).
