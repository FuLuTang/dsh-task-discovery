// Icons of the DSH shell mock-up. Artwork copied from the installed DSH product icon set
// (ui-primitives src/client/icons/artwork.ts: each glyph's SVG at the stroke weight the shell
// uses — Regular = 1px, Medium = 1.3px, non-scaling strokes) and the InputBar send arrow
// (ui-conversation skeleton/InputBar.tsx). Sizes default to what the real call sites pass.
// Not plugin code.

/** One glyph: `viewBox` + inner markup; `stroke` = the weight's stroke width. */
const glyph = (viewBox, markup, stroke, defaultSize) => {
  const Icon = ({ size = defaultSize }) => (
    <svg
      width={size}
      height={size}
      viewBox={viewBox}
      fill="none"
      strokeWidth={stroke}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  )
  return Icon
}

const S = 'stroke="currentColor" vector-effect="non-scaling-stroke"'

/** IconFolderCloseRegular (artwork 'folder-close', 16). */
export const FolderIcon = glyph('0 0 16 16', `<path ${S} d="M1.50439 3.11059C1.50439 2.55831 1.95211 2.1106 2.50439 2.1106H5.43389C5.67773 2.1106 5.91318 2.19969 6.09593 2.36113L7.71649 3.79265C7.89924 3.95409 8.1347 4.04319 8.3785 4.04319H13.4958C14.0481 4.04319 14.4958 4.4909 14.4958 5.04319V12.8894C14.4958 13.4417 14.0481 13.8894 13.4958 13.8894H2.50439C1.95211 13.8894 1.50439 13.4417 1.50439 12.8894V4.04319V3.11059Z"/><path ${S} d="M3.63501 7.66614H12.3647"/>`, 1, 16)

/** IconFolderOpenRegular (artwork 'folder-open', 16): filled outline + 16% tint. */
export const FolderOpenIcon = glyph('0 0 16 16', '<path d="M2.55912 7.93683C2.67584 7.49906 3.0723 7.19446 3.52536 7.19446H13.6491C14.3061 7.19446 14.7846 7.81725 14.6153 8.45209L13.4411 12.856C13.3244 13.2938 12.9279 13.5984 12.4748 13.5984H2.35113C1.69411 13.5984 1.21562 12.9756 1.38489 12.3407L2.55912 7.93683Z" fill="currentColor" opacity="0.16"/><path d="M13.6491 6.69446C14.6346 6.69453 15.3522 7.62895 15.0983 8.58118L13.9245 12.9845C13.7494 13.6412 13.1539 14.0988 12.4743 14.0988H2.35126C1.36574 14.0988 0.648153 13.1643 0.902044 12.212L2.07587 7.80774C2.25102 7.15128 2.84567 6.69455 3.52509 6.69446H13.6491ZM3.52509 7.69446C3.29865 7.69455 3.10004 7.84674 3.04169 8.06555L1.86786 12.4698C1.78345 12.7872 2.02285 13.0988 2.35126 13.0988H12.4743C12.7007 13.0988 12.8992 12.9463 12.9577 12.7277L14.1325 8.32336C14.2171 8.00598 13.9776 7.69453 13.6491 7.69446H3.52509Z" fill="currentColor"/><path d="M4.7666 1.90137C5.13227 1.90144 5.48571 2.03525 5.75977 2.27734L7.27246 3.61328C7.36379 3.69382 7.48174 3.73828 7.60352 3.73828H12.3994C13.2276 3.73841 13.8993 4.41005 13.8994 5.23828V6.7168C13.8183 6.70327 13.735 6.69436 13.6494 6.69434H12.8994V5.23828C12.8993 4.96233 12.6754 4.73841 12.3994 4.73828H7.60352C7.23781 4.73828 6.88446 4.60438 6.61035 4.3623L5.09766 3.02637C5.00636 2.94576 4.88838 2.90144 4.7666 2.90137H2.0498C1.77366 2.90137 1.5498 3.12523 1.5498 3.40137V9.78223L0.902344 12.2119C0.648452 13.1642 1.36604 14.0986 2.35156 14.0986H2.0498C1.2214 14.0986 0.549838 13.427 0.549805 12.5986V3.40137C0.549805 2.57294 1.22138 1.90137 2.0498 1.90137H4.7666Z" fill="currentColor"/>', 1, 16)

/** IconNewChatOutlineMedium (artwork 'new-chat-outline', 1.3px): the expanded New session
 *  button renders it at 14 (ui-sidebar SidebarRoot.tsx). */
export const NewChatIcon = glyph('0 0 16 16', `<path ${S} d="M2.37091 11.2501C1.58745 9.89288 1.32067 8.29835 1.61969 6.76006C1.91872 5.22177 2.76342 3.8433 3.99826 2.87846C5.2331 1.91362 6.77494 1.42737 8.33988 1.50925C9.90482 1.59113 11.3875 2.23562 12.5149 3.32406C13.6425 4.41269 14.3387 5.87206 14.4754 7.4334C14.612 8.99474 14.18 10.5529 13.2587 11.8209C12.3375 13.0888 10.9891 13.9813 9.46194 14.3337C8.18691 14.628 6.85895 14.5294 5.64989 14.0605C5.1712 13.8748 4.76962 13.4932 4.26534 13.3967C3.67413 13.2835 2.95257 13.5598 2.03794 14.3337"/><path ${S} d="M8 5V11"/><path ${S} d="M5 8H11"/>`, 1.3, 14)

/** IconChevronDownOutlineRegular (artwork 'chevron-down-outline'); the hero chip passes 12. */
export const ChevronDownIcon = glyph('1 1 14 14', `<path ${S} d="M4 6L7.29289 9.29289C7.68342 9.68342 8.31658 9.68342 8.70711 9.29289L12 6"/>`, 1, 12)

/** IconPlusOutlineMedium (artwork 'plus-outline', 1.3px); InputBar's add button passes 14. */
export const PlusIcon = glyph('0 0 16 16', `<path ${S} d="M8 2V14"/><path ${S} d="M2 8H14"/>`, 1.3, 14)

/** The InputBar send arrow (filled, 16). */
export const SendIcon = glyph('0 0 16 16', '<path fill="currentColor" d="M8.3125 0.980183C8.66767 1.0531 8.97902 1.20418 9.2627 1.43233C9.48724 1.61297 9.73029 1.85793 9.97949 2.10714L14.707 6.83468L13.293 8.24874L9 3.95577V15.0417H7V3.95577L2.70703 8.24874L1.29297 6.83468L6.02051 2.10714C6.26971 1.85793 6.51277 1.61297 6.7373 1.43233C6.97662 1.23986 7.28445 1.04402 7.6875 0.980183C7.8973 0.947006 8.1031 0.95516 8.3125 0.980183Z"/>', 1, 16)

/** IconPanelLeftOutlineRegular (artwork 'panel-left-outline'): the expanded sidebar toggle, 16. */
export const PanelLeftIcon = glyph('0 0 16 16', `<path ${S} d="M13.5 1.5H2.5C1.94772 1.5 1.5 1.94772 1.5 2.5V13.5C1.5 14.0523 1.94772 14.5 2.5 14.5H13.5C14.0523 14.5 14.5 14.0523 14.5 13.5V2.5C14.5 1.94772 14.0523 1.5 13.5 1.5Z"/><path ${S} d="M5.5 1.5V14.5"/>`, 1, 16)

/** IconSearchOutlineRegular (artwork 'search-outline'); the workspace header passes 14. */
export const SearchIcon = glyph('0 0 16 16', `<path ${S} d="M6.58727 11.8586C9.55061 11.8586 11.9529 9.45637 11.9529 6.49304C11.9529 3.5297 9.55061 1.12744 6.58727 1.12744C3.62394 1.12744 1.22168 3.5297 1.22168 6.49304C1.22168 9.45637 3.62394 11.8586 6.58727 11.8586Z"/><path ${S} d="M10.2991 10.3933L14.7783 14.8725"/>`, 1, 14)

/** IconSlidersTwoOutlineRegular (artwork 'sliders-two-outline'): view options, 16. */
export const SlidersIcon = glyph('0 0 16 16', `<path ${S} d="M1.5 5H8.5M11.5 5H14.5M1.5 11H4.5M7.5 11H14.5"/><circle ${S} cx="10" cy="5" r="1.5"/><circle ${S} cx="6" cy="11" r="1.5"/>`, 1, 16)

/** IconProjectAddOutlineRegular (artwork 'project-add-outline'): add workspace, 16. */
export const ProjectAddIcon = glyph('0 0 16 16', `<path fill="currentColor" d="M5.54492 2.06738C5.91034 2.06754 6.26318 2.20149 6.53711 2.44336L7.94043 3.68164V4.7998C7.71462 4.74105 7.50367 4.63139 7.32617 4.47461L5.87598 3.19238C5.78477 3.11185 5.66658 3.06754 5.54492 3.06738H2.94922C2.67322 3.06738 2.44946 3.29145 2.44922 3.56738V12.4326C2.44927 12.7087 2.67311 12.9326 2.94922 12.9326H12.9326C13.2086 12.9325 13.4326 12.7086 13.4326 12.4326V8.53613H14.4326V12.4326C14.4326 13.2609 13.7609 13.9325 12.9326 13.9326H2.94922C2.12083 13.9326 1.44927 13.261 1.44922 12.4326V3.56738C1.44946 2.73916 2.12094 2.06738 2.94922 2.06738H5.54492Z"/><path ${S} d="M9.75977 4.50208H14.5509"/><path ${S} d="M12.1492 6.89758L12.1492 2.10642"/>`, 1, 16)
