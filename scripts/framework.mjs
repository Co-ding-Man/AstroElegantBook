// Copied into each site so installation works before the framework is available.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const lock = 'framework.lock.json';
const runtime = '.runtime';
const marker = join(runtime,'.framework');
const backup = '.framework/previous-runtime';

export function requireFramework() {
  const {sha256} = JSON.parse(readFileSync(lock,'utf8'));
  if (!existsSync(marker) || readFileSync(marker,'utf8') !== sha256)
    throw Error('Run npm run setup before using the framework');
}

export function install(source) {
  const data = readFileSync(source || lock,'utf8');
  const {version,name,sha256} = JSON.parse(data);
  if (version !== undefined && !/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid framework version');
  const prefix = version ? 'framework-v' + version + '-' : 'framework-';
  if (!/^[a-f0-9]{64}$/.test(sha256) || name !== prefix + sha256.slice(0,12) + '.tgz')
    throw Error('Invalid framework lock');
  const cached = join('.framework',name);
  const file = source ? resolve(dirname(source),name) :
    [cached,join('../AstroElegantBook/release',name)].find(path => existsSync(path));
  if (!file) throw Error('Missing ' + cached);
  const archive = readFileSync(file);
  if (createHash('sha256').update(archive).digest('hex') !== sha256) throw Error('Framework checksum mismatch');
  if (!process.env.npm_execpath) throw Error('Use npm run setup');
  if (existsSync(backup)) throw Error('Inspect unfinished installation in ' + backup);
  const previous = existsSync(runtime);
  if (previous && (lstatSync(runtime).isSymbolicLink() || !existsSync(marker)))
    throw Error('Unexpected .runtime directory');
  mkdirSync('.framework',{recursive:true});
  if (resolve(file) !== resolve(cached)) writeFileSync(cached,archive);
  // npm creates absolute workspace junctions on Windows. Install at the final path.
  if (previous) renameSync(runtime,backup);
  let created = false;
  try {
    mkdirSync(runtime);
    created = true;
    execFileSync('tar',['-xzf','-','-C',runtime],{input:archive});
    execFileSync(process.execPath,[process.env.npm_execpath,'ci','--prefix',runtime,'--include=dev','--no-audit','--no-fund'],{stdio:'inherit'});
    if (!existsSync(join(runtime,'scripts/project.mjs')) || !existsSync(join(runtime,'node_modules/astro/bin/astro.mjs')))
      throw Error('Incomplete framework installation');
    writeFileSync(marker,sha256);
    if (source) {
      writeFileSync('.framework/next.lock.json',data);
      renameSync('.framework/next.lock.json',lock);
    }
  } catch (error) {
    if (created) rmSync(runtime,{recursive:true,force:true,maxRetries:3});
    if (previous) renameSync(backup,runtime);
    throw error;
  }
  if (previous) rmSync(backup,{recursive:true,force:true,maxRetries:3});
  console.log('Installed ' + name);
}
