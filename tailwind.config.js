/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#14213D', chalk: '#ECEFF3', paper: '#FBFCFD', graphite: '#56657A', line: '#D5DBE3',
        ok: '#0E8F73', caution: '#B97A00', alarm: '#C2362B'
      },
      fontFamily: {
        display: ['"Bricolage Grotesque"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        sans: ['Figtree', 'ui-sans-serif', 'system-ui', 'sans-serif']
      },
      keyframes: {
        sweep: { '0%,100%': { left: '38%' }, '50%': { left: '62%' } },
        pulseRing: { '0%': { boxShadow: '0 0 0 0 rgba(194,54,43,.35)' }, '100%': { boxShadow: '0 0 0 12px rgba(194,54,43,0)' } }
      },
      animation: { sweep: 'sweep 6s ease-in-out infinite', pulseRing: 'pulseRing 1.6s ease-out infinite' }
    }
  },
  plugins: []
}
