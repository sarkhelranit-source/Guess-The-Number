/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        enamel: { DEFAULT: '#2F4A43', deep: '#182925', light: '#3D5E55' },
        steel: { DEFAULT: '#C5CCC6', shade: '#8B9791' },
        dial: '#121513',
        brass: { DEFAULT: '#D0A047', dark: '#8A6526' },
        lamp: '#FFE9C2',
        alarm: { DEFAULT: '#D9432A', light: '#FF9A85' },
      },
      fontFamily: {
        plate: ['"Barlow Condensed"', '"Arial Narrow"', 'sans-serif'],
        body: ['Barlow', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
