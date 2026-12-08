import { buatWorktree } from './src/tools/worktree.ts';
try { console.log(await buatWorktree('/tmp/tidak-ada-repo', 'x')); }
catch (e) { console.log('err:', (e as Error).message); }
