/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { brand: ['Outfit Variable', 'Inter Variable', 'system-ui', 'sans-serif'], sans: ['Inter Variable', 'Segoe UI', 'system-ui', '-apple-system', 'Roboto', 'Arial', 'sans-serif'] },
      colors: {
        // deep navy to muted blue
        brand: { 50: '#f1f5fb', 100: '#e1e9f6', 200: '#c3d2ec', 300: '#97b0dc', 400: '#6a8cc6', 500: '#456cab', 600: '#2c5090', 700: '#223f74', 800: '#192f58', 900: '#10213f', 950: '#0a1730' },
        canvas: '#f9f8f4', sidebar: '#fbfaf6',   // warm off-white
      },
      boxShadow: {
        card: '0 1px 2px 0 rgb(16 33 63 / 0.04), 0 1px 3px 0 rgb(16 33 63 / 0.04)',
        pop: '0 12px 32px -8px rgb(16 33 63 / 0.22), 0 2px 8px -2px rgb(16 33 63 / 0.10)',
      },
    },
  },
  plugins: [],
}
