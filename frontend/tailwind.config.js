/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['"Be Vietnam Pro"', 'system-ui', 'sans-serif'] },
      colors: {
        // Taken from the demo scene: morning mist, pond water, lotus.
        mist: '#eaf1ef',
        line: '#cfdcd8',
        ink: { DEFAULT: '#16302c', soft: '#4b635e' },
        jade: { DEFAULT: '#1f6b5e', dark: '#17534a', tint: '#dcebe6' },
      },
    },
  },
  plugins: [],
}
