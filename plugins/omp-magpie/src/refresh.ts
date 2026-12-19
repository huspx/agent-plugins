import type { ExtensionContext } from '@oh-my-pi/pi-coding-agent';
import type { BindingOwner } from './bindings.ts';
import { fetchQuotas, GatewayError, refreshQuota, sanitizeDiagnostic } from './gateway.ts';
import { quotaReadState, quotaTargetId } from './usage.ts';

type Target = { provider: string; user: string; id: string };

function cards(payload: unknown): unknown[] {
  if (
    payload && typeof payload === 'object' && 'object' in payload && payload.object === 'list'
    && 'data' in payload && Array.isArray(payload.data)
  ) return payload.data;
  throw new Error('omp-magpie: 网关未返回有效的账号列表');
}

/** 刷新接口只接受 provider 和 user。不同席位共享同一对参数时，无法安全地只刷新一个账号。 */
function targets(payload: unknown, bindingId: string, key?: string): Map<string, Target> {
  const unique = new Map<string, Target | undefined>();
  for (const card of cards(payload)) {
    if (!card || typeof card !== 'object' || !('provider' in card) || !('user' in card)) continue;
    const { provider, user } = card;
    if (typeof provider !== 'string' || typeof user !== 'string' || !provider.trim() || !user.trim()) continue;
    const id = quotaTargetId(bindingId, provider, user);
    // 即便某行不能安全展示，也不能让同一目标的其他行绕过唯一性检查。
    const eligible = !unique.has(id) && provider.trim() === provider && user.trim() === user
      && sanitizeDiagnostic(provider, key) === provider && sanitizeDiagnostic(user, key) === user;
    unique.set(id, eligible ? { provider, user, id } : undefined);
  }
  const choices = new Map<string, Target>();
  for (const target of unique.values()) {
    if (!target) continue;
    const name = target.user.split('@', 1)[0]!;
    const masked = name.length > 3 ? `${name[0]}…${name.at(-1)}` : '***';
    choices.set(`${choices.size + 1}. ${target.provider} · ${masked}`, target);
  }
  return choices;
}

/** 仅交互命令可以发 POST。选择框跨越任意时长，提交前必须同时复核会话、当前 provider 和租约。 */
export async function runRefresh(
  ctx: ExtensionContext,
  owner: Pick<BindingOwner, 'signal' | 'refreshBinding'>,
  checkSession: () => void,
): Promise<void> {
  if (!ctx.hasUI) throw new Error('omp-magpie: /magpie refresh 仅支持交互选择单个账号');
  // 命令上下文的 model 是创建时的快照，跨 await 必须查询实时模型。
  const providerId = ctx.models.current()?.provider;
  if (!providerId) throw new Error('omp-magpie: 请先选择已连接的 Magpie 模型');
  const binding = await owner.refreshBinding(providerId);
  const signal = AbortSignal.any([owner.signal, binding.signal]);
  const check = () => {
    checkSession();
    if (signal.aborted || ctx.models.current()?.provider !== providerId) {
      throw new Error('omp-magpie: 连接已变化，请重新选择账号');
    }
  };
  check();
  const { bindingId } = binding.identity;
  const choices = targets(await fetchQuotas(binding.root, binding, signal), bindingId, binding.apiKey);
  check();
  if (!choices.size) throw new Error('omp-magpie: 没有可唯一定位的账号，未发起刷新');
  const choice = await ctx.ui.select('Magpie：选择要刷新的账号', ['取消', ...choices.keys()], { signal });
  const target = choice && choices.get(choice);
  if (!target) return;
  check();
  const latest = await owner.refreshBinding(providerId);
  check();
  if (latest !== binding) throw new Error('omp-magpie: 账号绑定已变化，未发起刷新');
  const response = await refreshQuota(binding.root, binding, target, signal);
  check();
  const matches = cards(response).filter(row =>
    row && typeof row === 'object' && 'provider' in row
    && 'user' in row && row.provider === target.provider && typeof row.user === 'string'
    && quotaTargetId(bindingId, row.provider, row.user) === target.id
  );
  const result = matches[0];
  if (matches.length !== 1 || !result || typeof result !== 'object' || ('error' in result && result.error)) {
    throw new GatewayError('protocol', 'omp-magpie: 网关未返回所选账号的有效刷新结果，请通过 /usage 查看');
  }
  const { modelRegistry } = ctx;
  const usage = modelRegistry.authStorage.usage;
  let deferred: boolean;
  try {
    if (await owner.refreshBinding(providerId) !== binding) throw new Error('连接已变化');
    check();
    await usage.invalidate(providerId, signal);
    check();
    const reports = await usage.reports({
      provider: providerId,
      signal,
      baseUrlResolver: id => modelRegistry.getProviderBaseUrl(id),
    });
    check();
    const report = reports?.find(row => row.provider === providerId && row.metadata?.accountId === bindingId);
    const state = quotaReadState(report, target.id);
    if (state === 'failed') throw new Error('未读到所选账号配额');
    deferred = state === 'deferred';
  } catch {
    check();
    throw new Error('omp-magpie: 网关已接受刷新，但配额重读失败，请稍后查看 /usage');
  }
  if (deferred) ctx.ui.notify('omp-magpie: 网关已接受刷新，所选账号延迟读取，请稍后查看 /usage。', 'warning');
  else ctx.ui.notify('omp-magpie: 网关已接受刷新，已重读 /usage。供应商读数可能延迟更新。', 'info');
}
