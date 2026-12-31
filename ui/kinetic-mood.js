// What a song and each of its lines are about, for Kinetic Stage: the words pick
// the effects, colours and poster style, and which lines gather into posters.
// Everything here depends only on the lyrics. Load before kinetic.js.
(() => {
  // Whole words only, in English and in Hindi and Punjabi, written either way.
  const whole = (list) => new RegExp(`(?<![\\p{L}\\p{M}])(${list})(?![\\p{L}\\p{M}])`, "giu");
  // words, two hues, sign, lettering style (kinetic.js STYLES), effects.
  const mood = (words, hues, sign, style, effects) => ({ words: words && whole(words), hues, sign, style, effects: effects.split(" ") });

  const MOODS = {
    love: mood("love[ds]?|loving|lover|heart|kiss(es|ed)?|baby|darling|beautiful|dil|pyaa?r|ishq|mohabbat|sajna|sanam|jaan(u|eman)?|sohn[ie]y?e?|दिल|प्यार|इश्क़?|ਦਿਲ|ਪਿਆਰ|ਇਸ਼ਕ", [340, 20], "♥", 3,
      "soft neon gradient frame-ribbon frame-lasso motion-magnet motion-balloon warp-bubbles"),
    heartbreak: mood("broken?|goodbye|alone|lonely|cry(ing)?|cried|tears?|hurts?|pain|miss(ing)?|lost|leave|leaving|gone|sorry|judaa?i|bewafa|dard|aans(u|oo)|rona|roya|tanha|yaadein|yaad|दर्द|आँसू|जुदाई|ਦਰਦ|ਯਾਦ", [218, 265], "☂", 3,
      "soft warp-shatter warp-melt warp-cut warp-smoke motion-gravity fill-ice depth-cast"),
    night: mood("night|tonight|midnight|moon(light)?|dark(ness)?|sleep|raat(an|ein)?|chand|chann|andhera|neend|रात|चाँद|चांद|ਰਾਤ|ਚੰਨ", [250, 300], "☾", 1,
      "depth-splitflap neon soft frame-neonbox frame-spotlight depth-float warp-smoke frame-orbit"),
    rain: mood("rain(ing|y)?|water|ocean|sea|river|waves?|storm|drown(ing)?|baarish|barsaa?t|saawan|paani|samundar|meeh|बारिश|पानी|ਮੀਂਹ|ਪਾਣੀ", [200, 175], "☔", 7,
      "wave warp-rain fill-water warp-ripple fill-ripples fill-bubbles depth-mirror"),
    fire: mood("fire|flames?|burn(ing|t)?|heat|hot|lit|blaze|aag|agg|jala(a|na)?|sholay|आग|ਅੱਗ", [16, 45], "✹", 2,
      "fill-fire warp-embers fill-lava warp-sparks depth-chase"),
    party: mood("party|danc(e|ing)|club|dj|beat|music|sing|song|drink(ing)?|shots?|nach(o|le|diye|ange)?|naach|bhangra|gaana|geet|sharaa?b|daru|नाच|ਨੱਚ", [305, 185], "♫", 7,
      "fill-disco warp-confetti motion-bounce fill-equalizer frame-equalizer motion-jelly motion-popcorn frame-bunting"),
    money: mood("money|cash|rich|gold(en)?|diamonds?|bands|racks|bank|boss|king|queen|crown|brands?|gucci|paisa|paise|daulat|ameer|पैसा|ਪੈਸਾ", [45, 140], "$", 4,
      "fill-gold depth-bevel frame-marquee fill-chrome frame-laurel frame-starburst depth-emboss"),
    road: mood("road|car|drive|driving|ride|riding|speed|highway|race|wheels?|city|street|gadd?[iy]|gaddiyan|safar|raah|sadak|shehar|गाड़ी|सफ़र|ਗੱਡੀ", [28, 200], "➤", 5,
      "depth-splitflap motion-skid ticker marker depth-vanish frame-filmstrip fill-zigzag motion-march"),
    sky: mood("sky|skies|stars?|shine|shining|fly(ing)?|heaven|dreams?|sun(shine)?|aasmaa?n|asman|sitar[ea]|taare|udd?|khwaab|sapne|आसमान|सपने|ਤਾਰੇ|ਅਸਮਾਨ", [210, 50], "★", 1,
      "fill-starfield fill-holo frame-sunrays warp-fireworks motion-orbit wave depth-sundial"),
    anger: mood("hate|fight(ing)?|war|kill|mad|rage|enemy|enemies|gun|blood|savage|gussa|ladai|dushman|vair[iy]?|goli|गुस्सा|ਵੈਰੀ", [0, 30], "⚡", 6,
      "glitch stamp warp-shockwave warp-shatter warp-slices depth-comic fill-bricks"),
    calm: mood("calm|peace|quiet|slow(ly)?|breathe|still|gentle|soft|sukoon|chain|khamosh[iy]?|dheere|hauli|सुकून|धीरे|ਸਕੂਨ", [160, 195], "✿", 3,
      "soft gradient depth-float warp-ripple motion-pendulum warp-snow depth-letterpress"),
  };
  // Songs that name none of these go by how fast they are sung.
  const SLOW = mood("", null, "", 3, "soft echo gradient depth-float depth-letterpress depth-emboss outline");
  const FAST = mood("", null, "", 2, "depth-splitflap block stamp outline card motion-bounce depth-march motion-shuffle");

  const SHARE = 0.45;
  const hash = (text) => [...text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "")].reduce((sum, char) => (sum * 31 + char.codePointAt(0)) >>> 0, 7);
  const count = (text, name) => text.match(MOODS[name].words)?.length ?? 0;
  const wordsIn = (line) => line.words?.length || line.text.split(/\s+/).filter(Boolean).length;

  // The mood a line's own words name, or null. A tie goes to the song's mood.
  function classify(text, song) {
    const scores = Object.keys(MOODS).map((name) => [name, count(text, name)]);
    const best = Math.max(...scores.map((score) => score[1]));
    if (!best) return null;
    const tied = scores.filter((score) => score[1] === best).map((score) => score[0]);
    return tied.includes(song) ? song : tied[0];
  }

  // The start times of the lines that make posters: at least 40% of those with
  // three words or more, spread out, and a repeated line treated alike.
  function posters(lines) {
    const eligible = lines.filter((line) => wordsIn(line) >= 3);
    const seen = new Map();
    let credit = 0.9;
    let run = 0;
    const picked = eligible.map((line, i) => {
      const id = hash(line.text);
      const next = eligible[i + 1]?.timeMs ?? line.timeMs + 4000;
      const fast = wordsIn(line) >= 5 && (next - line.timeMs) / wordsIn(line) < 260;
      credit += SHARE;
      const yes = run < 2 && (seen.get(id) ?? (fast || credit >= 1));
      seen.set(id, yes);
      if (yes) credit = Math.max(credit - 1, -0.5);
      run = yes ? run + 1 : 0;
      return yes;
    });
    // Repeated lines can leave the share short; fill the widest gaps.
    let total = picked.filter(Boolean).length;
    for (const around of [true, false]) {
      for (let i = 0; i < picked.length && total < eligible.length * 0.4; i += 1) {
        if (picked[i] || (around && (picked[i - 1] || picked[i + 1]))) continue;
        picked[i] = true;
        total += 1;
      }
    }
    return new Set(eligible.filter((_, i) => picked[i]).map((line) => line.timeMs));
  }

  function read(lines, title = "") {
    const text = `${title}\n${lines.map((line) => line.text).join("\n")}`;
    const [name, hits] = Object.keys(MOODS).map((key) => [key, count(text, key)]).sort((a, b) => b[1] - a[1])[0];
    const words = lines.reduce((sum, line) => sum + wordsIn(line), 0);
    const seconds = lines.length > 1 ? (lines.at(-1).timeMs - lines[0].timeMs) / 1000 : 0;
    const tempo = seconds && words / seconds > 2.4 ? FAST : SLOW;
    return { name: hits >= 2 ? name : null, tempo, posters: posters(lines) };
  }

  let title = "";
  let lines = [];
  let song = read([]);
  window.addEventListener("vinyldock:track", ({ detail }) => {
    const next = detail?.title ?? "";
    if (next === title) return;
    title = next;
    song = read(lines, title);
  });
  window.addEventListener("vinyldock:lyrics", ({ detail }) => {
    lines = detail?.lines ?? [];
    song = read(lines, title);
  });

  // How to show a line: its effects, colours, sign and whether it is a poster.
  function forLine(line) {
    const own = classify(line.text, song.name);
    const base = MOODS[song.name] ?? song.tempo;
    const mine = MOODS[own] ?? base;
    return {
      effects: mine.effects,
      // The song's colour leads; the line's own colour answers it.
      hues: base.hues ? [base.hues[0], own && own !== song.name ? mine.hues[0] : base.hues[1]] : mine.hues,
      sign: mine.sign,
      style: MOODS[song.name]?.style ?? null,
      seed: hash(line.text),
      poster: song.posters.has(line.startMs),
    };
  }

  window.VinylMood = { classify, read, forLine };
})();
