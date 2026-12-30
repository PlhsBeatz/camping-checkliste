"use client"

import * as React from "react"
import * as CheckboxPrimitive from "@radix-ui/react-checkbox"
import { Haken } from "@/components/haken"
import { cn } from "@/lib/utils"

const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      "peer transition-[transform,background-color,border-color] duration-150 [transition-timing-function:cubic-bezier(0.34,1.56,0.64,1)] motion-safe:active:scale-90 h-4 w-4 shrink-0 rounded-sm border border-primary ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=checked]:border-primary",
      className
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator
      forceMount
      className={cn(
        "group/haken flex items-center justify-center text-white"
      )}
    >
      <Haken
        className="h-3.5 w-3.5"
        strichKlassen="transition-[stroke-dashoffset,opacity] duration-150 ease-out motion-reduce:transition-none group-data-[state=unchecked]/haken:opacity-0 group-data-[state=unchecked]/haken:[stroke-dashoffset:1]"
      />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
))
Checkbox.displayName = CheckboxPrimitive.Root.displayName

export { Checkbox }
