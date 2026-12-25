// Installs only what the screens need. The servers are installed on Render.
import { execSync } from 'node:child_process';
const only = ['Frontend/dashboard', 'Frontend/video-editing', 'Frontend/meta-ads-manager', 'Frontend/seo-manager', 'Backend/video-editing/shared', 'Backend/video-editing/graphics'];
execSync(`npm ci --include=dev --ignore-scripts ${only.map((w) => `-w ${w}`).join(' ')}`, { cwd: new URL('../', import.meta.url), stdio: 'inherit' });
