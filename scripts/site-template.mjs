import {install, requireFramework} from './scripts/framework.mjs';

const command = process.argv[2];
if (command === 'setup') {
  install(process.argv[3]);
  process.exit(0);
}
requireFramework();
const {prepareSite,runSite} = await import('./.runtime/scripts/project.mjs');
const {default:site} = await import('./site.config.ts');
const {run} = await prepareSite(site);
runSite(run,command,process.argv.slice(3));
