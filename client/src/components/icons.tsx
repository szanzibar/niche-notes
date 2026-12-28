import { useContext } from 'react'
import { Look } from './look'
import { RoughIcon } from '../organic/RoughIcon'
import { PixelIcon, type PixelName } from './pixels'

const base = {
  viewBox: '0 0 24 24',
  stroke: 'currentColor',
  strokeWidth: 2.2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

const SIZE = 'h-[22px] w-[22px]'

// One stroked path on a 24-unit square, in the text color, or filled in for a marker. Circles are drawn as two arcs.
function icon(d: string, name: PixelName) {
  return function Icon({ className = SIZE, filled }: { className?: string; filled?: boolean }) {
    const look = useContext(Look)
    if (look === 'retro') return <PixelIcon name={name} fill={filled} className={className} />
    if (look === 'organic') return <RoughIcon d={d} fill={filled} className={className} />
    return (
      <svg {...base} className={className} fill={filled ? 'currentColor' : 'none'} aria-hidden>
        <path d={d} />
      </svg>
    )
  }
}

export const PinIcon = icon(
  'M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z',
  'pin',
)
export const TrashIcon = icon('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', 'trash')
export const FilterIcon = icon(
  'M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z',
  'filter',
)
// Lucide's list-tree on a tighter grid: a note with two notes in it, crossed out alone or with them.
const TREE = 'M3 5v4.5a2.5 2.5 0 0 0 2.5 2.5H7M3 9v7.5a2.5 2.5 0 0 0 2.5 2.5H7M8 5h7M18 3l4 4M22 3l-4 4'
export const RemoveNoteIcon = icon(`${TREE}M10 12h11M10 19h11`, 'removeNote')
export const RemoveWithNotesIcon = icon(`${TREE}M10 12h5M18 10l4 4M22 10l-4 4M10 19h5M18 17l4 4M22 17l-4 4`, 'removeWithNotes')
export const LeaveIcon = icon('M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9', 'leave')
// Filled on a shared note, like a pinned note's pin.
export const UsersIcon = icon(
  'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0a4 4 0 1 1 8 0M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  'users',
)
export const CloudOffIcon = icon(
  'M10.94 5.274A7 7 0 0 1 15.71 10h1.79a4.5 4.5 0 0 1 4.222 6.057M18.796 18.81A4.5 4.5 0 0 1 17.5 19H9A7 7 0 0 1 5.79 5.78M2 2l20 20',
  'cloudOff',
)
export const PlusIcon = icon('M5 12h14M12 5v14', 'plus')
export const CheckedIcon = icon('M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 12l3 3 5-6', 'checked')
export const ChevronLeftIcon = icon('M15 18l-6-6 6-6', 'chevronLeft')
export const CHEVRON_RIGHT = 'M9 18l6-6-6-6'
export const ChevronRightIcon = icon(CHEVRON_RIGHT, 'chevronRight')
export const CHEVRON_DOWN = 'M6 9l6 6 6-6'
export const ChevronDownIcon = icon(CHEVRON_DOWN, 'chevronDown')
export const ChevronUpIcon = icon('M18 15l-6-6-6 6', 'chevronUp')
export const MORE = 'M5 12h.01M12 12h.01M19 12h.01'
export function MoreIcon({ className = SIZE }: { className?: string }) {
  if (useContext(Look) === 'retro') return <PixelIcon name="more" className={className} />
  return (
    <svg {...base} strokeWidth={3.5} className={className} fill="none" aria-hidden>
      <path d={MORE} />
    </svg>
  )
}
export const UncheckAllIcon = icon('M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M9 9h6v6H9z', 'uncheckAll')
export const SearchIcon = icon('M19 11a8 8 0 1 1-16 0a8 8 0 1 1 16 0M21 21l-4.3-4.3', 'search')
export const SettingsIcon = icon('M20 7h-9M14 17H5M20 17a3 3 0 1 1-6 0a3 3 0 1 1 6 0M10 7a3 3 0 1 1-6 0a3 3 0 1 1 6 0', 'settings')

// The editor's toolbar.
export const ChecklistIcon = icon('M3 7l2 2 4-4M3 17l2 2 4-4M13 6h8M13 12h8M13 18h8', 'checklist')
export const BulletListIcon = icon('M3 6h.01M3 12h.01M3 18h.01M8 6h13M8 12h13M8 18h13', 'bulletList')
export const NumberedListIcon = icon('M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1', 'numberedList')
export const OutdentIcon = icon('M21 6H11M21 12H11M21 18H11M7 8l-4 4 4 4', 'outdent')
export const IndentIcon = icon('M21 6H11M21 12H11M21 18H11M3 8l4 4-4 4', 'indent')
export const HeadingIcon = icon('M6 12h12M6 20V4M18 20V4', 'heading')
export const QuoteIcon = icon(
  'M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2zM5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z',
  'quote',
)
export const DividerIcon = icon('M3 12h18M8 8l4-4 4 4M16 16l-4 4-4-4', 'divider')
export const BoldIcon = icon('M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8', 'bold')
export const ItalicIcon = icon('M19 4h-9M14 20H5M15 4L9 20', 'italic')
export const StrikeIcon = icon('M16 4H9a3 3 0 0 0-2.83 4M14 12a4 4 0 0 1 0 8H6M4 12h16', 'strike')
export const CodeIcon = icon('M16 18l6-6-6-6M8 6l-6 6 6 6', 'code')
export const CodeBlockIcon = icon(
  'M10 9.5L8 12l2 2.5M14 9.5l2 2.5-2 2.5M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
  'codeBlock',
)
export const LinkIcon = icon(
  'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  'link',
)
export const UnlinkIcon = icon(
  'M18.84 12.25l1.72-1.71a5 5 0 0 0-7.07-7.07l-1.72 1.71M5.17 11.75l-1.71 1.71a5 5 0 0 0 7.07 7.07l1.71-1.71M8 2v3M2 8h3M16 22v-3M22 16h-3',
  'unlink',
)
export const OpenLinkIcon = icon('M15 3h6v6M10 14L21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6', 'openLink')
// Who a task is assigned to.
export const PersonIcon = icon('M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M16 7a4 4 0 1 1-8 0a4 4 0 1 1 8 0', 'person')
export const CalendarIcon = icon('M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 10h16M8 2v4M16 2v4', 'calendar')
export const CopyIcon = icon('M9 9h11v11H9zM15 9V4H4v11h5', 'copy')
export const CloseIcon = icon('M18 6L6 18M6 6l12 12', 'close')
export const CheckIcon = icon('M20 6L9 17l-5-5', 'check')
// What a note's link lets its visitors do, and sharing it.
export const EditIcon = icon(
  'M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5zM15 5l4 4',
  'edit',
)
export const ViewIcon = icon('M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0M15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0', 'view')
export const ShareIcon = icon(
  'M21 5a3 3 0 1 1-6 0a3 3 0 1 1 6 0M9 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0M21 19a3 3 0 1 1-6 0a3 3 0 1 1 6 0M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98',
  'share',
)
export const ClockIcon = icon('M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M12 6v6l4 2', 'clock')
export const HistoryIcon = icon('M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M12 7v5l4 2', 'history')
export const SwapIcon = icon('M8 3L4 7l4 4M4 7h16M16 21l4-4-4-4M20 17H4', 'swap')
export const PrintIcon = icon(
  'M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v7H6z',
  'print',
)
export const PhotoIcon = icon(
  'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM11 9a2 2 0 1 1-4 0a2 2 0 1 1 4 0M21 15l-3.1-3.1a2 2 0 0 0-2.8 0L6 21',
  'photo',
)
export const CameraIcon = icon('M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3zM15 13a3 3 0 1 1-6 0a3 3 0 1 1 6 0', 'camera')
export const DownloadIcon = icon('M12 15V3M7 10l5 5 5-5M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'download')
export const InfoIcon = icon('M12 16v-4M12 8h.01M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0', 'info')
export const GRIP = 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01'
export const RESIZE = 'M19 8L8 19M19 14L14 19'
export const GripIcon = icon(GRIP, 'grip')
export const HighlightIcon = icon('M9 11l-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4', 'highlight')
export const PaletteIcon = icon(
  'M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.13-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.55-2.5 5.55-5.55C21.97 6.01 17.46 2 12 2zM13.5 6.5h.01M17.5 10.5h.01M8.5 7.5h.01M6.5 12.5h.01',
  'palette',
)
export const TableIcon = icon('M3 3h18v18H3zM3 9h18M3 15h18M12 3v18', 'table')
// A row or column of the table, with a plus or a cross where the change goes.
export const AddRowIcon = icon('M3 3h18v9H3zM12 3v9M12 15v6M9 18h6', 'addRow')
export const DeleteRowIcon = icon('M3 3h18v9H3zM12 3v9M9.5 15.5l5 5M14.5 15.5l-5 5', 'deleteRow')
export const AddColumnIcon = icon('M3 3h9v18H3zM3 12h9M18 9v6M15 12h6', 'addColumn')
export const DeleteColumnIcon = icon('M3 3h9v18H3zM3 12h9M15.5 9.5l5 5M20.5 9.5l-5 5', 'deleteColumn')
export const DeleteTableIcon = icon('M3 3h12v12H3zM3 9h12M9 3v12M16 16l5 5M21 16l-5 5', 'deleteTable')
export const SumIcon = icon('M18 7V4H6l6.5 8L6 20h12v-3', 'sum')
export const AverageIcon = icon('M6 4h12M7 9l10 11M17 9L7 20', 'average')
export const UndoIcon = icon('M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11', 'undo')
export const RedoIcon = icon('M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13', 'redo')
