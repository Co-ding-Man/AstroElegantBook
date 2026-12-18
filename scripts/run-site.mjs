import { spawnSync } from 'node:child_process';

const [, , command = 'build', bookId] = process.argv;
if (!bookId) throw new Error('Expected a book ID');
const env = { ...process.env, SITE_BOOK: bookId };

function run(commandLine) {
  const res = spawnSync(commandLine, {
    stdio: 'inherit',
    shell: true,
    env,
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

if (command === 'dev') {
  run('npx astro dev');
} else if (command === 'preview') {
  run('npx astro preview');
} else if (command === 'build') {
  run('npx astro build');
  run('npx pagefind --site dist');
} else {
  console.error(`Unknown command "${command}". Expected: dev | build | preview`);
  process.exit(1);
}
