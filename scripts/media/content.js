// Fictional demo content for the README media (scripts/media). Shared by every scene so the
// GIFs and the channel panel tell the same story. Every person, place and document is made up.
//
// Item shape follows the feed (ItemsResponse) items the dock renders (host/core/lists.js
// toItemView, CONTRACT §19 / §23):
//   { id, title, shortTitle, actionLabel, detail, prompt, kind, icon, channelIcon, channelName,
//     verifiedAt, scope, home? }
// shortTitle is what a single-row chip shows; actionLabel the card's button; detail the card's
// explanation (paragraphs split at blank lines), written for the person; prompt goes to the agent.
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

/** GIF 1 — new-conversation page (stack), in workspace "work": item 1 belongs to the workspace, item 2 is global, the discovery (DISCOVERY, below) comes last. */
export const NEW_PAGE_WORKSPACE = 'work'
export const NEW_PAGE = {
  zh: [
    {
      id: 'demo:report', scope: 'workspace', icon: '📅', channelName: '钉钉群 · 云文档 · 日历',
      title: '年终总结周四交，领导在钉钉群里让加一页明年预算，[共享文档](https://example.com/doc) 里这页还空着',
      prompt: '领导在钉钉群里让年终总结加一页明年预算，周四要交，共享文档里这页还空着。按领导的要求列出这页要写的内容，再帮我起个草稿。',
      shortTitle: "年终总结缺预算页", actionLabel: "起草预算页",
      detail: "领导上午在钉钉群里补充要求：年终总结需加一页明年预算，重点列人力和算力开支，周四下班前定稿。\n\n共享文档里这页目前还是空的，可以直接按这几项先拉出提纲。",
    },
    {
      id: 'demo:pr128', scope: 'global', icon: 'brand:github', channelName: 'GitHub · 对话',
      title: '[PR #128](https://github.com/acme/web/pull/128) 的评审人等你回复 2 天了，他问的缓存问题你在 [上周的对话](dsh://session/demo-cache) 里已经查清',
      prompt: '打开 PR #128 的评审意见，用我上周那个对话里查到的缓存结论，逐条起草回复。',
      shortTitle: "PR #128 等你回复", actionLabel: "起草评审回复",
      detail: "评审人在 PR #128 上问缓存怎么失效，已经等了 2 天。\n\n上周的对话里你已经查清这个问题，结论可以直接用。",
    },
  ],
  en: [
    {
      id: 'demo:review', scope: 'workspace', icon: '📅', channelName: 'Mail · Cloud docs · Calendar',
      title: "Your year-end review is due Thursday; your manager's email asks for a budget slide that's still empty in the [shared deck](https://example.com/deck)",
      prompt: "My manager's email asks for a budget slide in my year-end review, due Thursday, and it's still empty in the shared deck. List what the slide needs based on the email, and draft it.",
      shortTitle: "Budget slide still empty", actionLabel: "Draft the budget slide",
      detail: "This morning your manager added in an email: the year-end review needs a slide on next year's budget, mainly staff and compute costs, final by end of day Thursday.\n\nThe slide is still empty in the shared deck; those points are enough to outline it now.",
    },
    {
      id: 'demo:pr128', scope: 'global', icon: 'brand:github', channelName: 'GitHub · Conversations',
      title: "A reviewer has waited 2 days on [PR #128](https://github.com/acme/web/pull/128); you already worked out their caching question in [last week's conversation](dsh://session/demo-cache)",
      prompt: 'Open the review comments on PR #128 and draft a reply to each, using the caching findings from my conversation last week.',
      shortTitle: "PR #128 awaits your reply", actionLabel: "Draft review replies",
      detail: "A reviewer asked on PR #128 how the cache is invalidated and has waited 2 days.\n\nYou already worked this out in last week's conversation; those findings answer it.",
    },
  ],
}

/**
 * The discovery (kind 'discovery', CONTRACT §23): a finding an investigation checked, found in the
 * workspace "work". It takes the last place on the new-conversation page (§25 display rule) and is
 * pushed to the conversation of GIF 2 as an item from another workspace (scope 'other', §19).
 * The title states the finding (what changed, what still lags, what goes wrong), no imperative at
 * the end: the card's button (actionLabel) carries the action. detail: what the user did → what
 * the other end shows; no ids or paths (they go in the prompt only). No channel: an
 * investigation made it.
 */
export const DISCOVERY = {
  zh: {
    title: "登录接口上周切到了 v2，README 的接入示例还在用旧写法，照着调会报 401",
    shortTitle: "README 示例还是旧接口",
    actionLabel: "更新接入示例",
    detail: "上周修登录 bug 时，你把登录接口换成了 v2，token 改从请求头传。\n\n对照仓库 README 发现，接入示例仍把 token 拼在网址参数里，直接复制运行会返回 401。",
    prompt: "把 README 里的登录接入示例改成 v2 写法：token 放进请求头，参照修登录 bug 那个对话里的改动；改完把差异列给我确认，先别提交。",
  },
  en: {
    title: "The login API switched to v2 last week, but the README setup sample still uses the old call and returns a 401 if you follow it",
    shortTitle: "README sample uses old login",
    actionLabel: "Update the sample",
    detail: "While fixing the login bug last week, you moved the login API to v2: the token now goes in a request header.\n\nThe README setup sample still builds the token into the URL, so copying and running it returns a 401.",
    prompt: "Update the login sample in the README to v2: the token goes in a request header, following the changes in the login bug conversation. Show me the diff before committing anything.",
  },
}

/** GIF 2 — existing conversation in workspace "thesis" (row). */
export const ROW_PAGE_WORKSPACE = 'thesis'
export const ROW_PAGE = {
  zh: [
    {
      id: 'demo:refs', scope: 'workspace', icon: '📧', channelName: '邮箱 · 对话',
      title: '导师回邮件说第三章要再补两篇文献，你在这个对话里整理的 [文献表](https://example.com/refs) 里正好有候选',
      prompt: '导师回邮件说第三章还要再补两篇文献。从这个对话里整理过的文献表中挑出最合适的两篇，说明理由，并写好要加进第三章的段落。',
      shortTitle: "第三章要补两篇文献", actionLabel: "挑两篇补进第三章",
      detail: "导师在邮件里批注：3.2 节对近三年同类方法的对比偏薄，建议再补两篇实证研究。\n\n你在本对话前面整理过 6 篇备选文献，其中 2024 年的两篇正好对得上，可以直接挑进正文。",
    },
    {
      id: 'demo:check', scope: 'workspace', icon: '⏰', channelName: '企业微信 · 云文档',
      title: '学校在企业微信里通知查重下周一截止，[论文文档](https://example.com/thesis) 里第四章还是草稿',
      prompt: '学校在企业微信里通知论文查重下周一截止，论文文档里第四章还是草稿。帮我列出第四章还缺什么，排一个周一前能完成的计划。',
      shortTitle: "查重下周一截止", actionLabel: "排第四章计划",
      detail: "学校在企业微信里通知，论文查重下周一截止。\n\n论文文档里第四章还是草稿，按剩下的天数排个计划。",
    },
  ],
  en: [
    {
      id: 'demo:refs', scope: 'workspace', icon: '📧', channelName: 'Mail · Conversations',
      title: "Your supervisor's email asks for two more sources in chapter 3; the [reading list](https://example.com/refs) you built in this conversation has candidates",
      prompt: "My supervisor's email asks for two more sources in chapter 3. Pick the two best from the reading list built in this conversation, explain why, and write the paragraph to add.",
      shortTitle: "Chapter 3 needs two sources", actionLabel: "Pick two sources",
      detail: "Your supervisor's note in the email: section 3.2 is thin on comparing similar methods from the last three years; add two empirical studies.\n\nEarlier in this conversation you collected 6 candidate sources; the two from 2024 fit and can go straight into the text.",
    },
    {
      id: 'demo:draft', scope: 'workspace', icon: '⏰', channelName: 'Course portal · Cloud docs',
      title: 'The course portal says your draft is due next Monday, and chapter 4 of your [thesis](https://example.com/thesis) is still rough',
      prompt: 'The course portal says my thesis draft is due next Monday and chapter 4 is still rough. List what chapter 4 is missing and plan how to finish it before Monday.',
      shortTitle: "Draft due next Monday", actionLabel: "Plan chapter 4",
      detail: "The course portal says your thesis draft is due next Monday.\n\nChapter 4 is still rough; plan the remaining days around it.",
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
    { key: 'work', workspace: WORKSPACES.zh.work, badge: 2, conversations: ['年终总结提纲', '修登录 bug', '缓存问题排查'] },
    { key: 'thesis', workspace: WORKSPACES.zh.thesis, badge: 2, conversations: ['第三章修改', '文献整理', '答辩 PPT 提纲'] },
    { key: 'trip', workspace: WORKSPACES.zh.trip, badge: 1, conversations: ['周末去杭州'] },
    { key: 'home', workspace: WORKSPACES.zh.home, badge: 0, conversations: ['家电保修整理'] },
  ],
  en: [
    { key: 'work', workspace: WORKSPACES.en.work, badge: 2, conversations: ['Year-end review notes', 'Login bug fix', 'Caching investigation'] },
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
  DISCOVERY[lang] = l.DISCOVERY
  SIDEBAR[lang] = l.SIDEBAR.map(s => ({ ...s, workspace: l.WORKSPACES[s.key] }))
}

// The discovery joins every language's pages: last on the new-conversation page (its own
// workspace), first in the row of GIF 2 (pushed from "work", so the card offers both "do it in
// Work" and "do it in this conversation"; first so the narrow row's two chips include it).
for (const lang of Object.keys(DISCOVERY)) {
  const base = { id: 'demo:readme', kind: 'discovery', icon: 'file-text', channelName: '', ...DISCOVERY[lang] }
  NEW_PAGE[lang] = [...NEW_PAGE[lang], { ...base, scope: 'workspace' }]
  ROW_PAGE[lang] = [{ ...base, scope: 'other', home: { id: NEW_PAGE_WORKSPACE, name: WORKSPACES[lang][NEW_PAGE_WORKSPACE] } }, ...ROW_PAGE[lang]]
}

// Earlier turns above the last three, so the conversation runs past one screen (GIF 2 / GIF 3).
import { EARLIER_MESSAGES } from './earlier-messages.js'
for (const [lang, earlier] of Object.entries(EARLIER_MESSAGES)) {
  CONVERSATION_MESSAGES[lang] = [...earlier, ...CONVERSATION_MESSAGES[lang]]
}

/** Channel panel copy of the extra languages (channels/data.js); each locale's CHANNELS(ago, units). */
export const EXTRA_CHANNELS = (ago, units) => Object.fromEntries(Object.entries(EXTRA).map(([lang, l]) => [lang, l.CHANNELS(ago, units)]))
