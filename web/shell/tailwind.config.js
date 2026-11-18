/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./*.html",
    "./components/**/*.js",
    "./utils/**/*.js",
    "./styles/**/*.css"
  ],
  theme: {
    extend: {
      colors: {
        // Butler warm light palette
        paper: '#ffffff',
        cream: '#faf8f4',
        ink: '#1a1a14',
        'ink-secondary': '#536348',
        'ink-muted': '#5a534d',
        green: '#3d6b4f',
        'green-light': '#6b8f5e',
        'green-pale': '#8ba975',
        terracotta: '#c17f59',
        deep: '#182130',
        'border-light': '#d0d4ce',
        'focus-ring': '#a9c39b',
        amber: '#a2682a',
        danger: '#8f3b2e',
        offline: '#6b6560',
        // Semantic aliases for @apply
        'hover-tint': 'rgba(189, 208, 177, 0.07)',
        'success-soft': 'rgba(61, 107, 79, 0.09)',
        'success-border': '#8ba975',
        'warning-soft': 'rgba(162, 104, 42, 0.09)',
        'warning-border': '#a2682a',
        'danger-soft': 'rgba(143, 59, 46, 0.08)',
        'danger-border': '#8f3b2e',
        'info-soft': 'rgba(189, 208, 177, 0.07)',
        'info-border': '#d0d4ce',
      },
      fontFamily: {
        display: ['Sora', 'system-ui', 'sans-serif'],
        body: ['Source Sans 3', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      spacing: {
        '0': '0',
        '1': '4px',
        '2': '8px',
        '3': '12px',
        '4': '16px',
        '5': '20px',
        '6': '24px',
        '8': '32px',
        '10': '40px',
      },
      borderRadius: {
        sm: '4px',
        md: '10px',
        lg: '14px',
        xl: '24px',
        full: '50px',
      },
      boxShadow: {
        sm: '0 2px 8px 0 rgba(0, 0, 0, 0.08)',
        md: '0 9px 24px 0 rgba(38, 61, 45, 0.08)',
        lg: '0 6px 15px 0 rgba(0, 0, 0, 0.12)',
      },
      transitionTimingFunction: {
        DEFAULT: 'cubic-bezier(0.4, 0, 0.6, 1)',
      },
    },
  },
  plugins: [],
}