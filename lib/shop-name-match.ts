/**
 * Tabelog and Google often write the same shop differently: "ゼンカフェ" and
 * "ZEN CAFE", or "恵泉" and "惠泉". These helpers compare names by spelling and,
 * when that fails, by how they sound.
 */

// Words many shops share say nothing about which shop it is
const COMMON_WORDS =
  /らめん|れすとらん|restaurant|かふぇ|cafe|本店|支店|焼肉|居酒屋|食堂|珈琲|こひ|coffee|すし|鮨|寿司|そば|蕎麦|うどん|ばあ|bar|ぱん|中華|料理|日本|専門店|店|the/g;
const COMMON_KANJI = new Set(
  "店本町通屋酒場食堂料理焼肉鳥寿司鮨麺家中華日洋和菓子工房専門館亭"
);

const KANA =
  "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽゔぁぃぅぇぉ";
const ROMAJI =
  "a i u e o ka ki ku ke ko sa shi su se so ta chi tsu te to na ni nu ne no ha hi fu he ho ma mi mu me mo ya yu yo ra ri ru re ro wa o n ga gi gu ge go za ji zu ze zo da ji zu de do ba bi bu be bo pa pi pu pe po vu a i u e o".split(
    " "
  );
const KANA_TO_ROMAJI = new Map(
  [...KANA].map((kana, index) => [kana, ROMAJI[index]!])
);

/** Lower case, no accents or symbols, katakana as hiragana. */
function normalize(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .replace(/[ァ-ヶ]/g, (char) =>
      String.fromCharCode(char.charCodeAt(0) - 0x60)
    )
    .replace(/[^0-9a-zぁ-ゖ一-龥々〆]/g, "");
}

function longestCommonPart(a: string, b: string) {
  let best = { length: 0, startA: 0, startB: 0 };
  let previous = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const current = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      if (a[i - 1] !== b[j - 1]) continue;
      const length = previous[j - 1]! + 1;
      current[j] = length;
      if (length > best.length) {
        best = { length, startA: i - length, startB: j - length };
      }
    }
    previous = current;
  }
  return best;
}

/** Ratcliff/Obershelp: 1 for equal strings, 0 when nothing is shared. */
function getSimilarity(a: string, b: string): number {
  const countShared = (x: string, y: string): number => {
    const { length, startA, startB } = longestCommonPart(x, y);
    if (!length) return 0;
    return (
      length +
      countShared(x.slice(0, startA), y.slice(0, startB)) +
      countShared(x.slice(startA + length), y.slice(startB + length))
    );
  };
  const total = a.length + b.length;
  return total ? (2 * countShared(a, b)) / total : 1;
}

export function getNameSimilarity(a: string, b: string): number {
  return getSimilarity(normalize(a), normalize(b));
}

function includesEither(a: string, b: string): boolean {
  return a.includes(b) || b.includes(a);
}

/** The two names share a distinctive part. */
export function isSpelledAlike(nameA: string, nameB: string): boolean {
  const a = normalize(nameA);
  const b = normalize(nameB);
  if (!a || !b) return false;
  if (includesEither(a, b)) return a === b || Math.min(a.length, b.length) >= 2;

  const x = a.replace(COMMON_WORDS, "") || a;
  const y = b.replace(COMMON_WORDS, "") || b;
  const shortest = Math.min(x.length, y.length);
  if (shortest >= 2 && includesEither(x, y)) return true;
  const { length } = longestCommonPart(x, y);
  return (length >= 3 && length >= shortest / 2) || getSimilarity(x, y) >= 0.6;
}

function toRomaji(name: string): string {
  return normalize(name)
    .replace(/っ/g, "")
    .replace(/(.)([ゃゅょ])/g, (pair, kana: string, small: string) => {
      const base = KANA_TO_ROMAJI.get(kana);
      if (!base) return pair;
      const vowel = { ゃ: "a", ゅ: "u", ょ: "o" }[small];
      const consonant = base.slice(0, -1);
      return `${consonant}${/^(?:sh|ch|j)$/.test(consonant) ? "" : "y"}${vowel}`;
    })
    .replace(/(.)([ぁぃぅぇぉ])/g, (pair, kana: string, small: string) => {
      const base = KANA_TO_ROMAJI.get(kana);
      if (!base || base.length < 2) return pair;
      return `${base.slice(0, -1)}${KANA_TO_ROMAJI.get(small)}`;
    })
    .replace(/[ぁ-ゖ]/g, (kana) => KANA_TO_ROMAJI.get(kana) ?? "");
}

// Letters that end up as the same sound once written in kana
const MERGED_SOUNDS: [RegExp, string][] = [
  [/sh/g, "s"],
  [/ch/g, "k"],
  [/ts/g, "t"],
  [/ph/g, "f"],
  [/th/g, "s"],
  [/ck|qu|c|q/g, "k"],
  [/x/g, "ks"],
  [/l/g, "r"],
  [/v/g, "b"],
  [/j/g, "z"],
  [/f/g, "h"],
  [/dz/g, "z"],
  [/[ywh]/g, ""],
];

/** Consonants only, because vowels differ most between spellings. */
function toConsonants(romaji: string): string {
  const merged = MERGED_SOUNDS.reduce(
    (text, [pattern, sound]) => text.replace(pattern, sound),
    romaji.replace(/[一-龥々〆]/g, "")
  );
  return merged.replace(/[aeiou]/g, "").replace(/(.)\1+/g, "$1");
}

function splitName(name: string): string[] {
  const parts = name
    .normalize("NFKC")
    .split(/[\s()（）・/／|｜\-–—&＆,、「」『』【】[\]]+/)
    .filter(Boolean);
  return [name, ...parts];
}

function getDistinctiveKanji(name: string): string[] {
  const kanji = name.normalize("NFKC").match(/[一-龥々〆]/g) ?? [];
  return [...new Set(kanji)].filter((char) => !COMMON_KANJI.has(char));
}

/** Looser than spelling, so use it only for places at the same spot. */
export function isPronouncedAlike(nameA: string, nameB: string): boolean {
  const kanjiB = getDistinctiveKanji(nameB);
  const shared = getDistinctiveKanji(nameA).filter((char) =>
    kanjiB.includes(char)
  );
  if (shared.length >= 2) return true;

  return splitName(nameA).some((partA) =>
    splitName(nameB).some((partB) => {
      const a = toRomaji(partA);
      const b = toRomaji(partB);
      if (Math.min(a.length, b.length) < 3) return false;
      if (getSimilarity(a, b) >= 0.72) return true;

      const x = toConsonants(a);
      const y = toConsonants(b);
      return (
        Math.min(x.length, y.length) >= 3 &&
        (includesEither(x, y) || getSimilarity(x, y) >= 0.68)
      );
    })
  );
}
