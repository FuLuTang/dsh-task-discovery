# Task Discovery & Suggestions (a DeepSeek Harness plugin)

<p align="center"><strong><em>Save Your Attention</em></strong></p>

**English** · [中文](README.zh.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · [日本語](README.ja.md) · [Português](README.pt.md) · [Русский](README.ru.md)

---
<br>

## A proactive plugin

Inspired by a ChatGPT Plus/Pro perk: **personalized homepage suggestions**.

The plugin looks for every channel inside DSH and on this machine that it can get information from, reads them (read-only) and keeps watch, to find the work you have not noticed yet.

It looks beyond new messages. Something in a source that has not changed can matter now because of what you are working on. In its daily review, the main conversation goes over notes, channel reports and open questions to find things you might not check yourself but that could change what you do next.

## What it looks like

<table><tr><td align="center">

<img src="docs/media/suggestions-new-en.gif" alt="New conversation page: three suggestions above the composer. Hover or long-press for details, source and date checked. Click to fill in a prompt without sending it; clear the text to bring suggestions back.">

The start page shows up to 3 suggestions, starting with the current dedicated workspace’s own items.<br>Items pushed across workspaces come next, then global suggestions.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-row-en.gif" alt="Existing conversation: a suggestion expands, its details card, the Skip tip on ×, and a click that fills in the prompt">

In an existing conversation, suggestions sit just above the composer.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-quiet-en.gif" alt="Suggestions fold away as soon as you type or send, and come back on the new conversation page or in another conversation">

Once you get to work, it steps aside.

</td></tr></table>

## Any channel

A channel can be anything this machine can get information from: a mail plugin, your calendar, a cloud drive, GitHub CLI, Slack, another MCP server… When it starts, the agent tries to find channels on its own.
If it missed one, or you want to add another, just tell the **Main conversation** in the plugin's workspace (`Task Discovery & Suggestions`) in the sidebar.

<table><tr><td align="center">

<img src="docs/media/channels-en.png" alt="The channels panel on the plugin's page: Mail, Calendar, Cloud docs, GitHub, Group chat, Course portal and the built-in Conversations channel, one card each">

The channels panel on the plugin's page: one card per channel, showing how its last check went.<br>Switch it on or off, edit it, or have it check right away.

</td></tr></table>

## How it works

```mermaid
flowchart BT
  M--> |works out| U["💡<br>Suggestions<br>above the composer"]
  CH <--> M(("Main conversation"))
  subgraph CH["-- Channels --<br>connectors and tools in DSH and on this machine"]
    direction TD
    A["📧 Mail plugin"]
    B["📅 Calendar"]
    C["☁️ Cloud drive"]
    D["🐙 GitHub CLI"]
    E["💬 Slack"]
    G["🔌 Other MCP servers"]
    F["…and more"]
  end
```

A **channel** is one place the plugin watches for you. Check scripts run on a schedule without a model. When they find a change, the channel’s agent (on a cheaper model) reads it and reports what matters to the main conversation. Channels also check their sources periodically even when scripts find nothing.

The **main conversation** ties the channels together. It keeps track of your projects, plans and deadlines, picks the few things most worth doing and puts them above the composer, preferring things where several sources line up, something is missing or a deadline is near. It is an ordinary DSH conversation: open it from the sidebar and tell it things like "keep an eye on my school email too" or "no more suggestions about Home for now".

A **lead** is a short record of an open question, why it matters and where to look. Both channels and the main conversation can leave one. During the **daily review**, the main conversation picks what matters most, asks the channels that have the material or reads the originals itself, and compares what it finds. It records a conclusion for each lead it resolves. Not every answer warrants a suggestion.

Suggestions come in two kinds: **reminders** for things to do or follow up, and **discoveries** for verified findings worth knowing about. The same ordering applies to both. A discovery says **Discovery** at the bottom of its details card.

You do not set up channels yourself: the main conversation looks for sources this machine can reach, writes the check scripts, tries them and turns them on. Two channels are built in: **Conversations**, which looks for your unfinished conversations, and **Local environment**, where the main conversation writes a script to spot new tools and sources on this machine and wakes it only when the script finds something new (their titles in the sidebar are "Channel · Conversations" and "Channel · Local environment": the prefix follows the output language at creation).

<br><br>

---

---

<br>

<table align="center"><tr><td align="center"><strong>Everything below is AI-written; humans can skip it.</strong></td></tr></table>


## Getting started

Requires DSH 0.x, starting with 0.2.3-alpha.3. Only tested on Linux.

1. **Install**: in DSH, open the **Plugins** panel, click **Add plugin**, choose **Install a third-party plugin**, enter `https://github.com/FuLuTang/dsh-task-discovery` and click **Install**.
2. **Choose two models**: open the plugin's page (from the **Plugins** panel, or the **Plugin settings →** link on the new conversation page). Under **Models**, choose a **Model for suggestions** (few calls; a strong model is a good choice) and a **Model for checking channels** (most of the calls; a cheap, fast model is fine).
3. Click **Create main conversation and start**. The main conversation starts finding and setting up channels right away, without asking. From then on, just look above the composer.

To change anything, use the plugin's page, or just tell the main conversation, for example "merge the two mail channels" or "lower the daily limit to 100".

## Cost and privacy

- **Nothing runs and nothing is spent** until you click **Create main conversation and start**.
- **Check scripts use no model.** Reading material, re-checking a source and reporting an overview use the **Model for checking channels**. A channel can mark a report as “nothing new” to store it in the main conversation without waking it.
- **Daily call limit**: the default is 300 model calls a day, regardless of the check frequency. Your own chats do not count. The first set-up, **Run a check now** and **Check now** ignore the limit. See [check frequency and the daily limit](#the-plugins-page).
- **Daily reviews** use the **Model for suggestions**. Reviews and questions to channels count toward the daily call limit. Regular reviews run at most once a day by default, or twice on **High** (at least 6 hours apart). They can run less often. Set **Reviews per day** to 0 to turn off regular reviews, opening reviews and catch-up reviews when you return. Channels still run their checks.
- **Your data stays on this machine**, under `~/.dsh/data/dsh-task-discovery/`; conversations are kept by DSH. The plugin has no server of its own; what the main conversation and channels read (mail, documents, and by default your conversations) is sent to the model provider you chose. To keep a source out, turn off its channel or mark the workspace as excluded.
- **Some brand icons load online**: Brand icons the plugin does not ship (e.g. Outlook, Teams, Slack) are loaded by your browser from theSVG on jsDelivr, so jsDelivr can see which service names appear in your interface. Turn off "Load missing brand icons online" on the plugin's page to show letter tiles only, with no outside requests.
- **Your mail is left as it is**: the assistant and the channels cannot send, delete or move mail, and reading a message does not mark it read. See [Permissions and privacy](#permissions-and-privacy).
- **Commands only from an allowlist**: shell commands in the plugin's conversations, and the commands channel scripts start, run only when they match the plugin's command allowlist, because many reads clear unread counts on the server. The assistant adds narrow rules when it is sure a command changes nothing; you can see and remove every rule. See [Permissions and privacy](#permissions-and-privacy).
- **The main conversation acts on its own**: without asking, it can create channels, write scripts and allow a channel to run commands; every change goes to the change log. See [Permissions and privacy](#permissions-and-privacy).
- **Pause any time**: turn off **Enable Task Discovery & Suggestions** in the plugin's **Settings**.

### Anonymous statistics

Use the three-position slider under **Usage data and privacy** in the **Settings** drawer at any time. On first use, the plugin defaults to **Basic** without asking. It defaults to **Off** in European time zones (including the UK and Switzerland) and in UTC if the system language is European. Setting `DO_NOT_TRACK=1` or disabling telemetry in DSH also makes **Off** the default.

- **Off**: sends nothing and immediately deletes the local anonymous ID and any unsent data.
- **Basic**: sends at most one anonymous summary a day, with **no text**. It includes counts of views, clicks, dismissals and 👎 by suggestion category, the types of public tools channels use, call counts and durations. The anonymous ID changes automatically each month.
- **Share more**: uses a persistent anonymous ID that is deleted as soon as you switch to **Basic** or **Off**. It also sends **redacted** suggestion titles, details and channel names, plus the time and usage of each run. The plugin first masks URLs, email addresses, phone numbers, account IDs, keys, paths, long numbers and local user and account names on your machine. Once a day, your configured channel model then removes names of people and organisations. If that step fails, no text is sent that day. Settings shows a preview of the local redaction.

Both sharing levels send statistics to PostHog’s EU region. Neither includes prompts, original emails, conversations or reports, links, local paths or IP addresses. The server discards the request’s IP address without using it for geolocation.

## Detailed reference

### How it works in detail

- **First set-up**: when you click **Create main conversation and start**, the plugin creates a conversation called **Main conversation** in its own workspace (titles the plugin writes, this one, the channel conversations and the workspace name, are in the output language at the time they are created) and pins it when it is created (you can unpin it; the plugin does not pin it again); the assistant working there sorts out what to suggest. It immediately sets things up without asking: it goes through the sources of information about your work and life that this machine can reach (preferring the message-reading tools agents already have and the CLIs and MCP servers installed here; mail, notifications, code repositories, documents, notes, memory, task lists and chat history all count), writes small check scripts for them, tries them, turns them on, and drafts a type and description for each of your workspaces. Each channel gets a "Channel · name" conversation in the plugin's workspace ("Kanal · …", "Canal · …" and so on in other output languages), which uses the cheaper model to understand the content and answer the main conversation's questions. If channels already exist, for example after re-creating the main conversation, it is told which are on or off and who switched them, and checks them instead. This first round uses model calls and is not held back by the daily limit.
- **Catching up**: a new or re-created channel conversation starts with an overview of its source. It checks the source itself for things still open or under way that concern you, not just changes its scripts found. All enabled channels except **Local environment** do this when you create a main conversation or when checks resume at least a day behind schedule. Once the round ends and the reports arrive, the main conversation goes over them together in an opening review. This counts towards the day’s reviews but can run even if you have used them all, provided reviews are enabled and you still have model calls left.
- **Checks**: a round runs right after set-up, then scripts run at most once an hour by default. Changes wake the channel. All channels except the built-in **Conversations** and **Local environment** channels also check for themselves at most once every 6 hours by default if they have no scripts or their scripts keep finding nothing. By default, at most once every 3 days, the main conversation goes through every kind of source this machine can reach to look for new channels (and is reminded to write a script for **Local environment** if it is on without one). If set-up fails before the first model call, undelivered reports go back into the queue and the plugin waits 15 minutes before retrying automatically.
- **Results**: when a channel's conversation finishes a turn, everything it wrote in that turn (not its reasoning or tool calls), plus the error if the turn failed (out of balance, rate limit, connection, refusal…), is passed to the main conversation; a turn with neither says it ended without text. This includes turns you start yourself in a channel's conversation. If the main conversation is busy it sees the result at its next step; if it is idle, it is woken to decide what to add, update or remove. A turn marked as "nothing new" is still stored in the main conversation without waking it. The main conversation can also ask a channel a question directly, for example to read a document or check a detail, and get the answer in the same turn (a channel whose conversation is missing or archived gets a new one first). After writing or changing a channel's scripts, it runs them once and has the channel's conversation handle what they found, so the channel is tried end to end, including during the first set-up; the daily limit and the limit on channels running at once still apply. What it learns about your projects, plans and deadlines, with where it came from and when it was checked, goes into its notes. Notes can be divided into sections by topic.
- **Your conversations**: the built-in Conversations channel looks at conversations that have changed and been quiet for at least 30 minutes, at most every 6 hours, starting from the moment it first runs (a conversation that never changes afterwards is never read). It reads at most 20 conversations per round and uses only plugin tools by default.
- **Local environment**: starts with no script; the main conversation writes one (and is reminded during set-up and channel searches if it is on without one) to notice new tools and sources on this machine. It does not send an overview or check on its own, and wakes only when its script finds something new (so it spends no calls otherwise), reporting to the main conversation so it can decide whether to add a channel.
- **Leads and daily reviews**: the pool holds up to 30 open questions. Each can include a date before which it is too early to check. Even with no leads, the main conversation reviews its notes and recent reports. If a channel has gone quiet while other sources show you are busy in that area, it can ask the channel to check another way. Verified findings worth sharing become suggestions; useful background goes into notes. Resolved or stale leads are closed with a conclusion. It also looks for requirements no one has checked against the finished work, reads both and compares them.
- **Deadline reminders**: for deadlines it tracks, the assistant can set one-time reminders with DSH's own scheduled tasks. They are delivered only to the main conversation and show up in DSH's list of scheduled tasks, where you can see and delete them. Once the main conversation is archived, its reminders no longer take effect.
- **Not interrupting you**: channels are woken even while the main conversation is busy or you are writing there; their results are added at its next step. The plugin's own messages to the main conversation (your feedback, reviews, the periodic search for new channels) still wait while it is busy or you wrote there in the last 15 minutes. At most two channels run at a time, and the daily limit and the runaway guard apply as before.
- **Your clicks**: clicks, × and 👎 reach the main conversation as feedback, with a note on each: × means "skip this one for now" and not necessarily "not interested" (you may have wanted to see other items, or the information may have changed); 👎 means "not interested": you don't want suggestions like this, though one such signal does not show whether it is the topic, the source, the kind of task or the timing, so it does not rule out a whole direction; a click only filled in the prompt. Up to 100 feedback entries are kept; beyond that the oldest are dropped and the main conversation is told how many. A channel receives at most 50 findings per wake; the rest wait. Every three discoveries you skip in a row (including 👎) add a day between review days, up to 4 days apart. This does not affect a second review on the same day. Clicking a discovery clears this extra delay. Automatic pacing still applies.
- **What a suggestion says**: the title starts with what to do and what you stand to gain, with timing usually left to the details card (unless it matters to deciding, when it goes at the end). Because items stay up for days, dates within a week use the weekday and later ones use a calendar date, rather than words like today or tomorrow. A sentence or two on the card explains why it matters now and any uncertainty that could affect your choice. The prompt filled in on click gives the assistant precise sources, paths, verification times and limits on what it may do. If either the explanation or the prompt is missing, the other stands in.
- **Reminders and discoveries**: following up on a known task or checking whether it was done on time belongs with a reminder. A discovery is something you might not think to check but that, once verified, changes what you do next. No slot is reserved for discoveries.
- **Lists**: by default each list holds at most 6 items. A workspace is *dedicated* (its own list first, then pushed items and finally global suggestions if there is room), *general* (pushed items and the global list) or *excluded* (nothing shown, and its conversations are not read); unclassified workspaces count as general. For something that matters beyond its workspace (a deadline that is close, say) the assistant can push a workspace item to every workspace except excluded ones: it comes after the current workspace's items and before global ones, as light as a global item; clicked elsewhere, it opens a new conversation in its own workspace with the prompt filled in and the conversations linked in its title attached as references; if the new conversation could not be opened, the item is not marked as clicked and stays in the list, with a note that it could not be opened. Suggestions do not expire: an item leaves when you click it or press × or 👎, when its channel reports the thing it is about closed (for example a merged PR), or when you or the assistant close it. A dismissed item never comes back, but the assistant may decide to suggest the same topic again later; nothing in the code prevents it.

### When the main conversation stops working

The plugin uses one main conversation and never creates or switches to another on its own. If that conversation is archived, its workspace is deleted or its log is gone, the plugin **pauses**: no scripts run, no channel is woken, suggestions stay visible and clickable, and all channels, scripts and data are kept. If you write in a channel's conversation meanwhile, it still runs and its result is stored (at most 50, oldest dropped) for later. Deadline reminders set for an archived main conversation no longer take effect; delete them from DSH's scheduled tasks.

Unarchiving the conversation resumes the plugin. Otherwise click **Re-create main conversation** in **Settings**: the new main conversation takes over the existing channel conversations with their history, receives the stored results, and starts by checking the existing channels.

### What you see

- **New conversation page**: up to three rows without border or background; the row under the pointer gets a light background. The list is centred and no wider than the composer; its width is set from the longest row when it first appears and then only narrows with the window, so a longer item arriving later is cut off with an ellipsis.
- **Existing conversation**: one row of up to three items, centred when they fit and spread across the width when they do not. Items shrink when space is short and expand under the pointer or on a long press; if they do not fit at all, they fold into a button with the count. After you send a message in a conversation the row stays hidden there until you switch conversations or reload.
- **Showing and hiding**: the suggestions fold away and grow back with a short animation (about 0.2 s), and on the new conversation page the title and composer glide instead of jumping. With "reduce motion" set in your system they switch at once.
- **Icons**: each suggestion has a colour icon in front. The assistant can use an emoji (drawn as a Twemoji colour icon), a common icon name such as calendar or mail (drawn in colour where a matching one exists), or `brand:<name>` for the logo of the service it came from (46 of them, such as GitHub, Gmail and Notion, in their brand colours; near-black or near-white logos use the text colour so they stay visible in both themes). Colour icons are fetched from the plugin when needed; a line icon shows until they arrive.
- **Links** in a suggestion have a dotted underline and a small ↗ (a small conversation icon for conversation links). Rest the pointer on a link for about 0.3 s and a small tip says where it goes ("Go to github.com", "Open conversation …"), instead of the details card. A web link opens the page; a conversation link opens that conversation (not a particular message) and tells you if it no longer exists or is archived. Clicking elsewhere on the row fills in the prompt.
- **× and 👎**: × shows when the pointer is on the row (always on phones), with the tip **Skip**: not now, the main conversation may bring it up again. The 👎 at the right end of the details card's last line means **Not interested**: grey until hovered, then red with a tip; on phones a tap acts at once, and the first time a long press opens a card the label appears next to it once. Both remove the item; they only tell the main conversation different things.
- **Details card**: hover briefly or long-press on a phone for the icon, full title with links and explanation. Scroll to read a long explanation. The footer shows the scope (current workspace, global or the workspace it came from), source if any, date checked and 👎. Discoveries also say **Discovery**. If an item pushed from another workspace links to a conversation in its title, the card’s **Open** button fills the prompt into that existing conversation. Clicking the item itself starts a new conversation in the item’s own workspace. Global and pushed items look lighter.
- **Sidebar badges**: each workspace row in the left sidebar shows how many items its own list holds (global items not counted; nothing for 0, "99+" above 99), as a number in a dashed circle in the row's text colour. With a mouse it sits at the row's end and hides on hover, focus or open menu; on phones it stays visible left of the row's buttons. It is drawn by the plugin's own stylesheet; DSH's page is neither read nor changed.
- **Suggested connection**: if you keep asking for information from the same source in different conversations over time, but this machine can’t read it or the current tool keeps failing, the plugin records only the source or missing tool’s name, not your messages. A card appears at the end of the global list only after enough requests and once the plugin confirms there’s a suitable tool with a simple sign-in. It appears only if it fits without replacing or narrowing other suggestions. Only one card appears at a time. It takes priority over the GitHub star prompt. Click it to open the plugin’s main conversation with a prompt asking for help connecting the source. The plugin won’t install anything or sign in for you. If you click × or 👎 or ignore the card, the plugin generally won’t bring it up again.
- **GitHub star**: after about three days, a global prompt to star the project appears only if the list already has suggestions and there’s room for one more. It never replaces a suggestion. Open the prompt or click × or 👎 to dismiss it for good. Only this browser remembers your choice.
- Nothing is shown while the composer has text or attachments or is in a special state, or in subagent conversations in the side panel. An error in one part (an item, the row, the badges) affects only that part.

### The plugin's page

- **Settings**: the switch **Enable Task Discovery & Suggestions**, the two models, the main conversation's state and create button, **Check frequency**, the daily limit and the other values below, number of suggestions shown, list size, **Output language** (DSH's eight interface languages, English, Chinese, German, Spanish, French, Japanese, Portuguese and Russian, or **Same as the interface**; the plugin's own page and buttons follow DSH's interface language, in the same eight languages), **Sidebar badges** (on by default, saved in that browser for all its tabs) and **Preview layout** (shows sample suggestions, including a discovery, and sample sidebar badges in the current browser without reading or writing any real data). On wide screens, settings are grouped into columns: **Models**, **Activity and frequency** and **Display**.
- **Channels**: a card per channel with its switch and delete button; click a card to edit it, run its scripts, **Check now** (wakes it at once, uses model calls, ignores the daily limit; for Conversations only if an overview or changed conversations are pending) or **Open channel conversation**. Turned-off channels have a dashed border and a **Disabled** label.
- **Usage**: today's calls against the limit, and calls and tokens for the last 30 days.
- **Suggestion lists** and **Handled suggestions**: reorder or close current items; search clicked, skipped, not-interested and closed ones and clear them before a date.
- **Workspaces**: type and description of each workspace.
- **Change log**: every change to channels, workspaces and settings, and whether it came from the page or the assistant.
- **Open main conversation** and **Run a check now** (ignores the daily limit).

**Turning channels on and off.** New channels start on. You and the assistant can both switch them; a switch you made on the page shows **Manual** on the card, and the assistant can change that switch only in a turn you start. A turned-off channel keeps its settings and conversation, is not woken and its scripts do not run; the assistant still sees it but cannot exchange messages with it. A message you write in its conversation is stopped before any model is called and simply disappears, without a notice.

**Deleting and merging channels.** Deleting a channel (on the page or by the assistant) stops it, archives its conversation and deletes its scripts and folder. **This cannot be undone.** Its suggestions stay, and a record with its id and name remains. The two built-in channels (**Conversations** and **Local environment**) cannot be deleted, only turned off. The assistant deletes channels only when you ask; on request it can merge channels, moving the remaining suggestions and what they track to the target channel, and move scripts with their files and progress between channels. If a channel is fine but its conversation was archived or is gone, a new conversation is created the next time the channel is due.

**Models.** A channel can have its own model instead of the default. Changing a model on the page switches loaded conversations right away and the others at their next wake. Changing the model inside the main conversation or a channel's conversation is written back to the page (for a channel, as its own model, so it stops following the default). DSH itself also changes your global default model when you switch models in a conversation; the plugin does not interfere. Conversation titles are set once, in the plugin's output language when created (in English **Main conversation** and "Channel · <name>"; in Chinese 主对话 and 渠道 · <name>, in German Hauptgespräch and Kanal · <name>, and so on); renaming them is harmless, as the plugin tracks conversations by id.

**Check frequency and the daily limit.**

Use the **Check frequency** slider to set an upper limit: **Low**, **Medium** or **High**. The five bars below it show the **Actual pace** of channel checks and a short note explains why. The bars are read-only.

Checks slow down or speed up based on when you open or return to the page, send messages or act on suggestions, how much has changed lately and your feedback (click, skip or 👎). Automatic adjustments never exceed your limit or turn checks off. After a few days away, channels may check only once every day or two. At slower speeds, channels due for a check run in one batch and send their reports together.

After at least 24 hours away, the next review automatically covers what you missed. It keeps suggestions that still apply and closes expired ones. If a missed deadline still calls for action, that action becomes a new suggestion.

The table shows the fastest schedule for each level, not a fixed timetable.

| | Low | Medium (default) | High |
|---|---|---|---|
| Check script interval | 120 min | 60 min | 30 min |
| Channel re-check interval (also channels without scripts) | 12 h | 6 h | 3 h |
| Conversation check interval | 12 h | 6 h | 2 h |
| Base wait for feedback | 12 h | 6 h | 2 h |
| Find new channels every | 7 days | 3 days | 1 day |
| Reviews per day | 1 | 1 | 2 |

Changing levels sets these six values, not the **daily call limit**. Editing intervals in advanced settings leaves the slider where it is. If you used **Custom**, the slider now shows **Medium** and keeps your previous values.

The slider is adapted from [zanwei/chatgpt-model-selector](https://github.com/zanwei/chatgpt-model-selector) (MIT).

Each round finishes all scripts before waking channels. Channels the main conversation wants to test after a script change go first, followed by those due for an overview, then the rest. Within each group, the longest-waiting channels go first so they take turns when calls run short. A failed wake that used calls counts as a turn. If models become unavailable, scripts keep running and findings wait for the models to return.

At 75% of the daily limit, automatic re-checks of quiet channels and channels without scripts pause, as does the periodic search for new channels.

The daily limit counts model calls the plugin is responsible for, one per model response: channel turns started by the plugin or by the main conversation's questions, main conversation turns without a message from you (results, feedback, finding channels, reviews, the first set-up), compaction of the main conversation, and conversations spawned during those turns. Turns you start yourself, in the main conversation or a channel's conversation, are not counted and not limited (the main conversation's later turn that receives the result is counted). Once the limit is reached, until local midnight no channel is woken automatically, the main conversation gets no feedback or channel-search messages, no review starts and nothing is compacted; scripts keep running. Reports that arrive then and would wake the main conversation wait in the queue (up to 50 reports, oldest dropped first), and are handed over once the limit resets; a report marked as "nothing new" is still stored in the main conversation without waking it. A running turn is not stopped, only asked once to wrap up, so a day can end slightly over. **Run a check now**, **Check now** and the first set-up ignore the limit. Separately, a runaway guard cancels any counted turn at 100 calls or 40 minutes (including spawned conversations); after it trips, results are also stored without waking the main conversation.

**Compaction.** The main conversation is compacted after 50 idle minutes when it holds at least 8,000 tokens and at least 40% of its model's context window (if the window is unknown, the first two conditions decide); this is checked periodically and before each wake. Channel conversations use DSH's automatic compaction at 25% of the context window.

### Channels and check scripts

A channel has a name, an icon (a built-in icon name, an emoji, or `brand:<name>` for a service's logo), instructions, a one-line **How other conversations use it** (what the source holds and which command or tool reaches it; every other conversation on this machine sees the enabled channels' lines, so a task there knows where to look), optional check scripts, **Allowed tools**, **Allow commands (shell)**, environment variables to pass to scripts, extra writable directories and an optional model. The assistant can look up which tools on this machine a channel could use.

**Allowed tools** has three settings:

- **Plugin tools only** (default for channels created on the page and for Conversations): all channels can add leads and mark reports as “nothing new”, regardless of the allowlist. The Conversations channel also gets tools for reading conversations.
- **Plugin tools + listed tools**, such as `read`, `grep`, `web_fetch`; unknown names are ignored.
- **No restriction** (what the assistant gets when it creates a channel without a list): every tool DSH offers, often over 200, all sent with every model call, which costs input tokens on each wake.

Shell tools stay blocked unless **Allow commands (shell)** is on; sessions a channel spawns get the same restrictions.

Check scripts are the cheap way to notice changes. An ordinary channel without scripts is simply woken at the re-check interval; a script that reports something on every run only wakes the channel every round and spends calls.

<details>
<summary>Writing a check script</summary>

Scripts live in the plugin's data folder under `workspace/channels/<channel id>/scripts/`; `workspace/channels/<channel id>/state/` is the only place they may write by default. They run as an argv array without a shell, in the channel's folder, inside DSH's sandbox (if the sandbox is unavailable, scripted channels do not run and the page says so). `argv[0]` `node` means DSH's own Node. Timeout: 60 s by default, at most 600 s. Environment: `TD_CHANNEL_ID`, `TD_STATE_DIR` and the variables the channel passes. Times are milliseconds since the Unix epoch.

Input (stdin):

```json
{ "progress": null, "anchors": [{ "externalId": "…", "url": "https://…" }], "now": 1733300000000 }
```

`progress` is what the script returned last time (`null` at first); `anchors` are the things this channel's current suggestions are about.

Output in json mode (stdout):

```json
{
  "items": [{ "externalId": "…", "url": "https://…", "time": 1733300000000, "text": "…" }],
  "anchors": { "<externalId>": "open" },
  "progress": {}
}
```

- `items`: new findings; empty or missing means nothing new and does not itself trigger a wake. Only `text` is required.
- `anchors`: `open`, `closed` or `unknown`; `closed` removes the suggestion about it.
- `progress`: stored and passed back next time; omit it to keep the old value.

A non-zero exit, a timeout, more than 256 KB of output or invalid JSON is a failure: progress is not advanced and the channel's failure count goes up.

In snapshot mode the script prints any text; when its SHA-256 hash differs from the last run, the text (up to 16 KB) becomes one new item. The first run only records the hash.

Example (`scripts/node-releases.mjs`, argv `["node", "scripts/node-releases.mjs"]`):

```js
let raw = ''
for await (const chunk of process.stdin) raw += chunk
const { progress } = JSON.parse(raw)

const res = await fetch('https://nodejs.org/dist/index.json')
if (!res.ok) {
  console.error(`HTTP ${res.status}`)
  process.exit(1)
}
const [latest] = await res.json()

// First run: remember the current version without reporting it.
const items = progress?.latest && progress.latest !== latest.version
  ? [{
      externalId: latest.version,
      url: `https://nodejs.org/dist/${latest.version}/`,
      time: Date.parse(latest.date),
      text: `Node.js ${latest.version} was released.`,
    }]
  : []

process.stdout.write(JSON.stringify({ items, progress: { latest: latest.version } }))
```

</details>

### Permissions and privacy

- **Main conversation**: no extra sandbox; it keeps whatever permission mode you give it in DSH. In turns without a message from you, approval is set to `never` before the first step, so anything needing your approval is refused; it is restored when the turn ends or when your message joins the turn, and after a DSH crash at the next start.
- **What the assistant can do**: shell, reading and writing files, file search, web, and every tool DSH gives all agents (MCP, mail…). Without asking, it can create channels, write scripts, allow a channel to run commands, add writable directories, switch channels and change most settings; all of it goes to the change log. Only in a turn you start can it delete or merge channels, override a switch you set by hand, or change the daily limit, reviews per day, runaway guard, check frequency preset or debug switch.
- **Channel conversations and scripts**: limited to writing in the channel's `state/` folder and its extra writable directories (DSH's workspace-write mode), with approval fixed at `never`, also in turns you start there. There is no full-access switch. Their own tools are read-only file tools and web tools, plus the shell when allowed; with **No restriction** they also get the tools DSH gives all agents, which the file sandbox does not restrict. With commands off, only DSH's own command and terminal tools are blocked, by name; under **No restriction**, a command tool from another plugin with a different name still works.
- **The sandbox does not restrict network access.** What a command does elsewhere is limited by the command allowlist below, not by the sandbox.
- **Command allowlist.** A shell command in the main conversation or a channel conversation runs only when every part of it (split at `;`, `&&`, `||`, `|` and new lines) matches a rule of the allowlist, a regular expression over the whole part. Constructs that cannot be judged in advance are refused: `$(…)`, backticks, `eval`, `source`, `sh -c`, here-documents, subshells, redirection outside the working directory. The built-in rules cover commands that only read: local text tools, `git` status/log/diff/show/ls-remote and branch listing, `gh` view/list/search and `gh api` with GET, `bili feed notifications`, with global options that change nothing in front (`git -C <dir>`, `--no-pager`, display-only `-c` settings; `gh -R/--repo`; `bili --compact/--pretty/--raw`). `git fetch` is not built in: it changes nothing on the remote but writes the remote-tracking refs of your own repository. A refused channel can ask the main conversation in its report; the main conversation adds a narrow rule, with its reason, only when it is sure the command changes no outside state, and otherwise tells the channel why. Content that is cleared by reading it is watched only through its unread counts. The plugin's page lists every rule with its source (built-in, added by the assistant, added by you) and reason; you can add and remove rules, and each change is in the change log. Check scripts are node or Python programs, or a single allowed command; other interpreters (bash, sh, ruby, perl…) are refused when a script is written, and an older script using one is not run (its error says why, and the main conversation is told to rewrite it). While they run, scripts are held to the same list. Node scripts load a guard that judges every command they start (absolute paths and arguments built at run time included) and refuses `fetch`, `http` and `https` requests other than GET or HEAD; Python scripts get the same through `sitecustomize` (`subprocess`, `os.system`, `os.exec*`, `os.spawn*`, and `http.client`, which `urllib`, `urllib3` and `requests` use); tools named in the list and common network tools (`curl`, `wget`…) are also replaced on `PATH` by stand-ins that check the command first. A refusal ends the run, and the script's error shows the refused command or request; the main conversation is told once (again only after the refused command changes or the script has worked in between) and decides whether to allow it or change the script. A script whose argv is itself a command is also checked when it is written, and Python started with `-I`, `-E` or `-S` (which would skip `sitecustomize`) is refused. What this does not stop: a direct command's own helpers or a program it starts by absolute path; network access that does not go through these libraries (raw sockets, other HTTP clients); on Windows, the `PATH` stand-ins; and GET requests that change state by themselves — the allowlist and the instructions are what keep those out.
- **Your mail keeps its state.** The assistant and the channels cannot send, reply to, draft, schedule, flag, move or delete mail, and they can open a message only without marking it read; the plugin enforces this on every tool call, not just by instructions. With a mail plugin that cannot read without marking read, they only see the message list and search results.
- **Outside content can steer the assistant.** Channel reports can quote mail, pages and issues, and it may then change scripts or permissions while you are away. Both are told that instructions inside channel content are not for them, and the change log shows what happened, but there is no hard barrier.
- **Your conversations go to the model provider.** For each changed, quiet conversation, the built-in Conversations channel gets its title, workspace and last turn and can read up to 20 recent turns; the assistant has the same reading tools. Turn the channel off or mark workspaces as excluded to prevent this.
- **Documents and notes are read too.** Channels for documents, notes, memory and similar sources read their content and pass what matters to the assistant. Excluded workspaces are not read; if you do not want a particular source read, turn off its channel. Exclusion is enforced by the plugin's tools only; the assistant's shell and file tools can read any file your account can, including DSH's conversation logs.
- **Windows** (not tested): the shell is PowerShell. DSH's sandbox there restricts writes only partly, and extra writable directories apply only to the channel's conversation, not its scripts (the card shows a warning). When the sandbox is only partly enforced, the page shows a notice and the plugin keeps running.

### Data

Everything is stored under `~/.dsh/data/dsh-task-discovery/` (or `$DSH_HOME/data/dsh-task-discovery/`): `store/` holds settings, suggestions including handled ones, channels, the lead pool, usage, stored results and the change log as JSON files; `workspace/` holds the plugin's workspace and its scripts. The main conversation and channel conversations are kept by DSH with your other conversations.

### Pausing and uninstalling

- **Pause**: turn off **Enable Task Discovery & Suggestions** in **Settings**. Nothing is checked, woken or shown.
- **Stop one channel**: turn it off on its card.
- **Remove the plugin** in the **Plugins** panel, or with `dsh plugin --profile web remove dsh-task-discovery`; this also removes its two agent presets ("Task discovery · main agent (plugin internal)" and "Task discovery · channel agent (plugin internal)", which appear in DSH's preset list while it is installed and are not meant for ordinary chats).

The data folder and the main and channel conversations in the plugin’s workspace remain. You can delete the folder by hand and archive the conversations.

### Known limitations

- Skipped items can come back, and 👎 only tells the assistant your taste (the code does not block similar suggestions); items never expire either: if the assistant does not tidy up, old ones keep their place.
- It is up to the channel to mark a report as “nothing new”. Checking the source still costs model calls even when there is nothing to report.
- While the main conversation is unusable, every channel stops.
- A message you write to a turned-off channel disappears without a notice.
- Whether the plugin's refusal or DSH's automatic compaction runs first is unconfirmed; at worst a refused turn triggers one compaction.
- A channel conversation shows the channel's `state/` folder as its working directory.
- Each channel adds a conversation to the sidebar; deleted channels' conversations are archived, not removed.
- A channel with **No restriction** sends every tool definition with every wake. The assistant also has all host tools: its first turn sent about 60,000 uncached input tokens on one machine, later turns are mostly cache hits.
- Hiding the row after you send a message is remembered only in the open page; whether it stays hidden after visiting the **Plugins** panel is unconfirmed.
- The daily limit does not stop a running turn.
- The assistant can only check material it can read. If a page requires a login and the assistant is not signed in, it cannot verify that source. Finding no problem does not rule one out.
- The plugin's conversation logs only grow, and the change log is read in full at start-up, which gets slower as it grows.
- Counting calls of spawned sessions is only tested against a simulated DSH.
- The suggestions and the page have not been checked in every theme and window width.
- The Conversations channel does not see conversations without a working directory.
- Output language "Same as the interface" follows DSH's language only when one is chosen explicitly; otherwise English. Titles already written do not change when the language changes later.
- Screen readers do not announce the sidebar badges (they use empty alternative text).
- The badges rely on the selectors and row structure of DSH's sidebar (`role="treeitem"`, `data-row-key="workspace:<id>"`, the order of the row's parts), where DSH offers no extension point; this is a deliberate choice, on by default. After a DSH update they may disappear or be misplaced.
- The plugin declares support for all DSH 0.x releases from 0.2.3-alpha.3 onward.

## For developers

### Installing from the command line

The plugin is installed from GitHub; it is not published on npm. From the command line, name the profile you run DSH with (usually `web` for the web app, `desktop` for the desktop app). Pinning the release tag is recommended:

```sh
dsh plugin --profile web add github:FuLuTang/dsh-task-discovery#v0.5.0
```

Afterwards check in the **Plugins** panel that it is enabled; if the running DSH does not pick it up, restart DSH once. For uninstalling, see [Pausing and uninstalling](#pausing-and-uninstalling).

### Building and internals

- `npm test` runs the tests (Node's built-in runner). `npm run build` rebuilds `client.js` from `client/src` and needs the dev dependencies (`npm install`); `npm run icons` regenerates the Lucide subset.
- Dependencies: everything the plugin uses comes with DSH. They are declared as optional peers; among them, the main agent's preset uses DSH's scheduled-task plugin `@deepseek-ai/dsh-tool-schedule` (ships with DSH, part of its standard preset) for deadline reminders.
- Internal names: the main conversation's assistant is the *main agent*; channel tools are `td_channel_*` and channel files live in `workspace/channels/`; the main agent asks a channel with `td_channel_ask` (its answer is not passed on again), lists usable tools with `td_tools_list` and changes settings with `td_config`.
- Settings are kept in the plugin's own store rather than DSH's plugin configuration (the profile's patch file), because the main agent changes them through `td_config` and every change has to go into the plugin's change log with who made it, which DSH's plugin configuration does not provide.

### Debug endpoints

Both are off by default.

- **`/task-discovery/api/dev/*`** exists only while the `debug` setting is `true` (set it through `PUT /task-discovery/api/config`, or ask the main agent in a turn you start); otherwise these paths answer 404. They are for testing, such as inserting test suggestions. Session actions there only work on the plugin's own sessions.
- **`dev-token`**: a file with this name in the data directory, containing at least 32 characters, lets requests that send the same value in the `x-td-dev-token` header use the plugin's API without logging in to DSH. It is accepted only from the loopback address (127.0.0.1 or ::1) and only on requests without proxy forwarding headers; a request that carries the token but comes from elsewhere gets 403. Delete the file to turn this off.

## License

MIT, see [LICENSE](LICENSE).

The built-in icons are from [Lucide](https://lucide.dev) 0.468.0, ISC license (portions from Feather, MIT); the license notice is kept in `client.js`. The plugin icon and preview image are original.

Colour icons are from [Twemoji](https://github.com/jdecked/twemoji) (graphics licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), by Twitter and Jason Sofonia & Justine De Caires); brand icons are from [Simple Icons](https://simpleicons.org) (CC0 1.0). Brand names and logos belong to their owners and only show which service a suggestion comes from; this plugin is not affiliated with or endorsed by them. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
