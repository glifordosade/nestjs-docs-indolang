import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://docs.nestjs.com',
  output: 'static',
  trailingSlash: 'never',
  build: {
    format: 'directory',
    inlineStylesheets: 'always',
  },
});
