import assert from 'node:assert/strict';
import { createServer } from 'node:http';

export const fixtureKeys = Object.freeze({ A: 'smoke-fixture-credential-a', B: 'smoke-fixture-credential-b' });
export const resetAt = '2031-01-02T03:04:05Z';

/** 三种协议目录供真实路由验收；缺价控制仅服务于插件 callback 的跨源/跨 key 隔离。 */
function catalog() {
  const base = {
    object: 'model',
    context_window: 4096,
    max_output_tokens: 512,
    modalities: { input: ['text', 'image'] },
    reasoning: false,
  };
  const pricing = {
    prompt: '0.0000003',
    completion: '0.0000009',
    input_cache_read: '0.0000001',
    input_cache_write: '0.0000002',
  };
  return {
    object: 'list',
    data: [
      { ...base, id: 'smoke-anthropic', native_endpoints: ['/v1/messages'], pricing },
      { ...base, id: 'smoke-responses', max_context_window: 32768, native_endpoints: ['/v1/responses'], pricing },
      { ...base, id: 'smoke-completions', pricing },
    ],
  };
}

/** 启动仅监听 loopback 的宿主验收服务，使用显式屏障控制 HTTP 竞态而非依赖响应延时。 */
export async function startFixture() {
  const requests = [];
  const pending = [];
  const tasks = [];
  const taskWaiters = [];
  const results = new Map();
  const resultWaiters = new Map();
  let sequence = 0;
  let generationSequence = 0;
  let holdKey;
  let holdEndpoint;
  let holdPrefix;
  const modelHolds = new Map();
  const missingPrices = new Set();
  const identityFailures = new Set();
  let generationAllowed = false;
  let root;
  const json = (res, value, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(value));
  };
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, root);
      if (url.pathname === '/__smoke/next') {
        if (tasks.length) json(res, tasks.shift());
        else {
          taskWaiters.push(res);
          res.on('close', () => {
            const index = taskWaiters.indexOf(res);
            if (index >= 0) taskWaiters.splice(index, 1);
          });
        }
        return;
      }
      if (url.pathname === '/__smoke/result' && req.method === 'POST') {
        let text = '';
        for await (const chunk of req) text += chunk;
        const result = JSON.parse(text);
        results.set(result.id, result);
        resultWaiters.get(result.id)?.(result);
        json(res, { ok: true });
        return;
      }
      if (url.pathname === '/__smoke/state') {
        json(res, {
          held: pending.filter(item => !item.res.destroyed).length,
          heldRequests: pending.filter(item => !item.res.destroyed).map(({ row }) => ({
            path: row.path,
            query: row.query,
            credential: row.credential,
          })),
          aborted: requests.filter(row => row.aborted).length,
          generationPosts: requests.filter(row => row.generation).length,
          requests: requests.map((
            { path, query, credential, generation, aborted, priceHeader, marker, tools, model },
          ) => ({ path, query, credential, generation, aborted, priceHeader, marker, tools, model })),
        });
        return;
      }
      if (url.pathname === '/__smoke/hold') {
        holdKey = url.searchParams.get('key') || undefined;
        holdEndpoint = url.searchParams.get('endpoint') || undefined;
        holdPrefix = url.searchParams.get('prefix') || undefined;
        json(res, { ok: true });
        return;
      }
      if (url.pathname === '/__smoke/hold-models') {
        modelHolds.set(url.searchParams.get('key') || '*', url.searchParams.get('prefix') || '');
        json(res, { ok: true });
        return;
      }
      if (url.pathname === '/__smoke/catalog') {
        const identity = `${url.searchParams.get('prefix') || ''}:${url.searchParams.get('key') || '*'}`;
        if (url.searchParams.get('prices') === 'missing') missingPrices.add(identity);
        else missingPrices.delete(identity);
        json(res, { ok: true });
        return;
      }
      if (url.pathname === '/__smoke/identity') {
        const prefix = url.searchParams.get('prefix');
        if (url.searchParams.get('fail') === 'true') identityFailures.add(prefix);
        else identityFailures.delete(prefix);
        json(res, { ok: true });
        return;
      }
      // 按 key 释放已到达的请求，允许新身份先完成、旧身份后返回，复现过期响应边界。
      if (url.pathname === '/__smoke/release') {
        const key = url.searchParams.get('key');
        if (!key) {
          holdKey = undefined;
          holdEndpoint = undefined;
          holdPrefix = undefined;
          modelHolds.clear();
        } else modelHolds.delete(key);
        for (let index = pending.length - 1; index >= 0; index--) {
          const item = pending[index];
          if (key && item.row.credential !== key) continue;
          pending.splice(index, 1);
          if (!item.res.destroyed) item.send();
        }
        json(res, { ok: true });
        return;
      }
      const bearer = req.headers.authorization?.replace(/^Bearer\s+/i, '');
      const credential = bearer === fixtureKeys.A
        ? 'A'
        : bearer === fixtureKeys.B
        ? 'B'
        : bearer
        ? 'unexpected'
        : 'none';
      const row = {
        path: url.pathname,
        query: url.search,
        credential,
        generation: req.method === 'POST' && !url.pathname.endsWith('/v1/magpie/quotas/refresh'),
        affinity: !!req.headers['x-session-affinity'],
        marker: bearer === '__omp_magpie_usage_local__',
        priceHeader: req.headers['x-magpie-prices'] === '1',
        aborted: false,
      };
      requests.push(row);
      res.on('close', () => {
        if (!res.writableEnded) row.aborted = true;
      });
      const respond = send => {
        const endpoint = url.pathname.split('/').at(-1);
        if (
          holdKey === credential && (!holdEndpoint || holdEndpoint === endpoint)
          && (!holdPrefix || url.pathname.startsWith(holdPrefix))
        ) pending.push({ res, send, row });
        else send();
      };
      if (req.method === 'POST' && url.pathname === '/local/v1/magpie/quotas/refresh') {
        assert.equal(credential, 'none');
        assert.equal(url.search, '?provider=office%2Fcodex&user=fixture-account');
        json(res, { object: 'list', data: [{ provider: 'office/codex', user: 'fixture-account' }] });
        return;
      }
      if (
        req.method === 'POST' && generationAllowed && credential === 'A'
        && url.pathname.startsWith('/created/v1/images/')
      ) {
        const body = await new Response(req).json();
        assert.equal(body.model, 'office/codex/gpt-image-2');
        const edit = url.pathname.endsWith('/edits');
        assert.equal(body.n, edit ? 3 : 2);
        if (edit) assert.match(body.images[0].image_url, /^data:image\/png;base64,/);
        else assert.equal(url.pathname, '/created/v1/images/generations');
        const b64_json =
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGACZ9mCgAAAABJRU5ErkJggg==';
        json(res, { data: Array.from({ length: body.n }, () => ({ b64_json })) });
        return;
      }
      if (
        req.method === 'POST' && generationAllowed && credential === 'A'
        && url.pathname === '/created/v1/audio/transcriptions'
      ) {
        const form = await new Response(req, { headers: { 'content-type': req.headers['content-type'] } }).formData();
        assert.equal(form.get('model'), 'office/codex/codex-transcribe');
        assert.equal(form.get('response_format'), 'json');
        assert.equal(await form.get('file').text(), 'synthetic audio');
        json(res, { text: 'fixture transcription' });
        return;
      }
      if (req.method === 'POST') {
        const chat = url.pathname === '/created/v1/chat/completions' || url.pathname === '/child/v1/chat/completions';
        const responses = url.pathname === '/created/v1/responses';
        const hook = ['/smoke-late/v1/chat/completions', '/command/v1/chat/completions'].includes(url.pathname);
        if (
          !generationAllowed || (credential !== 'A' && !(hook && credential === 'B')) || (!chat && !responses && !hook)
        ) {
          json(res, { error: { message: 'fixture rejects generation' } }, 405);
          return;
        }
        let text = '';
        for await (const chunk of req) text += chunk;
        const body = JSON.parse(text);
        const expectedModel = hook || url.pathname.startsWith('/child/')
          ? 'smoke-static'
          : responses
          ? 'smoke-responses'
          : 'smoke-completions';
        if (body.model !== expectedModel) {
          json(res, { error: { message: 'fixture rejects unexpected model' } }, 405);
          return;
        }
        const tools = (body.tools ?? []).map(tool =>
          responses
            ? { name: tool.name, strict: tool.strict }
            : { name: tool.function?.name, strict: tool.function?.strict }
        );
        row.model = body.model;
        row.tools = tools;
        const child = url.pathname.startsWith('/child/');
        const taskTool = tools.find(tool => tool.name === 'task');
        const inputs = responses ? body.input : body.messages;
        const last = Array.isArray(inputs) ? inputs.at(-1) : undefined;
        const afterTask = last?.type === 'function_call_output' || last?.role === 'tool';
        let name, args, content;
        if (hook) content = 'fixture complete';
        else if (child) {
          name = 'yield';
          args = { data: 'SMOKE_CHILD_RESULT_42' };
        } else if (!afterTask) {
          name = 'task';
          args = { agent: 'smoke-child', task: 'Return the fixture result.', solutionSpace: 'One fixed result.' };
          // 模拟部分兼容网关对省略 strict 的可选字段补空字符串；显式 false 才保留原参数。
          if (taskTool?.strict === undefined) Object.assign(args, { sourceSession: '', model: '' });
        } else {
          content = JSON.stringify(last).includes('SMOKE_CHILD_RESULT_42')
            ? 'SMOKE_PARENT_RECEIVED_42'
            : 'SMOKE_TASK_FAILED';
        }
        // 多轮 task 与协议切换会重放历史；每次生成都使用唯一的 call/response ID。
        const generationId = ++generationSequence;
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        if (responses) {
          const emit = event => res.write(`data: ${JSON.stringify(event)}\n\n`);
          const item = name
            ? {
              id: `fc_smoke_${generationId}`,
              type: 'function_call',
              call_id: `call_smoke_${generationId}`,
              name,
              arguments: '',
            }
            : { id: `msg_smoke_${generationId}`, type: 'message', role: 'assistant', content: [] };
          emit({ type: 'response.created', response: { id: `resp_smoke_${generationId}` } });
          emit({ type: 'response.output_item.added', output_index: 0, item });
          if (name) {
            emit({
              type: 'response.function_call_arguments.delta',
              item_id: item.id,
              output_index: 0,
              delta: JSON.stringify(args),
            });
          } else {
            emit({
              type: 'response.output_text.delta',
              item_id: item.id,
              output_index: 0,
              content_index: 0,
              delta: content,
            });
          }
          emit({
            type: 'response.output_item.done',
            output_index: 0,
            item: name
              ? { ...item, arguments: JSON.stringify(args), status: 'completed' }
              : { ...item, content: [{ type: 'output_text', text: content, annotations: [] }], status: 'completed' },
          });
          emit({
            type: 'response.completed',
            response: {
              id: `resp_smoke_${generationId}`,
              status: 'completed',
              usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
            },
          });
        } else {
          const chunk = {
            id: `smoke-completion-${generationId}`,
            object: 'chat.completion.chunk',
            created: 1,
            model: body.model,
            choices: [{
              index: 0,
              delta: name
                ? {
                  role: 'assistant',
                  tool_calls: [{
                    index: 0,
                    id: `call_smoke_${generationId}`,
                    type: 'function',
                    function: { name, arguments: JSON.stringify(args) },
                  }],
                }
                : { role: 'assistant', content },
              finish_reason: null,
            }],
          };
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
          res.write(
            `data: ${
              JSON.stringify({
                ...chunk,
                choices: [{ index: 0, delta: {}, finish_reason: name ? 'tool_calls' : 'stop' }],
                usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
              })
            }\n\n`,
          );
        }
        res.end('data: [DONE]\n\n');
        return;
      }
      if (row.marker || credential === 'unexpected') {
        json(res, { error: 'unexpected credential' }, 401);
        return;
      }
      if (url.pathname.endsWith('/v1/models')) {
        const prefix = url.pathname.slice(0, -'/v1/models'.length);
        const missing = missingPrices.has(`${prefix}:${credential}`) || missingPrices.has(`${prefix}:*`);
        const kind = url.searchParams.get('kind');
        const payload = kind
          ? {
            object: 'list',
            data: [{
              object: 'model',
              kind,
              id: kind === 'image' ? 'office/codex/gpt-image-2' : 'office/codex/codex-transcribe',
              pricing: { prompt: '0', completion: '0' },
            }],
          }
          : catalog();
        if (missing) { for (const model of payload.data) delete model.pricing; }
        // 在挂起前固定响应内容，让源或 key 切换后返回的仍是旧请求数据。
        const send = () => json(res, payload);
        const heldPrefix = modelHolds.get(credential) ?? modelHolds.get('*');
        if (heldPrefix !== undefined && prefix.startsWith(heldPrefix)) pending.push({ res, send, row });
        else send();
        return;
      }
      if (url.pathname.endsWith('/v1') || url.pathname.endsWith('/api/hello')) {
        const prefix = url.pathname.replace(/\/(?:v1|api\/hello)$/, '');
        if (identityFailures.has(prefix)) json(res, { error: 'fixture identity unavailable' }, 503);
        else json(res, { name: 'magpie', version: '0.1.1451' });
        return;
      }
      if (url.pathname.endsWith('/v1/magpie/accounts')) {
        assert.equal(url.search, '?models=1');
        json(res, {
          object: 'list',
          data: [
            { provider: 'office', on: true, kind: 'key', models: ['codex/gpt-image-2', 'codex/codex-transcribe'] },
          ],
        });
        return;
      }
      if (url.pathname.endsWith('/v1/magpie/quotas')) {
        const send = () => {
          if (url.pathname.startsWith('/ordinary')) {
            json(res, { error: 'subscription forbidden' }, 403);
            return;
          }
          json(res, {
            object: 'list',
            data: [
              {
                provider: 'office/codex',
                kind: 'subscription',
                user: 'fixture-account',
                alias: 'fixture-alias',
                plan: 'fixture-plan',
                from: 'fixture-upstream',
                balance: '$12.50',
                until: '2032-02-03T04:05:06Z',
                renew: 'auto',
                lastServedAt: '2030-12-31T01:02:03Z',
                last: true,
                readAt: '2031-01-01T00:00:00Z',
                asOf: '2031-01-01T00:00:00Z',
                resets: {
                  count: 3,
                  until: '2032-01-01T00:00:00Z',
                  fiveHour: 2,
                  weekly: 1,
                  team: true,
                  byWindow: true,
                  each: [{ window: 'fiveHour', until: '2032-01-01T00:00:00Z' }],
                },
                resetsUsed: [{ at: '2030-12-30T00:00:00Z', why: 'hand', windows: 1 }],
                windows: [
                  { name: 'fixture-exhausted-window', used: 100, remaining: 0, resetsAt: resetAt },
                  {
                    name: 'fixture-text-window',
                    text: true,
                    unlimited: true,
                    display: `fixture text information ${bearer || 'keyless'}\u001b[31m`,
                    used: 0,
                    remaining: 100,
                    holds: {
                      tokens: 50000,
                      priced: true,
                      cost: 2.5,
                      used: 20,
                      routed: { calls: 4, tokens: 10000, cacheRead: 30, cacheWrite: 5, cost: 0.5 },
                      since: '2030-12-01T00:00:00Z',
                    },
                  },
                  { name: 'fixture-cny-window', unit: 'CNY', amount: 200, limit: 1000, used: 20, remaining: 80 },
                  { name: 'fixture-pool-window', pool: 'pool-alpha', used: 10, remaining: 90, holdsWhy: 'low' },
                  { name: 'fixture-pool-window', pool: 'pool-beta', used: 20, remaining: 80, holdsWhy: 'clock' },
                ],
              },
              {
                provider: 'office/other',
                kind: 'subscription',
                user: 'fixture-other',
                renew: 'off',
                resets: { count: 7, until: '2033-03-04T00:00:00Z' },
                windows: [{ name: 'fixture-available-window', used: 20, remaining: 80, resetsAt: resetAt }],
              },
              { provider: 'office/idle', user: 'fixture-idle', resets: { count: 0 }, windows: [] },
              {
                provider: 'office/stale',
                user: 'fixture-stale',
                error: 'fixture-read-error',
                readDeferred: true,
                readAt: '2031-05-06T00:00:00Z',
                asOf: '2031-05-05T00:00:00Z',
                resets: { count: 4, until: '2034-04-05T00:00:00Z' },
                windows: [{ name: 'fixture-stale-window', used: 30, remaining: 70 }],
              },
            ],
          });
        };
        respond(send);
        return;
      }
      if (url.pathname.endsWith('/v1/magpie/limit')) {
        const tokens = credential === 'B' ? 222 : 111;
        respond(() =>
          json(res, {
            limited: true,
            limits: [
              {
                period: 'day',
                tokenLimit: 1000,
                tokens,
                tokensLeft: 1000 - tokens,
                costLimit: 10,
                cost: 1.25,
                costLeft: 8.75,
                reset: resetAt,
                start: '2031-01-01T00:00:00Z',
                calls: 7,
                cacheReads: false,
                spent: false,
                unpriced: 2,
                reserved: 3,
                reservedCost: 0.1,
                inFlight: 1,
              },
              {
                period: 'week',
                tokenLimit: 7000,
                tokens: 333,
                tokensLeft: 6667,
                costLimit: 70,
                cost: 4.5,
                costLeft: 65.5,
                reset: resetAt,
                cacheReads: true,
                unpriced: 5,
                reserved: 9,
                reservedCost: 0.2,
              },
            ],
          })
        );
        return;
      }
      json(res, { error: 'fixture route not found' }, 404);
    } catch {
      if (!res.headersSent) json(res, { error: 'fixture request failed' }, 500);
      else res.end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert(address && typeof address === 'object');
  root = `http://127.0.0.1:${address.port}`;
  return {
    root,
    requests,
    allowGeneration(value) {
      generationAllowed = value;
    },
    async command(action, payload = {}, timeoutMs = 45000) {
      const id = String(++sequence);
      const task = { id, action, ...payload };
      const waiter = taskWaiters.shift();
      if (waiter) json(waiter, task);
      else tasks.push(task);
      let timer;
      try {
        return await Promise.race([
          results.has(id) ? Promise.resolve(results.get(id)) : new Promise(resolve => resultWaiters.set(id, resolve)),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`probe deadline: ${action}`)), timeoutMs);
          }),
        ]);
      } finally {
        clearTimeout(timer);
        resultWaiters.delete(id);
      }
    },
    async close() {
      for (const item of pending.splice(0)) item.res.destroy();
      for (const waiter of taskWaiters.splice(0)) waiter.destroy();
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    },
  };
}
