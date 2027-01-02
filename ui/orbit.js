// Orbit theme, after the reel: a planet lit from behind, the cover as a disc in
// a ring of bars that moves with the sound and turns, and the clock. The words
// come from orbit-lyrics.js. Registers a scene for themes.js, so load before it.
(() => {
  const { invoke } = window.__TAURI__.core;
  const SPACE = [2, 2, 4];
  const HOLD_MS = 3000; // How long the last cover stays while the next one loads.
  const SETTLE_MS = 150; // How long the window keeps one size before the backdrop is remade.
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const showing = () => document.body.dataset.theme === "orbit" && !window.VinylCovered?.();
  // For when nothing is moving: themes.js draws one frame.
  const redraw = () => {
    if (showing()) window.dispatchEvent(new Event("vinyldock:redraw"));
  };
  let playing = false;
  window.addEventListener("vinyldock:track", ({ detail }) => (playing = Boolean(detail?.playing)));

  const clamp = (value, low = 0, high = 1) => Math.min(Math.max(value, low), high);

  function sized(width, height = width) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const pen = canvas.getContext("2d");
    pen.imageSmoothingQuality = "high";
    return [canvas, pen];
  }

  // ---- The planet ----

  // Measured on the reel's 2560 by 1080 screen. All of it is in those pixels.
  const WIDE = 2560;
  const TALL = 1440; // Enough for a 16:9 window.
  const PLANET = { x: 1530, y: 1546, r: 1521 };
  const TOP = PLANET.y - PLANET.r;

  // Its light. Rows go round the edge, every 8 degrees clockwise from -64 (0 is
  // the top). Columns go inwards from the edge, by DEPTHS.
  const DEPTHS = [0, 6, 12, 25, 45, 75, 120, 180, 260, 360, 480];
  const LIGHT = [
    "30323a 2c2e36 24262d 14151a 0a0a0f 050508 040406 030305 020203 010102 000001",
    "666a72 5a5e66 42464f 20222a 08070d 050409 040308 040306 030205 020104 000002",
    "8c929c 7e848e 5a616d 3b404c 161820 0c0d13 08080c 060609 050508 030204 000001",
    "d5dbe1 d5dbe1 b3bbc2 818e9c 3c464f 1c2028 1c1f27 101118 07070a 050507 010001",
    "ececea ececea e2e3e4 b6bbc5 7d8596 515d6f 47505f 282d36 131418 0d0c0d 050406",
    "f0f1ec f0f1ec ececea e4e5e4 bbbdc0 959da3 56616d 586a7b 34363b 15161a 08080a",
    "edebea edebea efecea efeff0 8d999e 526678 556372 303a4c 20242c 121318 08080a",
    "ecebeb ecebeb eeeceb e5e5e5 9ea9ae 455268 32394e 1b1f2a 14161e 0c0d12 060608",
    "e8e8e8 e8e8e8 e3e3e4 9fa5b0 667386 515d6c 353c46 161a24 12141b 08080a 030304",
    "bbc8d2 bbc8d2 b4c0ce 758892 435665 222b3b 10101b 050507 020204 000001 000000",
    "80848c 80848c 757f8a 445260 252c38 090a13 030205 020202 000000 000000 000000",
    "363638 363638 27262b 0b0b0d 000001 000000 000000 000000 000000 000000 000000",
    "010102 010102 010101 000000 000000 000000 000000 000000 000000 000000 000000",
  ].map((row) => row.split(" ").map((hex) => [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16))));

  // Its clouds: how much brighter or darker than that light, every 12 pixels from
  // (240, 42). In base 36; 17 (h) is no change, and 8 more is twice as bright.
  const CLOUDS = [
    "hhhhhhhhhhhhhhhhhhhhhiggggggggggggggggggggggggggggggggggggggfffffffffffffffffeeeffegeddedbcefhhhhhhighiiijfggijihhihiiiiiihed88c",
    "hhhhhhhhhhhhhhhhhhhhifgggggggggggggggggggggggggggggggggggggggggffffffffffeeefffgddeabfhhghggfffgfgihjefefehhgihhihhjihiijijkkjji",
    "hhhhhhhhhhhhhhhhhhhifgggggggggggggggggggggggggggggggggggggggffffffffffeeffffdedaghhiiggfgggghhgfgggghgijhgjjjhjjiieeghggffgejjjj",
    "hhhhhhhhhhhhhhhhhhifggggggggggggggggggggggggggggggggggggggggfffffffeeffgeedaghhiggfffhiiiijjfgiihgehgheefidfihdfgffedeghjjiiffgg",
    "hhhhhhhhhhhhhhhhhifgggggggggggggggggggggggggggggggggggggggggggfgeeffgdfbfhhigggeghhhjiggjjhijgdhjjljlkljhdgbacdcbcfhkfigehghjkhh",
    "hhhhhhhhhhhhhhhhifgggggggggggggggggggggggggggggggggggggggggggffffgdgbghhgffghggiigggjhhiifjiiihhclkjkmmillhimidgcd9chjgklimlhgki",
    "hhhhhhhhhhhhhhgifggggggggggggggggggggggggggggggggggggggggggggggefahfhfffgijffghhgihhgghhimhijibihljomigljfkjiihlecdcaddbbedfhheh",
    "hhhhhhhhhhhhhgifgggggggggggggggggggggggggggggggggggggggggggggfdgghfgfgjjihfgghffhghhihgikeji79ccd9c7aionnojmkmkkjjdea79b99baekli",
    "hhhhhhhhhhhhgiegggggggggggggggggggggggggggggggggggggggggghfgdihfgfhgkigggfjkjfghiijjhfaa8c8chdbccdfbc78cjeobrimgjjd8chefbcgfhgjk",
    "hhhhhhhhhhhgieggggggggggggggggggggggggggggggggggggggfgghffghjfgihhgjdidcdihghegfghfbdbgefhefchgkfa9edie97lle7lpklknqgeglaeddgggh",
    "hhhhhhhhhhgjegggggggggggggggggggggggggggggggggggggggghgehhhhehhbfigdidkoikgihjggd8eddb5c7ahjpnc6668dg9die6fok2jfrmniplp6fdjknkml",
    "hhhhhhhhhgjeggggggggggggggggggggggggggggggggggghgggggcihhgffihhllkll8fe7ifkfeccglusmkktptwinecod9f40bbc9e5ti0oqkefokmp5qopdadfgh",
    "hhhhhhhhgjegfgggggggggggggggggggggggggggggggghgggggciihhgfijjgddde9ahkjm9ggdchsrpnorviikg7fbjlgh7gg88iddbl0foe0mpkiikjkj577gffhg",
    "hhhhhhhgiegfggggggggggggggggggggggggggggggggggghgdhihhfghhg8cgjijhkkjhhicefelmsngmhd007b0ffjihihn9iuzkaih6jb2eqe6mrmkliiiaba19hg",
    "hhhhhhgjegfgggggggggggggggggggggggggggggggggghgdhihhhhhighfmjjjjmmljikhlcdeedpc7lr744859b978cehf8ignkzykhkagbghbmddnnlljimcehedf",
    "hhhhhgjegfgfgggggggggggggggggggggggggggggggggegihhhhhiihhhigikfhhgiklglfs7f3qcand9d8606ebb8f8i6aec50aaxzegd6cm4dbhnhkkkjkkgdcbek",
    "hhhhgjdgffffffggggggggfgggggggggggggggggggggfihhhjfjigiiigihjfihiiljimingk8derj54ddd1964edph61r806cab46rqcdm0fdmhgakkjkmhnheehdg",
    "hhhgjdgffffffffffggfgfggggggggggggggggfgggehhhhijfnbijjhgfhihjjiikhjjlldodeefcjbnhc7c86a1kk67v0pzz5n44beoceep3wogshj7kgfnlhei9aj",
    "hhgkcgfffffffffffffgfgggggggggggggggggggehhhiiiiem4kehffgiigiigghhiiiednmhal7g2617cc00103020d0mxi0m08scbhlpcgjpjqtolchfefhcj8gb9",
    "hgkcgeffffffffffffffhggggggggggggggggggeihgihfgdp2mclijcfhhgihkmilfgfhfd69gek5a76a76432326540f0uq7cpouaerfrd99lrlnrdljhdfhhjfefe",
    "gkbgeffffffffffffffhgggggggggggggggggehihghjhigl4o8jddbfdijkihjifjfbfgebi9bca5467887532233459ahnmzbzi8opggcinmjlnljhikgfiiglch5c",
    "kbfefefffffffffffgggggggggggggggggggfhhgfijggjd7f4meha9hjkjhiglhkjfhgdc854e0m4887786566667855agjiij0awflhjm9lhniljkdgaageklkci6g",
    "cfeeeeeffffffffffhggggggggggggggggfhhghfiheimbkkbk7fcjmkgijihkhiigaiglf9a8487976887665445569cdcknhgaa0ge9g0hflloplhedfcdghmlgahe",
    "edeeeeeeeffffffehggggggggggggggggeihfgchhhkjdkfak7gkifiikhhilhjhkjnifcib07688898877665544679acfedfb9b9391xblnopphd9dcbcekkolihfg",
    "deeeeeeeeeefefdigggggggggggggggfgighedkgjijiocif6pjafkdnhlilhoeljjgffecl9784a888886654456569beeffeec3a686glmiagbaag9bbfahknmhegg",
    "dddeeeeeeeeefcighgggggggggggggehghhdgibbgllmgl7ijecjkliikimfk7lhhjghjffeba5c888876a999999abbbagfeecbg3b9f0vgfdbbdccaa9cfjmqmjehh",
    "dddddeeeeeeedighgggggggggggghcihfjalgagkknlnfdnf5ejieghjjk49bj01056cddfddbc99978a9888788899abcbbfccb9f7cckanhbcccd9ebdg7ikphhihh",
    "ddddddeeeeeefgggggggggghfgggejhfk8l8adeknkkckmaemg9abfeion0000bdeaa37ededcaa97ca9888888899aabbcdce9acadbecf5cebecefddcfgdndihhhh",
    "cdddddddedfbigggggghgghfggfgihhi6gde9flgkhilm9ggab9f399l00601hb2dcfkbedddcc9ccaa9988888889aabbccdcec9cbddeadddghdf8ffeaeneihhhhh",
    "cccddddddebjfggggfihghfggeghhjhccm254bbjdihbakbfgeegf3q0630bjbjminkjheeeddcdbbba9988888889aabbcccdddg9dcebecajfidiefhlfigihhhhhh",
    "ccccddddebifggggfihhhgghdhgihie1k0d8fchlflcggbedei240f0a09l8lggajgijfhffeedccbbaa998888899abbbccdddddgbddfcegbffieihjjimghhhhhhh",
    "bccccdcebhfgfgfgfihighicjgffhg8749ce95dejegldhhongqch3104bbdolllehghifgffdddccbba9996777889abcccddddedfdeefefflgggkikkllghhhhhhh",
    "bbccccdagfffffffhiihhiamhhigsd0k9bh7n0gfeapamjnmn315bkflm9et8chhpdeighggfeeddcbbaa87fdddddddacccdddeeefdeffffh7mgieikfkghhhhhhhh",
    "bbbcbd9heffffffejhihidmjgglte0v4gk8p0gheelckchmrcm3dh3j05jf5iknmmijghhgiefeeddcbb8edbbbbbbccddcdddeeeefgeffgggkhgjhgiilghhhhhhhh",
    "bbbbd9hdfeeefefdihhjemjginhf1i6bf9i1ng3bg9iirjm6e24hcf7ou9eomliggkiihhiefeeeedcccdbbcccccccccccddeeeefffggghhhhiljglkflghhhhhhhh",
    "aabb8hdeeeeeeeedihhijjjjkkjfb9dbbecgdbbcdejokmhe878dgfim5aiijqqpkjjgihiffffeeedcccccccbbccccccccdeeffffgghhhiijfjkihhkhhhhhhhhhh",
    "abaagceeeeeeeeechghhkjjjjihfdcbcdcdcddcdeghikihecabcdef5cblrstifkhkghhegffffeedccccccbbbbccccccdcgefffggghiiijilijkijnfhhhhhhhhh",
    "a8cecddddeedcdcfeffgfhjlkkifdbcccddddcbcdfillkhd989bffggifyqk5koggfggggggfffegbdccccbbbbbbbcccccdbhfgggghgjijjjjjnhmeihhhhhhhhhh",
    "8dccddddeccdhfecccddeddddcccccccccddefgghhhhggggggggfigmdzc06305acgfffgggggfgbdccccbbbbbbbbbcccccdeggggghgkjjjkkgphkjghhhhhhhhhh",
    "bbbcccce9jhhffedbbaaaabbbbaaaaabbcdefghhiiiiihhggffggijgz80ib8c5c8geehgggggfgcccccbbbbbbbbbbbccccdbhgggghgjjjjlmjrfmfhhhhhhhhhhh",
    "abbbbccajfgfeecbaa998889999999abccdegghhiiiiiiihhhhghhgi86kefdabb9geehgggggfgbcccbbbbbbbbbbbbbbcccbhfgggghfkjimkplhkghhhhhhhhhhh",
    "9aabbaehegeiihhec8766544334578789bdghkmonljihhhijijjjghdpqmepfbbdbgffhggggfhbdccbbbbbbaaaabbbbbbccbfggggggfjiilkklhlghhhhhhhhhhh",
    "99aaabfefeihgidf9a765654545778889befhjmlmljiihkhiiikiiha504hcbefhgggggggggfhbccbbbbbaaaaaaaaabbbbbcbgffffgfihhjhkfimghhhhhhhhhhh",
    "899a9ecedhgfk9q7i049b5573324da997ccieiivmhjfge6nnfhiofenmttooqsmkkhiigggggfgbcbbbbaaaaaaaaaaaabbbbccfefffffhgghghgfihhhhhhhhhhhh",
    "8897dbdcgfekgmfeacb34353341857347aeghjptmphlhnukefcrnemohkippmqpmohjjfggfffgbcbbbaaaaa99999aaaaabbbbedeeeeffffffehgjhhhhhhhhhhhh",
    "786b9baedehihkda33006465638b88cbceegehnbq9djje64hnwkfijhikllloromnijjfgfffefabbbaaa99999999999aaabacdddddeedeededhcihhhhhhhhhhhh",
    "669899bbeffef582101727162b7785aaabfegfjkdrtcdhrpqvjfhhemmhlgrrqlkkiijfffeeeddabaaa9999988899999aaaacccccddebcdbddedjhhhhhhhhhhhh",
    "56778999bdeh9c20031137069d9a97bdcegggfmigbfcgieqs87hhiiigigitkdejgihiefeeddccaaa99998888888889999aaabbbccdbbbc9b6ekhhhhhhhhhhhhh",
    "5566687c4cg6f3000209889aegbcbdcccdegklji5degnqxjaeihgicnjefnjclcfghgggdeddccbaa9998888888888888999a9aaabbc9aac986gghhhhhhhhhhhhh",
    "445486865b4aa00013455c5khbccddbbdceipiigdcegrqfcddfgiljjjkqmjtdfggffeddccbbaa9a99888777777777888897999aaab89a8a86ejghhhhhhhhhhhh",
  ].map((row) => [...row].map((digit) => (parseInt(digit, 36) - 17) / 8));

  const STARS = [
    // x, y, how solid, radius
    [531, 43, 0.55, 1.6], [394, 55, 0.4, 1.5], [728, 216, 0.3, 1.2], [547, 351, 0.35, 1.3],
    [331, 386, 0.35, 1.3], [474, 294, 0.3, 1.1], [471, 226, 0.3, 1.1], [300, 322, 0.25, 1.1],
    [255, 440, 0.3, 1.2], [208, 515, 0.3, 1.1], [170, 685, 0.3, 1.1],
  ];

  const SEA = [3, 5, 8];

  const light = [0, 0, 0];
  function lightAt(turn, depth) {
    const row = clamp((turn + 64) / 8, 0, LIGHT.length - 1.001);
    const i = Math.floor(row);
    let j = 0;
    while (j < DEPTHS.length - 2 && depth > DEPTHS[j + 1]) j += 1;
    const v = clamp((depth - DEPTHS[j]) / (DEPTHS[j + 1] - DEPTHS[j]));
    const u = row - i;
    for (let c = 0; c < 3; c += 1) {
      const a = LIGHT[i][j][c] * (1 - v) + LIGHT[i][j + 1][c] * v;
      const b = LIGHT[i + 1][j][c] * (1 - v) + LIGHT[i + 1][j + 1][c] * v;
      light[c] = a * (1 - u) + b * u;
    }
  }

  // A cubic B-spline through the table, so its cells do not show.
  const weights = (t) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
  function cloudAt(x, y) {
    const column = (x - 240) / 12;
    const row = (y - 42) / 12;
    const i = Math.floor(column);
    const j = Math.floor(row);
    if (i < -1 || j < -1 || i > CLOUDS[0].length || j > CLOUDS.length) return 0;
    const across = weights(column - i);
    const down = weights(row - j);
    let sum = 0;
    for (let b = 0; b < 4; b += 1) {
      const line = CLOUDS[clamp(j + b - 1, 0, CLOUDS.length - 1)];
      for (let a = 0; a < 4; a += 1) sum += (line[i + a - 1] ?? 0) * across[a] * down[b];
    }
    return sum * clamp((CLOUDS.length - row) / 10);
  }

  function hash(x, y) {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  // Smooth noise from 0 to 1, in several sizes at once.
  function noise(x, y, octaves) {
    let sum = 0;
    let total = 0;
    let share = 0.5;
    for (let n = 0; n < octaves; n += 1) {
      const [i, j] = [Math.floor(x), Math.floor(y)];
      const [f, g] = [x - i, y - j];
      const s = f * f * (3 - 2 * f);
      const t = g * g * (3 - 2 * g);
      sum += share * ((hash(i, j) * (1 - s) + hash(i + 1, j) * s) * (1 - t) + (hash(i, j + 1) * (1 - s) + hash(i + 1, j + 1) * s) * t);
      total += share;
      share *= 0.55;
      [x, y] = [x * 1.6 - y * 1.2 + 17.3, x * 1.2 + y * 1.6];
    }
    return sum / total;
  }

  // The colour of one point, into `light`.
  function shade(x, y, pixel) {
    const dx = x - PLANET.x;
    const dy = y - PLANET.y;
    const depth = PLANET.r - Math.hypot(dx, dy);
    if (depth <= -24) {
      for (let c = 0; c < 3; c += 1) light[c] = SPACE[c];
      return;
    }
    const turn = Math.atan2(dx, -dy);
    lightAt((turn * 180) / Math.PI, Math.max(depth, 0));
    const night = 1 - clamp((depth - 300) / 500);
    for (let c = 0; c < 3; c += 1) light[c] *= night;
    if (depth < -pixel / 2) { // The thin air.
      const glow = 0.35 * Math.exp(depth / 4);
      for (let c = 0; c < 3; c += 1) light[c] = SPACE[c] + light[c] * glow;
      return;
    }
    const inner = clamp(depth / 35); // The bright rim stays smooth.
    if (inner && light[0] + light[1] + light[2] > 3) {
      // Streaks combed along the edge, and wound round the eye of the cyclone.
      const along = turn * PLANET.r;
      const bend = noise(along / 130, depth / 70, 3) - 0.5;
      let streak = noise(along / 55 + bend, depth / 7 + bend * 5, 4) - 0.5;
      // Not across the eye of the cyclone.
      streak *= 1 - Math.exp(-(((x - 1420) ** 2 + (y - 250) ** 2) / 5000));
      const puff = noise(x / 13 + bend * 3, y / 10 + bend * 3, 4) - 0.5;
      const broad = cloudAt(x + puff * 8, y + streak * 7) * 1.1;
      const gain = 2 ** (inner * (0.12 + broad + streak + puff * 0.7));
      const grey = (light[0] + light[1] + light[2]) / 3;
      const pale = 0.35 * inner * clamp(gain - 0.7); // Clouds have less colour than the sea.
      const sea = inner * clamp(grey / 12);
      for (let c = 0; c < 3; c += 1) light[c] = (light[c] + (grey - light[c]) * pale) * gain + SEA[c] * sea;
    }
    const cover = clamp(depth / pixel + 0.5);
    for (let c = 0; c < 3; c += 1) light[c] = light[c] * cover + SPACE[c] * (1 - cover);
  }

  // Paints rows of the planet into a canvas, and says which row is next.
  function paint(pen, from, until) {
    const { width, height } = pen.canvas;
    const scale = WIDE / width;
    const image = pen.createImageData(width, 1);
    let row = from;
    while (row < height && performance.now() < until) {
      for (let x = 0, at = 0; x < width; x += 1, at += 4) {
        shade((x + 0.5) * scale, (row + 0.5) * scale, scale);
        image.data[at] = light[0];
        image.data[at + 1] = light[1];
        image.data[at + 2] = light[2];
        image.data[at + 3] = 255;
      }
      pen.putImageData(image, 0, row);
      row += 1;
    }
    return row;
  }

  // A small picture first, in one go. The full one follows a few rows at a time,
  // so nothing stutters, and then does for every window size. It waits while
  // another theme or page shows, which needs the time itself.
  let planet = null;
  let more = null; // Paints the next rows, until all are there.
  let painting = 0;
  function makePlanet() {
    const [draft, rough] = sized(WIDE / 5, TALL / 5);
    paint(rough, 0, Infinity);
    planet = draft;
    const [full, pen] = sized(WIDE, TALL);
    let row = 0;
    more = () => {
      painting = 0;
      if (!showing()) return; // sky() goes on with it.
      row = paint(pen, row, performance.now() + 7);
      if (row < TALL) {
        painting = setTimeout(more, 4);
        return;
      }
      more = null;
      planet = full;
      redraw();
    };
  }

  // The planet keeps its shape. It spans the window, or more in a narrow one, so
  // it always runs off the bottom.
  function hang(pen, w, h) {
    const span = Math.max(w, (h * 16) / 9);
    const scale = span / WIDE;
    const left = (w - span) * (PLANET.x / WIDE);
    const top = 0.0232 * h - TOP * scale;
    pen.fillStyle = `rgb(${SPACE})`;
    pen.fillRect(0, 0, w, h);
    pen.drawImage(planet, left, top, span, TALL * scale);
    for (const [x, y, alpha, radius] of STARS) {
      pen.fillStyle = `rgb(225 230 245 / ${alpha})`;
      pen.beginPath();
      pen.arc(left + x * scale, top + y * scale, Math.max(radius * scale, 0.7), 0, 7);
      pen.fill();
    }
  }

  let backdrop = null; // { canvas, key, planet }
  // As large as the window, so not kept for the other themes.
  new MutationObserver(() => {
    if (document.body.dataset.theme !== "orbit") backdrop = null;
  }).observe(document.body, { attributeFilter: ["data-theme"] });
  let sizedAt = -Infinity;
  let settling = 0;
  window.addEventListener("resize", () => {
    sizedAt = performance.now();
    clearTimeout(settling);
    settling = setTimeout(redraw, SETTLE_MS + 10);
  });

  function sky(ctx, w, h) {
    if (!planet) makePlanet();
    if (more && !painting) painting = setTimeout(more, 50);
    const scale = ctx.getTransform().a;
    const key = [w, h, scale].join();
    // A copy at the window's own size is cheaper to draw every frame.
    if (backdrop?.key !== key || backdrop.planet !== planet) {
      if (backdrop && performance.now() - sizedAt < SETTLE_MS) {
        hang(ctx, w, h); // Straight from the big picture until the size settles.
        return;
      }
      const [canvas, pen] = sized(w * scale, h * scale);
      pen.scale(scale, scale);
      hang(pen, w, h);
      backdrop = { canvas, key, planet };
    }
    ctx.drawImage(backdrop.canvas, 0, 0, w, h);
  }

  // ---- The cover ----

  const art = document.getElementById("art");
  let cover = null; // { version, square }
  let version = 0; // Counts the covers: comparing their long data URLs every frame is slow.
  art.addEventListener("load", () => (version += 1));
  let changedAt = -Infinity; // When #art last changed.
  let holding = 0;
  new MutationObserver(() => {
    changedAt = performance.now();
    clearTimeout(holding);
    holding = setTimeout(redraw, HOLD_MS + 10); // To drop the last cover if no other came.
  }).observe(art, { attributeFilter: ["hidden", "src"] });

  // Follows #art. Between songs it is hidden for a moment, and the last cover stays.
  function follow(size) {
    if (!art.hidden && art.complete && art.naturalWidth) {
      if (cover?.version === version && cover.square.width === size) return;
      const side = Math.min(art.naturalWidth, art.naturalHeight);
      const [square, pen] = sized(size);
      pen.drawImage(art, (art.naturalWidth - side) / 2, (art.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      cover = { version, square };
    } else if (cover && performance.now() - changedAt > HOLD_MS) {
      cover = null;
    }
  }

  // The reel's own amber for a warm cover, otherwise the cover's hue (wave.js).
  function colours() {
    const hue = Number(/hsl\((\d+)/.exec(window.VinylAccent?.[0] ?? "")?.[1] ?? NaN);
    if (cover && window.VinylAccent?.[0] === "#ffffff") return { glow: "190 200 220", bars: "#eef0f5" };
    if (!cover || Number.isNaN(hue) || hue < 50 || hue > 340) return { glow: "255 118 42", bars: "#ffe9be" };
    const channel = (n) => {
      const k = (n + hue / 30) % 12;
      return Math.round(255 * (0.58 - 0.42 * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return { glow: [channel(0), channel(8), channel(4)].join(" "), bars: `hsl(${hue} 100% 87%)` };
  }

  // ---- The sound ----

  const HALF = 53; // Bars on each side; the other side is their mirror image.
  const TURN = (16.5 * Math.PI) / 180; // How far the ring turns in a second.
  const bars = new Array(HALF).fill(0);
  let heard = [];
  let asking = false;
  let loud = 0;
  let angle = Math.PI; // The lowest notes start at the bottom.
  let before = 0;

  async function ask() {
    if (asking) return;
    asking = true;
    heard = await invoke("wave_levels").catch(() => heard);
    asking = false;
  }

  function listen(time) {
    const dt = clamp(time - before, 0, 0.1);
    before = time;
    if (reduced.matches) {
      bars.fill(0);
      loud = 0;
      return;
    }
    ask();
    if (playing) angle = (angle + TURN * dt) % (2 * Math.PI);
    for (let i = 0; i < HALF; i += 1) {
      // Fewer bands are heard than there are bars: the ones between are mixed, and
      // each bar has its own small handicap, so they do not run in a smooth curve.
      const spot = (i / (HALF - 1)) * Math.max((heard?.length ?? 0) - 1, 0);
      const low = heard?.[Math.floor(spot)] ?? 0;
      const level = low + ((heard?.[Math.ceil(spot)] ?? 0) - low) * (spot % 1);
      // wave_levels spans 70 dB. The top 20 are rare, and high notes are quieter.
      const lift = level > 0 ? clamp((level * 70 + (i / HALF) * 14 - 12) / 50) : 0;
      const target = lift * (0.74 + 0.26 * hash(i, 7));
      bars[i] += (target - bars[i]) * (1 - Math.exp(-dt / (target > bars[i] ? 0.03 : 0.12)));
    }
    const mean = bars.reduce((sum, level) => sum + level, 0) / HALF;
    loud += (mean - loud) * (1 - Math.exp(-dt / 0.2));
  }

  const FALL = [[0, 1], [0.17, 0.95], [0.33, 0.85], [0.5, 0.6], [0.67, 0.34], [0.83, 0.12], [1, 0]];

  // Smaller in a tall window, clear of the words above and the player below.
  const radius = (w, h) => Math.min(h * 0.138, w * 0.14);

  function disc(ctx, w, h, r) {
    const scale = ctx.getTransform().a;
    follow(Math.round(r * 2 * scale));
    const { glow, bars: paint } = colours();
    ctx.save();
    ctx.translate(w / 2, h * 0.517);

    const warmth = ctx.createRadialGradient(0, 0, r * 0.9, 0, 0, r * 2.1);
    const strength = 0.22 + 0.3 * clamp(loud * 1.8);
    for (const [at, share] of FALL) warmth.addColorStop(at, `rgb(${glow} / ${strength * share})`);
    ctx.fillStyle = warmth;
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.1, 0, 7);
    ctx.fill();

    ctx.save();
    ctx.rotate(angle);
    ctx.strokeStyle = paint;
    ctx.lineWidth = r * 0.034;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let i = 0; i < HALF * 2; i += 1) {
      const level = bars[i < HALF ? i : HALF * 2 - 1 - i];
      const turn = ((i + 0.5) * Math.PI) / HALF;
      const [x, y] = [Math.sin(turn), -Math.cos(turn)];
      const end = r * (1.053 + 0.93 * level);
      ctx.moveTo(x * r * 0.98, y * r * 0.98);
      ctx.lineTo(x * end, y * end);
    }
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 7);
    ctx.fillStyle = "#17181d";
    ctx.fill();
    if (cover) {
      ctx.clip();
      ctx.drawImage(cover.square, -r, -r, r * 2, r * 2);
    }
    ctx.restore();
  }

  // ---- The clock ----

  // Each digit as thin strokes, 28 by 54, as no font on Windows looks like them.
  const DIGITS = [
    "M14 2C5 2 2 12 2 27S5 52 14 52 26 42 26 27 23 2 14 2Z",
    "M4 11L15 3V52M3 52H27",
    "M3 12C4 5 9 2 14 2 21 2 25 7 25 14 25 20 22 25 17 31L2 52H26",
    "M3 9C5 4 9 2 14 2 20 2 24 6 24 13 24 20 19 25 13 25H8M13 25C21 25 26 30 26 38 26 47 20 52 14 52 8 52 4 49 2 44",
    "M20 52V2L2 38H27",
    "M24 2H6L4 25C7 22 10 21 14 21 21 21 26 27 26 36 26 46 21 52 13 52 8 52 4 49 2 45",
    "M23 7C21 4 18 2 15 2 6 2 2 13 2 32 2 45 6 52 14 52 21 52 26 46 26 37 26 28 21 23 14 23 8 23 3 27 2 34",
    "M2 2H26L10 52",
    "M14 25C8 25 4 20 4 14S8 2 14 2 24 7 24 14 20 25 14 25C7 25 2 31 2 38S7 52 14 52 26 46 26 38 21 25 14 25Z",
    "M5 47C7 50 10 52 13 52 22 52 26 41 26 22 26 9 22 2 14 2 7 2 2 8 2 17 2 26 7 31 14 31 20 31 25 27 26 20",
  ].map((path) => new Path2D(path));

  let minute = 0;
  function clock(ctx, w, h) {
    const now = new Date();
    if (reduced.matches) { // Nothing else would move it on.
      clearTimeout(minute);
      minute = setTimeout(redraw, 60050 - (now.getTime() % 60000));
    }
    const unit = Math.max(h / 1080, 0.74); // Below that the date cannot be read.
    const date = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }).toUpperCase();
    ctx.save();
    // Under the page's buttons, which take two rows in a narrow window (lyricspage.css).
    ctx.translate(w - 10 * unit, w <= 760 ? 72 : 0);
    ctx.scale(unit, unit);
    ctx.font = '300 15px Bahnschrift, "Segoe UI Variable Text", "Segoe UI", sans-serif';
    ctx.letterSpacing = "1.2px";
    ctx.textAlign = "left"; // Other themes leave their own.
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "rgb(255 255 255 / 0.42)";
    const wide = ctx.measureText(date).width;
    ctx.fillText(date, -wide, 141);
    // The time starts just inside the date's first letter.
    ctx.translate(Math.min(10 - wide, -146), 63);
    ctx.strokeStyle = "rgb(255 255 255 / 0.62)";
    ctx.lineWidth = 4;
    ctx.lineCap = ctx.lineJoin = "round";
    for (const sign of [now.getHours(), now.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":")) {
      if (sign === ":") {
        ctx.fillStyle = ctx.strokeStyle;
        for (const y of [19, 50]) {
          ctx.beginPath();
          ctx.arc(5, y, 3.6, 0, 7);
          ctx.fill();
        }
        ctx.translate(13, 0);
      } else {
        ctx.stroke(DIGITS[sign]);
        ctx.translate(33, 0);
      }
    }
    ctx.restore();
  }

  function orbit(ctx, w, h, time) {
    sky(ctx, w, h);
    listen(time);
    const r = radius(w, h);
    disc(ctx, w, h, r);
    clock(ctx, w, h);
    window.VinylOrbitLyrics?.draw(ctx, w, h, r);
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { orbit });
})();
