// window.VinylRomanize(text) -> romanized string, or null if nothing to convert.
// Also null while VinylRomanize.enabled is false (the default); lyrics.js sets it
// from the "Romanize" button, so every caller follows that one setting.
// Covers Devanagari, Bengali, Gurmukhi, Tamil, Telugu, Hangul, kana, Cyrillic, Greek.
// Kanji and Chinese characters need dictionaries, so they are left unchanged.
(function (root) {
  "use strict";

  const words = (s) => s.split(" ");
  const table = (chars, roman) => {
    const out = words(roman);
    const map = {};
    [...chars].forEach((c, i) => { map[c] = out[i] === "-" ? "" : out[i]; });
    return map;
  };

  // ---------- Indic scripts ----------
  // The Unicode blocks share one layout, so letters are keyed by block offset.
  const CONS = words("k kh g gh ng ch chh j jh ny t th d dh n t th d dh n n p ph b bh m y r r l l zh v sh sh s h");
  const VOWELS = {
    0x05: "a", 0x06: "aa", 0x07: "i", 0x08: "ee", 0x09: "u", 0x0a: "oo", 0x0b: "ri",
    0x0d: "e", 0x0e: "e", 0x0f: "e", 0x10: "ai", 0x11: "o", 0x12: "o", 0x13: "o", 0x14: "au",
  };
  const SIGNS = {
    0x3e: "aa", 0x3f: "i", 0x40: "ee", 0x41: "u", 0x42: "oo", 0x43: "ri", 0x45: "e",
    0x46: "e", 0x47: "e", 0x48: "ai", 0x49: "o", 0x4a: "o", 0x4b: "o", 0x4c: "au", 0x57: "au",
  };
  const NUKTA = {
    deva: { k: "q", j: "z", ph: "f" },
    beng: { d: "r", dh: "rh", y: "y", j: "y" },
    guru: { s: "sh", j: "z", ph: "f" },
  };
  // Common words whose everyday spelling differs from the letter-by-letter one.
  const HINDI_WORDS = { "में": "mein", "यह": "yeh", "वह": "woh", "ये": "ye", "वो": "wo" };

  function parseIndic(word, script, base) {
    const units = []; // {c: consonant, v: vowel, inherent, virama, nasal, tail}
    const inherent = script === "beng" ? "o" : "a";
    let geminate = false;
    for (const ch of word) {
      const off = ch.codePointAt(0) - base;
      const last = units[units.length - 1];
      if (off >= 0x15 && off <= 0x39) {
        let c = CONS[off - 0x15];
        if (script === "beng") c = { 0x2f: "j", 0x35: "b", 0x38: "sh" }[off] || c;
        units.push({ c, off, v: inherent, inherent: true, geminate });
        geminate = false;
      } else if (script === "beng" && off === 0x70) { // Assamese ra
        units.push({ c: "r", off: 0x30, v: inherent, inherent: true });
      } else if (off in VOWELS) {
        units.push({ c: "", v: VOWELS[off] });
      } else if (off in SIGNS && last) {
        // A vowel sign on a Gurmukhi carrier replaces the carrier's vowel.
        last.v = SIGNS[off];
        last.inherent = false;
      } else if (off === 0x4d && last) {
        last.v = "";
        last.inherent = false;
        last.virama = true;
      } else if (off === 0x3c && last) {
        last.c = (NUKTA[script] && NUKTA[script][last.c]) || last.c;
      } else if ((off === 0x01 || off === 0x02 || (script === "guru" && off === 0x70)) && last) {
        last.nasal = off === 0x01 || script === "guru" ? "n" : script === "beng" ? "ng" : "m";
      } else if (off === 0x03 && last) {
        last.tail = script === "taml" ? "k" : "h";
      } else if (script === "guru" && off === 0x71) {
        geminate = true;
      } else if (script === "guru" && (off === 0x72 || off === 0x73)) {
        units.push({ c: "", v: off === 0x72 ? "i" : "u", inherent: false });
      } else if (script === "beng" && off === 0x4e) {
        units.push({ c: "t", off: 0x24, v: "", virama: true });
      } else if (off >= 0x66 && off <= 0x6f) {
        units.push({ c: String(off - 0x66), v: "" });
      } else if (ch === "\u0964" || ch === "\u0965") {
        units.push({ c: ".", v: "" });
      } else if (ch !== "\u200c" && ch !== "\u200d") {
        units.push({ c: ch, v: "" });
      }
    }
    return units;
  }

  // Drop unpronounced inherent vowels (Hindi, Punjabi, and approximately Bengali).
  function deleteSchwa(units) {
    const n = units.length;
    if (n < 2) return;
    const end = units[n - 1];
    const cluster = units[n - 2].virama;
    // Kept after clusters such as -tya, -tra, -tva (satya, mitra).
    if (end.inherent && !end.nasal && !end.tail && !(cluster && ["y", "r", "v", "b"].includes(end.c))) {
      end.v = "";
    }
    // Right to left: a -> nothing in VC_CV.
    // Before a plural -en/-on the stem keeps its last vowel (dhadkanen, not dhadaknen).
    const plural = n >= 4 && end.nasal && (end.v === "e" || end.v === "o");
    for (let i = plural ? n - 3 : n - 2; i > 0; i--) {
      const u = units[i], prev = units[i - 1], next = units[i + 1];
      if (u.inherent && !u.nasal && !u.tail && prev.v && !prev.nasal && !prev.virama &&
          next.c && next.v && !next.virama) {
        u.v = "";
      }
    }
  }

  // Tamil letters change sound with position.
  function tamilSounds(units) {
    units.forEach((u, i) => {
      const prev = units[i - 1];
      const after = prev && prev.virama ? prev.off : null; // pulli consonant before this one
      const next = units[i + 1];
      const between = !!(prev && prev.v);
      switch (u.off) {
        case 0x15: u.r = u.virama && next && next.off === 0x15 ? "k" : after === 0x19 || between ? "g" : "k"; break;
        case 0x19: u.r = next && next.off === 0x15 ? "n" : "ng"; break;
        case 0x1a: u.r = after === 0x1a ? "h" : u.virama && next && next.off === 0x1a ? "c" :
          after === 0x1e ? "j" : "s"; break;
        case 0x1e: u.r = next && next.off === 0x1a ? "n" : "nj"; break;
        case 0x1f: u.r = after === 0x1f || (u.virama && next && next.off === 0x1f) ? "t" :
          between || after === 0x23 ? "d" : "t"; break;
        case 0x24: u.r = after === 0x28 ? "dh" : u.virama && next && next.off === 0x24 ? "t" : "th"; break;
        case 0x2a: u.r = after === 0x2e ? "b" : "p"; break;
        case 0x31: u.r = after === 0x29 ? "dr" : u.virama && next && next.off === 0x31 ? "t" : "r"; break;
        default: break;
      }
    });
    units.forEach((u) => { if (u.r) u.c = u.r; });
  }

  function indic(word, script, base) {
    if (script === "deva" && HINDI_WORDS[word]) return HINDI_WORDS[word];
    const units = parseIndic(word, script, base);
    if (script === "deva" || script === "beng" || script === "guru") deleteSchwa(units);
    if (script === "taml") tamilSounds(units);
    let out = "";
    units.forEach((u, i) => {
      const next = units[i + 1];
      let c = u.c, v = u.v;
      if (u.geminate) c = (c === "ch" || c === "chh" ? "c" : c[0]) + c;
      if (c === "j" && v === "" && u.virama && next && next.c === "ny") c = "g"; // jnya -> gya
      if (c === "ny" && units[i - 1] && units[i - 1].c === "j" && units[i - 1].virama) c = "y";
      if (script === "beng" && u.off === 0x38 && u.virama && next && /^[tnrl]/.test(next.c)) c = "s";
      // Punjabi short i before aa is heard as y (pyaar).
      if (script === "guru" && v === "i" && next && !next.c && next.v === "aa") v = "y";
      // Long vowels are written short at the end of a word.
      const final = i === units.length - 1 && !u.tail;
      if (final && (!u.nasal || v === "ee") && units.length) {
        if (v === "aa" && !u.nasal) v = "a";
        else if (v === "ee") v = "i";
        else if (v === "oo" && !u.nasal) v = "u";
      }
      let nasal = "";
      if (u.nasal) {
        nasal = u.nasal;
        if (nasal !== "ng" && next) nasal = /^[pbm]/.test(next.c) ? "m" : "n";
        if (script === "deva" && u.nasal === "m" && !next) nasal = "n";
      }
      if (script === "beng") v = { aa: "a", ee: "i", oo: "u" }[v] || v;
      out += c + v + nasal + (u.tail || "");
    });
    return out;
  }

  // ---------- Korean (Revised Romanization, main sound-change rules) ----------
  const L = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
  const L_ROM = words("g kk n d tt r m b pp s ss - j jj ch k t p h").map((s) => s === "-" ? "" : s);
  const V_ROM = words("a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i");
  const T = ["", ..."ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ"];
  const CODA = {
    "": "", ㄱ: "k", ㄲ: "k", ㅋ: "k", ㄳ: "k", ㄺ: "k", ㄴ: "n", ㄵ: "n", ㄶ: "n",
    ㄷ: "t", ㅅ: "t", ㅆ: "t", ㅈ: "t", ㅊ: "t", ㅌ: "t", ㅎ: "t",
    ㄹ: "l", ㄼ: "l", ㄽ: "l", ㄾ: "l", ㅀ: "l", ㅁ: "m", ㄻ: "m",
    ㅂ: "p", ㅍ: "p", ㅄ: "p", ㄿ: "p", ㅇ: "ng",
  };
  const SPLIT = {
    ㄳ: "ㄱㅅ", ㄵ: "ㄴㅈ", ㄶ: "ㄴㅎ", ㄺ: "ㄹㄱ", ㄻ: "ㄹㅁ", ㄼ: "ㄹㅂ",
    ㄽ: "ㄹㅅ", ㄾ: "ㄹㅌ", ㄿ: "ㄹㅍ", ㅀ: "ㄹㅎ", ㅄ: "ㅂㅅ",
  };

  function hangul(word) {
    const syl = [...word].map((ch) => {
      const n = ch.codePointAt(0) - 0xac00;
      const l = Math.floor(n / 588);
      return { l: L[l], onset: L_ROM[l], v: V_ROM[Math.floor(n / 28) % 21], t: T[n % 28] };
    });
    for (let i = 0; i < syl.length - 1; i++) {
      const a = syl[i], b = syl[i + 1];
      if (!a.t) continue;
      if (b.l === "ㅇ") { // liaison
        if (a.t === "ㅇ") continue;
        let [keep, move] = SPLIT[a.t] ? [...SPLIT[a.t]] : ["", a.t];
        if (move === "ㅎ") { move = keep; keep = ""; } // silent h
        if (!move) { a.t = ""; continue; }
        if (b.v === "i" && (move === "ㄷ" || move === "ㅌ")) move = move === "ㄷ" ? "ㅈ" : "ㅊ";
        a.t = keep;
        b.onset = move === "ㄹ" ? "r" : L_ROM[L.indexOf(move)];
        continue;
      }
      if (a.t === "ㅎ" || a.t === "ㄶ" || a.t === "ㅀ") { // h + plain stop -> aspirate
        const asp = { ㄱ: "k", ㄷ: "t", ㅈ: "ch", ㅅ: "ss" }[b.l];
        if (asp) {
          a.t = a.t === "ㄶ" ? "ㄴ" : a.t === "ㅀ" ? "ㄹ" : "";
          b.onset = asp;
        }
      }
      let coda = CODA[a.t];
      if (b.l === "ㄹ") {
        if (coda === "n" || coda === "l") { coda = "l"; b.onset = "l"; }
        else if (coda) { b.onset = "n"; }
      } else if (b.l === "ㄴ" && coda === "l") {
        b.onset = "l";
      }
      if (/^[nm]/.test(b.onset)) coda = { k: "ng", t: "n", p: "m" }[coda] || coda;
      a.coda = coda;
    }
    return syl.map((s) => s.onset + s.v + (s.coda !== undefined ? s.coda : CODA[s.t])).join("");
  }

  // ---------- Japanese kana (Hepburn) ----------
  const KANA = table(
    "あいうえおかがきぎくぐけげこごさざしじすずせぜそぞただちぢつづてでとどなにぬねのはばぱひびぴふぶぷへべぺほぼぽまみむめもやゆよらりるれろわゐゑをんゔゕゖ",
    "a i u e o ka ga ki gi ku gu ke ge ko go sa za shi ji su zu se ze so zo ta da chi ji tsu zu te de to do " +
    "na ni nu ne no ha ba pa hi bi pi fu bu pu he be pe ho bo po ma mi mu me mo ya yu yo ra ri ru re ro wa i e o n vu ka ke");
  const SMALL = { ぁ: "a", ぃ: "i", ぅ: "u", ぇ: "e", ぉ: "o", ゃ: "ya", ゅ: "yu", ょ: "yo", ゎ: "wa" };

  function kana(run) {
    // Half-width katakana to full-width, then katakana to hiragana.
    const chars = [...run.normalize("NFKC")].map((ch) => {
      const c = ch.codePointAt(0);
      return c >= 0x30a1 && c <= 0x30f6 ? String.fromCharCode(c - 0x60) : ch;
    });
    const out = [];
    let double = false;
    for (const ch of chars) {
      let r = KANA[ch];
      const prev = out[out.length - 1] || "";
      if (ch === "っ") { double = true; continue; }
      if (ch === "ー") {
        const m = prev.match(/[aeiou]$/);
        out.push(m ? m[0] : "-");
        continue;
      }
      if (ch in SMALL) {
        const s = SMALL[ch];
        if (s.length === 2 && /[^aeiou]i$/.test(prev)) { // kya, sha, cha, ja
          out[out.length - 1] = prev.slice(0, -1) + (/(sh|ch|j)i$/.test(prev) ? s.slice(1) : s);
          continue;
        }
        if (s.length === 1 && prev) { // fa, ti, wi, she
          let stem = prev.slice(0, -1);
          if (prev === "u") stem = "w";
          else if (prev === "i" && s === "e") stem = "y";
          if (stem) { out[out.length - 1] = stem + s; continue; }
        }
        r = s;
      }
      if (r === undefined) r = ch === "・" || ch === "゠" ? " " : ch;
      if (double && /^[bcdfghjkmpqrstvwz]/.test(r)) r = (r.startsWith("ch") ? "t" : r[0]) + r;
      double = false;
      if (/^[aeiouy]/.test(r) && prev === "n" && out.nLast) out[out.length - 1] = "n'";
      out.push(r);
      out.nLast = ch === "ん";
    }
    return out.join("");
  }

  // ---------- Cyrillic and Greek ----------
  const CYR = table(
    "абвгдежзийклмнопрстуфхцчшщъыьэюяёіїєґўђјљњћџ",
    "a b v g d e zh z i y k l m n o p r s t u f kh ts ch sh shch - y - e yu ya yo i yi ye g w dj j lj nj c dz");

  function withCase(roman, source, word) {
    if (source === source.toLowerCase() || !roman) return roman;
    const shout = word.length > 1 && word === word.toUpperCase() && word !== word.toLowerCase();
    return shout ? roman.toUpperCase() : roman[0].toUpperCase() + roman.slice(1);
  }

  function cyrillic(word, ukrainian, allCaps) {
    const chars = [...word];
    return chars.map((ch, i) => {
      const low = ch.toLowerCase();
      let r = CYR[low];
      if (r === undefined) return ch;
      if (low === "е" && !ukrainian && (i === 0 || "аеёиоуыэюяъь".includes(chars[i - 1].toLowerCase()))) r = "ye";
      if (ukrainian && low === "г") r = "h";
      if (ukrainian && low === "и") r = "y";
      return allCaps && ch !== low ? r.toUpperCase() : withCase(r, ch, word);
    }).join("");
  }

  const GRK = table("αβγδεζηθικλμνξοπρσςτυφχψω", "a v g d e z i th i k l m n x o p r s s t y f ch ps o");
  const GRK_PAIR = {
    ου: "ou", αι: "ai", ει: "ei", οι: "oi", υι: "yi", γγ: "ng", γκ: "ng", γχ: "nch", μπ: "mb", ντ: "nt",
  };
  const GRK_START = { γκ: "g", μπ: "b", ντ: "d" };

  function greek(word) {
    const letters = []; // base letter plus whether it carries a diaeresis
    for (const ch of word.normalize("NFD")) {
      if (/\p{M}/u.test(ch)) {
        if (ch === "\u0308" && letters.length) letters[letters.length - 1].split = true;
      } else {
        letters.push({ ch, low: ch.toLowerCase() });
      }
    }
    const plain = letters.map((l) => l.ch).join("");
    let out = "";
    for (let i = 0; i < letters.length; i++) {
      const { ch, low } = letters[i];
      const next = letters[i + 1];
      const pair = next && !next.split ? low + next.low : "";
      let r;
      if (pair === "αυ" || pair === "ευ" || pair === "ηυ") {
        const after = letters[i + 2];
        r = GRK[low] + (!after || "θκξπσςτφχψ".includes(after.low) ? "f" : "v");
        i++;
      } else if (GRK_PAIR[pair]) {
        r = (i === 0 && GRK_START[pair]) || GRK_PAIR[pair];
        i++;
      } else {
        r = GRK[low] === undefined ? ch : GRK[low];
      }
      out += withCase(r, ch, plain);
    }
    return out;
  }

  // ---------- Dispatch ----------
  const INDIC = [["deva", 0x0900], ["beng", 0x0980], ["guru", 0x0a00], ["taml", 0x0b80], ["telu", 0x0c00]];
  // One alternative (capture group) per script; danda is shared by several Indic scripts.
  const RUNS = new RegExp([
    "([\\u0900-\\u097f][\\u0900-\\u097f\\u200c\\u200d]*)",
    "([\\u0980-\\u09ff][\\u0980-\\u09ff\\u200c\\u200d]*)",
    "([\\u0a00-\\u0a7f][\\u0a00-\\u0a7f\\u200c\\u200d]*)",
    "([\\u0b80-\\u0bff][\\u0b80-\\u0bff\\u200c\\u200d]*)",
    "([\\u0c00-\\u0c7f][\\u0c00-\\u0c7f\\u200c\\u200d]*)",
    "([\\uac00-\\ud7a3]+)",
    "([\\u3041-\\u3096\\u30a1-\\u30fc\\uff66-\\uff9f]+)",
    "([\\u0400-\\u045f\\u0490\\u0491\\u0301]+)",
    "([\\u0370-\\u03ff\\u1f00-\\u1fff\\u0301]+)",
  ].join("|"), "g");

  root.VinylRomanize = function (text) {
    if (!root.VinylRomanize.enabled || typeof text !== "string" || !text) return null;
    // Recompose only when a supported script is present, so split jamo and accents match.
    const input = text.normalize("NFC");
    const ukrainian = /[іїєґ]/i.test(input);
    const cyr = input.match(/[\u0400-\u04ff]/g) || [];
    const allCaps = cyr.length > 1 && cyr.every((c) => c === c.toUpperCase());
    let changed = false;
    const output = input.replace(RUNS, function (run, ...groups) {
      const kind = groups.findIndex((g, i) => i < 9 && g !== undefined);
      let result;
      if (kind < 5) {
        // Danda becomes a full stop and ends the word for the final-vowel rules.
        result = run.split(/([\u0964\u0965])/).map((part) =>
          part === "\u0964" || part === "\u0965" ? "." : part ? indic(part, INDIC[kind][0], INDIC[kind][1]) : ""
        ).join("");
      } else if (kind === 5) result = hangul(run);
      else if (kind === 6) result = kana(run);
      else if (kind === 7) result = /[\u0400-\u04ff]/.test(run) ? cyrillic(run.replace(/\u0301/g, ""), ukrainian, allCaps) : run;
      else result = /[α-ωά-ώἀ-ῼ]/i.test(run) ? greek(run) : run;
      if (result !== run) changed = true;
      return result;
    });
    return changed ? output : null;
  };
  root.VinylRomanize.enabled = false;
})(typeof window !== "undefined" ? window : globalThis);
