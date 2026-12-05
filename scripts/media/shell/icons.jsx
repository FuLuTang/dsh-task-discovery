// Small stroke icons for the DSH shell mock-up (look-alikes of the DSH icon set; not plugin code).

const base = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }

export const FolderIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" {...base}>
    <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
  </svg>
)

export const FolderOpenIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" {...base}>
    <path d="M2 11.5V4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h4A1.5 1.5 0 0 1 13 6v1" />
    <path d="M2 11.5 3.6 7.6A1 1 0 0 1 4.5 7h9a.8.8 0 0 1 .75 1.1l-1.5 4.1a1.2 1.2 0 0 1-1.1.8H3.5A1.5 1.5 0 0 1 2 11.5z" />
  </svg>
)

export const NewChatIcon = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 18 18" {...base}>
    <path d="M15 9.5V13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.5" />
    <path d="m12.6 2.9 2.5 2.5L9.3 11.2 6.5 11.5l.3-2.8z" />
  </svg>
)

export const ChevronDownIcon = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" {...base}>
    <path d="M3 4.5 6 7.5 9 4.5" />
  </svg>
)

export const PlusIcon = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 18 18" {...base} strokeWidth={1.6}>
    <path d="M9 3.5v11M3.5 9h11" />
  </svg>
)

export const SendIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" {...base} strokeWidth={1.8}>
    <path d="M8 13V3.5M3.8 7.5 8 3.3l4.2 4.2" />
  </svg>
)
