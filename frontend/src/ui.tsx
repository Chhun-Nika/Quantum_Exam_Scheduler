import { AnimateIcon, useAnimateIconContext } from '@animate-ui/react/icons'
import { Menu as MenuPrimitive } from '@animate-ui/react/primitives/base-ui/menu'
import {
  ArrowLeftRight, ArrowRight, Atom, BookOpen, Building2, Calendar, Check, ChevronDown, Grid2X2,
  Clock, Info, Menu, Pencil, Plus, SlidersVertical, Trash2, Users, X,
} from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

const icons = {
  atom: Atom,
  book: BookOpen,
  users: Users,
  building: Building2,
  grid: Grid2X2,
  calendar: Calendar,
  sliders: SlidersVertical,
  check: Check,
  down: ChevronDown,
  plus: Plus,
  arrow: ArrowRight,
  info: Info,
  trash: Trash2,
  pencil: Pencil,
  swap: ArrowLeftRight,
  clock: Clock,
  close: X,
  menu: Menu,
} as const

export type IconName = keyof typeof icons

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const { active } = useAnimateIconContext()
  const Component = icons[name]
  return <Component aria-hidden="true" focusable="false" size={size} strokeWidth={1.55}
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

export function Dropdown({ label, value, placeholder, options, onChange }: {
  label: string; value: string; placeholder: string; options: DropdownOption[]; onChange: (value: string) => void
}) {
  const selected = options.find(option => option.value === value)
  return <MenuPrimitive.Root>
    <MenuPrimitive.Trigger className="dropdown-trigger" aria-label={label}>
      <span className={selected ? '' : 'dropdown-placeholder'}>{selected?.label ?? placeholder}</span>
      <Icon name="down" size={16} />
    </MenuPrimitive.Trigger>
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner className="dropdown-positioner" sideOffset={4} align="start">
        <MenuPrimitive.Popup className="dropdown-popup">
          <MenuPrimitive.RadioGroup value={value} onValueChange={next => onChange(String(next))}>
            <MenuPrimitive.RadioItem className="dropdown-item" value="" closeOnClick>
              <span className="dropdown-placeholder">{placeholder}</span>
              <MenuPrimitive.RadioItemIndicator className="dropdown-indicator"><Icon name="check" size={15} /></MenuPrimitive.RadioItemIndicator>
            </MenuPrimitive.RadioItem>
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

export function SectionCard({ title, description, icon, children }: {
  title: string; description: string; icon: IconName; children: ReactNode
}) {
  return <section className="section-card" aria-label={title}>
    <div className="section-header">
      <span className="icon-chip"><Icon name={icon} size={22} /></span>
      <div><h2>{title}</h2><p>{description}</p></div>
    </div>
    {children}
  </section>
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="toggle">
    <input aria-label={label} type="checkbox" role="switch" checked={checked} onChange={event => onChange(event.target.checked)} />
    <span aria-hidden="true" />
  </label>
}

export function Slider({ label, value, disabled, onChange }: {
  label: string; value: number; disabled: boolean; onChange: (value: number) => void
}) {
  return <label className="slider">
    <span className="slider-label">Priority <output>{value}</output></span>
    <input type="range" aria-label={label} min={1} max={10} value={value} disabled={disabled}
      onChange={event => onChange(Number(event.target.value))} />
    <span className="slider-bounds"><span>1</span><span>10</span></span>
  </label>
}
