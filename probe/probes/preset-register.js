/**
 * 探针 2：preset-register
 * ctx.agentPresets.register({ id, name, plugins }) 注册最小预设（只读文件 + 网页抓取 + compaction-basic 指定摘要模型），
 * 用它建 agent 并列出工具名，然后注销。
 *
 * 源码出处：
 * - PresetDefinition：dsh-agent-preset-registry/src/definition.ts:5-11
 *   plugins 元素 = Loader EntryOptions 去掉 id/disabled 的必填性：{ id?, name, config?, group?, isolate?, disabled? }
 * - register 返回异步注销函数；id 重复抛错；激活失败不抛，而是记到 record.broken（index.ts:107-147）
 * - 分组行写法 name:'cordis:group', group:true, isolate:{compaction:true}, config:[...]（dsh-web-app/presets/minimal.patch.yml）
 * - tool-fs 配置字段 read/readImage/write/edit（dsh-tool-fs/src/index.ts:48-58）
 * - tool-web 配置字段 search/fetch（dsh-tool-web/src/index.ts:60-69）
 * - compaction-basic 的 summarizationProvider/summarizationModel 必须成对出现（dsh-compaction-basic/src/config.ts:306-317）
 */
import { awaitLoader, createSideAgent, pickModel, toolNames, disposeQuietly } from '../lib/agents.js'
import { service } from '../lib/util.js'

export const PRESET_ID = 'td-probe-minimal'

export function buildDefinition(selection) {
  return {
    id: PRESET_ID,
    name: 'td-probe minimal (temporary)',
    description: 'Temporary preset registered by dsh-task-discovery-probe; removed after the probe.',
    order: 999,
    plugins: [
      { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs', config: { read: true, readImage: false, write: false, edit: false } },
      { id: 'tool-web', name: '@deepseek-ai/dsh-tool-web', config: { search: false, fetch: true } },
      {
        id: 'compaction',
        name: 'cordis:group',
        group: true,
        isolate: { compaction: true },
        config: [
          {
            id: 'compaction-basic',
            name: '@deepseek-ai/dsh-compaction-basic',
            config: selection
              ? { summarizationProvider: selection.provider, summarizationModel: selection.model }
              : {},
          },
        ],
      },
    ],
  }
}

export default async function presetRegister(pc) {
  const { ctx, rec, signal } = pc
  const presets = service(ctx, 'agentPresets')
  if (presets === undefined) throw new Error('缺少 agentPresets 服务')
  await awaitLoader(ctx, signal)
  const model = await pickModel(pc)
  rec.note('摘要模型（来自请求或默认）', model)
  const definition = buildDefinition(model.selection)
  rec.note('PresetDefinition（实际传入的对象）', definition)

  let unregister
  let side
  let ok = true
  try {
    const reg = await rec.try('agentPresets.register(definition)', async () => {
      unregister = await presets.register(definition)
      return { returnedType: typeof unregister }
    })
    if (!reg.ok) {
      return { ok: false, conclusion: `代码注册失败，应改用 bundle 补丁静态声明。补丁片段：\n${STATIC_PATCH}` }
    }
    const listed = await rec.try('agentPresets.list() 中的本预设', async () => {
      const all = await presets.list()
      return { found: all.find(p => p.id === PRESET_ID) ?? null, ids: all.map(p => p.id) }
    })
    rec.check('预设出现在列表里（用户预设选择器同源）', listed.ok && listed.value.found !== null, listed.value?.found)

    const created = await rec.try('用该预设建 side agent', async () => {
      side = await createSideAgent(pc, 'preset', { presetId: PRESET_ID, agentOptions: model.selection })
      return { sessionId: side.sessionId, composedPreset: presets.composedPreset(side.handle.agent.ctx) }
    })
    if (created.ok) {
      rec.leftover(`会话日志 ${side.sessionId}（空白 side 会话，未跑模型）`)
      const names = await rec.try('该 agent 实际拥有的工具名', async () => toolNames(ctx, side.handle.agent))
      if (names.ok) {
        const has = n => names.value.includes(n)
        ok = rec.check('预设生效：有 read、有 web_fetch、无 write/edit/bash', has('read') && !has('write') && !has('edit') && !has('bash'), {
          read: has('read'), web_fetch: has('web_fetch'), web_search: has('web_search'), write: has('write'), edit: has('edit'), bash: has('bash'),
          note: 'web_fetch 受 tool-web 的 addWhenRouteReady 控制：只有当前模型的 provider 有可用 Web 后端时才出现（dsh-tool-web/src/readiness.ts）',
          hostLevelExtras: names.value.filter(n => !['read', 'web_fetch'].includes(n)),
        }) && ok
      } else ok = false
      await rec.try('serviceFor(agent,"compaction") 存在（摘要模型配置挂在该隔离组里）', async () => ({
        compactionService: presets.serviceFor(side.handle.agent, 'compaction') !== undefined,
      }))
    } else ok = false
  } finally {
    if (side?.handle) await disposeQuietly(rec, 'preset agent', side.handle)
    if (unregister) {
      await rec.try('注销预设', async () => {
        await unregister()
        const all = await presets.list()
        return { stillListed: all.some(p => p.id === PRESET_ID) }
      })
    }
  }
  return {
    ok,
    conclusion: ok
      ? `代码注册可行。PresetDefinition.plugins 写法见 notes「PresetDefinition（实际传入的对象）」：每行 {id, name, config}，隔离组用 {name:'cordis:group', group:true, isolate:{compaction:true}, config:[...]}；摘要模型写在 compaction-basic 行的 config.summarizationProvider/summarizationModel（必须成对）。注意：注册后会出现在 agentPresets.list()（即用户预设列表）。`
      : `代码注册或预设生效检查失败。退路：bundle 补丁静态声明：\n${STATIC_PATCH}`,
  }
}

export const STATIC_PATCH = `- insert:
    - id: preset-task-discovery-channel
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: task-discovery-channel
        order: 90
        plugins:
          - id: tool-fs
            name: '@deepseek-ai/dsh-tool-fs'
            config: { read: true, readImage: false, write: false, edit: false }
          - id: tool-web
            name: '@deepseek-ai/dsh-tool-web'
            config: { search: true, fetch: true }
          - id: compaction
            name: cordis:group
            group: true
            isolate:
              compaction: true
            config:
              - id: compaction-basic
                name: '@deepseek-ai/dsh-compaction-basic'
                config:
                  summarizationProvider: deepseek
                  summarizationModel: deepseek-chat`
