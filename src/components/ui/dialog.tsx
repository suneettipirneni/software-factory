"use client"

import * as React from "react"
import { cn } from "cn"
import { Dialog as DialogPrimitive } from "radix-ui"

import { Button } from "@/components/ui/button"
import { dialogButtonKeyDown } from "./dialogEnter"
import { XIcon } from "lucide-react"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

function samePress(last: PointerEvent | null, next: MouseEvent) {
  return (
    !!last &&
    next.timeStamp - last.timeStamp < 450 &&
    Math.hypot(next.clientX - last.clientX, next.clientY - last.clientY) < 5
  )
}

// Closing can uncover another command directly beneath the user's finger.
// Keep the guard through that second click, never through a different press.
function guardDismissal(last: PointerEvent | null) {
  if (!last || last.button !== 0) return
  const remaining = last.timeStamp + 450 - performance.now()
  if (remaining <= 0) return
  const controller = new AbortController()
  const options = { capture: true, signal: controller.signal }
  function guard(event: MouseEvent) {
    if (samePress(last, event) && (event.type === "pointerdown" || event.detail > 0)) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    if (event.type === "click" || !samePress(last, event)) controller.abort()
  }
  window.addEventListener("pointerdown", guard, options)
  window.addEventListener("click", guard, options)
  window.setTimeout(() => controller.abort(), remaining)
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  onEscapeKeyDown,
  onPointerDownOutside,
  onKeyDownCapture,
  onClickCapture,
  onPointerDownCapture,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
}) {
  // A decision can turn back into its list without unmounting the dialog.
  const pressed = React.useRef<PointerEvent | null>(null)
  const repeated = React.useRef(false)
  React.useLayoutEffect(() => () => guardDismissal(pressed.current), [])
  return (
    <DialogPortal>
      <DialogOverlay onMouseDown={(event) => event.preventDefault()} />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        onEscapeKeyDown={(event) => {
          if (event.repeat) event.preventDefault()
          else onEscapeKeyDown?.(event)
        }}
        onKeyDownCapture={(event) => {
          if (event.target instanceof HTMLButtonElement && dialogButtonKeyDown(window, event)) return
          onKeyDownCapture?.(event)
        }}
        onPointerDownCapture={(event) => {
          const last = pressed.current
          repeated.current =
            last?.target instanceof Node &&
            !last.target.isConnected &&
            samePress(last, event.nativeEvent)
          pressed.current = event.nativeEvent
          if (repeated.current) {
            event.preventDefault()
            event.stopPropagation()
          } else onPointerDownCapture?.(event)
        }}
        onClickCapture={(event) => {
          if (repeated.current && event.detail) {
            event.stopPropagation()
            event.preventDefault()
          } else onClickCapture?.(event)
        }}
        onPointerDownOutside={(event) => {
          const next = event.detail.originalEvent
          const last = pressed.current
          pressed.current = next
          if (next.target instanceof Element && next.target.matches("[data-slot=dialog-overlay]"))
            next.preventDefault()
          if (samePress(last, next)) event.preventDefault()
          else onPointerDownOutside?.(event)
        }}
        className={cn(
          "fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close data-slot="dialog-close" asChild>
            <Button
              variant="ghost"
              className="absolute top-2 right-2"
              size="icon-sm"
            >
              <XIcon
              />
              <span className="sr-only">Close</span>
            </Button>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Close</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "font-heading text-base leading-none font-medium",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
