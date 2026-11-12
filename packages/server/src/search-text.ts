// Matching what people type in English or Arabic: lower case, spaces squeezed, Arabic diacritics and tatweel dropped,
// and the letter forms people mix up joined (أ إ آ -> ا, ة -> ه, ى -> ي). The same is done to the column in SQL
// (normSql), so "منظف الزجاج" finds "مُنظّف الزجاج" and "Glass" finds "glass".

const DIACRITICS = /[ً-ْٰـ]/g;

export function normalizeSearch(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(DIACRITICS, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim();
}

/** A column (or expression) made comparable with normalizeSearch() in SQL */
export const normSql = (column: string) =>
  `translate(regexp_replace(lower(COALESCE(${column}, '')), '[ً-ْٰـ]', '', 'g'), 'أإآةى', 'اااهي')`;

/** A LIKE pattern for the normalized words (%, _ and \ taken literally) */
export const likePattern = (normalized: string) => `%${normalized.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
