import type { Config } from 'tailwindcss'
import plugin from 'tailwindcss/plugin'

const token = (name: string) => `var(--${name})`

/** The four larger sizes also set weight and width, which a font size alone cannot. */
const heading = (size: string, line: string, weight: number, width: number, extra = {}) => ({
  fontSize: size,
  lineHeight: line,
  fontWeight: String(weight),
  fontStretch: `${width}%`,
  ...extra,
})

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    // The only corner of the app is the photo corner below. Circles are for step marks.
    borderRadius: { none: '0', full: '9999px' },
    extend: {
      fontFamily: { sans: ['"Archivo Variable"', 'system-ui', 'sans-serif'] },
      // The values are in index.css, once for each theme.
      colors: {
        desk: token('desk'),
        panel: token('panel'),
        raise: token('raise'),
        well: token('well'),
        wall: token('wall'),
        stage: token('stage'),
        lit: token('lit'),
        ink: { DEFAULT: token('ink'), 2: token('ink-2'), 3: token('ink-3'), soft: token('ink-2') },
        line: token('line'),
        strong: token('strong'),
        key: { DEFAULT: token('key'), hi: token('key-hi') },
        'on-key': token('on-key'),
        now: { DEFAULT: token('now'), edge: token('now-edge') },
        live: token('live'),
        warn: token('warn'),
        good: token('good'),
        bad: { DEFAULT: token('bad'), tint: token('bad-tint'), hover: token('bad-hover') },
        tint: { DEFAULT: token('tint'), 2: token('tint-2') },
        dark: { DEFAULT: token('dark'), hi: token('dark-hi') },
        'on-dark': token('on-dark'),
        tick: token('tick'),
        rim: token('rim'),
        shade: token('shade'),
        // Names from before the redesign, for pages that still use them.
        mist: token('well'),
        jade: { DEFAULT: token('key'), dark: token('key'), tint: token('tint') },
      },
      // Also for those pages: their white boxes follow the theme.
      backgroundColor: { white: token('raise') },
      borderColor: { DEFAULT: token('line') },
      backgroundImage: {
        floor: `radial-gradient(70% 42% at 50% var(--light, 78%), ${token('lit')} 0, transparent 100%), linear-gradient(${token('wall')}, ${token('stage')} 58%)`,
      },
      fontSize: {
        meta: ['0.8125rem', '1.125rem'],
        base: [token('text'), token('text-line')],
      },
      fontWeight: { normal: '425', medium: '540', semibold: '620', bold: '680' },
      spacing: { pad: token('pad'), side: token('side'), tool: token('tool') },
      screens: { wide: '1680px' },
      boxShadow: { dialog: '0 1px 2px rgb(10 30 26 / 0.2), 0 16px 48px rgb(10 30 26 / 0.28)' },
    },
  },
  plugins: [
    plugin(({ addComponents, addUtilities, addVariant }) => {
      addComponents({
        '.text-title': heading('1rem', '1.375rem', 640, 112),
        '.text-name': heading('1.25rem', '1.625rem', 640, 112),
        '.text-head': heading('1.625rem', '2rem', 660, 114, { letterSpacing: '-0.005em' }),
        '.text-display': heading(token('display'), token('display-line'), 680, 118, { letterSpacing: '-0.012em' }),
      })
      // The photo corner: top right and bottom left are round, as in the mark.
      addUtilities({
        '.corner': { borderRadius: '3px 12px' },
        '.corner-sm': { borderRadius: '3px 10px' },
        '.corner-lg': { borderRadius: '3px 16px' },
        '.corner-xl': { borderRadius: '3px 24px' },
        // Docked at the bottom right: only the corner that touches nothing is round.
        '.corner-dock': { borderRadius: '24px 0 0' },
      })
      // `:root` makes these stronger than the `lg:` class next to them.
      addVariant('short', '@media (min-width: 1024px) and (max-height: 839px) { :root & }')
      addVariant('low', '@media (max-height: 559px) { :root & }')
    }),
  ],
} satisfies Config
