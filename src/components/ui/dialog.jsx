import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    data-app-dialog-backdrop
    className={cn(
      "fixed inset-0 z-[9998] bg-black/80 pointer-events-auto data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

/** Map panels: center fade via .map-panel-dialog keyframes in index.css */
const PANEL_CONTENT_MOTION =
  'map-panel-dialog pointer-events-auto'
const PANEL_OVERLAY_MOTION =
  'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 duration-200 ease-out'
const DEFAULT_CONTENT_MOTION =
  'pointer-events-auto duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]'

function isMapPanelClassName(className) {
  return typeof className === 'string' && /\bmap-panel\b/.test(className)
}

function isContactActionPanelClassName(className) {
  return typeof className === 'string' && /\b(phone-action-panel|compact-picker-panel)\b/.test(className)
}

function interactionTarget(e) {
  const target = e?.target
  if (target?.closest) return target
  return e?.detail?.originalEvent?.target ?? target
}

/**
 * Prevents Radix Dialog from closing when the user interacts inside genuinely nested
 * UI (menus, pickers, toasts, confirm, deeper child dialogs, dock/action chrome).
 * Parent/sibling panel surfaces are intentionally excluded so click-out on a map
 * backdrop or parent list can dismiss the topmost child overlay.
 */
const NESTED_DISMISS_GUARD_SELECTORS = [
  '.schedule-picker-panel',
  '[data-task-menu]',
  '[data-lead-details-menu]',
  '[data-deal-details-menu]',
  '[data-deal-line-items-menu]',
  '[data-options-menu]',
  '[data-confirm-dialog]',
  '[data-send-quote-dialog]',
  '[data-send-report-dialog]',
  '[data-send-form-dialog]',
  '[data-send-outreach-dialog]',
  '[data-lead-picker-dialog]',
  '[data-pipe-menu]',
  '[data-deals-panel-menu]',
  '[data-quotes-panel-menu]',
  '[data-reports-panel-menu]',
  '.report-details-panel',
  '.report-editor-panel',
  '[data-deal-template-menu]',
  '[data-tag-picker-menu]',
  '[data-tag-picker-trigger]',
  '[data-create-pipeline-dialog]',
  '[data-panel-filter-menu]',
  '[data-directions-picker-menu]',
  '.compact-picker-panel',
  '.phone-action-panel',
  '[data-toast-container]',
  '[data-toast-item]',
  '[data-team-member-features-dialog]',
  '[data-share-resource-dialog]',
  '.share-list-dialog',
  '.mobile-action-bar',
  '.mobile-action-bar-menu',
  '.mobile-action-bar-menu-backdrop',
  '[data-tasks-dock-slot]',
  '[data-native-public-report]',
  '.photo-viewer-overlay',
  '.file-preview-overlay',
]

export function isGuardedNestedDismissTarget(target) {
  return NESTED_DISMISS_GUARD_SELECTORS.some((sel) => target?.closest?.(sel))
}

const preventCloseWhenNestedOverlay = (e, existing) => {
  const target = interactionTarget(e)
  if (isGuardedNestedDismissTarget(target)) {
    e.preventDefault()
  }
  existing?.(e)
}

/**
 * When `topLayer` is true the overlay + content are rendered at boosted
 * z-indices so the dialog floats above any currently-open panel that uses
 * the standard / blurOverlay / hideOverlay variants. Needed for panels that
 * open from inside LeadDetails (blurOverlay, z-10001) — without this they'd
 * render behind LeadDetails and be invisible.
 */
const INSTANT_PANEL_MOTION =
  'data-[state=open]:!duration-0 data-[state=closed]:!duration-0 data-[state=open]:animate-none data-[state=closed]:animate-none'

const CRM_DETAIL_FOCUS_SCRIM =
  'fixed inset-0 z-[10019] bg-black/70 backdrop-blur-xl pointer-events-auto'

/** Radix Overlay renders null when modal={false}; map panels use a plain scrim instead. */
const AppDialogBackdrop = React.forwardRef(({ className, ...props }, ref) => (
  <div
    ref={ref}
    data-app-dialog-backdrop
    data-state="open"
    aria-hidden="true"
    className={className}
    {...props}
  />
))
AppDialogBackdrop.displayName = 'AppDialogBackdrop'

const DialogContent = React.forwardRef(({ className, children, showCloseButton = true, hideOverlay = false, suppressBackdrop = false, focusOverlay = false, blurOverlay = false, detailFocusOverlay = false, nestedOverlay = false, topLayer = false, confirmLayer = false, panelMode, panelDockSlot, instantDismiss = false, onPointerDownOutside, onInteractOutside, onFocusOutside, onOpenAutoFocus, onCloseAutoFocus, ...props }, ref) => {
  /*
   * nestedOverlay + topLayer must keep backdrop and content as one elevated
   * pair. The old "stacked detail" path rendered only a hideOverlay scrim and
   * left content at CSS z-index 10002, so the scrim covered the create panel.
   */
  const effectiveNestedOverlay = nestedOverlay && !blurOverlay && !detailFocusOverlay
  const effectiveHideOverlay = hideOverlay && !effectiveNestedOverlay
  const isPanel = (panelMode ?? isMapPanelClassName(className)) && !confirmLayer
  const isContactActionPanel = isContactActionPanelClassName(className)
  const contentMotion = cn(
    isPanel ? PANEL_CONTENT_MOTION : DEFAULT_CONTENT_MOTION,
    instantDismiss && INSTANT_PANEL_MOTION
  )
  const overlayMotion = cn(
    isPanel ? PANEL_OVERLAY_MOTION : 'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
    instantDismiss && INSTANT_PANEL_MOTION
  )
  const zOverlay = confirmLayer ? 'z-[10040]' : isContactActionPanel && topLayer ? 'z-[10020]' : topLayer ? 'z-[10020]' : 'z-[10000]'
  const aboveDetailScrim = topLayer || detailFocusOverlay
  const zContent = confirmLayer ? 'z-[10041]' : isContactActionPanel && topLayer ? 'z-[10022]' : aboveDetailScrim ? 'z-[10021]' : 'z-[10001]'
  const zHideOverlay = confirmLayer ? 'z-[10040]' : topLayer ? 'z-[10020]' : 'z-[9998]'
  const zDefaultContent = confirmLayer ? 'z-[10041]' : aboveDetailScrim ? 'z-[10021]' : 'z-[9999]'
  const contentPosition = cn(
    'fixed left-[50%] top-[50%] grid w-full max-w-lg gap-4',
    isPanel
      ? 'border-0 bg-transparent p-0 shadow-none sm:rounded-lg'
      : 'translate-x-[-50%] translate-y-[-50%] border bg-background p-6 shadow-lg sm:rounded-lg'
  )
  const suppressCloseAutoFocus = (e) => {
    e.preventDefault()
    onCloseAutoFocus?.(e)
  }
  const clearStrayPanelFocus = React.useCallback(() => {
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || active === document.body) return
    const obscured =
      active.closest('[hidden], .hidden, .invisible, [aria-hidden="true"], [inert]')
    if (obscured) active.blur()
  }, [])

  const handleOpenAutoFocus = (e) => {
    if (isPanel) {
      e.preventDefault()
      clearStrayPanelFocus()
      requestAnimationFrame(clearStrayPanelFocus)
    }
    onOpenAutoFocus?.(e)
  }

  React.useLayoutEffect(() => {
    if (!isPanel) return undefined
    clearStrayPanelFocus()
    const id = requestAnimationFrame(clearStrayPanelFocus)
    return () => cancelAnimationFrame(id)
  }, [isPanel, clearStrayPanelFocus, className])

  const panelFocusHandlers = isPanel
    ? { onOpenAutoFocus: handleOpenAutoFocus, onCloseAutoFocus: suppressCloseAutoFocus }
    : { onOpenAutoFocus, onCloseAutoFocus }

  const mergeRefs = React.useCallback((node) => {
    if (typeof ref === 'function') ref(node)
    else if (ref) ref.current = node
  }, [ref])

  const panelContentProps = isPanel
    ? {
        tabIndex: undefined,
        'data-map-panel-content': true,
        ...(panelDockSlot ? { 'data-tasks-dock-slot': panelDockSlot } : {}),
      }
    : {}

  return (
  <DialogPortal container={typeof document !== 'undefined' ? document.getElementById('modal-root') || document.body : undefined}>
    {effectiveNestedOverlay ? (
      <>
        <AppDialogBackdrop
          className={cn(
            'fixed inset-0 bg-black/50 backdrop-blur-sm pointer-events-auto',
            overlayMotion,
            zOverlay,
          )}
          {...(isContactActionPanel ? { 'data-contact-action-scrim': true } : {})}
        />
        <DialogPrimitive.Content
          ref={mergeRefs}
          className={cn(contentPosition, contentMotion, zContent, className)}
          onPointerDownOutside={(e) => preventCloseWhenNestedOverlay(e, onPointerDownOutside)}
          onInteractOutside={(e) => preventCloseWhenNestedOverlay(e, onInteractOutside)}
          onFocusOutside={(e) => preventCloseWhenNestedOverlay(e, onFocusOutside)}
          {...props}
          {...panelFocusHandlers}
          {...panelContentProps}
        >
          {children}
          {showCloseButton && (
            <DialogPrimitive.Close className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
              <X className="h-4 w-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </>
    ) : effectiveHideOverlay && !suppressBackdrop ? (
      <AppDialogBackdrop className={cn("fixed inset-0 bg-black/60 pointer-events-auto", overlayMotion, zHideOverlay)} />
    ) : focusOverlay ? (
      <>
        <AppDialogBackdrop className={cn("fixed inset-0 bg-black/50 backdrop-blur-sm pointer-events-auto data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0", confirmLayer ? 'z-[10040]' : topLayer ? 'z-[10020]' : 'z-[9998]')} />
        <DialogPrimitive.Content
          ref={mergeRefs}
          className={cn(contentPosition, contentMotion, zContent, className)}
          onPointerDownOutside={(e) => preventCloseWhenNestedOverlay(e, onPointerDownOutside)}
          onInteractOutside={(e) => preventCloseWhenNestedOverlay(e, onInteractOutside)}
          onFocusOutside={(e) => preventCloseWhenNestedOverlay(e, onFocusOutside)}
          {...props}
          {...panelFocusHandlers}
          {...panelContentProps}
        >
          {children}
          {showCloseButton && (
            <DialogPrimitive.Close className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
              <X className="h-4 w-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </>
    ) : detailFocusOverlay ? (
      <>
        <AppDialogBackdrop
          data-crm-detail-focus
          className={cn(CRM_DETAIL_FOCUS_SCRIM, overlayMotion)}
        />
        <DialogPrimitive.Content
          ref={mergeRefs}
          className={cn(contentPosition, contentMotion, zContent, className)}
          onPointerDownOutside={(e) => preventCloseWhenNestedOverlay(e, onPointerDownOutside)}
          onInteractOutside={(e) => preventCloseWhenNestedOverlay(e, onInteractOutside)}
          onFocusOutside={(e) => preventCloseWhenNestedOverlay(e, onFocusOutside)}
          {...props}
          {...panelFocusHandlers}
          {...panelContentProps}
        >
          {children}
          {showCloseButton && (
            <DialogPrimitive.Close className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
              <X className="h-4 w-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </>
    ) : blurOverlay ? (
      <>
        <AppDialogBackdrop
          className={cn('fixed inset-0 bg-black/50 backdrop-blur-lg pointer-events-auto', overlayMotion, zOverlay)}
          {...(isContactActionPanel ? { 'data-contact-action-scrim': true } : {})}
        />
        <DialogPrimitive.Content
          ref={mergeRefs}
          className={cn(contentPosition, contentMotion, zContent, className)}
          onPointerDownOutside={(e) => preventCloseWhenNestedOverlay(e, onPointerDownOutside)}
          onInteractOutside={(e) => preventCloseWhenNestedOverlay(e, onInteractOutside)}
          onFocusOutside={(e) => preventCloseWhenNestedOverlay(e, onFocusOutside)}
          {...props}
          {...panelFocusHandlers}
          {...panelContentProps}
        >
          {children}
          {showCloseButton && (
            <DialogPrimitive.Close className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
              <X className="h-4 w-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </>
    ) : suppressBackdrop ? null : (
      <DialogOverlay className={confirmLayer ? 'z-[10040]' : topLayer ? 'z-[10020]' : undefined} />
    )}
    {!blurOverlay && !detailFocusOverlay && !effectiveNestedOverlay && !focusOverlay && (
      <DialogPrimitive.Content
        ref={mergeRefs}
        className={cn(contentPosition, contentMotion, zDefaultContent, className)}
        onPointerDownOutside={(e) => preventCloseWhenNestedOverlay(e, onPointerDownOutside)}
        onInteractOutside={(e) => preventCloseWhenNestedOverlay(e, onInteractOutside)}
        onFocusOutside={(e) => preventCloseWhenNestedOverlay(e, onFocusOutside)}
        {...props}
        {...panelFocusHandlers}
        {...panelContentProps}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
            <X className="h-4 w-4" />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    )}
  </DialogPortal>
  )
})
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}) => (
  <div
    className={cn(
      "flex flex-col space-y-1.5 text-center sm:text-left",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  ...props
}) => (
  <div
    className={cn(
      "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className
    )}
    {...props}
  />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-lg font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}

