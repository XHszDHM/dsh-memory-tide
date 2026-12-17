/**
 * tend.test.mjs — 降温规则的回归测试。
 *
 * 0.1.10 及以前，旧日子只要累计被查满 3 次，过了 90 天也一直留在热档；
 * 钉子只从 pinnedAt 算，解钉后还会凭旧次数立刻弹回。这里全部用临时目录。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { DEFAULTS } from '../src/config.js';
import { memoryPaths, isoDay } from '../src/paths.js';
import { writeDay, listDays, loadUsage, saveUsage } from '../src/store.js';
import { tendTide } from '../src/tend.js';

/** 本地中午的某一天：避开时区换日，文件日期和活动日期都对得上。 */
function ago(days, hour = 12) {
  const date = new Date();
  date.setHours(hour, 0, 0, 0);
  date.setDate(date.getDate() - days);
  return { day: isoDay(date), stamp: date.toISOString() };
}

async function setup(t, entries) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tide-tend-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const paths = memoryPaths(root);
  const days = {};
  for (const [day, { tier = 'hot', ...entry }] of Object.entries(entries)) {
    await writeDay(paths, tier, day, `# ${day}\n`);
    days[day] = { hits: 0, lastHit: null, pinned: false, pinnedAt: null, ...entry };
  }
  await saveUsage(paths, { version: 1, days });
  return { paths, config: { ...DEFAULTS } };
}

test('凭次数留热有有效期：第 90 天还热，第 91 天沉档', async (t) => {
  const at90 = ago(90);
  const at91 = ago(91);
  const { paths, config } = await setup(t, {
    [at90.day]: { hits: 3, lastHit: at90.stamp },
    [at91.day]: { hits: 3, lastHit: at91.stamp }
  });

  const report = await tendTide(paths, config);
  const hot = await listDays(paths, 'hot');
  const cold = await listDays(paths, 'cold');
  assert.ok(hot.includes(at90.day), '90 天内仍可凭次数留在热档');
  assert.ok(cold.includes(at91.day), '超过 90 天不再凭旧次数留热');
  assert.deepEqual(report.toCold, [at91.day]);
});

test('有效期跟配置走：把 pinMaxDays 改成 80，第 81 天就沉', async (t) => {
  const at80 = ago(80);
  const at81 = ago(81);
  const { paths, config } = await setup(t, {
    [at80.day]: { hits: 10, lastHit: at80.stamp },
    [at81.day]: { hits: 10, lastHit: at81.stamp }
  });

  const report = await tendTide(paths, { ...config, promoteHits: 10, pinMaxDays: 80 });
  const hot = await listDays(paths, 'hot');
  const cold = await listDays(paths, 'cold');
  assert.ok(hot.includes(at80.day));
  assert.ok(cold.includes(at81.day));
  assert.deepEqual(report.toCold, [at81.day]);
});

test('钉住看最后被查：最近查过的老钉子不松，刚钉但久没查的会松', async (t) => {
  const oldPin = ago(120);
  const freshHit = ago(10);
  const recentPin = ago(110);
  const recentPinAt = ago(1).stamp;
  const staleHit = ago(91);
  const { paths, config } = await setup(t, {
    [oldPin.day]: { hits: 6, lastHit: freshHit.stamp, pinned: true, pinnedAt: oldPin.stamp },
    [recentPin.day]: { hits: 6, lastHit: staleHit.stamp, pinned: true, pinnedAt: recentPinAt }
  });

  const report = await tendTide(paths, config);
  const usage = await loadUsage(paths);
  assert.ok((await listDays(paths, 'hot')).includes(oldPin.day));
  assert.equal(usage.days[oldPin.day].pinned, true, 'pinnedAt 很老但 lastHit 很新，不应解钉');
  assert.ok((await listDays(paths, 'cold')).includes(recentPin.day));
  assert.equal(usage.days[recentPin.day].pinned, false, '以 lastHit 为准，不是以 pinnedAt 为准');
  assert.equal(usage.days[recentPin.day].pinnedAt, null);
  assert.deepEqual(report.unpinned, [recentPin.day]);
});

test('解钉后旧次数不会当场把热档记忆钉回去，第二轮也不反弹', async (t) => {
  const at = ago(150);
  const { paths, config } = await setup(t, {
    [at.day]: { hits: 8, lastHit: ago(95).stamp, pinned: true, pinnedAt: at.stamp }
  });

  const first = await tendTide(paths, config);
  assert.deepEqual(first.unpinned, [at.day]);
  assert.deepEqual(first.toCold, [at.day]);
  assert.deepEqual(first.toHot, []);
  assert.ok((await listDays(paths, 'cold')).includes(at.day));

  const second = await tendTide(paths, config);
  assert.deepEqual(second.unpinned, []);
  assert.deepEqual(second.toHot, []);
  assert.ok((await listDays(paths, 'cold')).includes(at.day));
  const usage = await loadUsage(paths);
  assert.equal(usage.days[at.day].pinned, false);
  assert.equal(usage.days[at.day].pinnedAt, null);
});

test('冷档过期不升回，最近被查够次数才升回并钉住', async (t) => {
  const stale = ago(40);
  const warm = ago(35);
  const { paths, config } = await setup(t, {
    [stale.day]: { tier: 'cold', hits: 7, lastHit: ago(91).stamp },
    [warm.day]: { tier: 'cold', hits: 5, lastHit: ago(5).stamp }
  });

  const report = await tendTide(paths, config);
  const hot = await listDays(paths, 'hot');
  const cold = await listDays(paths, 'cold');
  const usage = await loadUsage(paths);
  assert.ok(cold.includes(stale.day));
  assert.equal(usage.days[stale.day].pinned, false);
  assert.ok(hot.includes(warm.day));
  assert.equal(usage.days[warm.day].pinned, true);
  assert.deepEqual(report.toHot, [warm.day]);
});

test('冷档里还钉着的过期钉子只解钉，不升回也不当场重新钉住', async (t) => {
  const at = ago(50);
  const { paths, config } = await setup(t, {
    [at.day]: { tier: 'cold', hits: 9, lastHit: ago(95).stamp, pinned: true, pinnedAt: ago(20).stamp }
  });

  const report = await tendTide(paths, config);
  assert.deepEqual(report.unpinned, [at.day]);
  assert.deepEqual(report.toHot, []);
  assert.ok((await listDays(paths, 'cold')).includes(at.day));
  const usage = await loadUsage(paths);
  assert.equal(usage.days[at.day].pinned, false);
});

test('预演报出解钉和沉档，但不改文件也不改用量台账', async (t) => {
  const at = ago(120);
  const pinnedAt = ago(10).stamp;
  const { paths, config } = await setup(t, {
    [at.day]: { hits: 9, lastHit: ago(95).stamp, pinned: true, pinnedAt }
  });

  const report = await tendTide(paths, config, { dryRun: true });
  assert.deepEqual(report.unpinned, [at.day]);
  assert.deepEqual(report.toCold, [at.day]);
  assert.ok((await listDays(paths, 'hot')).includes(at.day));
  const usage = await loadUsage(paths);
  assert.equal(usage.days[at.day].pinned, true);
  assert.equal(usage.days[at.day].pinnedAt, pinnedAt);
});

test('没时间记录或时间坏掉的按失效处理；没 lastHit 的钉子才退回 pinnedAt', async (t) => {
  const noHit = ago(30);
  const badHit = ago(31);
  const pinNoHit = ago(32);
  const pinOld = ago(33);
  const { paths, config } = await setup(t, {
    [noHit.day]: { hits: 10, lastHit: null },
    [badHit.day]: { hits: 10, lastHit: 'not-a-timestamp' },
    [pinNoHit.day]: { hits: 0, lastHit: null, pinned: true, pinnedAt: ago(10).stamp },
    [pinOld.day]: { hits: 6, lastHit: null, pinned: true, pinnedAt: ago(91).stamp }
  });

  const report = await tendTide(paths, config);
  const hot = await listDays(paths, 'hot');
  const cold = await listDays(paths, 'cold');
  const usage = await loadUsage(paths);
  assert.ok(cold.includes(noHit.day));
  assert.ok(cold.includes(badHit.day));
  assert.ok(hot.includes(pinNoHit.day));
  assert.equal(usage.days[pinNoHit.day].pinned, true);
  assert.ok(cold.includes(pinOld.day));
  assert.equal(usage.days[pinOld.day].pinned, false);
  assert.deepEqual(report.unpinned, [pinOld.day]);
});

test('lastHit 按本地日期判过期，不直接切 UTC 字符串', async (t) => {
  const date = new Date();
  date.setHours(0, 30, 0, 0);
  date.setDate(date.getDate() - 90);
  const localDay = isoDay(date);
  const utcSlice = date.toISOString().slice(0, 10);
  if (localDay === utcSlice) {
    t.skip('当前时区下 UTC 日期与本地日期相同，无法构造跨日样本');
    return;
  }
  const { paths, config } = await setup(t, {
    [localDay]: { hits: 3, lastHit: date.toISOString() }
  });

  await tendTide(paths, config);
  assert.ok((await listDays(paths, 'hot')).includes(localDay), '本地日期刚好 90 天，UTC 字符串会误算成 91 天');
});
