const { existsSync, readFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');

function run(args, cwd) {
  const result = spawnSync(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    args,
    {
      cwd,
      stdio: 'inherit',
      env: { ...process.env, HUSKY: '0', CI: 'true' },
      shell: process.platform === 'win32',
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

for (const directory of ['client', 'server']) {
  if (!existsSync(`${directory}/package.json`)) {
    console.log(
      `${directory}: not implemented yet; no application test/build result is claimed.`,
    );
    continue;
  }
  if (!existsSync(`${directory}/package-lock.json`)) {
    throw new Error(
      `${directory}: commit package-lock.json so CI can use npm ci.`,
    );
  }
  const pkg = JSON.parse(readFileSync(`${directory}/package.json`, 'utf8'));
  for (const name of directory === 'client' ? ['test', 'build'] : ['test']) {
    if (!pkg.scripts?.[name])
      throw new Error(`${directory}: add a real ${name} script.`);
  }
  run(['ci', '--ignore-scripts'], directory);
  run(['test'], directory);
  if (directory === 'client') run(['run', 'build'], directory);
}
