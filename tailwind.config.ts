import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

export default {
    darkMode: ["class"],
    content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
  	extend: {
  		fontFamily: {
  			sans: ['var(--font-geist-sans)', 'system-ui', 'sans-serif'],
  			mono: ['var(--font-geist-mono)', 'monospace']
  		},
  		colors: {
  			background: 'hsl(var(--background))',
  			foreground: 'hsl(var(--foreground))',
  			sidebar: {
  				DEFAULT: 'hsl(var(--sidebar-background))',
  				foreground: 'hsl(var(--sidebar-foreground))',
  				primary: 'hsl(var(--sidebar-primary))',
  				'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
  				accent: 'hsl(var(--sidebar-accent))',
  				'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
  				border: 'hsl(var(--sidebar-border))',
  				ring: 'hsl(var(--sidebar-ring))'
  			},
  			card: {
  				DEFAULT: 'hsl(var(--card))',
  				foreground: 'hsl(var(--card-foreground))'
  			},
  			popover: {
  				DEFAULT: 'hsl(var(--popover))',
  				foreground: 'hsl(var(--popover-foreground))'
  			},
  			primary: {
  				DEFAULT: 'hsl(var(--primary))',
  				foreground: 'hsl(var(--primary-foreground))'
  			},
  			secondary: {
  				DEFAULT: 'hsl(var(--secondary))',
  				foreground: 'hsl(var(--secondary-foreground))'
  			},
  			muted: {
  				DEFAULT: 'hsl(var(--muted))',
  				foreground: 'hsl(var(--muted-foreground))'
  			},
  			accent: {
  				DEFAULT: 'hsl(var(--accent))',
  				foreground: 'hsl(var(--accent-foreground))'
  			},
  			destructive: {
  				DEFAULT: 'hsl(var(--destructive))',
  				foreground: 'hsl(var(--destructive-foreground))'
  			},
  			border: 'hsl(var(--border))',
  			input: 'hsl(var(--input))',
  			field: 'hsl(var(--field))',
  			ring: 'hsl(var(--ring))',
  			brand: {
  				green: 'hsl(var(--brand-green))',
  				'green-heading': 'hsl(var(--brand-green-heading))',
  				orange: 'hsl(var(--brand-orange))'
  			},
  			chart: {
  				'1': 'hsl(var(--chart-1))',
  				'2': 'hsl(var(--chart-2))',
  				'3': 'hsl(var(--chart-3))',
  				'4': 'hsl(var(--chart-4))',
  				'5': 'hsl(var(--chart-5))'
  			}
  		},
  		borderRadius: {
  			lg: 'var(--radius)',
  			md: 'calc(var(--radius) - 2px)',
  			sm: 'calc(var(--radius) - 4px)'
  		},
  		keyframes: {
  			'accordion-down': {
  				from: {
  					height: '0'
  				},
  				to: {
  					height: 'var(--radix-accordion-content-height)'
  				}
  			},
  			'accordion-up': {
  				from: {
  					height: 'var(--radix-accordion-content-height)'
  				},
  				to: {
  					height: '0'
  				}
  			},
			/** Zeile klappt zusammen bzw. auf (EinklappZeile) – die folgenden rücken weich nach */
			'zeile-zu': {
				from: { gridTemplateRows: '1fr', opacity: '1' },
				to: { gridTemplateRows: '0fr', opacity: '0' }
			},
			'zeile-auf': {
				from: { gridTemplateRows: '0fr', opacity: '0' },
				to: { gridTemplateRows: '1fr', opacity: '1' }
			},
			/** Radix-Collapsible; abgeschnitten wird nur während der Bewegung (Fokusrahmen) */
			'collapsible-auf': {
				from: { height: '0', opacity: '0', overflow: 'hidden' },
				to: { height: 'var(--radix-collapsible-content-height)', opacity: '1', overflow: 'hidden' }
			},
			'collapsible-zu': {
				from: { height: 'var(--radix-collapsible-content-height)', opacity: '1', overflow: 'hidden' },
				to: { height: '0', opacity: '0', overflow: 'hidden' }
			},
			'haken-zeichnen': {
				from: { strokeDashoffset: '1' },
				to: { strokeDashoffset: '0' }
			},
			/** Zahl am Tab: --rollt 1 = nach oben, -1 = nach unten */
			'zahl-raus': {
				from: { opacity: '1', transform: 'translateY(0)' },
				to: { opacity: '0', transform: 'translateY(calc(var(--rollt) * -100%))' }
			},
			'zahl-rein': {
				from: { opacity: '0', transform: 'translateY(calc(var(--rollt) * 100%))' },
				to: { opacity: '1', transform: 'translateY(0)' }
			},
			fertig: {
				from: { opacity: '0', transform: 'scale(0.4)' },
				to: { opacity: '1', transform: 'scale(1)' }
			},
			/** Restzeit der Rückgängig-Meldung */
			restzeit: {
				from: { transform: 'scaleX(1)' },
				to: { transform: 'scaleX(0)' }
			},
  			'tab-swipe-in-from-right': {
  				from: {
  					opacity: '0.3',
  					transform: 'translateX(24px)'
  				},
  				to: {
  					opacity: '1',
  					transform: 'translateX(0)'
  				}
  			},
			'tab-swipe-in-from-left': {
				from: {
					opacity: '0.3',
					transform: 'translateX(-24px)'
				},
				to: {
					opacity: '1',
					transform: 'translateX(0)'
				}
			},
			/** Sanftes Hervorheben einer Zeile, deren Packstand ein anderes Gerät geändert hat. */
			'pack-item-update': {
				'0%': { boxShadow: '0 0 0 2px hsl(var(--brand-green) / 0.5), 0 1px 2px 0 rgb(0 0 0 / 0.05)' },
				'100%': { boxShadow: '0 0 0 0 hsl(var(--brand-green) / 0), 0 1px 2px 0 rgb(0 0 0 / 0.05)' }
			},
			/** Dasselbe am Badge der Person */
			'badge-fremd': {
				'0%': { boxShadow: '0 0 0 0 hsl(var(--brand-green-heading) / 0.7)' },
				'100%': { boxShadow: '0 0 0 9px hsl(var(--brand-green-heading) / 0)' }
			}
		},
		animation: {
			'accordion-down': 'accordion-down 0.2s ease-out',
			'accordion-up': 'accordion-up 0.2s ease-out',
			'zeile-zu': 'zeile-zu 0.25s ease-in-out 0.15s both',
			'zeile-auf': 'zeile-auf 0.25s ease-out',
			aufklappen: 'zeile-auf 0.2s ease-out',
			zuklappen: 'zeile-zu 0.2s ease-out both',
			'collapsible-auf': 'collapsible-auf 0.2s ease-out',
			'collapsible-zu': 'collapsible-zu 0.2s ease-out both',
			'haken-zeichnen': 'haken-zeichnen 0.15s ease-out 0.05s both',
			'zahl-raus': 'zahl-raus 0.22s ease-out forwards',
			'zahl-rein': 'zahl-rein 0.22s ease-out',
			fertig: 'fertig 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)',
			restzeit: 'restzeit linear forwards',
			'tab-swipe-in-from-right': 'tab-swipe-in-from-right 0.22s ease-out forwards',
			'tab-swipe-in-from-left': 'tab-swipe-in-from-left 0.22s ease-out forwards',
			'pack-item-update': 'pack-item-update 1.1s ease-out',
			'badge-fremd': 'badge-fremd 0.55s ease-out 2'
		}
  	}
  },
  plugins: [tailwindcssAnimate],
} satisfies Config;
