import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { deployAction } from '@/server/deploys-fn'

import type { ComponentProps } from 'react'
import type { Confirmation } from '@/lib/deploys'
import type { DeployAction } from '@/lib/deploys-contract'

export const DEPLOYS_KEY = ['deploys'] as const

export function ActionButton({
  action,
  confirmation,
  variant = 'outline',
  size = 'sm',
  className,
}: {
  action: DeployAction
  confirmation: Confirmation
  variant?: ComponentProps<typeof Button>['variant']
  size?: ComponentProps<typeof Button>['size']
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const client = useQueryClient()
  // `isPending` reaches the button a tick late, which is long enough for a second press.
  const sent = useRef(false)
  const refresh = () => void client.invalidateQueries({ queryKey: DEPLOYS_KEY })
  const mutation = useMutation({
    // The default holds an offline press and sends it on reconnect, long after the person confirmed it.
    networkMode: 'always',
    mutationFn: async () => {
      const result = await deployAction({ data: action })
      if (!result.ok) throw new Error(result.error ?? 'Azure DevOps did not say why.')
    },
    onSuccess: () => {
      setOpen(false)
      refresh()
    },
    onError: () => {
      sent.current = false
    },
  })

  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next && mutation.isError) refresh()
  }

  return (
    <>
      <Button
        className={className}
        variant={variant}
        size={size}
        onPress={() => {
          mutation.reset()
          sent.current = false
          setOpen(true)
        }}
      >
        {confirmation.trigger}
      </Button>
      <Dialog
        isOpen={open}
        onOpenChange={onOpenChange}
        isDismissable={!mutation.isPending}
        isKeyboardDismissDisabled={mutation.isPending}
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle>{confirmation.title}</DialogTitle>
          <DialogDescription>{confirmation.body}</DialogDescription>
        </DialogHeader>
        {mutation.error ? (
          <p role="alert" className="border-destructive bg-pen-red-tint rounded-sm border-[1.5px] px-2 py-1.5 text-sm break-words">
            {mutation.error.message}
          </p>
        ) : null}
        <DialogFooter>
          <DialogClose isDisabled={mutation.isPending}>Go back</DialogClose>
          <Button
            isDisabled={mutation.isPending}
            onPress={() => {
              if (sent.current) return
              sent.current = true
              mutation.mutate()
            }}
          >
            {mutation.isPending ? 'Sending…' : confirmation.confirm}
          </Button>
        </DialogFooter>
      </Dialog>
    </>
  )
}
