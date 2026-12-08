const { execFileSync } = require('node:child_process');

const files = execFileSync('git', ['ls-files', '--cached', '-z'], {
  encoding: 'utf8',
})
  .split('\0')
  .filter(Boolean);
const errors = [];
for (const file of files) {
  const parts = file.split('/');
  const name = parts.at(-1);
  if (parts.some((part) => ['node_modules', 'coverage', 'dist'].includes(part)))
    errors.push(`Generated files must not be committed: ${file}`);
  if ((name === '.env' || name.startsWith('.env.')) && name !== '.env.example')
    errors.push(
      `Use .env.example instead of committing environment secrets: ${file}`,
    );
  if (/\.(?:pem|p12|pfx|key)$/i.test(name))
    errors.push(`Review/remove credential or private-key file: ${file}`);
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else
  console.log(
    `Repository hygiene passed (${files.length} tracked files). This is not a comprehensive secret scanner.`,
  );
