/**
 * 探针 8：client-nav（读源码题，不在宿主执行任何东西，只把结论写进结果）。
 */
export default async function clientNav(pc) {
  const { rec } = pc
  rec.note('跳到插件页某 bundle 详情：pluginNavigation.openBundle(packageName)', {
    source: [
      'dsh-client-ui-plugin-manager/src/client/index.ts:53-63（Context 声明 pluginNavigation: { openBundle(packageName), openList() }）',
      'dsh-client-ui-plugin-manager/src/client/index.ts:164-177（ctx.reflect.provide("pluginNavigation", ...)：selectPanel(PANEL_ID) → setTab("installed") → setView({kind:"package", name})）',
      '官方消费者：dsh-client-ui-plugin-recommendations/src/client/mount.ts:28-35（ctx.inject(["pluginNavigation"], scope => scope.pluginNavigation.openBundle(name))）',
      '官方消费者：dsh-experimental-client-ui-voice-input/src/client/mount.ts:46（ctx.get("pluginNavigation")?.openBundle("@deepseek-ai/dsh-experimental-voice-input-bundle")）',
    ],
    caveats: [
      '服务只在插件管理面板挂上（remoteAccess 允许 pluginManager/listBundles 且 main slot 注入）后才 provide；因此用 ctx.get(...) 取并判空，或 ctx.inject 包一层。',
      '它是运行时 provide 的、不在 Client Service 目录里（cordis_inspect 报 no catalogued Service named "pluginNavigation"）。',
      'bundle 不存在时显示插件列表。不切换当前会话。',
    ],
    example: "// client.js 内\nconst nav = ctx.get('pluginNavigation')\nif (nav) nav.openBundle('dsh-task-discovery')\nelse { /* 退路：提示用户去插件面板 */ }",
  })
  rec.note('打开会话：ctx.uiWorkspace.openSession(target)', {
    source: [
      'dsh-client-ui-workspace/src/client/navigation.ts:42-47（UiWorkspace.openSession(target: SessionTarget): void，“选中会话并显示其对话，作为一次 UI 导航”）',
      'navigation.ts:153-157（Context 声明 uiWorkspace: UiWorkspace）',
      'SessionTarget = SessionId | SubagentAddress：dsh-api-session-controller/src/client/contract/sessions.ts:22',
      '官方调用：dsh-client-ui-workspace/src/client/index.ts:200-201',
    ],
    example: "// client.js 内（dsh.client.inject 里加 '@deepseek-ai/dsh-client-ui-workspace' 以保证激活顺序）\nctx.get('uiWorkspace')?.openSession(sessionId)",
    caveats: ['同步、无返回值；传字符串会话 id 即可。宿主侧没有对应的主动导航 API。'],
  })
  rec.check('读源码完成', true, '无运行时调用')
  return {
    ok: true,
    conclusion: "前端：ctx.get('pluginNavigation')?.openBundle('<包名>') 跳到插件页该 bundle 详情（服务可能缺席，需判空，缺席时退路为插件面板首页 openList 或提示）；ctx.get('uiWorkspace')?.openSession(sessionId) 打开会话。",
  }
}
