# Task Discovery & Suggestions for DeepSeek Harness

[中文](README.zh.md)

`dsh-task-discovery` is a DeepSeek Harness (DSH) plugin that shows up to three suggestions above the composer: things you could do next. It is inspired by the proactive suggestions ChatGPT shows beneath the composer on its home page. Suggestions come from two places:

- **Channels** you or the plugin set up: mail, GitHub, web pages, command-line tools, anything a script or an agent can check.
- **Your own conversations** that ended without a clear finish, such as an unanswered question from the assistant or a turn that never completed.

Clicking a suggestion puts its full prompt in the composer (it is not sent). × removes it. A suggestion's text can contain several links to the things it is about: web pages, or DSH conversations.

Requires DSH `>=0.2.3-alpha.3 <0.3.0`. Only tested on Linux.

> [!IMPORTANT]
> Once started, this plugin calls your chosen models **on a schedule, while you are not there**, and by default it **reads the content of your conversations**. Read [What happens after you install it](#what-happens-after-you-install-it) and [Permissions and risks](#permissions-and-risks) before starting it.

## Installation

The plugin is installed from GitHub; it is not published on npm.

In the DSH interface: open the **Plugins** panel, click **Add plugin**, choose **Install a third-party plugin** and enter `https://github.com/FuLuTang/dsh-task-discovery`.

From the command line, name the profile you run DSH with (usually `web` for the web app, `desktop` for the desktop app). Pinning the release tag is recommended:

```sh
dsh plugin --profile web add github:FuLuTang/dsh-task-discovery#v0.1.0
```

After a command-line install, check in the **Plugins** panel that it is enabled; if the running DSH does not pick it up, restart DSH once. **Add plugin** in the interface needs no extra step.

`dsh plugin --profile web remove dsh-task-discovery` uninstalls it; see [Turning it off and uninstalling](#turning-it-off-and-uninstalling) for what stays behind.

## What happens after you install it

**Nothing runs until you choose two models and create the main conversation.** Until then the plugin makes no model calls and costs nothing. The new conversation page shows a line that links to the plugin's page. There, choose a main agent model and a channel agent model, then click **Create main conversation and start**.

After that:

1. The plugin creates the **main conversation** in its own workspace, titled "Main conversation". The main agent works there. You can open it from the sidebar and talk to it like any other conversation.
2. **The main agent starts configuring right away**, without you sending anything. If there are no channels yet, it does a full setup: it looks for sources on this machine, preferring the message-reading tools agents already have and the CLIs and MCP servers installed here, and looks broadly for sources tied to your accounts that can be checked routinely. It creates channels for the useful ones, writes check scripts, test-runs and enables them, without asking, and drafts a type (dedicated, general or excluded) and a description for each of your workspaces. If channels already exist (for example after re-creating the main conversation), it is told which ones are on and off and who switched them, and checks them instead. This turn uses model calls and ignores the daily limit. It looks for new channels again every 3 days by default.
3. **Every channel is an ordinary conversation** in the same workspace, one per channel, registered with the plugin and visible in the sidebar, titled "Channel · <name>". You can open it, read what the channel did and write to it. Creating a channel creates its conversation. Titles are set once at creation in the plugin's output language (English titles here; Chinese ones are 主对话 and 渠道 · <name>); changing the language later does not rename existing conversations. The plugin tracks conversations by id, so renaming them yourself does no harm.
4. Every hour by default, each channel's **check scripts** run without calling a model. Only when a script reports something new does the plugin send the new content to the channel's conversation. Channels without scripts, and channels whose scripts found nothing, are woken every 6 hours to check on their own.
5. **At the end of every turn of a channel conversation, its output is passed to the main conversation**: all the text the channel wrote in that turn, in order (not its reasoning or tool calls), plus the error if the turn ended with one (out of balance, rate limit, connection, refusal and so on). A turn with neither says that it ended without text. This also happens for turns you start yourself in a channel conversation. The output is inserted into the main conversation: if the main agent is working, it sees it at its next step; if it is idle, it is woken. The main agent then decides what to add, update or remove in the suggestion lists.
6. The built-in **Conversations** channel is on by default. It looks at your conversations that have changed and have been quiet for at least 30 minutes, and wakes its channel conversation at most every 6 hours. It starts from the moment it first runs: a conversation that does not change after that is never read. By default the channel has only the plugin's conversation-reading tools.

The main agent can also ask a channel something with its `td_channel_ask` tool and gets the answer in the same turn; that answer is not passed on a second time.

While the main conversation is busy, or you have sent a message there within the last 15 minutes, the plugin does not wake any channel, so channel work does not start in the middle of your conversation. Scripts keep running and their findings wait. Output from a turn that is already running is still passed on when it ends.

Your clicks and × are passed to the main agent as feedback in a message from the plugin, with a note on what they can mean: × does not necessarily mean you are not interested (you may only have wanted to see other items, or the information may have changed), and a click only filled in the prompt, which does not mean it was sent or done. The feedback queue holds at most 100 entries; beyond that the oldest are dropped and the main agent is told how many were lost. A channel receives at most 50 pending findings per wake; the rest wait for the next one.

### The main conversation

The plugin is bound to one main conversation and never creates or switches to another one on its own. The main conversation stops being usable when it:

- is archived (DSH 0.2.3 has no "delete conversation"; archiving is what the interface offers),
- is in a workspace that was deleted, or
- has no conversation log any more.

The plugin then **freezes**: no scripts run and no agent is woken. Suggestions stay visible and can still be clicked or dismissed. Channels, scripts, queues and state are all kept. If you write in a channel conversation yourself during this time, the channel runs normally and its output is stored until there is a main conversation again; at most 50 such outputs are kept, the oldest are dropped beyond that.

If you unarchive the main conversation, the plugin resumes. Otherwise click **Re-create main conversation** in Settings. The new main conversation takes over the existing channel conversations with their history, receives the stored channel output with its first message, and starts checking the existing channels as described above.

## Where suggestions appear

- **New conversation page**: up to three rows above the composer, in the style of ChatGPT's suggestions: each with an icon, the text and ×, no border or background; the row under the pointer gets a light background. The list is centered and never wider than the composer. Its width is set when it first appears, from the longest row; adding or removing items afterwards does not change it, and it only narrows when the window gets narrower. A longer item that arrives later is cut off with an ellipsis within that width. The details card never covers the composer and closes as soon as the pointer enters it.
- **Existing conversation**: one row of up to three items, centered when they fit and spread across the full width when they do not. When space is short they shrink; an item expands when the pointer is on it, or on a long press on touch screens. When they no longer fit at all, they fold into a button with the count. Once you send a message in the current conversation, the row stays hidden there; switching conversations or reloading the page shows it again.
- **Links** inside a suggestion always have a dotted underline and a small ↗. A web link opens the page; a conversation link opens that DSH conversation in the main area (the conversation, not a particular message), and tells you when the conversation no longer exists or is archived. Clicking elsewhere on the row fills in the prompt.
- **Details card**: hovering an item for about 0.4 s shows a card to the right of the pointer, below the row, with the icon, the item's text with its links, and the full prompt; long prompts fade out at the bottom of the card. Its bottom-right corner says whether the item comes from the **current workspace**'s list or the **global** list. On phones (Android and iOS), a long press opens the card instead; it does not fill in the prompt.
- **Global items look lighter** than items from the workspace's own list: in an existing conversation their border and background are fainter, and on the new conversation page their hover background is fainter.
- **Sidebar counts**: in the left sidebar, each workspace row shows near its end the number of active items in that workspace's own list, not counting global items (nothing for 0, "99+" above 99). The count is a centered number in the row's text colour inside a dashed circle of the same colour, with no fill, so it follows the theme. It is part of the row and scrolls with it. On devices with a pointer it sits at the end of the row and hides while the row is hovered, focused or has its menu open, so the row's buttons stay reachable; on touch devices (phones) it stays visible, just left of the row's buttons. The plugin only updates its own stylesheet with one rule per workspace that has a count; it does not read or change DSH's page. Turn it off with **Sidebar badges** in Settings (on by default; stored in that browser and applied to all its tabs).
- An error in one part (one item, the row, the sidebar counts) affects only that part; it does not make all suggestions disappear.
- Nothing is shown while the composer has text or attachments, while it is in a non-default state, or in subagent conversations in the side panel.

Each list holds at most 6 active items. A workspace can be *dedicated* (its own list first, then the global list), *general* (global list only) or *excluded* (nothing shown, and the Conversations channel does not read its conversations). Unclassified workspaces count as general.

Suggestions do not expire. An item leaves the list when you click it or press ×, when its channel's script reports the source closed (for example a merged PR), or when the main agent or you close it. **× is not a permanent block:** the dismissed item itself never comes back, but the main agent decides whether the same topic is worth suggesting again later; the code does not prevent it.

## Configuration

Open the plugin's page in the **Plugins** panel (or follow the link on the new conversation page). The page is divided into sections:

- **Settings**: the master switch **Enable Task Discovery & Suggestions**, the two models, the main conversation's state with its create button, run intensity and the individual values, display count, list size, output language, **Sidebar badges** (see above), and **Preview layout**, for checking the layout: it rotates six sample suggestions, covering edge cases, through the three visible places; pressing × on one brings in a spare sample, so you can watch the removal animation repeatedly. The sidebar counts show sample numbers, drawn fainter, one of them 0 (and therefore not shown). The preview exists only in that browser and reads or writes no data.
- **Channels**: a grid of channel cards showing the icon, name, a few status lines, the on/off switch and a delete button. Click a card to edit the channel, run its scripts, **Check now** (wakes the channel at once; it uses model calls and ignores the daily limit; for Conversations it first looks for changed conversations and does nothing if there are none) or open its conversation. Turned-off channels have a dashed border and an "off" label.
- **Usage**: today's calls against the daily limit, and calls and tokens for the last 30 days.
- **Suggestion queue** and **Tombstones**: active items per list, reordering and closing them; a searchable list of clicked, dismissed and closed items, which you can clear before a chosen date.
- **Workspaces**: type and description of each workspace.
- **Change log**: every change to channels, workspaces and settings, and whether it came from the page or the main agent.
- **Open main conversation** and **Run a check now**.

You can also ask the main agent in its conversation to change things ("check my GitHub notifications", "stop suggesting things from the docs repo", "merge the two mail channels", "lower the daily limit to 100"). It has tools for channels, workspaces, suggestion lists, its own notes and the plugin settings, and `td_tools_list` to look up which tools on this machine can be given to a channel. In turns you did not start (no message from you in the turn), it cannot change the daily limit, the runaway guard, the run intensity or the debug switch.

### Turning channels on and off

New channels start on. Both you (on the plugin's page) and the main agent (with its tools) can switch a channel on or off. Each switch records who made it; a switch you made on the page shows a **manual** mark on the card, and the main agent sees the same mark and is told to respect your choice. Nothing is locked: the main agent can still change it.

A channel that is off:

- is not woken by the plugin, and its scripts do not run;
- keeps its settings and its conversation (it is not archived);
- is still listed to the main agent, but the two cannot exchange messages;
- refuses messages you write in its conversation before any model is called. That message simply disappears: it is not kept in the conversation and no notice is shown.

### Deleting and merging channels

Deleting a channel, on the page or by the main agent, stops it, archives its conversation and deletes its scripts and its directory. **This cannot be undone.** Its suggestions are kept, and a record with its id and name remains. The built-in Conversations channel cannot be deleted, only switched off.

The main agent deletes channels only when you explicitly ask. It can also merge channels at your request: the deleted channel's remaining suggestions and the sources they track move to the target channel, and it can move scripts (with their files and progress) from one channel to another.

If a channel is fine but its conversation was archived or no longer exists, the plugin creates a new conversation for it the next time the channel is due.

### Models

- **Main agent model**: runs the main conversation, combines what the channels send and decides what to suggest. Few calls; a strong model is a good choice.
- **Channel agent model**: the default model of the channel conversations. Most of the calls; a cheap, fast model is fine. A channel can have its own model instead. This model is also used to summarize conversations when they are compacted.

Changing a model on the plugin's page switches the conversations that are currently loaded right away; the others switch the next time they are woken. Changing the model inside one of these conversations is written back: in the main conversation to the main agent model, in a channel conversation to that channel's own model, so the channel no longer follows the default channel model. Note that DSH itself also changes your global default model when you switch models inside a conversation; the plugin does not interfere with that.

### Run intensity and the daily limit

| | Frugal | Balanced (default) | Active |
|---|---|---|---|
| Check script interval | 120 min | 60 min | 30 min |
| Channel self-check interval (also channels without scripts) | 12 h | 6 h | 3 h |
| Conversation check interval | 12 h | 6 h | 2 h |
| Feedback wait limit | 12 h | 6 h | 2 h |
| New channel search interval | 7 days | 3 days | 1 day |
| Daily call limit | 120 | 300 | 800 |

Picking a level writes all six values. Changing any of them by hand switches to Custom.

The **daily call limit** counts the model calls the plugin is responsible for. Each model response counts as one call.

- Counted: channel turns started by the plugin or by `td_channel_ask`; main conversation turns that contain no message from you, such as those started by channel output, feedback, channel discovery or the first configuration turn; compaction of the main conversation; calls of sessions spawned during such a turn, at any depth.
- Not counted: turns you start yourself in the main conversation or in a channel conversation; the runaway guard does not apply to them either. (The main agent's turn that receives the channel's output afterwards is counted.)

When the limit is used up, no channel is woken, the plugin sends the main agent no feedback or discovery messages, and no compaction runs until local midnight; scripts keep running and their findings wait. Channel output that arrives then is added to the main conversation without waking it; the main agent sees it the next time it runs. A turn already running is not stopped, only asked once to wrap up, so the day's total can go somewhat over the limit. "Run a check now", "Check now" and the first configuration turn ignore the limit.

Separately, a **runaway guard** cancels any single counted turn when it reaches 100 calls or 40 minutes (including calls of sessions spawned from it). It exists only to catch loops. After it trips, channel output is also added without waking the main agent.

### Compaction

The plugin's own idle compaction applies only to the main conversation: it is compacted after it has been idle for 50 minutes (and has at least 8,000 tokens of context), so the next calls are cheaper. Channel conversations rely on DSH's automatic compaction, which the channel preset triggers at 25% of the context window.

## Channels and scripts

A channel has a name, an icon (a built-in icon name or an emoji), instructions for its conversation, optional scripts, a tool allowlist, a shell switch, environment variables to pass to scripts, extra writable directories and an optional model of its own.

The **tool allowlist** has three states:

- **Empty list**: the channel gets only the plugin's own tools for that channel (for Conversations, the conversation-reading tools; other channels have none). Channels created on the plugin's page start this way, as does Conversations.
- **Specific tools**, such as `read`, `grep`, `web_fetch`: those plus the plugin's tools. Names that do not exist are ignored.
- **No limit** (what the main agent gets when it creates a channel without a list): every tool DSH offers the agent in your environment, more than 200 on a typical setup. All their definitions are sent with every model call, which costs input tokens on each wake.

Shell tools are blocked unless the shell switch is on, whatever the allowlist says. The same restrictions apply to any session the channel spawns.

Files live under the plugin's data directory (see [Data](#data)):

```
workspace/channels/<channel id>/scripts/   script files
workspace/channels/<channel id>/state/     the only place scripts may write by default
```

Scripts are run as an argv array without a shell, with the channel directory as the working directory. If `argv[0]` is `node`, DSH's own Node binary is used. Scripts run in DSH's sandbox; if the sandbox is unavailable, scripted channels do not run and the page shows a problem. Each script has a timeout of 60 s by default and at most 600 s. Scripts get the environment variables `TD_CHANNEL_ID` and `TD_STATE_DIR`, plus the variables named in the channel's pass list. All times (`now`, `time`) are milliseconds since the Unix epoch.

**Input** (stdin, JSON):

```json
{ "progress": null, "anchors": [{ "externalId": "…", "url": "https://…" }], "now": 1733300000000 }
```

`progress` is whatever the script returned last time (`null` on the first run). `anchors` lists the sources of this channel's active suggestions.

**Output, json mode** (stdout, JSON):

```json
{
  "items": [{ "externalId": "…", "url": "https://…", "time": 1733300000000, "text": "…" }],
  "anchors": { "<externalId>": "open" },
  "progress": {}
}
```

- `items`: new findings for the channel. Empty or missing means nothing new, and no model is called. Only `text` is required.
- `anchors`: `open`, `closed` or `unknown` for each source. `closed` removes the suggestion attached to it.
- `progress`: saved and passed back on the next run. Omit it to keep the old value.

A non-zero exit, a timeout, more than 256 KB of output or invalid JSON counts as a failure; progress is not advanced (the same input is tried again next round) and the channel's failure count goes up.

**Output, snapshot mode**: print any text. The plugin keeps a SHA-256 hash of it; when the hash differs from the previous run, the text (cut to 16 KB) becomes one new item. The first run only records the hash.

A minimal json-mode script that reports new Node.js releases (save as `scripts/node-releases.mjs`, argv `["node", "scripts/node-releases.mjs"]`):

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

Channels without scripts are allowed: they are woken every self-check interval and use their own tools. Use a script only to detect changes cheaply. A script that reports items on every run is just a timer that wakes the channel each round and spends calls; if you want a periodic check, leave the channel without scripts.

## Permissions and risks

- **Main conversation**: the plugin does not add a sandbox. It uses whatever permission mode the conversation has in DSH, which you can change like any other conversation. In turns that contain no message from you, the approval policy is set to `never` before the first step, so anything that would need your approval is refused; the original setting is restored when the turn ends, or as soon as a message from you joins the turn. If DSH stops in the middle of such a turn, the original setting is restored the next time the plugin starts.
- **Main agent's reach**: it has shell, file read/write, file search and web tools, plus every tool DSH provides to all agents (MCP, mail and so on). It can create channels, write and change scripts, grant a channel shell access, add writable directories, switch channels on and off and change most plugin settings. All of this happens without asking you; changes are recorded in the change log. It is told to delete or merge channels only when you ask, but this is an instruction, not a hard rule. The daily limit, runaway guard, run intensity and debug switch can be changed only in turns you start.
- **Channel conversations and scripts**: each channel conversation's working directory is the channel's `state/` directory, and the plugin limits it to writing there, plus the extra writable directories the channel lists, in DSH's workspace-write sandbox mode, with approval fixed at `never`. There is no switch that gives a channel full access. If you chat in a channel conversation yourself, anything that needs approval is refused in your turns too. A channel's own preset has read-only file tools and web tools, and the shell only when the channel allows it. With a no-limit allowlist, it also has the tools DSH provides to all agents (MCP, mail and so on); the file sandbox does not limit what those tools do.
- **What the shell switch covers**: with a channel's shell switch off, the tools that are blocked are DSH's own command and terminal tools, matched by name. If the channel's tool allowlist is set to no limit and another plugin in your environment provides a command tool under a different name, the channel can still use it.
- **The sandbox does not restrict network access.** A channel with shell access can run commands that change things elsewhere, for example `gh pr merge` or sending mail.
- **Outside content can influence the agents.** Mail, web pages and issues read by a channel end up in its output, which is passed to the main agent in full; the main agent can then change scripts or permissions while you are not there. The prompts tell both kinds of agent that instructions found in channel content are not addressed to them, and the change log lets you trace what happened. There is no hard barrier.
- **Conversation content goes to the channel model's provider.** For each changed, quiet conversation the Conversations channel receives its title, workspace and last turn, and can read up to 20 recent turns with its tools. The main agent has the same reading tools. Turn the channel off under Channels, or mark workspaces as excluded, to prevent this. Exclusion is enforced by the plugin's tools; the main agent's shell and file tools can still read any file your account can read, including DSH's conversation logs.
- **Windows** (not tested): the shell tool is PowerShell instead of bash. DSH's sandbox on Windows restricts writes only partially. Extra writable directories apply only to the channel conversation there; check scripts still cannot write to them, and channels that list them show a warning. When the sandbox is enforced only partially, the plugin's page shows a problem notice while the plugin keeps running.

## Data

Everything the plugin stores is under `~/.dsh/data/dsh-task-discovery/` (or `$DSH_HOME/data/dsh-task-discovery/`):

- `store/`: settings, suggestions (including closed ones), channels, usage, stored channel output and the change log, as JSON files. The settings live here too, not in DSH's plugin configuration (the profile's patch file): the main agent changes settings with its `td_config` tool, and every change has to be recorded in the plugin's change log together with who made it, which DSH's plugin configuration does not provide.
- `workspace/`: the plugin's workspace, including channel scripts and state.

The main conversation and the channel conversations are kept by DSH with your other conversations.

## Turning it off and uninstalling

- **Pause**: turn off **Enable Task Discovery & Suggestions** in Settings. No checks run, no agents wake, no suggestions are shown.
- **Stop one channel**: switch it off on its card.
- **Delete a channel**: see [Deleting and merging channels](#deleting-and-merging-channels).
- **Disable or remove the plugin** in the Plugins panel. This unregisters its two agent presets.

After removal, these remain:

- the data directory above (delete it by hand if you want);
- the plugin's workspace with the main conversation and the channel conversations. DSH has no way for a plugin to delete conversations; you can archive them;
- while the plugin is installed, its two presets ("Task discovery · main agent (plugin internal)" and "Task discovery · channel agent (plugin internal)") appear in DSH's preset list. They are not meant for ordinary chats.

## Known limitations

- Dismissed suggestions can come back; see above.
- Suggestions never expire. If the main agent does not tidy up, old items keep their place (at most 6 per list).
- Every channel turn, including ones that found nothing, sends its output to the main conversation, and when the main agent is idle that wakes it and counts toward the daily limit.
- While the main conversation is unusable, every channel stops.
- When you write in a turned-off channel's conversation, your message disappears without a notice.
- The order of the plugin's refusal and DSH's automatic compaction is not confirmed; in the worst case a refused turn first triggers one compaction.
- A channel conversation shows the channel's state directory as its working directory in the interface.
- Each channel adds a conversation to the sidebar under the plugin's workspace; deleted channels' conversations are archived, not removed.
- A channel with no tool allowlist sends the definitions of every tool in your environment with every wake. The main agent inherits all host tools as well; its first turn sends roughly 60,000 uncached input tokens (measured on one machine), later turns are mostly cache hits.
- Hiding the suggestion row after you send a message is remembered only in the open page; whether it reappears when you come back from the Plugins panel has not been confirmed.
- The daily limit does not stop a running turn, so a day can end somewhat over it.
- Conversation logs of the plugin's agents only grow.
- The change log is read in full when the plugin starts, so start-up gets slower as it grows.
- Recovery after a real DSH restart has been verified only through plugin hot reloads, not an actual host restart.
- Counting calls of spawned sessions toward plugin turns is covered only by tests against a simulated DSH.
- The suggestion row and the plugin page have not been checked visually in every theme and window width.
- The Conversations channel reads at most 20 conversations per round; conversations without a working directory are not seen.
- Output language "auto" follows DSH's language setting when one is chosen explicitly; otherwise it uses English.
- Screen readers do not announce the sidebar counts (they are drawn with empty alternative text).
- The sidebar counts depend on the selectors and row structure of DSH's sidebar (`role="treeitem"`, `data-row-key="workspace:<id>"`, the order of the row's parts). DSH offers no extension point there; using them is a deliberate choice, on by default. After a DSH update the counts may not appear or may be misplaced.
- DSH 0.2.3 is an alpha; the plugin declares support only below 0.3.0.

## For developers

- `npm test` runs the tests (Node's built-in runner). `npm run build` rebuilds `client.js` from `client/src` and needs the dev dependencies (`npm install`); `npm run icons` regenerates the Lucide subset.

### Debug endpoints

Both are off by default.

- **`/task-discovery/api/dev/*`** exists only while the `debug` setting is `true` (set it through `PUT /task-discovery/api/config`, or ask the main agent in a turn you start); otherwise these paths answer 404. They are for testing, such as inserting test suggestions. Session actions there only work on the plugin's own sessions.
- **`dev-token`**: a file with this name in the data directory, containing at least 32 characters, lets requests that send the same value in the `x-td-dev-token` header use the plugin's API without logging in to DSH. It is accepted only from the loopback address (127.0.0.1 or ::1) and only on requests without proxy forwarding headers; a request that carries the token but comes from elsewhere gets 403. Delete the file to turn this off.

## License

MIT, see [LICENSE](LICENSE).

The built-in icons are from [Lucide](https://lucide.dev) 0.468.0, ISC license (portions from Feather, MIT); the license notice is kept in `client.js`. The plugin icon and preview image are original.
