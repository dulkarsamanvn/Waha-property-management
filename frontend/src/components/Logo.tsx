import logoGreen from '@/assets/brand/waha-logo.png'
import logoWhite from '@/assets/brand/waha-logo-white.png'
import { cn } from '@/lib/utils'

/**
 * The Waha wordmark (Arabic + Latin). `tone`: 'white' for dark surfaces (sidebar, login panel),
 * 'green' for light ones, 'auto' to follow the theme (green in light mode, white in dark mode).
 */
export function Logo({ tone = 'auto', className }: { tone?: 'auto' | 'green' | 'white'; className?: string }) {
  if (tone !== 'auto') {
    return <img src={tone === 'white' ? logoWhite : logoGreen} alt="Waha" className={cn('h-10 w-auto select-none', className)} draggable={false} />
  }
  return (
    <>
      <img src={logoGreen} alt="Waha" className={cn('h-10 w-auto select-none dark:hidden', className)} draggable={false} />
      <img src={logoWhite} alt="Waha" className={cn('hidden h-10 w-auto select-none dark:block', className)} draggable={false} />
    </>
  )
}
