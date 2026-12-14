import type { ComponentProps } from 'react'

type ToolButtonProps = ComponentProps<'button'> & { label: string }

export function ToolButton({ label, className, title = label, type = 'button', ...props }: ToolButtonProps) {
  return <button {...props} type={type} title={title} aria-label={label}
    className={className ? `tool-button ${className}` : 'tool-button'} />
}
