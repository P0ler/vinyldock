// Extra text effects for Kinetic Stage. Each file in this folder adds some with
// VinylFx.add; kinetic.js runs them. Load this first.
//
// draw(ctx, o) draws the word centred on the origin. On entry the font is set to
// o.size, aligned centre/middle, the fill is white, and the context is saved, so
// nothing needs restoring. ctx.globalAlpha is already fading the word in:
// multiply it, do not set it. o:
//   text   the word or short phrase, in capitals
//   size   font size in px; o.width its measured width
//   font   the font family; o.weight 900
//   w, h   the whole stage
//   age    ms since the word appeared (huge when motion is reduced)
//   seed   a number for repeatable randomness with o.noise(n) in 0..1
//   hue, hue2   two hues taken from the cover
(() => {
  const list = [];
  const clamp = (t) => Math.min(Math.max(t, 0), 1);
  const ease = (t) => 1 - (1 - clamp(t)) ** 3;
  const pop = (t) => 1 + 2.7 * (clamp(t) - 1) ** 3 + 1.7 * (clamp(t) - 1) ** 2;
  const noise = (n) => {
    const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
    return x - Math.floor(x);
  };
  // Draws `text` letter by letter around the origin. `each(char, i, x, width)`
  // runs with the origin at that letter's centre; draw it at x.
  function letters(ctx, text, each) {
    const width = ctx.measureText(text).width;
    ctx.textAlign = "left";
    let before = "";
    [...text].forEach((char, i) => {
      const left = ctx.measureText(before).width - width / 2;
      before += char;
      const own = ctx.measureText(char).width;
      ctx.save();
      ctx.translate(left + own / 2, 0);
      each(char, i, -own / 2, own);
      ctx.restore();
    });
    ctx.textAlign = "center";
  }
  const add = (name, draw) => list.push({ name, draw });
  window.VinylFx = { list, add, clamp, ease, pop, noise, letters };
})();
