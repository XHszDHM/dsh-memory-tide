/**
 * scheduler.test.mjs — 每日归纳的启动回归测试。
 *
 * 0.1.9 的定时器从没启动过：插件只声明了 tools，宿主代理在读取
 * ctx.setInterval 时直接抛错；这一步又在 try 外面，apply 的 catch 把错吞了。
 * 这里守住两件事：timer 必须声明；拿不到宿主定时器时也不能拖垮启动。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as plugin from '../src/index.js';
import { startDailyTend } from '../src/scheduler.js';

test('插件声明 timer 依赖，宿主才会提供 ctx.setInterval', () => {
  assert.deepEqual(plugin.inject, ['tools', 'timer']);
});

test('宿主有定时器时，用它排程并在卸载时回收', () => {
  let scheduled;
  let disposed = 0;
  const ctx = {
    setInterval(callback, delay) {
      scheduled = { callback, delay };
      return () => { disposed += 1; };
    }
  };

  const stop = startDailyTend(ctx, { getDefaultRoot: () => undefined, intervalMs: 12345 });
  try {
    assert.equal(typeof scheduled?.callback, 'function');
    assert.equal(scheduled.delay, 12345);
  } finally {
    stop();
  }
  assert.equal(disposed, 1);
});

test('没注入 timer 的严格 ctx 不会让启动抛错，退回全局定时器', () => {
  const strictCtx = new Proxy({}, {
    get(_target, property) {
      if (property === 'setInterval') {
        throw new Error('cannot get property "setInterval" without inject');
      }
      return undefined;
    }
  });

  let stop;
  assert.doesNotThrow(() => {
    stop = startDailyTend(strictCtx, { getDefaultRoot: () => undefined, intervalMs: 60000 });
  });
  assert.equal(typeof stop, 'function');
  stop();
});
