// Ambiente de desenvolvimento local. Nunca acessa o Supabase remoto.
// Uso: npm run local:setup | local:start | local:stop | local:reset
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const backend = join(root, 'backend');
const cli = join(root, 'node_modules', 'supabase', 'dist', 'supabase.js');
const python = [join(backend, '.venv312', 'Scripts', 'python.exe'), join(backend, '.venv312', 'bin', 'python')].find(existsSync);
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];

function fail(message) {
  console.error(`\n${message}`);
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error || result.status !== 0) fail(`Falhou: ${options.label ?? args.join(' ')}`);
  return result.stdout;
}

// stdout oculto: "supabase start" imprime as chaves locais. Progresso e erros saem no stderr.
const supabase = (...args) => run(process.execPath, [cli, ...args], { label: `supabase ${args.join(' ')}`, stdio: ['inherit', 'ignore', 'inherit'] });

function requireDocker() {
  const result = spawnSync('docker', ['info'], { stdio: 'ignore' });
  if (result.error) fail('Docker não encontrado. Instale o Docker Desktop e abra-o antes de continuar.');
  if (result.status !== 0) fail('O Docker está instalado, mas não está em execução. Abra o Docker Desktop e tente de novo.');
}

function isLocalUrl(value) {
  try { return LOCAL_HOSTS.includes(new URL(value).hostname); } catch { return false; }
}

/** As chaves são as do Supabase local; ficam só nos .env e não são impressas. */
function localStatus() {
  // Saída capturada por inteiro: o CLI também pode escrever as chaves no stderr.
  const result = spawnSync(process.execPath, [cli, 'status', '--output', 'json'], { cwd: root, encoding: 'utf8' });
  if (result.error || result.status !== 0) fail('Falhou: supabase status. Rode "npx supabase status" para ver o erro.');
  const output = `${result.stdout}\n${result.stderr}`;
  let values;
  try { values = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1)); }
  catch { fail('Não foi possível ler o estado do Supabase local.'); }
  const status = {
    api: values.API_URL,
    database: values.DB_URL,
    publicKey: values.PUBLISHABLE_KEY ?? values.ANON_KEY,
    // O Storage recebe esta chave como Bearer, por isso a versão JWT tem preferência.
    serviceKey: values.SERVICE_ROLE_KEY ?? values.SECRET_KEY,
    jwtSecret: values.JWT_SECRET,
  };
  if (!status.publicKey || !status.serviceKey) fail('O Supabase local não informou as chaves esperadas.');
  if (!isLocalUrl(status.api) || !isLocalUrl(status.database)) fail('O Supabase informou um endereço que não é local. Nada foi alterado.');
  return status;
}

/** Guarda um .env remoto como .env.remoto e atualiza só as chaves abaixo no .env local. */
function writeEnv(folder, localMarker, values) {
  const file = join(root, folder, '.env');
  let lines = [];
  if (existsSync(file)) {
    const content = readFileSync(file, 'utf8');
    if (localMarker(content)) lines = content.trimEnd().split(/\r?\n/);
    else {
      const kept = `${file}.remoto`;
      if (existsSync(kept)) fail(`${folder}/.env não é local e ${folder}/.env.remoto já existe. Resolva manualmente para não perder credenciais.`);
      renameSync(file, kept);
      console.log(`${folder}/.env guardado como ${folder}/.env.remoto`);
    }
  }
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    const index = lines.findIndex(line => line.startsWith(`${key}=`));
    if (index < 0) lines.push(`${key}=${value}`); else lines[index] = `${key}=${value}`;
  }
  writeFileSync(file, `${lines.join('\n')}\n`);
}

function setup() {
  if (!existsSync(cli)) fail('Execute "npm install" na raiz do projeto primeiro.');
  if (!python) fail('backend/.venv312 não encontrado. Veja docs/local-development.md.');
  requireDocker();
  supabase('start');
  supabase('seed', 'buckets');
  const status = localStatus();
  writeEnv('backend', content => /^APP_ENV=local\s*$/m.test(content), {
    APP_ENV: 'local',
    DATABASE_URL: status.database,
    SUPABASE_URL: status.api,
    SUPABASE_JWT_AUDIENCE: 'authenticated',
    SUPABASE_JWT_SECRET: status.jwtSecret,
    SUPABASE_SERVICE_ROLE_KEY: status.serviceKey,
    SUPABASE_STORAGE_BUCKET: 'editorial-media',
    // Perfis de leitura ligados só aqui; .env.example e produção continuam desligados.
    READING_PROFILES_ENABLED: 'true',
  });
  writeEnv('frontend', content => isLocalUrl(content.match(/^VITE_SUPABASE_URL=(.*)$/m)?.[1]?.trim()), {
    VITE_API_BASE_URL: 'http://127.0.0.1:8000',
    VITE_SUPABASE_URL: status.api,
    VITE_SUPABASE_PUBLISHABLE_KEY: status.publicKey,
    VITE_READING_PROFILES_ENABLED: 'true',
  });
  // Valores explícitos: variáveis do terminal não podem desviar para outro banco.
  const env = {
    ...process.env, PYTHONIOENCODING: 'utf-8', APP_ENV: 'local', DATABASE_URL: status.database,
    SUPABASE_URL: status.api, SUPABASE_SERVICE_ROLE_KEY: status.serviceKey,
  };
  run(python, ['-m', 'alembic', 'upgrade', 'head'], { cwd: backend, env, label: 'migrations do Alembic' });
  run(python, [join('tools', 'seed_local.py')], { cwd: backend, env, label: 'dados de teste' });
  console.log('\nAmbiente local pronto. Contas de teste e DBeaver: docs/local-development.md');
}

const commands = {
  setup,
  start() { requireDocker(); supabase('start'); },
  stop() { requireDocker(); supabase('stop'); },
  reset() {
    requireDocker();
    console.log('Apagando somente os dados do Supabase local deste projeto…');
    supabase('stop', '--no-backup');
    setup();
  },
};

const command = commands[process.argv[2]];
if (!command) fail('Use: setup, start, stop ou reset.');
command();
