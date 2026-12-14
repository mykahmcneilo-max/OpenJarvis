import { Tooltip } from '@base-ui/react/tooltip';
import type { ReactElement, ReactNode } from 'react';

/**
 * IconTooltip (TK-1149)
 *
 * Gives icon-only controls an accessible name and a short visible label.
 * - The trigger always gets an aria-label, so screen readers announce the control
 *   even when the tooltip is closed.
 * - Polish follows emil-design-eng:
 *   - The first tooltip waits a short delay. Once one tooltip is open, neighbours
 *     open instantly (shared Provider delay) and skip the animation (data-instant).
 *   - The popup scales from its trigger (--transform-origin) instead of the centre.
 *   - The animation is short and ease-out, and fades only (no movement) under
 *     prefers-reduced-motion.
 *
 * Usage:
 *   <IconTooltipProvider>
 *     <IconTooltip label="Settings"><button type="button"><GearIcon /></button></IconTooltip>
 *   </IconTooltipProvider>
 */

export type IconTooltipSide = 'top' | 'bottom' | 'left' | 'right';

export interface IconTooltipProps {
  /** Short label for the icon control. Also used as the accessible name. */
  label: string;
  /** The icon control itself (a button or link element). */
  children: ReactElement<Record<string, unknown>>;
  /** Optional keyboard shortcut shown beside the label, e.g. "Ctrl K". */
  shortcut?: ReactNode;
  side?: IconTooltipSide;
  sideOffset?: number;
  disabled?: boolean;
}

/** Shares the open delay across tooltips so moving between icons feels instant. */
export function IconTooltipProvider({
  children,
  delay = 400,
  closeDelay = 0,
}: {
  children: ReactNode;
  delay?: number;
  closeDelay?: number;
}) {
  return (
    <Tooltip.Provider delay={delay} closeDelay={closeDelay}>
      {children}
    </Tooltip.Provider>
  );
}

const popupClass = [
  'pointer-events-none select-none rounded-md px-2 py-1',
  'text-xs font-medium leading-none whitespace-nowrap',
  'bg-neutral-900 text-neutral-50 shadow-md',
  'dark:bg-neutral-100 dark:text-neutral-900',
  'origin-[var(--transform-origin)]',
  'transition-[opacity,transform] duration-150 ease-out',
  'data-[starting-style]:opacity-0 data-[starting-style]:scale-95',
  'data-[ending-style]:opacity-0 data-[ending-style]:scale-95',
  'data-[instant]:transition-none',
  'motion-reduce:transition-opacity motion-reduce:data-[starting-style]:scale-100 motion-reduce:data-[ending-style]:scale-100',
].join(' ');

export function IconTooltip({
  label,
  children,
  shortcut,
  side = 'bottom',
  sideOffset = 6,
  disabled = false,
}: IconTooltipProps) {
  const existing = children.props['aria-label'];
  const ariaLabel = typeof existing === 'string' && existing.length > 0 ? existing : label;

  return (
    <Tooltip.Root disabled={disabled}>
      <Tooltip.Trigger render={children} aria-label={ariaLabel} />
      <Tooltip.Portal>
        <Tooltip.Positioner side={side} sideOffset={sideOffset}>
          <Tooltip.Popup className={popupClass} data-testid="icon-tooltip">
            <span>{label}</span>
            {shortcut ? (
              <kbd className="ml-2 font-sans text-[10px] opacity-60">{shortcut}</kbd>
            ) : null}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export default IconTooltip;
