// Fictional demo content for the README media (scripts/media). Shared by every scene so the
// GIFs and the channel panel tell the same story. Every person, place and document is made up.
//
// Item shape follows the feed (ItemsResponse) items the dock renders:
//   { id, title, prompt, icon, channelIcon, channelName, verifiedAt, scope }
// Titles use the same inline Markdown links the Host sends (web links and dsh://session/… links).
// Icons follow docs/CONTRACT.md §12: brand:<slug> (assets/brand-icons.json) where the source is
// named on the page (GitHub, QQ), an emoji otherwise; both draw as colour icons.

// The channel panel PNG has its own data: scripts/media/channels/data.js.
//
// zh and en live here; de es fr ja pt ru live in locales/<lang>.js (same shapes, plus CHANNELS for
// the channel panel) and are merged in at the end of this file.

/** Fictional workspaces (sidebar). */
export const WORKSPACES = {
  zh: { work: '工作', thesis: '毕业论文', trip: '出行', home: '家里的事' },
  en: { work: 'Work', thesis: 'Thesis', trip: 'Trip', home: 'Home' },
}

/** GIF 1 — new-conversation page (stack), in workspace "work". Item 1 belongs to the workspace, items 2–3 are global. */
export const NEW_PAGE_WORKSPACE = 'work'
export const NEW_PAGE = {
  zh: [
    {
      id: 'demo:report', scope: 'workspace', icon: '📅', channelName: '钉钉群 · 云文档 · 日历',
      title: '年终总结周四交，领导在钉钉群里让加一页明年预算，[共享文档](https://example.com/doc) 里这页还空着',
      prompt: '领导在钉钉群里让年终总结加一页明年预算，周四要交，共享文档里这页还空着。按领导的要求列出这页要写的内容，再帮我起个草稿。',
    },
    {
      id: 'demo:pr128', scope: 'global', icon: 'brand:github', channelName: 'GitHub · 对话',
      title: '[PR #128](https://github.com/acme/web/pull/128) 的评审人等你回复 2 天了，他问的缓存问题你在 [上周的对话](dsh://session/demo-cache) 里已经查清',
      prompt: '打开 PR #128 的评审意见，用我上周那个对话里查到的缓存结论，逐条起草回复。',
    },
    {
      id: 'demo:login', scope: 'global', icon: '🐛', channelName: '对话 · 工作群',
      title: '[修登录 bug 的对话](dsh://session/demo) 停在一半，测试群里又有人报了同一个问题',
      prompt: '继续修登录 bug 的那个对话：测试群里有人又报了同一个问题，先按他给的步骤复现，确认修复生效后，写一段回复发到群里。',
    },
  ],
  en: [
    {
      id: 'demo:review', scope: 'workspace', icon: '📅', channelName: 'Mail · Cloud docs · Calendar',
      title: "Your year-end review is due Thursday; your manager's email asks for a budget slide that's still empty in the [shared deck](https://example.com/deck)",
      prompt: "My manager's email asks for a budget slide in my year-end review, due Thursday, and it's still empty in the shared deck. List what the slide needs based on the email, and draft it.",
    },
    {
      id: 'demo:pr128', scope: 'global', icon: 'brand:github', channelName: 'GitHub · Conversations',
      title: "A reviewer has waited 2 days on [PR #128](https://github.com/acme/web/pull/128); you already worked out their caching question in [last week's conversation](dsh://session/demo-cache)",
      prompt: 'Open the review comments on PR #128 and draft a reply to each, using the caching findings from my conversation last week.',
    },
    {
      id: 'demo:login', scope: 'global', icon: '🐛', channelName: 'Conversations · Mail · GitHub',
      title: 'The [login bug conversation](dsh://session/demo) stopped halfway, and a customer just emailed support about the same bug ([issue #57](https://github.com/acme/web/issues/57))',
      prompt: "Continue the login bug conversation: reproduce it with the steps in the customer's email and issue #57, confirm the fix, then draft a reply to the customer.",
    },
  ],
}

/** GIF 2 — existing conversation in workspace "thesis" (row). */
export const ROW_PAGE_WORKSPACE = 'thesis'
export const ROW_PAGE = {
  zh: [
    {
      id: 'demo:refs', scope: 'workspace', icon: '📧', channelName: '邮箱 · 对话',
      title: '导师回邮件说第三章要再补两篇文献，你在这个对话里整理的 [文献表](https://example.com/refs) 里正好有候选',
      prompt: '导师回邮件说第三章还要再补两篇文献。从这个对话里整理过的文献表中挑出最合适的两篇，说明理由，并写好要加进第三章的段落。',
    },
    {
      id: 'demo:check', scope: 'workspace', icon: '⏰', channelName: '企业微信 · 云文档',
      title: '学校在企业微信里通知查重下周一截止，[论文文档](https://example.com/thesis) 里第四章还是草稿',
      prompt: '学校在企业微信里通知论文查重下周一截止，论文文档里第四章还是草稿。帮我列出第四章还缺什么，排一个周一前能完成的计划。',
    },
    {
      id: 'demo:group', scope: 'global', icon: 'brand:qq', channelName: 'QQ 群 · 日历',
      title: '同组同学在群里约周三下午讨论，但你日历上那时已经有课',
      prompt: '同组同学在群里约周三下午讨论，可我那时有课。根据我的日历找两个都空的时间，起草一条回复发到群里。',
    },
  ],
  en: [
    {
      id: 'demo:refs', scope: 'workspace', icon: '📧', channelName: 'Mail · Conversations',
      title: "Your supervisor's email asks for two more sources in chapter 3; the [reading list](https://example.com/refs) you built in this conversation has candidates",
      prompt: "My supervisor's email asks for two more sources in chapter 3. Pick the two best from the reading list built in this conversation, explain why, and write the paragraph to add.",
    },
    {
      id: 'demo:draft', scope: 'workspace', icon: '⏰', channelName: 'Course portal · Cloud docs',
      title: 'The course portal says your draft is due next Monday, and chapter 4 of your [thesis](https://example.com/thesis) is still rough',
      prompt: 'The course portal says my thesis draft is due next Monday and chapter 4 is still rough. List what chapter 4 is missing and plan how to finish it before Monday.',
    },
    {
      id: 'demo:group', scope: 'global', icon: '💬', channelName: 'Group chat · Calendar',
      title: 'Your study group voted for Wednesday 3 pm in the group chat, but you have a seminar then',
      prompt: "My study group voted to meet Wednesday at 3 pm, but I have a seminar then. Find two times I'm free in my calendar and draft a reply for the group.",
    },
  ],
}

/** GIF 3 typing. */
export const TYPING = {
  zh: { sendInConversation: '帮我把第三章第二节改得更简洁', newPageDraft: '周四' },
  en: { sendInConversation: 'Make section 3.2 more concise', newPageDraft: 'Th' },
}

/** The existing conversation shown in GIF 2 / GIF 3 (workspace "thesis"). */
export const CURRENT_CONVERSATION = { zh: '第三章修改', en: 'Chapter 3 revisions' }

/** Fictional sidebar: workspaces → conversations. `badge` = suggestion count drawn by sidebar/badges.js. */
export const SIDEBAR = {
  zh: [
    { key: 'work', workspace: WORKSPACES.zh.work, badge: 1, conversations: ['年终总结提纲', '修登录 bug', '缓存问题排查'] },
    { key: 'thesis', workspace: WORKSPACES.zh.thesis, badge: 2, conversations: ['第三章修改', '文献整理', '答辩 PPT 提纲'] },
    { key: 'trip', workspace: WORKSPACES.zh.trip, badge: 1, conversations: ['周末去杭州'] },
    { key: 'home', workspace: WORKSPACES.zh.home, badge: 0, conversations: ['家电保修整理'] },
  ],
  en: [
    { key: 'work', workspace: WORKSPACES.en.work, badge: 1, conversations: ['Year-end review notes', 'Login bug fix', 'Caching investigation'] },
    { key: 'thesis', workspace: WORKSPACES.en.thesis, badge: 2, conversations: ['Chapter 3 revisions', 'Reading list', 'Defence slides outline'] },
    { key: 'trip', workspace: WORKSPACES.en.trip, badge: 1, conversations: ['Weekend in Lisbon'] },
    { key: 'home', workspace: WORKSPACES.en.home, badge: 0, conversations: ['Appliance warranties'] },
  ],
}

/** Messages already in the existing conversation (GIF 2 / GIF 3 main area). */
export const CONVERSATION_MESSAGES = {
  zh: [
    { role: 'user', text: '第三章第一节的研究方法写得太散了，帮我理一下结构。' },
    { role: 'assistant', text: '可以按「研究问题 → 数据来源 → 分析方法 → 局限」四段来写。我把现有内容按这个顺序重排了一遍，删掉了两处重复的样本描述，并在末尾补了一句方法局限。' },
    { role: 'user', text: '好，就按这个结构改。' },
  ],
  en: [
    { role: 'user', text: 'The methods part of section 3.1 feels scattered. Can you tidy up the structure?' },
    { role: 'assistant', text: 'Try four parts: research question → data sources → analysis → limitations. I reordered the existing text that way, removed two repeated sample descriptions, and added a line on limitations at the end.' },
    { role: 'user', text: 'Great, go with that structure.' },
  ],
}

/** Small corner label telling the mouse pass from the touch pass in the GIFs. */
export const MEDIA_LABELS = {
  zh: { mouse: '鼠标', touch: '触屏' },
  en: { mouse: 'Mouse', touch: 'Touch' },
}

// ---- de es fr ja pt ru: locales/<lang>.js ----
import de from './locales/de.js'
import es from './locales/es.js'
import fr from './locales/fr.js'
import ja from './locales/ja.js'
import pt from './locales/pt.js'
import ru from './locales/ru.js'

const EXTRA = { de, es, fr, ja, pt, ru }
for (const [lang, l] of Object.entries(EXTRA)) {
  WORKSPACES[lang] = l.WORKSPACES
  NEW_PAGE[lang] = l.NEW_PAGE
  ROW_PAGE[lang] = l.ROW_PAGE
  TYPING[lang] = l.TYPING
  CURRENT_CONVERSATION[lang] = l.CURRENT_CONVERSATION
  CONVERSATION_MESSAGES[lang] = l.CONVERSATION_MESSAGES
  MEDIA_LABELS[lang] = l.MEDIA_LABELS
  SIDEBAR[lang] = l.SIDEBAR.map(s => ({ ...s, workspace: l.WORKSPACES[s.key] }))
}

// Earlier turns above the last three, so the conversation runs past one screen (GIF 2 / GIF 3).
import { EARLIER_MESSAGES } from './earlier-messages.js'
for (const [lang, earlier] of Object.entries(EARLIER_MESSAGES)) {
  CONVERSATION_MESSAGES[lang] = [...earlier, ...CONVERSATION_MESSAGES[lang]]
}

/** Channel panel copy of the extra languages (channels/data.js); each locale's CHANNELS(ago, units). */
export const EXTRA_CHANNELS = (ago, units) => Object.fromEntries(Object.entries(EXTRA).map(([lang, l]) => [lang, l.CHANNELS(ago, units)]))
