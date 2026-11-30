import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { SCENES, sceneR } = require("../.tmp-landing-tests/lib/landing/trade-scenes.js");

const candles = scene => scene.closes.map((close, i) => {
  const open = i === 0 ? scene.open : scene.closes[i - 1];
  return { open, close, high: scene.wicks?.[i]?.high ?? Math.max(open, close) + 0.8, low: scene.wicks?.[i]?.low ?? Math.min(open, close) - 0.8 };
});

test("landing trades: each chart gives the result its row promises", () => {
  assert.equal(sceneR(SCENES.a), 2.6);
  assert.equal(sceneR(SCENES.b), -1);
  assert.equal(sceneR(SCENES.c), 0.04);
  assert.equal(SCENES.a.side, "short"); assert.equal(SCENES.b.side, "long"); assert.equal(SCENES.c.side, "long");
});

test("landing trades: entry and exit prices are inside their candles, stop and target on the right sides", () => {
  for (const [id, scene] of Object.entries(SCENES)) {
    const list = candles(scene);
    for (const point of [scene.entry, scene.exit]) {
      const c = list[point.i];
      assert.ok(c && point.price <= c.high + 1e-9 && point.price >= c.low - 1e-9, `${id}: price ${point.price} outside candle ${point.i}`);
    }
    const sign = scene.side === "long" ? 1 : -1;
    assert.ok(sign * (scene.target - scene.entry.price) > 0, `${id}: target on the wrong side`);
    assert.ok(sign * (scene.entry.price - scene.stop) > 0, `${id}: stop on the wrong side`);
    assert.ok(scene.exit.i > scene.entry.i, `${id}: exit before entry`);
  }
});
