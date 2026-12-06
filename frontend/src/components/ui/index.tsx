import { AnimateIcon, useAnimateIconContext } from '@animate-ui/react/icons'
import { Menu as MenuPrimitive } from '@animate-ui/react/primitives/base-ui/menu'
import {
  ArrowLeftRight, ArrowRight, Atom, BarChart3, BookOpen, Building2, Calendar, CalendarDays, Check, CircleCheck,
  ChevronDown, ChevronRight, Copy, Download, Grid2X2, Clock, Info, Menu, Monitor, Pencil, Plus,
  SlidersHorizontal, SlidersVertical, Trash2, TriangleAlert,
  User, Users, X,
} from 'lucide-react'
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react'

const icons = {
  atom: Atom,
  book: BookOpen,
  user: User,
  users: Users,
  building: Building2,
  grid: Grid2X2,
  calendar: Calendar,
  calendarDays: CalendarDays,
  sliders: SlidersVertical,
  slidersHorizontal: SlidersHorizontal,
  check: Check,
  checkCircle: CircleCheck,
  down: ChevronDown,
  plus: Plus,
  arrow: ArrowRight,
  info: Info,
  trash: Trash2,
  pencil: Pencil,
  swap: ArrowLeftRight,
  clock: Clock,
  close: X,
  copy: Copy,
  warning: TriangleAlert,
  menu: Menu,
  monitor: Monitor,
  chart: BarChart3,
  download: Download,
  right: ChevronRight,
} as const

export type IconName = keyof typeof icons

export function Icon({ name, size = 18, strokeWidth = 1.55 }: {
  name: IconName; size?: number; strokeWidth?: number
}) {
  const { active } = useAnimateIconContext()
  const Component = icons[name]
  return <Component aria-hidden="true" focusable="false" size={size} strokeWidth={strokeWidth}
    className={`app-icon${active ? ' app-icon--active' : ''}`} />
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'dashed' | 'text' | 'icon'
}
export function Button({ variant = 'secondary', className = '', type = 'button', ...props }: ButtonProps) {
  return <AnimateIcon asChild animateOnHover={!props.disabled} animateOnTap={!props.disabled}>
    <button type={type} className={`button button--${variant} ${className}`} {...props} />
  </AnimateIcon>
}

export type DropdownOption = { value: string; label: string; disabled?: boolean }

export function Dropdown({ label, value, placeholder, emptyMessage, options, className = '', onChange }: {
  label: string; value: string; placeholder: string; emptyMessage: string;
  options: DropdownOption[]; className?: string; onChange: (value: string) => void
}) {
  const selected = options.find(option => option.value === value)
  return <MenuPrimitive.Root>
    <MenuPrimitive.Trigger className={`dropdown-trigger ${className}`} aria-label={label}>
      <span className={selected ? '' : 'dropdown-placeholder'}>{selected?.label ?? placeholder}</span>
      <Icon name="down" size={16} />
    </MenuPrimitive.Trigger>
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner className="dropdown-positioner" sideOffset={4} align="start">
        <MenuPrimitive.Popup className="dropdown-popup">
          <MenuPrimitive.RadioGroup value={value} onValueChange={next => onChange(String(next))}>
            {!options.length && <p className="dropdown-empty">{emptyMessage}</p>}
            {options.map(option => <MenuPrimitive.RadioItem className="dropdown-item" key={option.value} value={option.value}
              disabled={option.disabled} closeOnClick>
              <span>{option.label}</span>
              <MenuPrimitive.RadioItemIndicator className="dropdown-indicator"><Icon name="check" size={15} /></MenuPrimitive.RadioItemIndicator>
            </MenuPrimitive.RadioItem>)}
          </MenuPrimitive.RadioGroup>
        </MenuPrimitive.Popup>
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  </MenuPrimitive.Root>
}

export function MultiSelectDropdown({ label, values, placeholder, emptyMessage, options, maximum, onChange }: {
  label: string; values: string[]; placeholder: string; emptyMessage: string;
  options: DropdownOption[]; maximum?: number; onChange: (values: string[]) => void
}) {
  const selected = options.filter(option => values.includes(option.value))
  const selectedLabel = selected.map(option => option.label).join(', ')
  return <MenuPrimitive.Root>
    <MenuPrimitive.Trigger className="dropdown-trigger multi-select-trigger" aria-label={label}>
      <span className={selected.length ? '' : 'dropdown-placeholder'}>{selectedLabel || placeholder}</span>
      <Icon name="down" size={16} />
    </MenuPrimitive.Trigger>
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner className="dropdown-positioner" sideOffset={4} align="start">
        <MenuPrimitive.Popup className="dropdown-popup">
          {!options.length && <p className="dropdown-empty">{emptyMessage}</p>}
          {options.map(option => {
            const checked = values.includes(option.value)
            const limitReached = maximum != null && values.length >= maximum && !checked
            return <MenuPrimitive.CheckboxItem className="dropdown-item" key={option.value}
              checked={checked} disabled={option.disabled || limitReached} closeOnClick={false}
              onCheckedChange={next => onChange(next
                ? [...values, option.value]
                : values.filter(value => value !== option.value))}>
              <span>{option.label}</span>
              <MenuPrimitive.CheckboxItemIndicator className="dropdown-indicator">
                <Icon name="check" size={15} />
              </MenuPrimitive.CheckboxItemIndicator>
            </MenuPrimitive.CheckboxItem>
          })}
        </MenuPrimitive.Popup>
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  </MenuPrimitive.Root>
}

export function LimitBadge({ current, maximum, label }: {
  current: number; maximum: number; label: string
}) {
  const reached = current >= maximum
  const value = `${current} / ${maximum}`
  return <span className={`limit-badge${reached ? ' limit-reached' : ''}`}
    aria-label={`${label}: ${value}`}><strong>{value}</strong> {label}</span>
}

export function SectionCard({ title, description, icon, limits, children }: {
  title: string; description: string; icon: IconName; limits?: ReactNode; children: ReactNode
}) {
  return <section className="section-card" aria-label={title}>
    <div className="section-header">
      <span className="icon-chip"><Icon name={icon} size={22} /></span>
      <div><h2>{title}</h2><p>{description}</p></div>
      {limits && <div className="section-limits">{limits}</div>}
    </div>
    {children}
  </section>
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="toggle">
    <input aria-label={label} aria-checked={checked} type="checkbox" role="switch" checked={checked}
      onChange={event => onChange(event.target.checked)} />
    <span aria-hidden="true" />
  </label>
}

export function Slider({ label, value, onChange }: {
  label: string; value: number; onChange: (value: number) => void
}) {
  const progress = `${((value - 1) / 9) * 100}%`
  return <label className="slider">
    <input type="range" aria-label={label} min={1} max={10} step={1} value={value}
      style={{ '--slider-progress': progress } as CSSProperties}
      onChange={event => onChange(Number(event.target.value))} />
    <span className="slider-bounds"><span>Low</span><span>High</span></span>
  </label>
}
