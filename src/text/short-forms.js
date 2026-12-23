/*
 * How short forms are written: what can be one at all, its singular and plural,
 * and which spellings are the same one (IL-6 and IL6, TNF-α and TNFalpha).
 */

// Bracket contents that are references to the paper itself, not short forms.
var NOT_SHORT_FORMS = new Set(['fig', 'figs', 'figure', 'figures', 'table', 'tables', 'eq',
    'eqs', 'equation', 'ref', 'refs', 'see', 'eg', 'ie', 'cf', 'vs', 'and', 'or', 'the', 'of',
    'in', 'on', 'to', 'is', 'it', 'as', 'at', 'by', 'an', 'be', 'we', 'no', 'not', 'yes',
    'top', 'left', 'right', 'bottom', 'middle', 'inset', 'insets', 'panel', 'step', 'lane',
    'lanes', 'movie', 'video', 'appendix', 'note', 'data', 'text', 'online', 'print']);

// Units and other measures written in brackets after what they measure.
var UNITS = new Set(['mM', 'nM', 'pM', 'fM', 'uM', 'μM', 'µM', 'mg', 'ng', 'pg', 'kg', 'μg', 'µg',
    'mL', 'ml', 'μL', 'µL', 'μl', 'nL', 'nm', 'μm', 'µm', 'mm', 'cm', 'km', 'kDa', 'Da', 'kD',
    'MDa', 'GDa', 'min', 'h', 'hr', 'hrs', 's', 'ms', 'μs', 'ns', 'ps', 'Hz', 'kHz', 'MHz',
    'GHz', 'rpm', 'ppm', 'ppb', 'pH', 'mV', 'kV', 'eV', 'keV', 'MeV', 'mA', 'nA', 'pA', 'mW',
    'kW', 'Gy', 'mGy', 'Sv', 'kb', 'Mb', 'Gb', 'bp', 'nt', 'aa', 'MPa', 'GPa', 'kPa', 'Pa',
    'bar', 'mbar', 'atm', 'Torr', 'cps', 'au', 'AU', 'OD', 'RCF', 'xg', 'wt', 'vol', 'mol',
    'mmol', 'μmol', 'nmol', 'pmol', 'IU', 'U', 'K', 'J', 'kJ', 'kcal', 'cal', 'W', 'N']);

// Long forms that are measurement units are never the answer either, but
// "bp", "nt" and "aa" are real abbreviations when a paper defines them.
var DEFINABLE_UNITS = new Set(['bp', 'nt', 'aa', 'kb', 'Mb', 'Gb', 'au', 'AU', 'OD', 'RCF']);

var ROMAN_NUMERAL = /^(?:i{1,3}|iv|vi{0,3}|ix|xi{0,2})$/i;

// The signs papers and PDFs use for a hyphen: hyphen, non-breaking hyphen,
// figure, en and em dash, minus. In a character class, after the plain one.
var HYPHENS = '\\-\u2010\u2011\u2012\u2013\u2014\u2212';

// What a word on the page is made of: letters and digits of any script
// ("Müller", "β-actin", "∆G"), and what joins the parts of a short form
// ("IL-6", "RAW264.7", "CD4/CD8"). In a character class.
var WORD_SIGNS = '\\p{L}\\p{M}\\p{N}\u2206' + HYPHENS + '\u22c5\u00b7./';

/** One spelling for signs that look alike: every hyphen, every prime, µ and μ, ß for β, ∆ and Δ. */
function plainSigns(s) {
    return fixCharacters(s).replace(/[\u2010-\u2014\u2212]/g, '-').replace(/[\u2019\u2032]/g, "'")
        .replace(/\u00b5/g, '\u03bc').replace(/\u00df/g, '\u03b2').replace(/\u2206/g, '\u0394');
}

/**
 * The glossary's one spelling of a short form: TNF-α, TNFα and TNF-alpha are
 * TNFalpha, IL-6 and IL6 are IL6. A hyphen between letters stays: C-G is not CG.
 */
function glossaryKey(sf) {
    return plainSigns(sf).replace(/[\u0370-\u03ff]/gu, c => GREEK_NAMES[c.toLowerCase()] || c)
        .replace(HYPHEN_IN_KEY, '');
}

var HYPHEN_IN_KEY = new RegExp("(?<=[\\d'])-|-(?=\\d|" + Object.values(GREEK_NAMES).join('|') + ')', 'g');

/** "EVs" -> "EV"; "" when the final s is part of the short form. */
function singularShortForm(abbr) {
    if (!abbr || abbr.length < 3 || !abbr.endsWith('s')) return '';
    const base = abbr.slice(0, -1);
    // A lowercase plural s after a capital is the common pattern: EVs, NPs.
    if (/\p{Lu}[\p{L}\d]*$/u.test(base) && /\p{Lu}/u.test(base.slice(-2))) return base;
    if (/\p{Lu}/u.test(base) && /\d$/.test(base)) return base;          // GLUT4s
    if (DEFINABLE_UNITS.has(base)) return base;                            // bps, nts
    return '';
}

/** One key for the singular and plural and for every spelling: EVs is EV, and IL-6 is IL6 (see glossaryKey). */
function shortFormKey(sf) { return glossaryKey(singularShortForm(sf) || sf); }

function sameShortForm(a, b) { return shortFormKey(a) === shortFormKey(b); }

/**
 * The plurals of a short form. All in capitals ("LNPS", in a heading) only
 * from three letters on: SDS is not the plural of SD, nor EMS that of EM; and
 * not where that is a name of its own: AIDS is not the plural of AID.
 */
function pluralShortForms(abbr, isName) {
    if (!abbr || singularShortForm(abbr) || abbr.endsWith('s')) return [];
    return abbr.length > 2 && !(isName && isName(abbr + 'S')) ? [abbr + 's', abbr + 'S'] : [abbr + 's'];
}

/**
 * Could this token be a short form at all? Only the shape is judged here;
 * whether it is one depends on its long form aligning with it.
 *
 * @param {string} sf
 * @param {boolean} [inList] true for entries of an explicit abbreviation list,
 *   which may define ordinary lowercase forms ("aa, amino acid").
 */
function looksLikeShortForm(sf, inList) {
    if (!sf || sf.length < 2 || sf.length > 20) return false;
    // An ampersand joins capitals ("H&E", "R & D"); the rest is not a short form.
    if (/^\p{Lu}{1,3}(?:&| & )\p{Lu}{1,3}$/u.test(sf)) return true;
    if (/[=<>±×≈~@#$%&*{}|\\+]/.test(sf)) return false;
    if (!/^[\p{L}\p{N}]/u.test(sf) || !/[\p{L}\p{N}]$/u.test(sf)) return false;
    const tokens = sf.split(' ');
    // "Pol II", "Chr III", "GSDM D" - never a phrase or a version ("Dfam 2.0").
    if (tokens.length > 2 || (tokens.length === 2 && (tokens[1].length > 4 || tokens[1].includes('.')))) return false;
    // Only lowercase or Title-case tokens can be ordinary words: "AT" is
    // antiterminator and "OR" odds ratio, but "(at)", "(Fig)" and "(Top)" are not.
    if (/\p{Ll}/u.test(tokens[0]) && NOT_SHORT_FORMS.has(tokens[0].replace(/\.$/, '').toLowerCase())) return false;
    // The first word of a two-word short form is itself short-form-like
    // ("Pol II", "LSM 900"), not a quantity or a word ("10 mL", "dataset I").
    if (tokens.length === 2 && !looksLikeShortForm(tokens[0])) return false;
    if (/[,:;]/.test(sf)) return false;
    if (/^\p{Ll}\/\p{Ll}$/u.test(sf)) return false;                            // v/v, w/v
    if (/[\u0370-\u03ff]\p{Ll}{3}/u.test(sf)) return false;                    // αexp: a subscript
    if ((sf.match(/\p{Ll}{4,}/gu) || []).length >= 2) return false;           // GeneiFPKMmale: a variable
    if (ROMAN_NUMERAL.test(sf)) return false;
    if (UNITS.has(sf) && !DEFINABLE_UNITS.has(sf)) return false;
    const letters = (sf.match(/\p{L}/gu) || []).length;
    const alnum = (sf.match(/[\p{L}\p{N}]/gu) || []).length;
    if (letters < 1 || alnum < 2) return false;
    if (/^\d/.test(sf) && /^\d+(?:[.,]\d+)*[a-z]?$/.test(sf)) return false;   // 2019, 3.5, 12a
    const digits = (sf.match(/\d/g) || []).length;
    if (digits >= 4 && digits > letters) return false;                       // sc-17839: a catalogue number
    const upper = (sf.match(/\p{Lu}/gu) || []).length;
    const digit = /\d/.test(sf);
    const greek = /[\u0370-\u03ff]/.test(sf);
    if (upper >= 2) return true;                                   // DNA, PolyIC, iNANO
    if (upper === 1) {
        // One capital: fine when short, mixed with digits or Greek, or when the
        // capital is not the first letter (dCas9, polyUb). A longer Title-case
        // token is an ordinary word ("Methods", "Insets").
        return letters <= 4 || digit || greek || !/^\p{Lu}/u.test(sf);
    }
    // No capitals: "bp", "nt", "p53"; longer lowercase only in explicit lists.
    if (digit || greek) return letters <= 6;
    if (inList) return letters <= 6;
    return letters <= 2 || DEFINABLE_UNITS.has(sf.replace(/s$/, ''));
}
