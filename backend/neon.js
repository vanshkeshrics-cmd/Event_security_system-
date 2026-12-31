// Neon Functions configuration reference.
// All backend runtime code in ./src is plain JavaScript (ES Modules).
// When linking with the Neon CLI, confirm the exact manifest format
// expected by your installed CLI version (neon.ts or neon.js).
export default {
  functions: {
    api: {
      name: 'SPORTIKA API',
      source: './src/index.js',
    },
  },
};
