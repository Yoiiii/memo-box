/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Segoe UI Variable"', '"Segoe UI"', '"Microsoft YaHei UI"', 'system-ui', 'sans-serif']
      },
      boxShadow: {
        glass: '0 20px 50px -12px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.08)',
        card: '0 8px 24px -6px rgba(0, 0, 0, 0.25)'
      }
    }
  },
  plugins: []
};
