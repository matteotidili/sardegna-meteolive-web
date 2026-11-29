const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");

const html = readFileSync(new URL("../index.html", `file://${__filename}`), "utf8");
const start = html.indexOf("function blendSandwichPixels(");
assert.notEqual(start, -1, "Sandwich pixel compositor exists");
let depth = 0, end = -1, opened = false;
for (let i = start; i < html.length; i++) {
  if (html[i] === "{") { depth++; opened = true; }
  else if (html[i] === "}" && opened && --depth === 0) { end = i + 1; break; }
}
assert.notEqual(end, -1, "Sandwich pixel compositor is closed");
const blend = runInNewContext(`${html.slice(start, end)}; blendSandwichPixels`, {});

test("night uses the EUMETSAT thermal palette without recoloring", () => {
  const vis = new Uint8ClampedArray([128, 128, 128, 255]);
  const ir = new Uint8ClampedArray([20, 40, 80, 255]);
  assert.deepEqual([...blend(vis, ir, 0)], [...ir]);
});

test("daytime multiply blend preserves IR palette hues over grayscale VIS", () => {
  const vis = new Uint8ClampedArray([128, 128, 128, 255]);
  const ir = new Uint8ClampedArray([200, 40, 10, 255]);
  const result = blend(vis, ir, 1);
  assert.ok(result[0] > result[1] && result[1] > result[2]);
  assert.equal(result[3], 255);
  assert.deepEqual([...ir], [200, 40, 10, 255]);
});

test("twilight transitions continuously between thermal-only and daytime blend", () => {
  const make = () => new Uint8ClampedArray([128, 128, 128, 255]);
  const ir = new Uint8ClampedArray([200, 40, 10, 255]);
  const night = blend(make(), ir, 0), twilight = blend(make(), ir, 0.5), day = blend(make(), ir, 1);
  for (let channel = 0; channel < 3; channel++) {
    assert.ok(twilight[channel] > Math.min(night[channel], day[channel]) && twilight[channel] < Math.max(night[channel], day[channel]));
  }
});

test("empty infrared frames are rejected", () => {
  assert.throws(() => blend(new Uint8ClampedArray([0, 0, 0, 255]), new Uint8ClampedArray([0, 0, 0, 0]), 1), /Frame IR vuoto/);
});
