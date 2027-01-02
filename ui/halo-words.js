// The small flat icons Halo sets before a word of the lyrics: a sparkle before
// "wish", masks before "lie", a brain before "mind". Load before halo.js.
(() => {
  // Each icon is drawn on a 100 by 100 grid as a few layers: shapes and lines that
  // add to it, and cuts and slits that take away, so that one flat colour is enough.
  const fill = (path) => ({ path });
  const cut = (path) => ({ path, out: true });
  const line = (path, width) => ({ path, width });
  const slit = (path, width) => ({ path, width, out: true });
  // Layers turned about the middle of the grid, scaled, and moved to x, y.
  const put = (x, y, turn, scale, layers) => ({ x, y, turn, scale, layers });

  const oval = (x, y, rx, ry = rx) => `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;
  const box = (x, y, w, h, r = 0) =>
    `M${x + r} ${y}h${w - r * 2}a${r} ${r} 0 0 1 ${r} ${r}v${h - r * 2}a${r} ${r} 0 0 1 ${-r} ${r}` +
    `h${r * 2 - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${r * 2 - h}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
  const around = (count, make) => Array.from({ length: count }, (_, i) => make((i * 360) / count));

  // A star with four points and hollow sides.
  const glint = (x, y, r) => {
    const [a, b] = [r * 0.14, r * 0.4];
    return (
      `M${x} ${y - r}C${x + a} ${y - b} ${x + b} ${y - a} ${x + r} ${y}C${x + b} ${y + a} ${x + a} ${y + b} ${x} ${y + r}` +
      `C${x - a} ${y + b} ${x - b} ${y + a} ${x - r} ${y}C${x - b} ${y - a} ${x - a} ${y - b} ${x} ${y - r}Z`
    );
  };

  const HEART = "M50 92C20 70 5 54 5 34C5 19 16 9 29 9C38 9 46 14 50 22C54 14 62 9 71 9C84 9 95 19 95 34C95 54 80 70 50 92Z";
  const STAR = "M50 9L62 37L93 40L70 60L77 90L50 74L23 90L30 60L7 40L38 37Z";
  const CLOUD = "M27 80A21 21 0 0 1 23 39A27 27 0 0 1 74 33A24 24 0 0 1 75 80Z";
  const GLAD = "M6 31L38 19Q44 17 46 22L54 50Q57 66 45 73L32 78Q20 80 14 67L3 39Q1 33 6 31Z";
  const SOLE = "M50 8C72 8 74 34 66 52C64 58 65 62 65 66H35C35 62 34 58 32 50C26 30 32 8 50 8ZM35 74H65C66 88 60 94 50 94C40 94 34 88 35 74Z";

  const ICONS = {
    sparkle: [fill(glint(58, 64, 35)), fill(glint(21, 37, 18)), fill(glint(44, 12, 11))],
    masks: [
      fill("M57 24L93 31Q99 32 98 38L90 68Q86 81 72 81L60 78Q50 75 50 66V30Q50 23 57 24Z"),
      cut(oval(64.5, 46, 2.8) + oval(80.5, 49.5, 2.8)),
      slit("M61 63.5Q70 56 78 67", 3.5),
      slit(GLAD, 6),
      fill(GLAD),
      slit("M17 48Q19 43 24.5 45M33 42Q36 37 41.5 39", 3),
      cut("M22 60Q34 60 44 52Q44 64 35 67Q27 69 22 60Z"),
    ],
    brain: [
      fill(oval(18.7, 54, 16.5, 22) + "M30 9V46H16C8 34 10 9 30 9Z" + oval(36, 36, 11, 13)),
      fill(oval(50.5, 25, 15, 21) + oval(66, 27, 14.5, 17) + oval(88.5, 43, 9.5, 18)),
      fill(oval(75, 65, 20, 18) + oval(83, 82, 11.5, 14) + oval(66, 46, 16, 14)),
      line("M50 48L44 72", 13),
      slit("M7 32Q14 37 21 35M49 37L46 45M34 46L38 54L35 70", 4),
      slit("M82 34Q78 46 68 48Q56 53 54 78", 4),
      slit("M84 60Q90 63 98 59", 3),
    ],
    heart: [fill(HEART)],
    heartbreak: [fill(HEART), slit("M50 14L41 34L58 48L42 64L52 98", 8)],
    fire: [
      fill("M54 3C58 22 84 36 84 63C84 83 69 97 50 97C31 97 16 83 16 64C16 48 26 40 30 26C37 31 40 37 41 44C50 34 55 20 54 3Z"),
      cut("M52 52C54 63 65 67 65 78C65 86 59 91 50 91C41 91 35 86 35 78C35 68 48 65 52 52Z"),
    ],
    moon: [fill("M58 6A45 45 0 1 0 94 64A39 39 0 0 1 58 6Z"), fill(glint(80, 24, 15))],
    star: [fill(STAR), line(STAR, 8)],
    sun: [fill(oval(50, 50, 21)), ...around(8, (turn) => put(50, 50, turn, 1, [line("M50 8V17", 9)]))],
    tear: [
      fill("M50 4C57 25 82 44 82 65C82 83 68 96 50 96C32 96 18 83 18 65C18 44 43 25 50 4Z"),
      slit("M33 66C34 75 40 81 48 82", 7),
    ],
    rain: [put(50, 37, 0, 0.84, [fill(CLOUD)]), line("M30 74L24 92M52 74L46 92M74 74L68 92", 8)],
    cloud: [fill(CLOUD)],
    snow: around(6, (turn) => put(50, 50, turn, 1, [line("M50 50V7M50 27L37 15M50 27L63 15", 7)])),
    bolt: [fill("M60 5L18 56H45L38 95L82 41H55Z"), line("M60 5L18 56H45L38 95L82 41H55Z", 5)],
    wave: [
      fill("M4 82C18 74 20 14 62 14C80 14 92 24 95 38C84 28 66 30 64 44C62 60 78 68 96 66V90H4Z"),
      slit("M18 78C30 66 30 40 50 30M4 92C24 76 36 92 52 82S80 74 98 82", 5),
    ],
    note: [fill(oval(23, 80, 18, 14) + oval(73, 70, 18, 14)), fill("M33 80V18L91 6V70H82V30L42 38V80Z")],
    disco: [
      line("M50 4V20", 6),
      fill(oval(50, 57, 38)),
      slit("M14 44Q50 54 86 44M12 62Q50 76 88 62M22 30Q50 36 78 30M22 84Q50 94 78 84", 4),
      slit(oval(50, 57, 16, 38) + "M50 18V96", 4),
      cut(glint(66, 40, 15)),
      fill(glint(66, 40, 10)),
    ],
    glass: [
      fill("M8 14H92L56 56V84H74V94H26V84H44V56Z"),
      cut("M25 23H75L68 31H32Z"),
      line("M62 30L80 4", 5),
    ],
    crown: [
      fill("M14 72L6 28L32 48L50 14L68 48L94 28L86 72Z"),
      fill(oval(7, 24, 7) + oval(50, 11, 8) + oval(93, 24, 7)),
      fill(box(14, 79, 72, 12, 4)),
    ],
    gem: [fill("M26 12H74L96 40L50 94L4 40Z"), slit("M4 40H96M26 12L36 40L50 94L64 40L74 12M36 40L50 12L64 40", 4.5)],
    coin: [
      fill(oval(50, 50, 45)),
      slit("M65 36C62 29 56 27 50 27C41 27 35 31 35 38C35 54 66 45 66 61C66 69 59 73 50 73C42 73 36 70 34 63M50 18V82", 7),
    ],
    flower: [
      ...around(5, (turn) => put(50, 52, turn, 1, [fill(oval(50, 24, 19, 21))])),
      cut(oval(50, 52, 16)),
      fill(oval(50, 52, 10)),
    ],
    leaf: [
      fill("M92 8C96 52 78 84 42 84C22 84 12 70 14 54C18 24 52 14 92 8Z"),
      line("M20 80L8 94", 8),
      slit("M20 80C34 60 48 46 70 32", 6),
    ],
    butterfly: [
      fill("M46 50C40 22 20 8 7 16C0 32 12 54 46 54ZM54 50C60 22 80 8 93 16C100 32 88 54 54 54Z"),
      fill("M46 56C26 54 14 64 18 78C24 94 44 86 46 62ZM54 56C74 54 86 64 82 78C76 94 56 86 54 62Z"),
      cut(oval(22, 30, 6) + oval(78, 30, 6) + oval(31, 73, 5) + oval(69, 73, 5)),
      line("M50 34V80", 5),
      line("M49 32L40 16M51 32L60 16", 3.5),
    ],
    bird: [
      fill("M4 62C20 66 30 60 36 50C24 40 20 22 24 6C40 10 56 20 64 34C70 26 82 24 88 32L98 38L88 43C88 68 68 84 44 82C28 80 12 74 4 62Z"),
      cut(oval(79, 36, 3.5)),
      slit("M36 50C44 56 54 56 62 50", 5),
    ],
    plane: [fill("M96 6L4 44L32 56Z"), fill("M96 6L38 60L42 92L56 72L76 84Z")],
    rocket: [
      put(52, 49, 42, 0.92, [
        fill("M50 0C70 14 74 42 66 72H34C26 42 30 14 50 0Z"),
        fill("M26 46L10 66V84L29 72ZM74 46L90 66V84L71 72Z"),
        fill("M38 78H62C62 90 54 92 50 104C46 92 38 90 38 78Z"),
        cut(oval(50, 34, 9)),
      ]),
    ],
    car: [
      fill("M4 72V54C4 48 8 46 14 45L26 26C28 22 32 20 37 20H62C67 20 70 22 73 26L84 44C92 46 96 50 96 57V72Z"),
      cut("M25 44L34 29H46V44ZM53 29H63L73 44H53Z"),
      cut(oval(27, 72, 15) + oval(73, 72, 15)),
      fill(oval(27, 72, 10) + oval(73, 72, 10)),
    ],
    home: [
      fill("M50 8L96 50L88 57L82 52V86A6 6 0 0 1 76 92H24A6 6 0 0 1 18 86V52L12 57L4 50Z"),
      cut("M40 92V66A10 10 0 0 1 60 66V92Z"),
    ],
    door: [fill(box(8, 88, 84, 8, 3)), fill(box(22, 5, 56, 86, 5)), cut(oval(66, 50, 5)), slit(box(33, 16, 34, 20, 2), 4)],
    key: [put(49, 51, -45, 0.92, [fill(oval(20, 50, 23)), cut(oval(17, 50, 9)), fill("M38 43H104V70H92V57H84V66H73V57H38Z")])],
    lock: [line("M28 46V32A22 22 0 0 1 72 32V46", 11), fill(box(14, 43, 72, 52, 10)), cut(oval(50, 63, 8)), cut("M46 64H54L57 82H43Z")],
    clock: [fill(oval(50, 50, 45)), slit("M50 23V52L68 63", 9)],
    phone: [fill(box(24, 3, 52, 94, 11)), cut(box(31, 16, 38, 62, 2)), cut(oval(50, 87.5, 5))],
    letter: [fill(box(4, 18, 92, 64, 9)), slit("M6 24L50 58L94 24", 7)],
    eye: [
      fill("M2 50C16 26 32 16 50 16C68 16 84 26 98 50C84 74 68 84 50 84C32 84 16 74 2 50Z"),
      cut(oval(50, 50, 25)),
      fill(oval(50, 50, 17)),
      cut(oval(57, 43, 5.5)),
    ],
    lips: [
      fill("M2 46C18 36 28 20 38 20C44 20 47 24 50 27C53 24 56 20 62 20C72 20 82 36 98 46C84 70 68 82 50 82C32 82 16 70 2 46Z"),
      cut("M14 47C30 42 40 42 50 46C60 42 70 42 86 47C72 54 60 56 50 56C40 56 28 54 14 47Z"),
    ],
    hand: [
      line("M34 54V20M49 50V11M64 52V17M78 60V32", 12),
      fill("M28 46H84V66C84 86 72 97 56 97C42 97 36 90 28 80L10 58C6 50 16 44 22 50L28 56Z"),
      slit("M41.5 46V24M56.5 46V20M71 50V32", 3),
    ],
    steps: [put(27, 62, -8, 0.7, [fill(SOLE)]), put(72, 37, 8, 0.7, [fill(SOLE)])],
    skull: [
      fill("M50 5C76 5 92 22 92 46C92 60 86 70 76 74V88A7 7 0 0 1 69 95H31A7 7 0 0 1 24 88V74C14 70 8 60 8 46C8 22 24 5 50 5Z"),
      cut(oval(31, 48, 12, 13) + oval(69, 48, 12, 13) + "M50 60L57 73H43Z"),
      slit("M41 84V97M50 84V97M59 84V97", 4),
    ],
    ghost: [
      fill("M50 4C74 4 86 22 86 44V94L74 84L62 95L50 84L38 95L26 84L14 94V44C14 22 26 4 50 4Z"),
      cut(oval(37, 42, 7, 10) + oval(63, 42, 7, 10) + oval(50, 64, 7, 8)),
    ],
    wings: [
      line(oval(50, 15, 19, 7), 6),
      fill("M46 92C44 68 46 48 34 36C24 28 10 28 2 20C2 36 6 46 14 52C10 53 8 53 6 52C10 64 16 70 24 72C22 74 20 74 18 74C26 84 36 88 46 92Z"),
      fill("M54 92C56 68 54 48 66 36C76 28 90 28 98 20C98 36 94 46 86 52C90 53 92 53 94 52C90 64 84 70 76 72C78 74 80 74 82 74C74 84 64 88 54 92Z"),
    ],
    devil: [
      fill(oval(50, 56, 39)),
      fill("M14 50C2 36 4 16 12 4C16 18 26 22 40 22ZM86 50C98 36 96 16 88 4C84 18 74 22 60 22Z"),
      cut("M24 42L44 52C42 62 26 60 24 42ZM76 42L56 52C58 62 74 60 76 42Z"),
      cut("M28 70Q50 80 72 70Q66 87 50 87Q34 87 28 70Z"),
    ],
    smile: [fill(oval(50, 50, 45)), cut(oval(34, 38, 6, 9) + oval(66, 38, 6, 9)), cut("M22 56H78Q74 82 50 82Q26 82 22 56Z")],
    frown: [
      fill(oval(50, 50, 45)),
      cut(oval(34, 42, 6, 8) + oval(66, 42, 6, 8)),
      slit("M31 76Q50 56 69 76", 7),
      cut("M72 52C74 62 82 66 82 75C82 88 62 88 62 75C62 66 70 62 72 52Z"),
      fill("M72 62C74 68 78 71 78 76C78 83 66 83 66 76C66 71 70 68 72 62Z"),
    ],
    person: [fill(oval(50, 27, 21)), fill("M10 94C10 68 26 54 50 54C74 54 90 68 90 94Z")],
    people: [
      fill(oval(70, 32, 15) + "M46 86C46 62 56 52 70 52C88 52 98 64 98 86Z"),
      slit(oval(34, 28, 18) + "M2 92C2 66 14 52 34 52C54 52 66 66 66 92Z", 10),
      fill(oval(34, 28, 18) + "M2 92C2 66 14 52 34 52C54 52 66 66 66 92Z"),
    ],
    bulb: [
      fill("M50 4C72 4 86 20 86 39C86 56 72 60 68 74H32C28 60 14 56 14 39C14 20 28 4 50 4Z"),
      line("M37 84H63", 8),
      line("M44 95H56", 7),
      slit("M50 74V50M38 40L50 52L62 40", 5.5),
    ],
    globe: [fill(oval(50, 50, 45)), slit(oval(50, 50, 20, 46) + "M4 50H96M10 28Q50 38 90 28M10 72Q50 62 90 72", 5)],
    mountain: [fill("M2 88L38 20L58 56L68 42L98 88Z"), slit("M22 52L32 46L39 54L47 46L55 52", 6), fill(oval(78, 22, 10))],
    sleep: [line("M8 50H46L8 92H46", 11), line("M56 30H80L56 58H80", 9), line("M78 6H94L78 24H94", 7)],
    camera: [
      fill(box(4, 24, 92, 64, 11) + "M30 26L37 11H63L70 26Z"),
      cut(oval(50, 56, 22)),
      fill(oval(50, 56, 14)),
      cut(oval(83, 38, 4.5)),
    ],
    gift: [
      fill(box(5, 30, 90, 20, 4) + box(12, 56, 76, 38, 5)),
      line("M50 28C38 2 18 8 24 20C27 27 40 28 50 28C60 28 73 27 76 20C82 8 62 2 50 28", 7),
      slit("M50 33V96", 9),
    ],
    book: [fill("M47 22C34 12 18 10 4 14V82C18 78 34 80 47 90ZM53 22C66 12 82 10 96 14V82C82 78 66 80 53 90Z"), slit("M15 34Q26 32 36 38M15 52Q26 50 36 56M85 34Q74 32 64 38M85 52Q74 50 64 56", 5)],
    pen: [put(50, 50, 45, 1, [fill(box(37, -6, 26, 16, 5)), fill("M37 16H63V78L50 106L37 78Z"), slit("M37 78H63", 5)])],
    bubble: [
      fill(box(4, 10, 92, 64, 20)),
      fill("M22 66V96L52 70Z"),
      cut(oval(28, 42, 6.5) + oval(50, 42, 6.5) + oval(72, 42, 6.5)),
    ],
    headphones: [line("M14 62V50A36 36 0 0 1 86 50V62", 9), fill(box(6, 54, 24, 38, 9) + box(70, 54, 24, 38, 9))],
    mic: [fill(box(33, 3, 34, 58, 17)), line("M18 44A32 32 0 0 0 82 44M50 78V94M32 94H68", 8), slit("M34 24H50M34 38H50", 4.5)],
    trophy: [
      line("M24 20H8C8 38 16 46 30 48M76 20H92C92 38 84 46 70 48", 7),
      fill("M22 6H78C80 36 72 56 56 62V78H72V94H28V78H44V62C28 56 20 36 22 6Z"),
      put(50, 31, 0, 0.3, [cut(STAR)]),
    ],
    shield: [fill("M50 4L90 18C92 54 82 82 50 97C18 82 8 54 10 18Z"), slit("M31 50L45 64L70 36", 9)],
    sword: [
      put(50, 50, 45, 1, [
        fill("M50 -12L60 2V64H40V2Z"),
        slit("M50 8V58", 3.5),
        fill(box(24, 68, 52, 9, 4) + box(44, 74, 12, 28, 3)),
        fill(oval(50, 105, 8)),
      ]),
    ],
    bomb: [
      fill(oval(42, 62, 34)),
      fill("M56 24L72 16L82 36L68 46Z"),
      line("M76 24C80 14 86 14 90 18", 6),
      fill(glint(90, 14, 13)),
      slit("M22 60C23 50 30 43 38 42", 6),
    ],
    infinity: [put(50, 50, 0, 0.9, [line("M50 50C40 34 32 28 23 28A22 22 0 0 0 23 72C32 72 40 66 50 50C60 34 68 28 77 28A22 22 0 0 1 77 72C68 72 60 66 50 50Z", 12)])],
    chain: [
      put(50, 50, -45, 1, [
        line(box(-4, 34, 56, 32, 16), 11),
        slit("M52 50V34H64A16 16 0 0 1 64 66H52", 19),
        line(box(48, 34, 56, 32, 16), 11),
        slit("M36 66H46", 18),
        line("M26 66H42", 11),
      ]),
    ],
    ring: [line(oval(50, 64, 27), 9), fill("M36 4H64L74 17L50 41L26 17Z"), slit("M26 17H74", 4)],
    compass: [fill(oval(50, 50, 45)), cut("M76 24L60 60L24 76L40 40Z"), fill(oval(50, 50, 7))],
    pill: [put(50, 50, 45, 1, [fill(box(28, -4, 44, 108, 22)), slit("M26 50H74", 6), slit("M40 18V38", 6)])],
    cup: [
      fill("M10 42H76V72C76 86 68 94 56 94H30C18 94 10 86 10 72Z"),
      line("M76 52H82A10 10 0 0 1 82 74H74", 8),
      line("M28 32C22 22 34 18 28 7M44 32C38 22 50 18 44 7M60 32C54 22 66 18 60 7", 6),
    ],
    paw: [
      fill(oval(15, 46, 11, 14) + oval(37, 23, 12, 16) + oval(63, 23, 12, 16) + oval(85, 46, 11, 14)),
      fill("M50 46C66 46 82 66 80 80C78 94 62 90 50 90C38 90 22 94 20 80C18 66 34 46 50 46Z"),
    ],
    lamp: [
      fill("M50 4C56 18 66 26 66 38C66 48 59 54 50 54C41 54 34 48 34 38C34 26 44 18 50 4Z"),
      cut("M50 30C52 36 56 38 56 43C56 50 44 50 44 43C44 38 48 36 50 30Z"),
      fill("M3 58C24 64 76 64 97 58C94 80 76 92 50 92C24 92 6 80 3 58Z"),
      slit("M20 74Q50 84 80 74", 5),
    ],
    bell: [fill("M50 6C72 6 80 22 80 42C80 60 84 66 92 76H8C16 66 20 60 20 42C20 22 28 6 50 6Z"), fill("M36 83H64A14 13 0 0 1 36 83Z")],
    road: [fill("M34 6H66L96 94H4Z"), slit("M50 12V24M50 38V54M50 70V98", 8)],
  };

  // The words for each, in English and in Hindi and Punjabi, written either way. In
  // order: when a chunk has several, the first listed wins, so the words that say
  // most come first and the very common ones later.
  const WORDS = [
    ["masks", "lie|lies|lied|lying|liar|liars|fake|faking|pretend|pretending|pretended|mask|masks|drama|act|acting|cheat|cheated|cheater|cheating|deceive|betray|betrayed|jhooth|jhoot|jhuth|jhootha|jhoothe|jhoothi|jhutha|jhuthi|jhoothiyan|dhokha|dhoka|dhokhe|dhokebaaz|fareb|natak|naatak|chaal|झूठ|झूठा|झूठी|झूठे|धोखा|धोखे|फ़रेब|नाटक|ਝੂਠ|ਝੂਠਾ|ਝੂਠੀ|ਝੂਠੇ|ਧੋਖਾ|ਧੋਖੇ|ਨਾਟਕ"],
    ["sparkle", "wish|wishes|wished|wishing|magic|magical|miracle|sparkle|sparkles|sparkling|glitter|glow|glowing|shine|shines|shining|shiny|special|perfect|beautiful|pretty|gorgeous|hope|hopes|hoping|kaash|kash|dua|duaa|duaen|duaayein|tamanna|armaan|arzoo|aarzoo|khwahish|khwaahish|khwaish|umeed|umeedein|jaadu|jadu|chamak|chamke|chamkila|khoobsurat|khubsurat|haseen|haseena|sohna|sohni|sohne|sohniye|soniye|काश|दुआ|दुआएं|तमन्ना|अरमान|आरज़ू|ख़्वाहिश|उम्मीद|जादू|चमक|चमके|ख़ूबसूरत|हसीन|हसीना|सोणी|सोणिये|ਕਾਸ਼|ਦੁਆ|ਦੁਆਵਾਂ|ਅਰਮਾਨ|ਰੀਝ|ਉਮੀਦ|ਜਾਦੂ|ਚਮਕ|ਸੋਹਣਾ|ਸੋਹਣੀ|ਸੋਹਣੇ|ਸੋਹਣੀਏ|ਸੋਹਣਿਆ"],
    ["heartbreak", "broken|heartbreak|heartbroken|heartless|breakup|goodbye|bye|bewafa|bewafai|judaa|judaai|judai|bichhad|bichda|bichhde|vichhoda|vichoda|toota|tuta|tooti|toote|tutt|tutteya|tuttya|बेवफ़ा|बेवफ़ाई|जुदा|जुदाई|बिछड़|बिछड़े|टूटा|टूटी|टूटे|अलविदा|ਬੇਵਫ਼ਾ|ਜੁਦਾ|ਜੁਦਾਈ|ਵਿਛੋੜਾ|ਟੁੱਟ|ਟੁੱਟਿਆ|ਟੁੱਟੀ|ਟੁੱਟੇ|ਅਲਵਿਦਾ"],
    ["skull", "die|dies|died|dying|dead|death|deadly|kill|kills|killed|killing|killer|murder|grave|skull|bones|maut|maout|marna|marja|marjaawan|marjawan|marjaavaan|marjaneya|zeher|zehar|zehr|qatl|katal|qatil|kaatil|kafan|मौत|मरना|मर|मरजावां|ज़हर|क़त्ल|क़ातिल|कफ़न|ਮੌਤ|ਮਰ|ਮਰਨਾ|ਮਰਜਾਵਾਂ|ਜ਼ਹਿਰ|ਕਤਲ|ਕਾਤਲ|ਕਫ਼ਨ"],
    ["devil", "devil|devils|demon|demons|evil|hell|sin|sins|sinner|sinners|wicked|monster|monsters|shaitan|shaitaan|shaitani|paap|paapi|gunaah|gunah|jahannum|शैतान|पाप|पापी|गुनाह|जहन्नुम|ਸ਼ੈਤਾਨ|ਪਾਪ|ਪਾਪੀ|ਗੁਨਾਹ|ਨਰਕ"],
    ["wings", "angel|angels|heaven|heavens|heavenly|halo|wings|paradise|farishta|farishte|jannat|jannatein|swarg|pari|pariyan|फ़रिश्ता|फ़रिश्ते|जन्नत|स्वर्ग|परी|ਫ਼ਰਿਸ਼ਤਾ|ਜੰਨਤ|ਸਵਰਗ|ਪਰੀ|ਪਰੀਆਂ"],
    ["ghost", "ghost|ghosts|ghosted|haunt|haunted|haunting|haunts|spirit|spirits|soul|souls|scared|scary|fear|fears|afraid|rooh|ruh|roohaani|aatma|bhoot|bhoota|saaya|saya|darr|darna|khauf|रूह|आत्मा|भूत|साया|डर|डरना|ख़ौफ़|ਰੂਹ|ਆਤਮਾ|ਭੂਤ|ਸਾਇਆ|ਡਰ|ਖ਼ੌਫ਼"],
    ["bomb", "bomb|bombs|explode|explodes|exploding|explosion|boom|dynamite|blast|dhamaka|dhamaaka|dhamaal|visphot|बम|धमाका|धमाल|ਬੰਬ|ਧਮਾਕਾ|ਧਮਾਲ"],
    ["bolt", "lightning|thunder|thunderstorm|electric|electricity|shock|shocked|energy|power|powerful|bijli|bijlee|bijliyan|taaqat|taqat|zor|jhatka|current|बिजली|बिजलियां|ताक़त|ज़ोर|झटका|ਬਿਜਲੀ|ਤਾਕਤ|ਜ਼ੋਰ|ਝਟਕਾ"],
    ["fire", "fire|fires|burn|burns|burned|burnt|burning|flame|flames|hot|hotter|heat|blaze|blazing|lit|smoke|ashes|inferno|aag|agg|aga|jalna|jala|jale|jalti|jalta|jalaa|jalaya|angaar|angaare|sholay|shola|shole|dhuan|dhuaan|garmi|garam|sek|आग|जल|जलना|जला|जले|जलती|जलता|अंगार|अंगारे|शोला|शोले|धुआं|गर्मी|गरम|ਅੱਗ|ਸੜ|ਸੜਦਾ|ਅੰਗਾਰ|ਸੇਕ|ਧੂੰਆਂ|ਗਰਮੀ|ਗਰਮ"],
    ["rain", "rain|rains|raining|rainy|storm|storms|stormy|baarish|barish|baarishein|barsaat|barsat|barse|meeh|mee|sawan|saawan|toofan|toofaan|kaniyan|बारिश|बारिशें|बरसात|बरसे|सावन|तूफ़ान|ਬਾਰਿਸ਼|ਬਰਸਾਤ|ਮੀਂਹ|ਸਾਉਣ|ਤੂਫ਼ਾਨ|ਕਣੀਆਂ"],
    ["snow", "snow|snowing|snowflake|winter|ice|icy|cold|colder|freeze|freezing|frozen|chill|december|christmas|baraf|barf|sardi|sardiyan|thand|thandi|thanda|siyaal|siyal|बर्फ़|सर्दी|सर्दियां|ठंड|ठंडी|ठंडा|ਬਰਫ਼|ਸਰਦੀ|ਸਿਆਲ|ਠੰਡ|ਠੰਢ|ਠੰਡੀ"],
    ["frown", "sad|sadness|sorrow|sorrows|lonely|loneliness|alone|miserable|sorry|upset|gham|ghum|gam|udaas|udas|udaasi|akela|akele|akeli|tanha|tanhai|tanhaai|tanhaiyan|kalla|kalli|kalleyan|dukh|dukhi|ग़म|उदास|उदासी|अकेला|अकेले|अकेली|तन्हा|तन्हाई|दुख|दुखी|ਗ਼ਮ|ਉਦਾਸ|ਉਦਾਸੀ|ਕੱਲਾ|ਕੱਲੀ|ਇਕੱਲਾ|ਇਕੱਲੀ|ਤਨਹਾਈ|ਦੁੱਖ|ਦੁਖੀ"],
    ["tear", "cry|cries|cried|crying|tear|tears|teardrop|teardrops|weep|weeping|pain|pains|painful|hurt|hurts|hurting|ache|aching|bleed|bleeding|blood|rona|roya|roye|royi|rota|ronda|rondi|rondeyan|aansu|aansoo|ansu|hanju|hanjhu|dard|peed|khoon|रोना|रोया|रोए|रोई|रोता|आंसू|दर्द|पीड़|ख़ून|ਰੋਣਾ|ਰੋਇਆ|ਰੋਈ|ਰੋਂਦਾ|ਰੋਂਦੀ|ਹੰਝੂ|ਦਰਦ|ਪੀੜ|ਖ਼ੂਨ"],
    ["sleep", "sleep|sleeps|sleeping|sleepless|asleep|slept|sleepy|nap|tired|awake|insomnia|bed|neend|neendein|neendran|nindra|neendar|soja|soya|soye|नींद|नींदें|सोजा|सोया|सोए|ਨੀਂਦ|ਨੀਂਦਰ|ਨੀਂਦਰਾਂ|ਸੌਂ|ਸੁੱਤਾ|ਸੁੱਤੀ"],
    ["cloud", "dream|dreams|dreamed|dreamt|dreaming|dreamer|cloud|clouds|cloudy|sky|skies|fog|haze|khwab|khwaab|khwaabon|khwabon|khvaab|khaab|sapna|sapne|sapnon|sapno|supna|supne|badal|baadal|baddal|aasman|aasmaan|asmaan|asman|ambar|ambran|gagan|ख़्वाब|ख़्वाबों|सपना|सपने|सपनों|बादल|आसमान|आसमां|अंबर|गगन|ਖ਼ੁਆਬ|ਖ਼ਾਬ|ਸੁਪਨਾ|ਸੁਪਨੇ|ਸੁਫ਼ਨੇ|ਬੱਦਲ|ਅਸਮਾਨ|ਅੰਬਰ|ਗਗਨ"],
    ["moon", "moon|moons|moonlight|midnight|night|nights|tonight|evening|dark|darkness|raat|raatein|raaton|raatan|raati|chand|chaand|chandni|chaandni|chann|chandra|andhera|andhere|hanera|shaam|sham|रात|रातें|रातों|चांद|चांदनी|अंधेरा|अंधेरे|शाम|ਰਾਤ|ਰਾਤਾਂ|ਰਾਤੀਂ|ਚੰਨ|ਚੰਦ|ਚਾਨਣੀ|ਹਨੇਰਾ|ਹਨੇਰੇ|ਸ਼ਾਮ|ਸ਼ਾਮਾਂ"],
    ["star", "star|stars|starlight|starboy|stargirl|superstar|superstars|famous|fame|taara|tara|taare|tare|taareyan|sitara|sitare|sitaare|sitaron|mashhoor|mashoor|तारा|तारे|तारों|सितारा|सितारे|सितारों|मशहूर|ਤਾਰਾ|ਤਾਰੇ|ਤਾਰਿਆਂ|ਸਿਤਾਰਾ|ਸਿਤਾਰੇ|ਮਸ਼ਹੂਰ"],
    ["sun", "sun|suns|sunny|sunshine|sunlight|sunrise|sunset|summer|morning|dawn|daylight|suraj|sooraj|dhoop|dhup|dhupp|savera|sawera|subah|subha|savere|सूरज|धूप|सवेरा|सवेरे|सुबह|ਸੂਰਜ|ਧੁੱਪ|ਸਵੇਰ|ਸਵੇਰਾ|ਸਵੇਰੇ"],
    ["wave", "ocean|oceans|sea|seas|wave|waves|water|waters|river|rivers|lake|beach|shore|swim|swimming|drown|drowned|drowning|tide|tides|deep|deeper|flood|samandar|samundar|samunder|dariya|dariyaa|darya|lehar|lehrein|leharein|lehren|paani|pani|nadi|nadiya|nadiyan|kinara|kinare|sahil|saahil|doob|dooba|doobe|समंदर|समुंदर|दरिया|लहर|लहरें|पानी|नदी|नदिया|किनारा|किनारे|साहिल|डूब|डूबा|डूबे|ਸਮੁੰਦਰ|ਦਰਿਆ|ਲਹਿਰ|ਲਹਿਰਾਂ|ਪਾਣੀ|ਨਦੀ|ਕਿਨਾਰਾ|ਕੰਢੇ|ਡੁੱਬ"],
    ["disco", "dance|dances|danced|dancing|dancer|dancefloor|disco|party|parties|partying|club|clubs|clubbing|groove|naach|naache|naachna|naachne|nach|nachna|nache|nachle|nachdi|nachda|nachde|nachdiyan|thumka|thumke|jhoom|jhoome|jhume|bhangra|gidda|gidha|नाच|नाचे|नाचना|नचले|ठुमका|ठुमके|झूम|झूमे|पार्टी|डिस्को|ਨੱਚ|ਨੱਚਣਾ|ਨੱਚਦੀ|ਨੱਚਦਾ|ਨੱਚਦੇ|ਠੁਮਕਾ|ਝੂਮ|ਭੰਗੜਾ|ਗਿੱਧਾ|ਪਾਰਟੀ|ਡਿਸਕੋ"],
    ["glass", "drink|drinks|drinking|drank|drunk|wine|whiskey|whisky|vodka|tequila|rum|gin|beer|champagne|liquor|alcohol|cocktail|bar|bottle|bottles|toast|cheers|sober|sharab|sharaab|sharabi|daru|daaru|botal|bottal|peg|patiala|jaam|nasha|nashe|nasheeli|madhosh|peeta|peeni|pee|शराब|शराबी|दारू|बोतल|जाम|नशा|नशे|नशीली|मदहोश|पैग|ਸ਼ਰਾਬ|ਸ਼ਰਾਬੀ|ਦਾਰੂ|ਬੋਤਲ|ਪੈੱਗ|ਪੈਗ|ਜਾਮ|ਨਸ਼ਾ|ਨਸ਼ੇ|ਪੀਣੀ"],
    ["cup", "coffee|tea|cafe|chai|chaa|cha|chaah|chah|coffeeyan|चाय|कॉफ़ी|ਚਾਹ|ਕੌਫ਼ੀ"],
    ["pill", "drug|drugs|drugged|pill|pills|medicine|doctor|cure|cured|addict|addicted|addiction|addictive|heal|healed|healing|remedy|sick|dawa|dawaa|dawai|davaai|dava|ilaaj|ilaj|marz|beemar|bimar|dawaiyan|दवा|दवाई|इलाज|मर्ज़|बीमार|ਦਵਾ|ਦਵਾਈ|ਇਲਾਜ|ਮਰਜ਼|ਬਿਮਾਰ"],
    ["crown", "crown|crowns|king|kings|kingdom|queen|queens|prince|princess|royal|royalty|throne|boss|legend|legends|raja|raaja|rani|raani|maharaja|maharani|shehzada|shehzadi|shehzaadi|shahzadi|badshah|baadshah|nawab|taj|taaj|sardar|sardaar|sardari|jatt|jutt|राजा|रानी|महारानी|शहज़ादा|शहज़ादी|बादशाह|नवाब|ताज|सरदार|ਰਾਜਾ|ਰਾਣੀ|ਮਹਾਰਾਣੀ|ਸ਼ਹਿਜ਼ਾਦਾ|ਸ਼ਹਿਜ਼ਾਦੀ|ਬਾਦਸ਼ਾਹ|ਨਵਾਬ|ਤਾਜ|ਸਰਦਾਰ|ਸਰਦਾਰੀ|ਜੱਟ"],
    ["gem", "diamond|diamonds|jewel|jewels|jewelry|gem|gems|pearl|pearls|ruby|crystal|treasure|bling|platinum|precious|heera|heere|heereya|moti|nagina|ratan|jhumka|jhumke|jhumki|payal|paayal|jhanjar|jhanjran|kangna|kangan|gehne|हीरा|हीरे|मोती|नगीना|रतन|झुमका|झुमके|पायल|कंगना|कंगन|गहने|ਹੀਰਾ|ਹੀਰੇ|ਮੋਤੀ|ਨਗੀਨਾ|ਝੁਮਕਾ|ਝੁਮਕੇ|ਪਾਇਲ|ਝਾਂਜਰ|ਝਾਂਜਰਾਂ|ਕੰਗਣਾ|ਗਹਿਣੇ"],
    ["coin", "money|cash|dollar|dollars|rich|richer|gold|golden|coin|coins|bank|bills|paid|pay|paying|price|million|millions|millionaire|billion|billionaire|wealth|poor|broke|paisa|paise|paisaa|paiso|rupaiya|rupaya|rupay|rupees|daulat|ameer|ameeri|gareeb|garib|lakh|lakhan|crore|sona|sone|keemat|nota|पैसा|पैसे|रुपया|रुपैया|दौलत|अमीर|ग़रीब|सोना|सोने|क़ीमत|लाख|करोड़|ਪੈਸਾ|ਪੈਸੇ|ਰੁਪਈਆ|ਦੌਲਤ|ਅਮੀਰ|ਗਰੀਬ|ਸੋਨਾ|ਸੋਨੇ|ਕੀਮਤ|ਲੱਖ|ਕਰੋੜ|ਨੋਟ"],
    ["ring", "marry|married|marriage|wedding|bride|groom|wife|husband|engaged|vows|shaadi|shadi|viah|vyah|viyah|dulhan|dulha|dulhaniya|dulhania|suhagan|mangni|angoothi|mundri|chhalla|challa|mehndi|mehendi|शादी|ब्याह|दुल्हन|दूल्हा|दुल्हनिया|सुहागन|मंगनी|अंगूठी|मेहंदी|ਵਿਆਹ|ਸ਼ਾਦੀ|ਦੁਲਹਨ|ਲਾੜਾ|ਲਾੜੀ|ਵਹੁਟੀ|ਮੰਗਣੀ|ਮੁੰਦਰੀ|ਛੱਲਾ|ਮਹਿੰਦੀ"],
    ["lips", "kiss|kisses|kissed|kissing|lips|lip|lipstick|mouth|taste|tasted|labon|honth|hont|hontho|honthon|hoth|hothon|bullh|bullian|bulliyan|chumma|pappi|chumban|लब|लबों|होंठ|होंठों|होठों|चुम्मा|ਬੁੱਲ੍ਹ|ਬੁੱਲ੍ਹੀਆਂ|ਬੁੱਲ|ਬੁੱਲੀਆਂ|ਚੁੰਮ|ਚੁੰਮਣ"],
    ["flower", "flower|flowers|rose|roses|bloom|blooms|blooming|blossom|blossoms|petal|petals|daisy|lily|sunflower|garden|spring|perfume|phool|phoolon|phul|phull|phullan|gulab|gulaab|gulabi|kali|kaliyan|chaman|bahaar|bahar|baharein|khushbu|khushboo|फूल|फूलों|गुलाब|गुलाबी|कली|कलियां|चमन|बहार|बहारें|ख़ुशबू|ਫੁੱਲ|ਫੁੱਲਾਂ|ਗੁਲਾਬ|ਗੁਲਾਬੀ|ਕਲੀ|ਕਲੀਆਂ|ਬਹਾਰ|ਖ਼ੁਸ਼ਬੂ"],
    ["butterfly", "butterfly|butterflies|flutter|fluttering|cocoon|titli|titliyan|titlee|titliaan|तितली|तितलियां|ਤਿਤਲੀ|ਤਿਤਲੀਆਂ"],
    ["bird", "bird|birds|dove|doves|sparrow|nightingale|peacock|swan|eagle|feather|feathers|cage|nest|free|freedom|panchhi|panchi|pankh|parinda|parinde|parindey|chidiya|chiriya|chidi|kabootar|kabutar|mor|morni|koyal|bulbul|baaz|azaad|azad|azaadi|azadi|पंछी|पंख|परिंदा|परिंदे|चिड़िया|कबूतर|मोर|मोरनी|कोयल|बुलबुल|आज़ाद|आज़ादी|ਪੰਛੀ|ਖੰਭ|ਪਰਿੰਦਾ|ਪਰਿੰਦੇ|ਚਿੜੀ|ਚਿੜੀਆਂ|ਕਬੂਤਰ|ਮੋਰ|ਮੋਰਨੀ|ਕੋਇਲ|ਬਾਜ਼|ਆਜ਼ਾਦ|ਆਜ਼ਾਦੀ"],
    ["leaf", "leaf|tree|trees|forest|woods|autumn|grass|wind|winds|breeze|grow|growing|nature|patta|patte|ped|jungle|jangal|hawa|hawaa|hawaon|hawayein|havaon|rukh|पत्ता|पत्ते|पेड़|जंगल|हवा|हवाओं|हवाएं|ਪੱਤਾ|ਪੱਤੇ|ਰੁੱਖ|ਜੰਗਲ|ਹਵਾ|ਹਵਾਵਾਂ"],
    ["paw", "lion|lions|tiger|tigers|wolf|wolves|dog|dogs|puppy|cat|cats|kitty|bear|animal|animals|beast|beasts|wild|hunt|hunter|hunting|sher|sherni|sheron|shera|kutta|kutte|billi|billo|janwar|jaanwar|शेर|शेरनी|शेरों|कुत्ता|बिल्ली|जानवर|ਸ਼ੇਰ|ਸ਼ੇਰਨੀ|ਸ਼ੇਰਾਂ|ਕੁੱਤਾ|ਬਿੱਲੀ|ਬਿੱਲੋ|ਜਾਨਵਰ"],
    ["rocket", "rocket|rockets|space|spaceship|galaxy|galaxies|mars|astronaut|universe|cosmic|launch|raaket|antariksh|brahmand|रॉकेट|अंतरिक्ष|ब्रह्मांड|ਰਾਕੇਟ|ਪੁਲਾੜ|ਬ੍ਰਹਿਮੰਡ"],
    ["plane", "fly|flies|flying|flew|flown|flight|plane|planes|airplane|jet|high|higher|udd|udda|uddna|udna|udi|ude|udja|udaan|udaari|udari|udta|udte|jahaaz|jahaz|उड़|उड़ना|उड़े|उड़ान|उड़ता|उड़ते|जहाज़|ਉੱਡ|ਉੱਡਦਾ|ਉੱਡਦੀ|ਉਡਾਰੀ|ਉਡਾਣ|ਜਹਾਜ਼"],
    ["car", "car|cars|drive|drives|driver|driving|drove|ride|rides|riding|wheel|wheels|truck|taxi|ferrari|lambo|lamborghini|porsche|mercedes|benz|bmw|fast|faster|speed|gaddi|gadi|gaadi|gaddiyan|gaddiyaan|gedi|gedhi|thar|jeep|driveran|गाड़ी|गड्डी|गेड़ी|ਗੱਡੀ|ਗੱਡੀਆਂ|ਗੇੜੀ|ਜੀਪ|ਥਾਰ"],
    ["mountain", "mountain|mountains|hill|hills|climb|climbing|valley|peak|everest|pahad|pahaad|pahaadon|pahadon|parbat|wadiyan|vaadiyan|vaadi|पहाड़|पहाड़ों|पर्वत|वादियां|वादी|ਪਹਾੜ|ਪਹਾੜਾਂ|ਪਰਬਤ|ਵਾਦੀ"],
    ["globe", "world|worlds|earth|planet|global|everywhere|duniya|duniyaa|duniyan|dunia|jahaan|jag|sansaar|sansar|zameen|zamana|zamaana|दुनिया|जहान|जहां|जग|संसार|ज़मीन|ज़माना|ਦੁਨੀਆ|ਦੁਨੀਆਂ|ਜਹਾਨ|ਜੱਗ|ਸੰਸਾਰ|ਜ਼ਮੀਨ|ਜ਼ਮਾਨਾ"],
    ["sword", "sword|swords|blade|blades|knife|knives|dagger|sharp|stab|stabbed|cut|cuts|fight|fights|fighting|fighter|fought|war|wars|warrior|battle|battles|weapon|talwar|talwaar|talvaar|khanjar|chaku|jung|jang|larai|ladai|ladaai|ladna|kirpan|तलवार|ख़ंजर|जंग|लड़ाई|लड़ना|ਤਲਵਾਰ|ਖ਼ੰਜਰ|ਕਿਰਪਾਨ|ਜੰਗ|ਲੜਾਈ|ਲੜਨਾ"],
    ["shield", "protect|protected|protecting|safe|safer|safety|shield|shelter|guard|guarding|save|saved|saving|savior|brave|trust|trusted|faith|bachao|bachaa|bachalo|hifazat|mehfooz|bharosa|yakeen|yaqeen|aitbaar|aitbar|etbaar|बचाओ|बचा|हिफ़ाज़त|महफ़ूज़|भरोसा|यक़ीन|ऐतबार|ਬਚਾਓ|ਬਚਾ|ਭਰੋਸਾ|ਯਕੀਨ|ਇਤਬਾਰ"],
    ["trophy", "win|wins|winner|winners|winning|won|victory|champion|champions|trophy|glory|success|first|jeet|jeeta|jeete|jeetna|jeetenge|jitt|jitteya|jittna|kaamyaab|kamyabi|जीत|जीता|जीते|जीतना|जीतेंगे|कामयाब|कामयाबी|ਜਿੱਤ|ਜਿੱਤਿਆ|ਜਿੱਤਣਾ|ਜਿੱਤਾਂ|ਕਾਮਯਾਬ"],
    ["lamp", "god|gods|lord|jesus|allah|hallelujah|pray|prays|prayed|praying|prayer|prayers|holy|bless|blessed|blessing|candle|candles|worship|rab|rabb|rabba|rabbaa|khuda|khudaa|khudaya|bhagwan|bhagwaan|maula|maulaa|waheguru|ibadat|ibaadat|sajda|sajde|pooja|puja|mannat|deewa|deepak|chirag|chiraag|mandir|masjid|gurdwara|रब|रब्बा|ख़ुदा|ख़ुदाया|भगवान|मौला|इबादत|सजदा|सजदे|पूजा|मन्नत|दीपक|दीया|चिराग़|मंदिर|मस्जिद|ਰੱਬ|ਰੱਬਾ|ਖ਼ੁਦਾ|ਭਗਵਾਨ|ਮੌਲਾ|ਵਾਹਿਗੁਰੂ|ਇਬਾਦਤ|ਸਜਦਾ|ਪੂਜਾ|ਮੰਨਤ|ਦੀਵਾ|ਦੀਵੇ|ਮੰਦਰ|ਗੁਰਦੁਆਰਾ"],
    ["lock", "lock|locks|locked|secret|secrets|hide|hides|hiding|hidden|prison|prisoner|jail|trapped|raaz|raazdaan|chhupa|chupa|chupaa|chhupaya|chhupana|taala|tala|qaid|kaid|qaidi|राज़|छुपा|छुपाया|छुपाना|ताला|क़ैद|क़ैदी|ਰਾਜ਼|ਲੁਕ|ਲੁਕਾ|ਲੁਕਿਆ|ਤਾਲਾ|ਜਿੰਦਰਾ|ਕੈਦ|ਕੈਦੀ"],
    ["key", "key|keys|unlock|unlocked|answer|answers|chaabi|chabi|chaabiyan|kunji|chaavi|jawab|jawaab|चाबी|चाभी|कुंजी|जवाब|ਚਾਬੀ|ਕੁੰਜੀ|ਜਵਾਬ"],
    ["chain", "chain|chains|chained|tied|bound|bond|bonds|together|connect|connected|connection|attached|promise|promises|promised|zanjeer|zanjeerein|zanjeeran|bandhan|rishta|rishte|naata|nata|waada|wada|vaada|vada|vaade|waade|kasam|kasme|kasmein|saath|sath|ज़ंजीर|ज़ंजीरें|बंधन|रिश्ता|रिश्ते|नाता|वादा|वादे|क़सम|क़समें|साथ|ਜ਼ੰਜੀਰ|ਜ਼ੰਜੀਰਾਂ|ਬੰਧਨ|ਰਿਸ਼ਤਾ|ਰਿਸ਼ਤੇ|ਨਾਤਾ|ਵਾਅਦਾ|ਵਾਅਦੇ|ਕਸਮ|ਸਹੁੰ|ਸਾਥ"],
    ["infinity", "forever|always|eternal|eternity|endless|infinite|infinity|everlasting|hamesha|humesha|sadaa|sadiyan|sadiyon|umar|umr|umra|zindagi|zindagani|zindgi|jindagi|jindgi|janam|janmon|हमेशा|सदा|सदियों|सदियां|उम्र|उमर|ज़िंदगी|ज़िन्दगी|ज़िंदगानी|जनम|ਹਮੇਸ਼ਾ|ਸਦਾ|ਸਦੀਆਂ|ਉਮਰ|ਉਮਰਾਂ|ਜ਼ਿੰਦਗੀ|ਜਿੰਦਗੀ|ਜਨਮ|ਜਨਮਾਂ"],
    ["brain", "mind|minds|brain|brains|head|think|thinks|thinking|thought|thoughts|overthink|overthinking|remember|remembering|memory|memories|forget|forgot|forgotten|crazy|insane|mad|madness|genius|dimag|dimaag|dimaagh|demaag|soch|socha|sochu|sochun|sochta|sochdi|sochda|sochna|sochan|yaad|yaadein|yaadon|yaadan|khayal|khayaal|khayalon|bhool|bhula|bhulaa|bhulana|bhul|pagal|paagal|deewana|deewani|deewane|diwana|diwani|jhalla|jhalli|kamla|kamli|mann|दिमाग़|सोच|सोचा|सोचता|सोचूं|याद|यादें|यादों|ख़याल|ख़्याल|ख़यालों|भूल|भुला|भुलाना|पागल|दीवाना|दीवानी|दीवाने|मन|ਦਿਮਾਗ|ਸੋਚ|ਸੋਚਾਂ|ਸੋਚਦਾ|ਸੋਚਦੀ|ਯਾਦ|ਯਾਦਾਂ|ਖ਼ਿਆਲ|ਖ਼ਿਆਲਾਂ|ਭੁੱਲ|ਭੁਲਾ|ਪਾਗਲ|ਦੀਵਾਨਾ|ਦੀਵਾਨੀ|ਝੱਲਾ|ਝੱਲੀ|ਕਮਲਾ|ਕਮਲੀ|ਮਨ"],
    ["heart", "love|loved|loves|loving|lover|lovers|lovely|heart|hearts|heartbeat|heartbeats|romance|romantic|crush|valentine|adore|adored|darling|sweetheart|honey|baby|babe|dil|dila|dilon|dilan|pyaar|pyar|piyar|pyaari|ishq|ishk|ishaq|mohabbat|muhabbat|mohabbatein|mohabbatan|aashiq|ashiq|aashiqui|ashiqui|aashiqon|sanam|sajan|saajan|sajna|saajna|sajjna|sajni|jaan|jaanam|jaaneman|janeman|jaanu|jaaniya|dhadkan|dhadkanein|dhadke|mahi|maahi|mahiya|maahiya|ranjha|heer|heeriye|balam|piya|priya|preet|प्यार|प्यारी|दिल|दिलों|दिला|इश्क़|मोहब्बत|मुहब्बत|आशिक़|आशिक़ी|सनम|सजन|साजन|सजना|साजना|सजनी|जान|जानम|जानेमन|धड़कन|धड़कनें|धड़के|माही|पिया|प्रीत|प्रेम|ਪਿਆਰ|ਪਿਆਰੀ|ਦਿਲ|ਦਿਲਾਂ|ਦਿਲਾ|ਇਸ਼ਕ|ਮੁਹੱਬਤ|ਮੁਹੱਬਤਾਂ|ਆਸ਼ਕ|ਆਸ਼ਿਕ|ਸਨਮ|ਸੱਜਣ|ਸੱਜਣਾ|ਜਾਨ|ਜਾਨੇਮਨ|ਧੜਕਣ|ਧੜਕਦਾ|ਮਾਹੀ|ਮਾਹੀਆ|ਹੀਰੀਏ|ਹੀਰ|ਰਾਂਝਾ|ਪ੍ਰੀਤ"],
    ["mic", "sing|sings|singing|singer|sang|sung|voice|voices|scream|screaming|screams|shout|shouting|loud|louder|rap|rapper|karaoke|gaa|gaata|gaati|gaate|gaunda|gaundi|awaaz|awaz|aawaaz|aawaz|avaaz|sur|गाता|गाती|गाते|आवाज़|आवाज़ें|सुर|शोर|ਗਾਉਂਦਾ|ਗਾਉਂਦੀ|ਗਾਵਾਂ|ਆਵਾਜ਼|ਸੁਰ|ਸ਼ੋਰ"],
    ["note", "music|musical|song|songs|melody|melodies|tune|tunes|beat|beats|bass|rhythm|harmony|guitar|piano|violin|drum|drums|sound|sounds|gaana|gaane|gana|gane|geet|nagma|nagme|sangeet|dhun|taal|sargam|dhol|dholna|baaja|sitaar|sitar|tumbi|गाना|गाने|गीत|नग़मा|नग़मे|संगीत|धुन|ताल|सरगम|ढोल|ढोलना|ਗਾਣਾ|ਗਾਣੇ|ਗੀਤ|ਸੰਗੀਤ|ਧੁਨ|ਤਾਲ|ਢੋਲ|ਢੋਲਾ|ਢੋਲਣਾ|ਤੂੰਬੀ|ਬੋਲੀਆਂ"],
    ["headphones", "listen|listens|listening|listened|hear|hears|heard|hearing|radio|playlist|stereo|headphones|suno|suna|sunle|sunlo|sunna|sunn|sunda|sundi|sunta|sunti|सुन|सुनो|सुना|सुनले|सुनना|सुनता|ਸੁਣ|ਸੁਣੋ|ਸੁਣਿਆ|ਸੁਣਦਾ|ਸੁਣਦੀ|ਸੁਣਲੇ"],
    ["phone", "phone|phones|call|calls|called|calling|text|texts|texting|dial|number|ringing|telephone|cellphone|instagram|snapchat|fon|foon|mobile|फ़ोन|कॉल|मोबाइल|ਫ਼ੋਨ|ਫੂਨ|ਕਾਲ|ਨੰਬਰ|ਮੋਬਾਈਲ"],
    ["letter", "letter|letters|mail|envelope|message|messages|postcard|invitation|chitthi|chithi|chitthiyan|chithiyaan|chitthiye|khat|paigam|paigaam|sandesa|sandese|sandesha|suneha|चिट्ठी|चिट्ठियां|ख़त|पैग़ाम|संदेसा|संदेसे|संदेश|ਚਿੱਠੀ|ਚਿੱਠੀਆਂ|ਖ਼ਤ|ਸੁਨੇਹਾ|ਪੈਗ਼ਾਮ"],
    ["camera", "camera|cameras|picture|pictures|photo|photos|photograph|photographs|polaroid|polaroids|selfie|film|movie|movies|tasveer|tasveerein|tasvir|tasveeran|foto|तस्वीर|तस्वीरें|फ़ोटो|फ़िल्म|ਤਸਵੀਰ|ਤਸਵੀਰਾਂ|ਫ਼ੋਟੋ|ਫ਼ਿਲਮ"],
    ["gift", "gift|gifts|present|presents|surprise|surprises|surprised|birthday|celebrate|celebrating|celebration|tohfa|tohfe|tofa|janamdin|jashan|jashn|तोहफ़ा|तोहफ़े|जन्मदिन|जश्न|ਤੋਹਫ਼ਾ|ਤੋਹਫ਼ੇ|ਜਨਮਦਿਨ|ਜਸ਼ਨ"],
    ["pen", "write|writes|writing|written|wrote|pen|pencil|paint|painted|painting|draw|drawing|drew|poem|poems|poet|poetry|kalam|qalam|likh|likha|likhe|likhi|likhna|likhda|likhdi|likhta|shayar|shayari|shayrana|क़लम|लिख|लिखा|लिखे|लिखी|लिखना|लिखता|शायर|शायरी|ਕਲਮ|ਲਿਖ|ਲਿਖਿਆ|ਲਿਖੀ|ਲਿਖਦਾ|ਲਿਖਦੀ|ਸ਼ਾਇਰ|ਸ਼ਾਇਰੀ"],
    ["book", "book|books|story|stories|read|reading|page|pages|chapter|chapters|novel|diary|school|kitaab|kitab|kitaabein|kitaaban|kahani|kahaani|kahaaniyan|kahaniyan|kissa|kisse|qissa|dastaan|dastan|panna|panne|किताब|किताबें|कहानी|कहानियां|क़िस्सा|क़िस्से|दास्तां|दास्तान|पन्ना|पन्ने|ਕਿਤਾਬ|ਕਿਤਾਬਾਂ|ਕਹਾਣੀ|ਕਹਾਣੀਆਂ|ਕਿੱਸਾ|ਕਿੱਸੇ|ਵਰਕਾ|ਵਰਕੇ"],
    ["compass", "lost|lose|losing|search|searching|searched|seek|seeking|find|finding|found|explore|wander|wandering|wanderer|direction|destiny|fate|north|south|khoya|khoye|khoyi|khoj|dhoond|dhoondh|dhoonde|dhoondhe|dhundhe|labhda|labhdi|labbh|labh|gum|gumshuda|awara|awaara|aawara|kismat|qismat|taqdeer|naseeb|manzil|खोया|खोए|खोई|खोज|ढूंढ|ढूंढे|ढूंढता|गुम|आवारा|क़िस्मत|तक़दीर|नसीब|मंज़िल|ਗੁਆਚ|ਗੁਆਚਿਆ|ਗਵਾਚਾ|ਲੱਭ|ਲੱਭਦਾ|ਲੱਭਦੀ|ਲੱਭੇ|ਗੁੰਮ|ਆਵਾਰਾ|ਕਿਸਮਤ|ਤਕਦੀਰ|ਨਸੀਬ|ਮੰਜ਼ਿਲ"],
    ["clock", "time|times|clock|clocks|hour|hours|minute|minutes|second|seconds|late|later|waiting|wait|waited|moment|moments|yesterday|tomorrow|waqt|wakt|vakt|samay|samaa|lamha|lamhe|lamhein|lamhon|pal|palon|ghadi|ghari|der|intezaar|intezar|intzaar|intzar|udeek|udeekan|udeekdi|udeekda|वक़्त|समय|समां|लम्हा|लम्हे|लम्हों|पल|पलों|घड़ी|देर|इंतज़ार|इंतेज़ार|ਵਕਤ|ਸਮਾਂ|ਵੇਲਾ|ਪਲ|ਪਲਾਂ|ਘੜੀ|ਦੇਰ|ਇੰਤਜ਼ਾਰ|ਉਡੀਕ|ਉਡੀਕਾਂ|ਉਡੀਕਦੀ|ਉਡੀਕਦਾ"],
    ["home", "home|homes|house|houses|homesick|roof|palace|castle|neighbour|neighbor|ghar|gharon|ghara|makaan|makan|mahal|haveli|kothi|watan|vatan|pind|pinda|घर|घरों|मकान|महल|हवेली|वतन|गांव|ਘਰ|ਘਰਾਂ|ਮਕਾਨ|ਮਹਿਲ|ਹਵੇਲੀ|ਕੋਠੀ|ਵਤਨ|ਪਿੰਡ|ਪਿੰਡਾਂ"],
    ["door", "door|doors|doorstep|knock|knocking|knocks|gate|gates|exit|enter|leave|leaves|leaving|darwaza|darwaaza|darwaze|dehleez|buha|boohe|buhe|khidki|दरवाज़ा|दरवाज़े|दहलीज़|खिड़की|ਦਰਵਾਜ਼ਾ|ਦਰਵਾਜ਼ੇ|ਬੂਹਾ|ਬੂਹੇ|ਦਹਿਲੀਜ਼|ਖਿੜਕੀ"],
    ["bell", "bell|bells|alarm|wake|waking|woke|warning|siren|ghanti|ghantiyan|ghungroo|ghungru|jaag|jaago|jaage|jaaga|घंटी|घंटियां|घुंघरू|जाग|जागो|जागे|ਘੰਟੀ|ਘੁੰਗਰੂ|ਜਾਗ|ਜਾਗੋ|ਜਾਗਦੀ|ਜਾਗਦਾ"],
    ["bulb", "light|lights|lighting|bright|brighter|idea|ideas|lamp|neon|spotlight|roshni|roshan|roshniyan|ujala|ujaala|ujale|noor|noori|battiyan|batti|chanan|रोशनी|रौशनी|रोशन|उजाला|उजाले|नूर|बत्ती|बत्तियां|ਰੌਸ਼ਨੀ|ਰੋਸ਼ਨੀ|ਚਾਨਣ|ਨੂਰ|ਬੱਤੀ|ਬੱਤੀਆਂ"],
    ["eye", "eye|eyes|see|sees|seen|saw|seeing|look|looks|looked|looking|watch|watching|watched|stare|staring|blind|sight|vision|glance|aankh|aankhein|aankhen|aankhon|aankho|ankhiyan|ankhiyaan|akhiyan|akhiyaan|akh|akhan|akkh|akkhan|akkhiyan|nain|naina|nainon|naino|nazar|nazrein|nazaron|nazraan|nigah|nigahein|nigaahein|nigahon|dekh|dekha|dekhe|dekhi|dekho|dekhu|dekhun|dekhna|dekhta|dekhke|vekh|vekhi|vekhan|vekhda|vekhdi|vekhya|deedar|didar|kajal|kajra|surma|आंख|आंखें|आंखों|अंखियां|नैन|नैना|नैनों|नज़र|नज़रें|नज़रों|निगाह|निगाहें|निगाहों|देख|देखा|देखे|देखी|देखो|देखूं|देखना|देखता|दीदार|काजल|कजरा|ਅੱਖ|ਅੱਖਾਂ|ਅੱਖੀਆਂ|ਨੈਣ|ਨੈਣਾਂ|ਨਜ਼ਰ|ਨਜ਼ਰਾਂ|ਵੇਖ|ਵੇਖਿਆ|ਵੇਖਾਂ|ਵੇਖਦਾ|ਵੇਖਦੀ|ਦੇਖ|ਦੇਖਿਆ|ਦੀਦਾਰ|ਕੱਜਲ|ਸੁਰਮਾ"],
    ["smile", "smile|smiles|smiled|smiling|happy|happier|happiness|happily|laugh|laughs|laughed|laughing|laughter|joy|fun|funny|glad|cheerful|hasna|hansna|hasdi|hasda|hasde|hassdi|hassa|hansi|hasi|haseeyan|muskaan|muskan|muskurahat|muskura|muskuraye|muskurana|khush|khushi|khushiyan|khushiyaan|khushiyon|masti|mauj|maujan|हंसना|हंसी|हंस|हंसते|मुस्कान|मुस्कुराहट|मुस्कुरा|मुस्कुराए|मुस्कुराना|ख़ुश|ख़ुशी|ख़ुशियां|ख़ुशियों|मस्ती|मौज|ਹੱਸ|ਹੱਸਦੀ|ਹੱਸਦਾ|ਹਾਸਾ|ਹਾਸੇ|ਮੁਸਕਾਨ|ਖ਼ੁਸ਼|ਖ਼ੁਸ਼ੀ|ਖ਼ੁਸ਼ੀਆਂ|ਮਸਤੀ|ਮੌਜ|ਮੌਜਾਂ"],
    ["bubble", "talk|talks|talked|talking|speak|speaks|speaking|spoke|spoken|word|words|whisper|whispers|whispering|whispered|conversation|rumor|rumors|gossip|silence|silent|quiet|question|questions|baat|baatein|baaton|baatan|baatcheet|gal|gall|galla|gallan|gallaan|bol|bolo|bole|bola|bolna|bolda|boldi|lafz|lafzon|alfaaz|khamoshi|khamosh|khaamoshi|chup|sawaal|sawal|बात|बातें|बातों|बोल|बोलो|बोले|बोला|बोलना|लफ़्ज़|लफ़्ज़ों|अल्फ़ाज़|ख़ामोशी|ख़ामोश|चुप|सवाल|ਗੱਲ|ਗੱਲਾਂ|ਬੋਲ|ਬੋਲਦਾ|ਬੋਲਦੀ|ਬੋਲੋ|ਲਫ਼ਜ਼|ਅਲਫ਼ਾਜ਼|ਖ਼ਾਮੋਸ਼ੀ|ਚੁੱਪ|ਸਵਾਲ"],
    ["hand", "hand|hands|hold|holding|held|touch|touched|touching|touches|hello|palm|fingers|finger|stop|clap|grab|haath|haathon|haathan|hath|hathan|hathon|hatth|hathaan|hatheli|ungli|chhu|chhua|choo|chhoo|chhuna|thaam|ruk|ruko|rukja|taali|हाथ|हाथों|हथेली|उंगली|छू|छुआ|छूना|छूकर|थाम|रुक|रुको|रुकजा|ताली|ਹੱਥ|ਹੱਥਾਂ|ਉਂਗਲ|ਛੂਹ|ਛੋਹ|ਰੁਕ|ਰੁਕੋ|ਤਾੜੀ"],
    ["steps", "walk|walks|walked|walking|run|runs|running|ran|step|steps|feet|foot|footsteps|follow|following|followed|chase|chasing|chased|chal|chale|chalo|chalna|chalte|chala|chali|challiye|tur|turda|turdi|turde|kadam|qadam|kadmon|qadmon|paer|pairan|bhaag|bhaaga|daud|nass|चल|चले|चलो|चलना|चलते|चला|चली|क़दम|क़दमों|पैर|पैरों|भाग|दौड़|ਚੱਲ|ਚੱਲੀਏ|ਚੱਲੇ|ਚਲੋ|ਤੁਰ|ਤੁਰਦਾ|ਤੁਰਦੀ|ਤੁਰੇ|ਕਦਮ|ਪੈਰ|ਪੈਰਾਂ|ਭੱਜ|ਦੌੜ"],
    ["road", "road|roads|street|streets|highway|journey|travel|traveling|travelling|traveler|path|paths|lane|lanes|avenue|miles|raah|raahein|raahen|raahon|rahein|raahan|rasta|raasta|raste|raaste|raston|sadak|sadkon|safar|safr|musafir|gali|galiyan|galiyon|galliyan|राह|राहें|राहों|रास्ता|रास्ते|रास्तों|सड़क|सड़कों|सफ़र|मुसाफ़िर|गली|गलियां|गलियों|ਰਾਹ|ਰਾਹਾਂ|ਰਸਤਾ|ਰਸਤੇ|ਰਾਹੀ|ਸੜਕ|ਸੜਕਾਂ|ਸਫ਼ਰ|ਮੁਸਾਫ਼ਰ|ਗਲੀ|ਗਲੀਆਂ"],
    ["people", "friend|friends|friendship|family|people|crowd|everybody|everyone|brothers|sisters|gang|squad|crew|team|dost|dosti|doston|yaar|yaari|yaaran|yaaron|yaara|yaariyan|yaariyaan|jigri|parivaar|parivar|tabbar|log|logon|lok|bhai|veer|veere|दोस्त|दोस्ती|दोस्तों|यार|यारी|यारों|यारा|यारियां|परिवार|लोग|लोगों|भाई|ਦੋਸਤ|ਦੋਸਤੀ|ਯਾਰ|ਯਾਰੀ|ਯਾਰਾਂ|ਯਾਰਾ|ਯਾਰੀਆਂ|ਪਰਿਵਾਰ|ਟੱਬਰ|ਲੋਕ|ਲੋਕਾਂ|ਵੀਰ|ਭਰਾ"],
    ["person", "stranger|strangers|somebody|someone|nobody|girl|girls|boy|boys|woman|lady|kudi|kudiye|kudiyan|munda|munde|mundeya|mundiyan|ladka|ladki|ladke|ladkiyan|ajnabi|insaan|insan|banda|bande|लड़का|लड़की|लड़के|लड़कियां|अजनबी|इंसान|बंदा|बंदे|ਕੁੜੀ|ਕੁੜੀਏ|ਕੁੜੀਆਂ|ਮੁੰਡਾ|ਮੁੰਡੇ|ਮੁੰਡਿਆ|ਅਜਨਬੀ|ਇਨਸਾਨ|ਬੰਦਾ|ਬੰਦੇ"],
  ];

  // One spelling for each word: small letters, no accents, and in Hindi and Punjabi
  // no dot below and one sign for the nasal, which lyrics write either way.
  const plain = (text) =>
    text.normalize("NFD").toLowerCase().replace(/[\u0300-\u036f\u093c\u0a3c\u200b-\u200d]/g, "").replace(/\u0901/g, "\u0902");

  const LOOKUP = new Map();
  WORDS.forEach(([icon, list], rank) => {
    for (const word of list.split("|")) if (!LOOKUP.has(plain(word))) LOOKUP.set(plain(word), { icon, rank });
  });

  // Whole words only: the runs of letters in what was passed, so that "(love," and
  // "love-struck" match, "won't" is not "won", and "dancin'" is "dancing".
  function match(word) {
    let best = null;
    for (const run of plain(word).replace(/[\u2018\u2019\u02bc]/g, "'").match(/[\p{L}\p{M}]+(?:'[\p{L}\p{M}]+)*/gu) ?? []) {
      const bare = run.replace(/'s$/, "");
      const found = LOOKUP.get(bare) ?? (bare.endsWith("in") ? LOOKUP.get(`${bare}g`) : undefined);
      if (found && (!best || found.rank < best.rank)) best = found;
    }
    return best;
  }

  function pick(words) {
    let best = null;
    let at = -1;
    words.forEach((word, i) => {
      const found = match(word);
      if (found && (!best || found.rank < best.rank)) [best, at] = [found, i];
    });
    return new Map(best ? [[at, best.icon]] : []);
  }

  function lay(on, layers) {
    for (const layer of layers) {
      if (layer.layers) {
        on.save();
        on.translate(layer.x, layer.y);
        on.rotate((layer.turn * Math.PI) / 180);
        on.scale(layer.scale, layer.scale);
        on.translate(-50, -50);
        lay(on, layer.layers);
        on.restore();
        continue;
      }
      layer.shape ??= new Path2D(layer.path);
      on.globalCompositeOperation = layer.out ? "destination-out" : "source-over";
      on.lineWidth = layer.width ?? 0;
      if (layer.width) on.stroke(layer.shape);
      else on.fill(layer.shape);
    }
  }

  // Each icon is made on a small canvas of its own and stamped from there, so that its
  // cuts show what is behind it, and the caller's alpha and blur fall on it as a whole.
  // It is made again only when its colour changes or it grows or shrinks by a step.
  const STEP = 32;
  const MARGIN = 4;
  const stamps = new Map();
  function stamp(name, side, colour) {
    const key = `${name} ${side}`;
    let made = stamps.get(key);
    if (made?.colour === colour) return made.canvas;
    if (!made) {
      if (stamps.size >= 48) stamps.delete(stamps.keys().next().value);
      made = { canvas: document.createElement("canvas") };
      made.canvas.width = made.canvas.height = side;
      stamps.set(key, made);
    }
    made.colour = colour;
    const on = made.canvas.getContext("2d");
    on.clearRect(0, 0, side, side);
    on.save();
    on.scale(side / (100 + MARGIN * 2), side / (100 + MARGIN * 2));
    on.translate(MARGIN, MARGIN);
    on.lineCap = on.lineJoin = "round";
    lay(on, ICONS[name]);
    on.restore();
    on.globalCompositeOperation = "source-in";
    on.fillStyle = colour;
    on.fillRect(0, 0, side, side);
    on.globalCompositeOperation = "source-over";
    return made.canvas;
  }

  function draw(ctx, name, cx, cy, size, colour) {
    if (!Object.hasOwn(ICONS, name) || !(size > 0)) return;
    const { a, b, c, d } = ctx.getTransform();
    const wide = (size * (100 + MARGIN * 2)) / 100;
    const real = wide * Math.max(Math.hypot(a, b), Math.hypot(c, d));
    const side = Math.min(1024, Math.max(STEP, Math.ceil(real / STEP) * STEP));
    ctx.drawImage(stamp(name, side, colour), cx - wide / 2, cy - wide / 2, wide, wide);
  }

  window.VinylHaloWords = { pick, draw };
})();
