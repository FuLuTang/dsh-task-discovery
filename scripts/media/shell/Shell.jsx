// DSH shell look-alike for the README media: sidebar (workspaces → conversations), the main
// column (new-conversation hero or an existing conversation) and the composer card, with the
// conversation.input.dock seat where the plugin's real Dock is rendered.
//
// Structure and sizes follow the installed DSH packages (see shell.css for the sources). All copy
// comes from props: DSH's own strings are read from its locales.ts (lib/dsh-strings.mjs), demo
// content from scripts/media/content.js.

import { useLayoutEffect, useRef } from 'react'
import { ChevronDownIcon, FolderOpenIcon, NewChatIcon, PanelLeftIcon, PlusIcon, ProjectAddIcon, SearchIcon, SendIcon, SlidersIcon } from './icons.jsx'

/** ui-layout columns.ts SIDEBAR_DEFAULT: the sidebar width before any user drag. */
export const SIDEBAR_DEFAULT = 280

function Fish({ fish, width }) {
  return (
    <svg className="sh-fish" width={width} height={(width * fish.height) / fish.width} viewBox={`0 0 ${fish.width} ${fish.height}`} fill="none" aria-hidden="true">
      <path d={fish.path} fill="currentColor" />
    </svg>
  )
}

function Wordmark({ wordmark, height = 24 }) {
  return (
    <svg
      className="sh-wordmark"
      width={(height * wordmark.width) / wordmark.height}
      height={height}
      viewBox={wordmark.viewBox}
      fill="none"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: wordmark.markup }}
    />
  )
}

/**
 * @param {{config:object, current:{page:'new'|'row'}, onNew:(key:string)=>void, onOpen:(key:string, title:string)=>void}} props
 */
export function Sidebar({ config, current, onNew, onOpen }) {
  const s = config.strings
  return (
    <aside className="sh-sidebar" data-shell-region="sidebar">
      {/* SidebarRoot logoRow (Web, expanded): brand on the left, panel toggle on the right. */}
      <div className="sh-logo-row">
        <span className="sh-brand"><Fish fish={config.fish} width={24} /><Wordmark wordmark={config.wordmark} /></span>
        <span className="sh-icon-button" aria-hidden="true"><PanelLeftIcon /></span>
      </div>
      <div className="sh-new-row">
        <button type="button" className="sh-new" data-shell="new-session" onClick={() => onNew(config.pages.new.workspaceKey)}>
          <NewChatIcon />
          <span>{s['sidebar:session.new']}</span>
        </button>
      </div>
      {/* WorkspaceBrowser sectionHeader: label, inline search, view options, add workspace. */}
      <div className="sh-section">
        <span className="sh-section-label">{s['workspace:section.workspaces']}</span>
        <span className="sh-section-search"><span className="sh-icon-button sh-section-button"><SearchIcon /></span></span>
        <span className="sh-section-actions">
          <span className="sh-icon-button sh-section-button"><SlidersIcon /></span>
          <span className="sh-icon-button sh-section-button"><ProjectAddIcon /></span>
        </span>
      </div>
      <div className="sh-tree" role="tree">
        {config.sidebar.map((ws) => {
          const containsCurrent = current.page === 'row' && ws.key === config.pages.row.workspaceKey
          const active = containsCurrent || (current.page === 'new' && ws.key === config.pages.new.workspaceKey)
          return (
            <div key={ws.key} className="sh-group">
              {/* The DOM sidebar/badges.js matches: [role=treeitem][data-row-key="workspace:<id>"],
                  flex row, last child = the action strip (Rows.tsx:214-258). */}
              <div className="sh-project-row" role="treeitem" aria-expanded="true" data-row-key={`workspace:${ws.key}`}>
                <span className={`sh-slot${active ? ' sh-folder-active' : ''}`}><FolderOpenIcon /></span>
                <span className="sh-project-text"><span className="sh-title">{ws.workspace}</span></span>
                <span className="sh-row-actions" />
              </div>
              {ws.conversations.map((title, index) => {
                const selected = current.page === 'row' && ws.key === config.pages.row.workspaceKey && title === config.pages.row.title
                return (
                  <div
                    key={title}
                    className={`sh-session-row${selected ? ' sh-selected' : ''}`}
                    role="treeitem"
                    data-row-key={`session:${ws.key}:${index}`}
                    data-session-title={title}
                    onClick={() => onOpen(ws.key, title)}
                  >
                    <span className="sh-slot" />
                    <span className="sh-title">{title}</span>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </aside>
  )
}

function Messages({ messages }) {
  // ChatView: the scroller pads 16px / (side clearance + 16px); the column inside caps at the
  // chat content width with no padding of its own.
  return (
    <div className="sh-chat-scroll">
      <div className="sh-chat-column" data-shell-region="messages">
        {messages.map((m, i) => (m.role === 'user'
          ? <div key={i} className="sh-user-row"><div className="sh-user-stack"><div className="sh-bubble">{m.text}</div></div></div>
          : <div key={i} className="sh-assistant">{m.text}</div>))}
      </div>
    </div>
  )
}

function Hero({ config, workspaceName }) {
  const s = config.strings
  return (
    <>
      <div className="sh-hero">
        <div className="sh-headline">
          <span className="sh-fish-hitbox"><Fish fish={config.fish} width={34} /></span>
          <span className="sh-title-group">
            <span>{s['conversation:hero.headline']}</span>
            <span className="sh-preview-badge">{s['conversation:hero.preview']}</span>
          </span>
        </div>
      </div>
      <div className="sh-hero-workspace-row">
        <button type="button" className="sh-workspace-chip">
          <FolderOpenIcon />
          <span className="sh-workspace-label">{workspaceName}</span>
          <ChevronDownIcon />
        </button>
      </div>
    </>
  )
}

/**
 * The composer card (ui-conversation InputBar): a textarea bound to the fake input store.
 * @param {{hero:boolean, placeholder:string, draft:string, onDraft:(v:string)=>void, onSubmit:()=>void, inputRef:any}} props
 */
function Composer({ hero, placeholder, draft, onDraft, onSubmit, inputRef }) {
  // Auto-grow like the contenteditable draft (capped by --dsh-composer-text-max-height).
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [draft, inputRef])
  const empty = draft.trim() === ''
  return (
    <div className={`sh-input-root${hero ? ' sh-hero-input' : ''}`}>
      <div className="sh-card" data-composer-card="">
        <div className="sh-scroll">
          <div className="sh-grow">
            <textarea
              ref={inputRef}
              className="sh-input"
              data-shell="composer-input"
              rows={1}
              value={draft}
              spellCheck={false}
              onChange={event => onDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
                  event.preventDefault()
                  if (!empty) onSubmit()
                }
              }}
            />
            {draft === '' ? <span className="sh-placeholder">{placeholder}</span> : null}
          </div>
        </div>
        <div className="sh-row">
          <div className="sh-tools">
            <button type="button" className="sh-add" tabIndex={-1}><PlusIcon /></button>
          </div>
          <div className="sh-trailing">
            <button type="button" className="sh-primary" data-shell="send" disabled={empty} onClick={onSubmit}><SendIcon /></button>
          </div>
        </div>
      </div>
      {hero ? null : <div className="sh-dock-row" />}
    </div>
  )
}

/**
 * Whole app frame.
 * @param {object} props
 * @param {object} props.config - see dock-demo/entry.jsx (strings, fish, wordmark, sidebar, pages, …).
 * @param {{page:'new'|'row'}} props.current
 * @param {object[]} props.messages - messages of the existing conversation (grows on send).
 * @param {string} props.draft
 * @param {(v:string)=>void} props.onDraft
 * @param {()=>void} props.onSubmit
 * @param {any} props.inputRef
 * @param {import('react').ReactNode} props.dock - rendered in the conversation.input.dock seat.
 * @param {(key:string)=>void} props.onNew
 * @param {(key:string, title:string)=>void} props.onOpen
 */
export function Shell({ config, current, messages, draft, onDraft, onSubmit, inputRef, dock, onNew, onOpen }) {
  const s = config.strings
  const hero = current.page === 'new'
  const workspaceKey = hero ? config.pages.new.workspaceKey : config.pages.row.workspaceKey
  const workspaceName = config.sidebar.find(w => w.key === workspaceKey)?.workspace ?? ''
  const scrollRef = useRef(null)
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && !hero) el.scrollTop = el.scrollHeight
  }, [messages, hero])
  return (
    <div className="sh-frame" style={{ gridTemplateColumns: `${config.sidebarWidth ?? SIDEBAR_DEFAULT}px minmax(0, 1fr)` }}>
      <Sidebar config={config} current={current} onNew={onNew} onOpen={onOpen} />
      <main className="sh-center" data-shell-region="main" data-phase={hero ? 'hero' : 'active'}>
        {hero
          ? <div className="sh-header sh-header-blank" />
          : (
            <div className="sh-header" data-shell-region="header">
              <div className="sh-header-title">{config.pages.row.title}</div>
            </div>
          )}
        <div className="sh-body">
          <div ref={scrollRef} className="sh-scroll-body">
            {hero ? null : <Messages messages={messages} />}
            <div className="sh-composer-seat" data-composer-seat="">
              <div className={`sh-composer-stack${hero ? ' sh-composer-hero' : ''}`}>
                {hero ? <Hero config={config} workspaceName={workspaceName} /> : null}
                {dock}
                <Composer
                  hero={hero}
                  placeholder={hero ? s['conversation:placeholder.hero'] : s['conversation:placeholder.default']}
                  draft={draft}
                  onDraft={onDraft}
                  onSubmit={onSubmit}
                  inputRef={inputRef}
                />
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
