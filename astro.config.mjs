// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
  site: 'https://radamic.com',
  integrations: [sitemap()],
  build: {
    // one cacheable stylesheet, never a <style> block: the CSP has no 'unsafe-inline'
    inlineStylesheets: 'never',
  },
  vite: {
    plugins: [tailwindcss()],
    // never inline an asset as a data: URL (the CSP allows fonts from 'self' only)
    build: { assetsInlineLimit: 0 },
  },
});
