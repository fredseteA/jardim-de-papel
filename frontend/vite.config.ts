import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { pwaPlugin } from './pwa/plugin';
import { sameOriginProxy } from './transport/viteProxy';

/** O servidor de desenvolvimento só conversa com serviços locais. */
function requireLocalServices(env: Record<string, string>) {
  for (const name of ['VITE_API_BASE_URL', 'VITE_SUPABASE_URL', 'JDP_PROXY_UPSTREAM']) {
    const value = env[name];
    if (value && !(URL.canParse(value) && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(value).hostname))) {
      throw new Error(`${name} não é um endereço local. Execute "npm run local:setup" na raiz do projeto.`);
    }
  }
}

export default defineConfig(({ mode, command, isPreview }) => {
  const env = loadEnv(mode, process.cwd(), ['VITE_', 'JDP_']);
  if (command === 'serve' && !isPreview && !process.env.VITEST) requireLocalServices(env);
  return {
    plugins: [sameOriginProxy(env.JDP_PROXY_UPSTREAM), react(), tailwindcss(), pwaPlugin()],
    server: {host:'127.0.0.1'},
    // Os testes não dependem das flags do .env local (local:setup liga os perfis).
    test: { environment: 'jsdom', setupFiles: './src/test/setup.ts', globals: true, env: { VITE_READING_PROFILES_ENABLED: 'false' } },
  };
});
