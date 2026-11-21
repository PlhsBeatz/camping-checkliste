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
  			'pack-item-out': {
  				from: {
  					opacity: '1',
  					transform: 'translateY(0) scale(1)'
  				},
  				to: {
  					opacity: '0',
  					transform: 'translateY(-8px) scale(0.97)'
  				}
  			},
  			'tab-swipe-in-from-right': {
  				from: {
  					opacity: '0.92',
  					transform: 'translateX(10px)'
  				},
  				to: {
  					opacity: '1',
  					transform: 'translateX(0)'
  				}
  			},
			'tab-swipe-in-from-left': {
				from: {
					opacity: '0.92',
					transform: 'translateX(-10px)'
				},
				to: {
					opacity: '1',
					transform: 'translateX(0)'
				}
			},
			/** Kurzes Einschnappen beim Abhaken (Checklisten, kompakter als Packliste) */
			'checklist-row-tick': {
				'0%': { transform: 'scale(1)' },
				'40%': { transform: 'scale(0.985)' },
				'100%': { transform: 'scale(1)' }
			},
			/** Sanftes Hervorheben einer Zeile, deren Status sich extern geändert hat (z. B. Sync). */
			'pack-item-update': {
				'0%': { boxShadow: '0 0 0 2px hsl(var(--brand-green) / 0.5), 0 1px 2px 0 rgb(0 0 0 / 0.05)' },
				'100%': { boxShadow: '0 0 0 0 hsl(var(--brand-green) / 0), 0 1px 2px 0 rgb(0 0 0 / 0.05)' }
			}
		},
		animation: {
			'accordion-down': 'accordion-down 0.2s ease-out',
			'accordion-up': 'accordion-up 0.2s ease-out',
			'pack-item-out': 'pack-item-out 0.25s ease-out forwards',
			'tab-swipe-in-from-right': 'tab-swipe-in-from-right 0.22s ease-out forwards',
			'tab-swipe-in-from-left': 'tab-swipe-in-from-left 0.22s ease-out forwards',
			'checklist-row-tick': 'checklist-row-tick 0.32s ease-out',
			'pack-item-update': 'pack-item-update 1.1s ease-out'
		}
  	}
  },
  plugins: [tailwindcssAnimate],
} satisfies Config;
