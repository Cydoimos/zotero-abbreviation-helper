/*
 * The meanings of the paper in use, and which of them belongs to a word on the
 * page: the short form itself, another spelling of it, or a compound that holds
 * it ("PDAC-looking").
 */

Object.assign(AbbreviationHelper, {
    activeHoverItemID: null,
    activeHoverMap: new Map(),
    // The same meanings by the key all spellings share (see _indexByKey).
    _entriesByKey: new Map(),
    // The short forms in it that hold a space or a sign (see _findSignedForms).
    _signedForms: [],
    // Grows with every change, so a tooltip knows it is out of date (see _hoverSignature).
    _mapGeneration: 0,

    // Endings that can be worked into the meaning of a short form: "EV-specific"
    // is explained as "specific to extracellular vesicles". X stands for the
    // meaning. With any other ending, the short form alone is explained (see
    // _partsOf), so nothing is missed when one is not in this list.
    HOVER_SUFFIXES: {
        specific: 'specific to X', mediated: 'mediated by X', dependent: 'dependent on X',
        independent: 'independent of X', induced: 'induced by X', responsive: 'responsive to X',
        associated: 'associated with X', related: 'related to X', derived: 'derived from X',
        targeted: 'X-targeted', targeting: 'targeting X', expressing: 'expressing X',
        positive: 'X-positive', negative: 'X-negative', binding: 'binding X', bound: 'bound to X',
        deficient: 'deficient in X', enriched: 'enriched in X', depleted: 'depleted of X'
    },

    // Compounds that only look like they hold a short form: MDA-MB is a family
    // of cell lines, and "US-based" is not about ultrasound.
    NOT_COMPOUNDS: /^(?:ab-initio$|us-(?:based|made|fda)\b|mda-mb\b)/i,

    // Names that stand for no words, so no glossary knows them, and that would
    // otherwise be explained by their first part: cell lines (CT-26 is not about
    // tomography) and a few compounds.
    OTHER_NAMES: new Set(('CT-26 HT-22 HT-29 HT-1080 MC-38 BV-2 BT-20 BT-474 BT-549 ES-2 RT-4 LN-18 LN-229 SK-BR SK-MEL SK-OV SK-N '
        + 'SH-SY5Y HL-60 EL-4 GL-261 TC-1 KG-1 MV-4 SW-480 SW-620 DU-145 HCT-15 HCT-116 PC-3 PC-9 PC-12 LL-37 PA-1 '
        + 'TS-1 MS-275 PS-341 PI-103 GM-1 GM-3').split(' ')),

    // The note detection appends to every meaning the paper does not confirm:
    // "... (common term; no definition found in this paper)".
    NOTE_RE: /^(.*?)\s+\(((?:probable meaning|possible meanings from|from another paper|from \d+ other papers|common term|common possible meanings|usual meaning)[^()]*)\)$/,

    _setActiveHoverPairs(itemID, pairs) {
        // A tooltip still showing another paper's meaning goes (after a quick
        // tab switch, the pointer may not have moved since).
        if (itemID !== this.activeHoverItemID && this.hoverPinnedDoc) this._forgetHover(this.hoverPinnedDoc);
        this.activeHoverItemID = itemID;
        this.activeHoverMap = this._buildHoverMap(pairs || []);
        this._entriesByKey = this._indexByKey(this.activeHoverMap);
        this._signedForms = this._findSignedForms(this.activeHoverMap);
        // The meanings changed, so the next mouse move redraws the tooltip.
        this._mapGeneration++;
    },

    /**
     * Index a paper's meanings by every spelling a reader may hover. Each
     * value is { abbr, term, certainty }: the short form as detected (what
     * "Ignore an Abbreviation…" offers), the meaning, and how sure it is.
     */
    _buildHoverMap(pairs) {
        const map = new Map();
        const entries = [];
        for (const pair of pairs || []) {
            const abbr = String((pair && pair.abbr) || '').trim();
            const term = String((pair && pair.term) || '').trim();
            if (abbr && term) entries.push({ abbr, term, certainty: pair.certainty || 'defined' });
        }
        // Every short form exactly as detected goes in first, so a variant
        // made from one entry can never replace another entry of the paper:
        // the "Ab" variant of "Aβ" must not overwrite "Ab = antibody".
        for (const e of entries) map.set(e.abbr, e);
        const addVariant = (key, e) => {
            if (key && !map.has(key)) map.set(key, e);
        };
        const dicts = this.dictionaries || {};
        for (const e of entries) {
            // Spellings PDF text extraction produces.
            addVariant(e.abbr.replace(/β/g, 'b').replace(/Β/g, 'B'), e);
            addVariant(plainSigns(e.abbr), e);
            // Papers define one number and use both: "extracellular vesicles
            // (EVs)" then "EV", or "extracellular vesicle (EV)" then "EVs".
            const singular = singularShortForm(e.abbr) || e.abbr;
            addVariant(singular, e);
            for (const plural of pluralShortForms(singular, p => isNameOfItsOwn(p, singular, dicts))) addVariant(plural, e);
        }
        return map;
    },

    /**
     * The same entries by the key all spellings of a short form share, so that
     * IL6 is explained where the paper defines IL-6, and TNFα where it defines
     * TNF-α. Null where two entries share a key: only the exact spelling tells
     * them apart then.
     */
    _indexByKey(map) {
        const byKey = new Map();
        for (const entry of map.values()) {
            const key = shortFormKey(entry.abbr), other = byKey.get(key);
            byKey.set(key, other === undefined || other === entry || other && other.term === entry.term ? entry : null);
        }
        return byKey;
    },

    /**
     * The short forms a single word on the page cannot hold, because of a
     * space or a sign in them ("Pol II", "3'UTR", "H&E"), each with the
     * pattern that finds it in the text (see _wordAtPoint).
     */
    _findSignedForms(map) {
        const forms = [], inOneWord = new RegExp('^[' + WORD_SIGNS + ']+$', 'u');
        for (const key of map.keys()) {
            if (inOneWord.test(key)) continue;
            const pattern = signPattern(key).replace(/\s+/g, '\\s+');
            forms.push({ key, re: new RegExp('(?<![\\p{L}\\p{N}])' + pattern + '(?![\\p{L}\\p{N}])', 'gu') });
        }
        return forms;
    },

    /**
     * A hovered word without the brackets, quotes, punctuation and dashes
     * around it ("(EVs).", the "EV-" of "EV- and exosome-derived").
     */
    _trimToken(word) {
        return String(word || '').trim()
            .replace(/^[\s([{<"'“‘\-‐‑‒–—−]+/, '')
            .replace(/[\s)\]}>"'”’.,;:\-‐‑‒–—−]+$/, '');
    },

    /**
     * The meaning of a hovered word in the paper on screen, as a hover-map
     * entry { abbr, term, certainty }, or null. A compound is explained by the
     * short form in it ("PDAC-looking" by PDAC): the entry then also has
     * `part`, that short form as written, since the meaning is not the whole
     * word's.
     */
    _lookupHover(word) {
        const whole = this._lookupWhole(word);
        if (whole) return whole;
        const part = this._partsOf(this._trimToken(word)).find(p => p.entry);
        return part ? Object.assign({ part: part.text }, part.entry) : null;
    },

    /** The entry for exactly this short form, in any of its spellings. */
    _entryFor(shortForm) {
        const map = this.activeHoverMap;
        for (const v of [shortForm, plainSigns(shortForm), shortForm.replace(/β/g, 'b').replace(/Β/g, 'B')]) {
            if (map.has(v)) return map.get(v);
        }
        return this._entriesByKey.get(shortFormKey(shortForm)) || null;
    },

    /**
     * The meaning of a word as a whole: the short form itself, "anti-X",
     * "non-X", and X with one of HOVER_SUFFIXES, reworded to say so.
     */
    _lookupWhole(word) {
        const cleaned = this._trimToken(word);
        if (!cleaned || !this.activeHoverMap || !this.activeHoverMap.size) return null;
        const direct = this._entryFor(cleaned);
        if (direct) return direct;

        const plain = plainSigns(cleaned);
        const prefix = /^(anti|non)-(.+)$/i.exec(plain);
        const prefixed = prefix && this._entryFor(prefix[2]);
        if (prefixed) {
            const lead = prefix[1].toLowerCase() === 'anti' ? 'anti–' : 'non-';
            return this._affixed(prefixed, m => lead + m);
        }
        const suffix = /^(.+)-([A-Za-z]+)$/.exec(plain);
        const pattern = suffix && own(this.HOVER_SUFFIXES, suffix[2].toLowerCase());
        const suffixed = pattern && this._entryFor(suffix[1]);
        if (suffixed) return this._affixed(suffixed, m => pattern.replace('X', () => m));
        return null;
    },

    /**
     * The names inside a compound word, from left to right, each { text,
     * start, end, entry }: PDAC in "PDAC-looking", EGFR and TKI in "EGFR-TKI".
     * Where several short forms begin, the longest counts ("SARS-CoV-2" rather
     * than SARS). Names without a meaning (`entry` null: MeCP2 in "KRAB-MeCP2")
     * are listed too, so that they are not explained by their neighbour. Empty
     * when nothing in the word has a meaning, and for a web address.
     */
    _partsOf(word) {
        const map = this.activeHoverMap;
        if (!word || !map || !map.size || word.length > 100 || word.includes('//')
            || this.NOT_COMPOUNDS.test(plainSigns(word))) return [];
        const pieces = [...word.matchAll(new RegExp('[^' + HYPHENS + '⋅·./]+', 'gu'))];
        if (pieces.length < 2) return [];
        const run = (i, j, entry) => {
            const start = pieces[i].index, end = pieces[j].index + pieces[j][0].length;
            return { text: word.slice(start, end), start, end, entry };
        };
        const meaningOf = (i, j) => {
            const entry = this._entryFor(run(i, j).text);
            return entry && !this._isOtherName(word, pieces, i, j, entry) ? entry : null;
        };
        const parts = [];
        // HLA-DRB1 and MT-ND5 are one name.
        const oneName = /^(?:HLA|MT|H2)-/.test(plainSigns(word));
        for (let i = 0; i < pieces.length; i++) {
            let j = pieces.length - 1, entry = null;
            while (j >= i && !(entry = meaningOf(i, j))) j--;
            if (entry) {
                parts.push(run(i, j, entry));
                i = j;
            } else if (this._entryFor(pieces[i][0])) {
                // The PD of PD-1: neither PD nor a neighbour explains it.
                if (i + 1 < pieces.length && !meaningOf(i + 1, i + 1)) parts.push(run(i, ++i, null));
            } else if (!oneName && this._isNamePiece(pieces[i][0])) {
                parts.push(run(i, i, null));
            }
        }
        return parts.some(p => p.entry) ? parts : [];
    },

    /** Is a piece of a compound a name (KRAS, MeCP2, tRFP), not a word, a number or a mutation (T790M)? */
    _isNamePiece(piece) {
        return piece.length > 2 && /^\p{L}/u.test(piece) && !ROMAN_NUMERAL.test(piece)
            && /\p{Lu}.*[\p{Lu}\d]|\d.*\p{Lu}/u.test(piece)
            && !/^\p{Lu}{6,}$|^\p{Lu}\d+\p{Lu}$/u.test(piece) && !/^(?:alpha|beta|gamma|delta|kappa)\d*$/i.test(piece);
    },

    /**
     * Is a short form inside a compound (pieces i to j of the word) really
     * part of another name? Yes for OTHER_NAMES and for a longer form the
     * glossaries know by another meaning (PD-1, where PD is Parkinson's disease).
     * Two letters tied to a long number are a catalogue or cell-line name
     * (SB-431542), and tied to a short one or to a single letter they count
     * only where the paper itself defines them ("NP-1").
     */
    _isOtherName(word, pieces, i, j, entry) {
        const at = k => pieces[k] ? pieces[k][0] : '';
        const end = k => pieces[k].index + at(k).length;
        // The part with its neighbours, where a hyphen joins them.
        const joined = (a, b) => at(a) && at(b) && !/[/⋅·.]/.test(word.slice(end(a), pieces[a + 1].index)
            + word.slice(end(b - 1), pieces[b].index)) ? plainSigns(word.slice(pieces[a].index, end(b))) : '';
        const longer = [joined(i, j + 1), joined(i - 1, j)];
        if (longer.some(name => this.OTHER_NAMES.has(name))) return true;

        const known = longer.map(name => name ? this._glossaryMeanings(name) : []).find(m => m.length);
        if (known) {
            // It agrees when it starts out the same (interleukins, interleukin
            // 6) or shares most words; or if all that is known of it spells
            // the short form (RNA sequencing).
            const words = term => term.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
            const meaning = words(this._splitNote(entry.term).meaning);
            const first = (meaning[0] || '').length >= 4 ? meaning[0].replace(/s$/, '') : null;
            const spells = term => term.split(/[\s-]/).includes(entry.abbr);
            return !known.every(spells) && !known.some(term => !spells(term) && ((first && flatten(term).includes(first))
                || meaning.filter(w => words(term).includes(w)).length > meaning.length / 2));
        }
        if (!/^\p{Lu}\p{L}$/u.test(word.slice(pieces[i].index, end(j))) || entry.abbr === 'UV') return false;
        const codes = longer.map((name, after) => name && at(after ? i - 1 : j + 1));
        return codes.some(c => /^\d{3,}/.test(c)
            || (!/^(?:defined|user)$/.test(entry.certainty) && /^(?:\p{L}|\d+\p{L}{0,2}|alpha|beta|gamma|delta)$/iu.test(c)));
    },

    /**
     * The meanings the glossaries give a name. In a numbered series of which
     * they know three members or more, an unknown one (CD-45) has those of the
     * others (CD-1, CD-3, CD-4).
     */
    _glossaryMeanings(name) {
        const meanings = n => glossaryMeanings(n, this.dictionaries || {});
        const itsOwn = meanings(name), series = /^(.*-)\d+\p{L}?$/u.exec(name);
        if (itsOwn.length || !series) return itsOwn;
        const members = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => meanings(series[1] + n)).filter(m => m.length);
        return members.length >= 3 ? members.flat() : [];
    },

    /**
     * An entry reworded for an affixed form. The note on where the meaning
     * comes from stays at the end, where the tooltip looks for it.
     */
    _affixed(entry, reword) {
        const { meaning, note } = this._splitNote(entry.term);
        return { abbr: entry.abbr, term: reword(meaning) + (note ? ' (' + note + ')' : ''), certainty: entry.certainty };
    },

    /** A meaning and the note on where it comes from ('' when it has none). */
    _splitNote(term) {
        const text = String(term || '');
        const m = this.NOTE_RE.exec(text);
        return m ? { meaning: m[1], note: m[2] } : { meaning: text, note: '' };
    },

    /**
     * The meaning to show and the line under it saying where it comes from:
     * the note, when there is one; otherwise the user's own definition or one
     * the paper gives.
     */
    _meaningAndOrigin(term, certainty) {
        if (certainty === 'user') return { meaning: String(term || ''), origin: 'Your own definition' };
        const { meaning, note } = this._splitNote(term);
        if (note) return { meaning, origin: note.charAt(0).toUpperCase() + note.slice(1) };
        return { meaning, origin: 'Defined in this paper' };
    }
});
