"use client"

import { AlertCircle, AlertTriangle, Check, Info, X } from "lucide-react"
import { useTheme } from "next-themes"
import { useTranslations } from "next-intl"
import { Toaster as Sonner } from "sonner"
import { BrandIconWell } from "@/components/brand-icon-well"

type ToasterProps = React.ComponentProps<typeof Sonner>

/**
 * Meldungen oben: Karte im App-Design, die Farbe steckt allein im Symbolfeld.
 * Bestätigungen gehören nicht hierher, sondern nach unten (`meldeErfolg`).
 */
const Toaster = (props: ToasterProps) => {
  const { theme = "system" } = useTheme()
  const tc = useTranslations("common")

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      position="top-center"
      duration={8000}
      containerAriaLabel={tc("meldungen")}
      closeButton
      icons={{
        error: <BrandIconWell ton="rot"><AlertCircle className="h-5 w-5" /></BrandIconWell>,
        warning: <BrandIconWell ton="orange"><AlertTriangle className="h-5 w-5" /></BrandIconWell>,
        info: <BrandIconWell><Info className="h-5 w-5" /></BrandIconWell>,
        success: <BrandIconWell><Check className="h-5 w-5" /></BrandIconWell>,
        close: <X className="h-4 w-4" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            // Auch über einem offenen Dialog antippbar (Radix sperrt sonst alles außerhalb)
            "pointer-events-auto flex w-[var(--width)] items-center gap-3 rounded-xl border border-subtle bg-card p-3 text-card-foreground shadow-lg",
          icon: "!m-0 h-8 w-8",
          content: "min-w-0 flex-1 break-words",
          title: "text-sm font-medium",
          description: "text-xs text-muted-foreground",
          // sonner setzt den Knopf auf die Ecke – hier steht er als ruhiges X in der Zeile
          closeButton:
            "!static order-last h-8 w-8 shrink-0 !transform-none rounded-md !border-0 !bg-transparent !text-muted-foreground hover:!bg-muted",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
