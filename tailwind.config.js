/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Segoe UI', 'system-ui', '-apple-system', 'Roboto', 'Arial', 'sans-serif'] },
      colors: { brand: { 50: '#eef4ff', 100: '#dbe7ff', 500: '#2f5fd0', 600: '#244db0', 700: '#1c3d8f', 900: '#0f2457' } },
    },
  },
  plugins: [],
}
