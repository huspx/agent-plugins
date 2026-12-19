import type { ExtensionContext } from '@oh-my-pi/pi-coding-agent';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { runRefresh } from '../../plugins/omp-magpie/src/refresh.ts';
import { normalizeUsage } from '../../plugins/omp-magpie/src/usage.ts';

const card = { provider: 'office/codex', user: 'private+person@example.invalid', kind: 'subscription' };
const provider = 'local-alias';
const reading = { ...card, windows: [{ name: 'day', remaining: 0 }] };

/** 使用本机管理端点，检查账号参数只出现在指定 POST，模拟选择期间的身份变化。 */
async function scenario(options: {
  cards?: unknown[];
  action?: 'cancel' | 'switch' | 'deselect' | 'replace' | 'noninteractive' | 'close';
  status?: number;
  response?: unknown[];
  reread?: unknown[];
}) {
  const requests: string[] = [];
  const events: string[] = [];
  const ui: string[] = [];
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    assert.equal(request.headers.authorization, 'Bearer synthetic-refresh');
    const post = request.method === 'POST';
    response.writeHead(post ? options.status ?? 200 : 200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({
      object: 'list',
      data: post ? options.response ?? [card] : options.cards ?? [card],
    }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const controller = new AbortController();
  const binding = {
    root: `http://127.0.0.1:${address.port}/prefix`,
    identity: { providerId: provider, bindingId: 'bound' },
    apiKey: 'synthetic-refresh',
    collectorKey: 'synthetic-refresh',
    signal: controller.signal,
  };
  let current = binding;
  // OMP 的命令保留初始 model 快照，只有 models.current() 会读取切换后的模型。
  let model: { provider: string } | undefined = { provider };
  const ctx = {
    model,
    models: { current: () => model },
    hasUI: options.action !== 'noninteractive',
    ui: {
      async select(title: string, choices: string[]) {
        ui.push(title, ...choices);
        if (options.action === 'switch') model = { provider: 'another' };
        if (options.action === 'deselect') model = undefined;
        if (options.action === 'close') controller.abort();
        if (options.action === 'replace') current = { ...binding };
        return options.action === 'cancel' ? undefined : choices.at(-1);
      },
      notify(message: string) {
        ui.push(message);
      },
    },
    modelRegistry: {
      authStorage: {
        usage: {
          async invalidate(id: string) {
            events.push(`invalidate:${id}`);
          },
          async reports({ provider: id }: { provider: string }) {
            events.push(`reports:${id}`);
            return [normalizeUsage(
              binding.identity,
              { object: 'list', data: options.reread ?? [reading] },
              { limited: false },
              1,
            )];
          },
        },
      },
    },
  } as unknown as ExtensionContext;
  let failure = '';
  try {
    await runRefresh(ctx, {
      signal: controller.signal,
      async refreshBinding() {
        return current;
      },
    }, () => controller.signal.throwIfAborted());
  } catch (error) {
    failure = String(error);
  } finally {
    server.closeAllConnections();
    server.close();
    await once(server, 'close');
  }
  assert.doesNotMatch([failure, ...ui].join(), /private|example\.invalid|synthetic-refresh|user=|%40/);
  return { requests, events, failure, ui };
}

test('按原始路由和账号编码刷新，只失效并重读当前 OMP alias', async () => {
  const { requests, events, failure, ui } = await scenario({});
  assert.equal(failure, '');
  assert.deepEqual(requests, [
    'GET /prefix/v1/magpie/quotas',
    'POST /prefix/v1/magpie/quotas/refresh?provider=office%2Fcodex&user=private%2Bperson%40example.invalid',
  ]);
  assert.deepEqual(events, ['invalidate:local-alias', 'reports:local-alias']);
  assert.match(ui.join(), /已重读/);
});

test('非交互、取消、身份变化、重复或无效账号均不触发刷新', async () => {
  for (const action of ['cancel', 'switch', 'deselect', 'replace', 'close', 'noninteractive'] as const) {
    const result = await scenario({ action });
    assert.deepEqual(result.requests, action === 'noninteractive' ? [] : ['GET /prefix/v1/magpie/quotas']);
    assert.equal(!result.failure, action === 'cancel');
    assert.deepEqual(result.events, []);
  }
  for (const cards of [
    [],
    [card, { ...card, seat: 'same-target' }],
    [card, { ...card, user: card.user.toUpperCase() }],
    [{ ...card, user: 'ος' }, { ...card, user: 'ΟΣ' }],
    [{ ...card, user: ' ' }],
    [{ ...card, user: 'synthetic-refresh' }],
  ]) {
    const result = await scenario({ cards });
    assert.match(result.failure, /无法|没有可唯一定位/);
    assert.deepEqual(result.requests, ['GET /prefix/v1/magpie/quotas']);
  }
});

test('请求保留账号原文，响应与重读按同一路由忽略账号大小写，耗尽也算有效读数', async () => {
  const original = { ...card, user: card.user.toUpperCase() };
  const result = await scenario({ cards: [original], response: [card], reread: [reading] });
  assert.equal(result.failure, '');
  assert.equal(new URL(result.requests[1]!.slice(5), 'http://localhost').searchParams.get('user'), original.user);
  assert.match(result.ui.join(), /已重读/);
});

test('刷新被拒绝、卡片报错或目标歧义时不重读、不重发 POST', async () => {
  for (const options of [
    { status: 403 },
    { response: [{ ...card, error: card.user }] },
    { response: [card, { ...card, user: card.user.toUpperCase() }] },
  ]) {
    const result = await scenario(options);
    assert.equal(result.requests.filter(row => row.startsWith('POST')).length, 1);
    assert.match(result.failure, options.status ? /403/ : /有效刷新结果/);
    assert.deepEqual(result.events, []);
  }
});

test('预算、其他账号、同名异路由、失败或空读数均不能替代所选账号', async () => {
  const other = { ...reading, user: 'other' };
  for (const reread of [
    [],
    [other],
    [{ ...reading, provider: 'other/codex' }],
    [card, other],
    [{ ...reading, error: 'unavailable' }, other],
    [reading, { ...reading, seat: 'duplicate' }],
  ]) {
    const result = await scenario({ reread });
    assert.match(result.failure, /已接受刷新.*重读失败/);
    assert.doesNotMatch(result.ui.join(), /已重读/);
    assert.equal(result.requests.filter(row => row.startsWith('POST')).length, 1);
  }
});

test('所选账号延迟读取时保留提示，即使有上次读数也不报告成功', async () => {
  const result = await scenario({ reread: [{ ...reading, readDeferred: true }] });
  assert.equal(result.failure, '');
  assert.match(result.ui.join(), /延迟读取/);
  assert.doesNotMatch(result.ui.join(), /已重读/);
});
