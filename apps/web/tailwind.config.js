/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        // All colors reference CSS variables so dark/light theme works automatically.
        // CSS vars hold raw RGB channels: e.g. --color-navy: 0 0 39
        navy: {
          DEFAULT: 'rgb(var(--color-navy) / <alpha-value>)',
          light:   'rgb(var(--color-navy-light) / <alpha-value>)',
          muted:   'rgb(var(--color-navy-muted) / <alpha-value>)',
        },
        gold: {
          DEFAULT: 'rgb(var(--color-gold) / <alpha-value>)',
          dark:    'rgb(var(--color-gold-dark) / <alpha-value>)',
          light:   'rgb(var(--color-gold-light) / <alpha-value>)',
        },
        maroon: {
          DEFAULT: 'rgb(var(--color-maroon) / <alpha-value>)',
          light:   'rgb(var(--color-maroon-light) / <alpha-value>)',
        },
        ivory: {
          DEFAULT: 'rgb(var(--color-ivory) / <alpha-value>)',
          dark:    'rgb(var(--color-ivory-dark) / <alpha-value>)',
          muted:   'rgb(var(--color-ivory-muted) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
