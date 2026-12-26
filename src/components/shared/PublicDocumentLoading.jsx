import { Loader2 } from 'lucide-react'
import { PublicFormBrandBar } from '../forms/PublicFormBrand'
import { cn } from '@/lib/utils'

export function PublicDocumentLoading({ className }) {
  return (
    <div
      className={cn(
        'public-form-page flex flex-col h-[100dvh] overflow-hidden bg-gray-100 text-gray-900',
        className,
      )}
    >
      <PublicFormBrandBar className="public-form-brand-bar--page" />
      <div className="flex flex-1 items-center justify-center" role="status" aria-live="polite">
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" aria-hidden />
        <span className="sr-only">Loading</span>
      </div>
    </div>
  )
}
