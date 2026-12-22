import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'

export const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const NAME='dsh-personal-memory',LEGACY=['dsh-memory-evolve','dsh-memory-hierarchy']
const digest=value=>createHash('sha256').update(value).digest('hex')
export function planInstallation({home=process.env.DSH_HOME || path.join(os.homedir(),'.dsh'),profile='desktop',plugin=ROOT}={}) {
  if(!/^[A-Za-z0-9._-]+$/.test(profile) || profile==='.' || profile==='..')throw new Error('Invalid profile name')
  const dir=path.resolve(home,'profiles',profile),file=path.join(dir,'package.json'),patch=path.join(dir,'cordis.patch.yml')
  const original=fs.readFileSync(file,'utf8'),pkg=JSON.parse(original),root=path.resolve(plugin)
  if(JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).name!==NAME)throw new Error('Not a personal-memory package')
  if(!fs.existsSync(path.join(root,'index.js')) || !fs.existsSync(path.join(root,'lib','workspace-binding.js')))throw new Error('Incomplete personal plugin')
  const patchText=fs.existsSync(patch)?fs.readFileSync(patch,'utf8'):''
  // Never silently discard a user's old plugin config; review it before migration.
  if(LEGACY.some(id=>new RegExp('(?:id|name):\\s*[\'\"]?'+id+'[\'\"]?\\s*(?:$|\\r?\\n)','m').test(patchText)))throw new Error('旧记忆插件在 profile patch 中有单独配置，需先迁移该配置后再切换')
  const bundles=pkg.dsh?.profile?.bundles
  if(!Array.isArray(bundles))throw new Error('Profile bundles missing')
  const first=bundles.findIndex(n=>LEGACY.includes(n) || n===NAME)
  const next=bundles.filter(n=>!LEGACY.includes(n) && n!==NAME)
  next.splice(first<0?next.length:Math.min(first,next.length),0,NAME)
  pkg.dsh.profile.bundles=next
  pkg.dependencies={...pkg.dependencies,[NAME]:'link:'+root.replace(/\\/g,'/')}
  for(const id of LEGACY)delete pkg.dependencies[id]
  const updated=JSON.stringify(pkg,null,2)+'\n',link=path.join(dir,'node_modules',NAME)
  try {
    const stat=fs.lstatSync(link)
    if(!stat.isSymbolicLink() || fs.realpathSync(link)!==fs.realpathSync(root))throw new Error('Existing personal-memory path is not the requested junction')
  } catch(error){if(error.code!=='ENOENT')throw error}
  return {home:path.resolve(home),profile,dir,file,patch,root,link,original,updated,patchText,beforeHash:digest(original),afterHash:digest(updated),changed:original!==updated}
}
export function installPersonal(options={}) {
  const p=planInstallation(options)
  if(options.dryRun)return {dryRun:true,profile:p.profile,plugin:p.root,disabledBundles:LEGACY,enabledBundle:NAME,changed:p.changed}
  if(!p.changed && fs.existsSync(p.link))return {changed:false,profile:p.profile,plugin:p.root}
  if(digest(fs.readFileSync(p.file,'utf8'))!==p.beforeHash)throw new Error('Profile changed during planning')
  const backup=path.join(p.home,'backups',NAME,new Date().toISOString().replace(/[:.]/g,'-'))
  fs.mkdirSync(backup,{recursive:true})
  fs.writeFileSync(path.join(backup,'package.json'),p.original)
  if(fs.existsSync(p.patch))fs.copyFileSync(p.patch,path.join(backup,'cordis.patch.yml'))
  fs.writeFileSync(path.join(backup,'restore.json'),JSON.stringify({version:1,profile:p.profile,file:p.file,afterHash:p.afterHash,plugin:p.root},null,2))
  fs.mkdirSync(path.dirname(p.link),{recursive:true})
  if(!fs.existsSync(p.link))fs.symlinkSync(p.root,p.link,process.platform==='win32'?'junction':'dir')
  const tmp=p.file+'.personal-memory.tmp'
  try {fs.writeFileSync(tmp,p.updated);fs.renameSync(tmp,p.file)}
  catch(error){fs.writeFileSync(p.file,p.original);throw error}
  return {changed:true,profile:p.profile,plugin:p.root,backup,enabledBundle:NAME,disabledBundles:LEGACY,restartRequired:true}
}
export function restorePersonal(backup) {
  const meta=JSON.parse(fs.readFileSync(path.join(backup,'restore.json'),'utf8'))
  const saved=fs.readFileSync(path.join(backup,'package.json'),'utf8')
  if(meta.version!==1 || path.basename(meta.file)!=='package.json')throw new Error('Invalid backup')
  if(digest(fs.readFileSync(meta.file,'utf8'))!==meta.afterHash)throw new Error('Profile has changed after installation; refusing to overwrite later changes')
  const old=JSON.parse(saved)
  for(const name of LEGACY) {
    if(old.dsh?.profile?.bundles?.includes(name) && !fs.existsSync(path.join(path.dirname(meta.file),'node_modules',name)))throw new Error('旧插件源码已清理；请先从 legacy-code.zip 恢复旧目录和链接，再恢复旧 profile')
  }
  fs.writeFileSync(meta.file,saved)
  return {restored:true,profile:meta.profile,restartRequired:true}
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const args=process.argv.slice(2),options={}
  if(args[0]==='--restore'){console.log(JSON.stringify(restorePersonal(path.resolve(args[1]))));process.exit(0)}
  for(let i=0;i<args.length;i++) {
    if(args[i]==='--dry-run')options.dryRun=true
    else if(args[i]==='--home')options.home=args[++i]
    else if(args[i]==='--profile')options.profile=args[++i]
    else throw new Error('Unknown argument '+args[i])
  }
  console.log(JSON.stringify(installPersonal(options)))
}
