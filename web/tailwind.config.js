/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          blue: '#12B7F5',
          blueDark: '#1296DB',
          bg: '#F2F3F5',
          dark: '#1B1B1F',
          botDark: '#2C2C30',
          border: '#E5E5E5',
        },
      },
    },
  },
  plugins: [],
};
