/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Swiss Editorial Hybrid semantic tokens (CSS var backed for light + dark)
        canvas: 'var(--q-bg-canvas)',
        sidebar: 'var(--q-bg-sidebar)',
        card: 'var(--q-bg-card)',
        muted: 'var(--q-bg-muted)',
        ink: {
          primary: 'var(--q-text-primary)',
          secondary: 'var(--q-text-secondary)',
          tertiary: 'var(--q-text-tertiary)',
        },
        line: {
          DEFAULT: 'var(--q-border)',
          strong: 'var(--q-border-strong)',
        },
        cobalt: {
          DEFAULT: '#4355DB',
          hover: '#3546C7',
          soft: 'var(--q-cobalt-soft)',
          ink: 'var(--q-cobalt-ink)',
        },
        apricot: {
          DEFAULT: '#E99A58',
          soft: 'var(--q-apricot-soft)',
        },
        status: {
          success: '#269B68',
          warning: '#E5A13D',
          error: '#DC6262',
        },
        // Legacy aliases preserved for backward compatibility
        background: '#F8F7F4',
        surface: {
          50: '#F8F7F4',
          100: '#F1EFEA',
          200: '#E8E6E1',
          300: '#D6D3CB',
          DEFAULT: '#FFFFFF',
        },
        questo: {
          cyan: '#4355DB',
          indigo: '#4355DB',
          violet: '#7C5CDB',
          emerald: '#269B68',
          rose: '#DC6262',
          amber: '#E5A13D',
        },
      },
      fontFamily: {
        sans: ['"Geist"', '"Inter"', 'Satoshi', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        'swiss-xs': '0 1px 2px rgba(23, 23, 23, 0.03)',
        'swiss-sm': '0 1px 3px rgba(23, 23, 23, 0.04), 0 1px 2px rgba(23, 23, 23, 0.02)',
        'swiss-md': '0 6px 20px -6px rgba(23, 23, 23, 0.08), 0 2px 6px -2px rgba(23, 23, 23, 0.04)',
        'swiss-lg': '0 18px 40px -12px rgba(23, 23, 23, 0.14)',
      },
      animation: {
        'pulse-slow': 'pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [],
};
