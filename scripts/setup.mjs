// First-time installation of the platform and all three agents. Safe to run again.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const root = new URL('../', import.meta.url), run = (cmd, dir = '') => { console.log(`\n> ${dir || 'platform'}: ${cmd}`); execSync(cmd, { cwd: new URL(dir ? `${dir}/` : '', root), stdio: 'inherit' }); };
if (!fs.existsSync(new URL('.env', root))) fs.copyFileSync(new URL('.env.example', root), new URL('.env', root));
run('npm install'); run('npm run setup', 'Backend/video-editing'); run('npm install', 'Backend/meta-ads-manager'); run('npm run setup', 'Backend/meta-ads-manager'); run('npm install', 'Backend/seo-manager'); run('npm run setup', 'Backend/seo-manager'); run('npm run build');
console.log('\nReady. Start with "npm start".');
