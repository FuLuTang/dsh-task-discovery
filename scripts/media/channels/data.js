// Fictional GET /channels answer for the channel-panel PNG (scripts/media/channels/render.mjs).
// Shape = host/core/channels.js toChannelView(): TdChannel minus deleted/pending/progress, plus
// enabledBy, title, session {state}, pendingCount, warnings. Nothing here is real user data.
//
// ALL panel copy lives in this file (names, instructions, script descriptions, states, times),
// one set per language. To change the wording edit only this file, then run
//   node scripts/media/channels/render.mjs

/** Fixed "now" for every relative time on the card (Thu 2026-12-03 15:00 UTC). */
export const NOW = Date.UTC(2026, 11, 3, 15, 0, 0)

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

function script(id, file, description, { mode = 'json', lastRunAt = null, lastError = null, timeoutSec = 60 } = {}) {
  return { id, argv: [`./${file}`], mode, description, timeoutSec, progress: null, lastRunAt, lastError }
}

function channel(fields) {
  return {
    instructions: '',
    scripts: [],
    tools: [],
    shell: false,
    passEnv: [],
    writablePaths: [],
    model: null,
    minWakeIntervalMin: 30,
    enabled: true,
    builtin: null,
    enabledBy: null,
    sessionId: `demo-session-${fields.id}`,
    lastWakeAt: null,
    lastActivityAt: null,
    failStreak: 0,
    createdAt: NOW - 20 * DAY,
    title: null,
    session: { state: 'ok' },
    pendingCount: 0,
    warnings: [],
    ...fields,
  }
}

// ---- Per-language copy. Each entry: name, icon, instructions, scripts [file, description, run],
//      plus the channel state. Times are relative to NOW. ----

import { EXTRA_CHANNELS } from '../content.js'

const ago = ms => NOW - ms

/** One card per entry, in display order (3 columns). */
const CHANNELS = {
  zh: [
    {
      id: 'mail', name: '邮箱', icon: 'mail',
      instructions: '盯收件箱：老师、领导、快递和账单的新邮件，需要我回复或处理的告诉我。',
      scripts: [['check-mail.sh', '每 15 分钟查一次新邮件', { lastRunAt: ago(4 * MIN) }]],
      lastWakeAt: ago(35 * MIN), pendingCount: 2,
    },
    {
      id: 'calendar', name: '日历', icon: 'calendar',
      instructions: '读取本周日程，提醒冲突和临近的安排。',
      scripts: [['read-week.sh', '读取本周日程', { lastRunAt: ago(12 * MIN) }]],
      lastWakeAt: ago(2 * HOUR), minWakeIntervalMin: 60,
    },
    {
      id: 'docs', name: '云文档', icon: 'file-text',
      instructions: '关注共享给我的文档里新的评论和 @我。',
      scripts: [['doc-comments.sh', '查看共享文档里的新评论和 @我', { lastRunAt: ago(22 * MIN), mode: 'snapshot' }]],
      lastWakeAt: ago(1 * HOUR),
    },
    {
      id: 'dingtalk', name: '钉钉群', icon: 'users',
      instructions: '看工作群里 @我 的消息、领导布置的任务和截止时间。',
      scripts: [['dingtalk-mentions.sh', '每 10 分钟看一次工作群里 @我 的消息', { lastRunAt: ago(6 * MIN) }]],
      lastWakeAt: ago(40 * MIN), pendingCount: 1,
    },
    {
      // Last run failed once: red error line + "上次失败" tag.
      id: 'wecom', name: '企业微信', icon: 'briefcase',
      instructions: '看公司群里 @我 的消息、审批提醒和同事发来的文件。',
      scripts: [['wecom-messages.sh', '每 15 分钟看一次企业微信里 @我 的消息和待审批', { lastRunAt: ago(25 * MIN), lastError: '企业微信登录已过期，请重新登录' }]],
      failStreak: 1, lastWakeAt: ago(1 * DAY + 3 * HOUR),
    },
    {
      id: 'github', name: 'GitHub', icon: 'brand:github',
      instructions: '我的 PR 有人评审、有人 @我，或者项目构建失败时告诉我。',
      scripts: [['github-updates.sh', '每 10 分钟查一次新的评审、@我 和失败的构建', { lastRunAt: ago(5 * MIN) }]],
      lastWakeAt: ago(25 * MIN),
    },
    {
      // Switched off by the user (no suggestion comes from it): dashed card, grey icon, "已停用" tag, "手动" mark.
      id: 'qq', name: 'QQ 群', icon: 'brand:qq',
      instructions: '看班级群、家长群里的通知、要交的东西和 @我 的消息。',
      scripts: [
        ['qq-mentions.sh', '每 10 分钟看一次群里 @我 的消息', { lastRunAt: ago(3 * DAY + 2 * HOUR) }],
        ['qq-notices.sh', '收集群公告和新发的文件', { lastRunAt: ago(3 * DAY + 2 * HOUR), mode: 'snapshot' }],
      ],
      enabled: false, enabledBy: 'user', lastWakeAt: ago(3 * DAY + 2 * HOUR),
    },
    {
      // Built-in conversation channel: no scripts, cannot be deleted.
      id: 'conversation', name: '对话', icon: 'messages-square', builtin: 'conversation',
      lastWakeAt: ago(50 * MIN),
    },
  ],
  en: [
    {
      id: 'mail', name: 'Mail', icon: 'mail',
      instructions: 'Watch the inbox for mail from teachers, my manager, deliveries and bills; tell me what needs a reply.',
      scripts: [['check-mail.sh', 'Checks for new mail every 15 minutes', { lastRunAt: ago(4 * MIN) }]],
      lastWakeAt: ago(35 * MIN), pendingCount: 2,
    },
    {
      id: 'calendar', name: 'Calendar', icon: 'calendar',
      instructions: "Read this week's events and flag clashes and things coming up soon.",
      scripts: [['read-week.sh', "Reads this week's events", { lastRunAt: ago(12 * MIN) }]],
      lastWakeAt: ago(2 * HOUR), minWakeIntervalMin: 60,
    },
    {
      id: 'docs', name: 'Cloud docs', icon: 'file-text',
      instructions: 'Follow new comments and @mentions in documents shared with me.',
      scripts: [['doc-comments.sh', 'Looks for new comments and @mentions in shared docs', { lastRunAt: ago(22 * MIN), mode: 'snapshot' }]],
      lastWakeAt: ago(1 * HOUR),
    },
    {
      id: 'github', name: 'GitHub', icon: 'brand:github',
      instructions: 'Tell me when someone reviews my pull requests, mentions me, or a build of my project fails.',
      scripts: [['github-updates.sh', 'Checks for new reviews, mentions and failed builds every 10 minutes', { lastRunAt: ago(6 * MIN) }]],
      lastWakeAt: ago(40 * MIN), pendingCount: 1,
    },
    {
      id: 'groupchat', name: 'Group chat', icon: 'message-circle',
      instructions: 'Watch the class and parents group chats for announcements, things to hand in, and messages that mention me.',
      scripts: [
        ['chat-mentions.sh', 'Checks for messages that mention you every 10 minutes', { lastRunAt: ago(3 * DAY + 2 * HOUR) }],
        ['chat-notices.sh', 'Collects announcements and newly shared files', { lastRunAt: ago(3 * DAY + 2 * HOUR), mode: 'snapshot' }],
      ],
      enabled: false, enabledBy: 'user', lastWakeAt: ago(3 * DAY + 2 * HOUR),
    },
    {
      id: 'portal', name: 'Course portal', icon: 'book-open',
      instructions: 'Watch assignment deadlines, grades and course notices from Prof. Bob.',
      scripts: [['portal-notices.sh', 'Checks course notices and due dates every hour', { lastRunAt: ago(25 * MIN), lastError: 'Course portal sign-in expired; sign in again' }]],
      failStreak: 1, lastWakeAt: ago(1 * DAY + 3 * HOUR), minWakeIntervalMin: 120,
    },
    {
      id: 'conversation', name: 'Conversations', icon: 'messages-square', builtin: 'conversation',
      lastWakeAt: ago(50 * MIN),
    },
  ],
}

Object.assign(CHANNELS, EXTRA_CHANNELS(ago, { MIN, HOUR, DAY }))

/** GET /channels answer for one language. @param {string} lang */
export function channelsFor(lang) {
  return {
    channels: CHANNELS[lang].map(({ scripts = [], ...rest }, index) => channel({
      ...rest,
      createdAt: NOW - (31 - index) * DAY,
      lastActivityAt: rest.lastWakeAt == null ? null : rest.lastWakeAt + MIN,
      scripts: scripts.map(([file, description, run], i) => script(`${rest.id}-${i + 1}`, file, description, run)),
    })),
  }
}
