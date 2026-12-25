import { type ChildProcess, spawn } from 'node:child_process';
import { PYTHON, pyScript } from '@ave/video-engine';

let users = 0, helper: ChildProcess | null = null, timer: NodeJS.Timeout | undefined;
const LINGER = 10_000;

/**
 * Keep the computer from going to sleep on its own while work is running, so a long export finishes when nobody is there.
 * Returns the function that lets go. The helper ends when its input closes, so it can never outlive the app.
 */
export function stayAwake(): () => void {
  let held = true; users++; clearTimeout(timer);
  if (!helper && process.platform === 'win32') {
    const p = (helper = spawn(PYTHON, [pyScript('keep_awake.py')], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] }));
    const gone = () => { if (helper === p) helper = null; }; p.on('error', gone); p.on('exit', gone); p.stdin!.on('error', gone);
  }
  return () => { if (!held) return; held = false; if (--users) return; clearTimeout(timer); timer = setTimeout(() => { helper?.stdin?.end(); helper = null; }, LINGER); timer.unref(); };
}
