/** This distribution never fetches or checks out the upstream repository. */
import {readFileSync} from 'node:fs'
const version=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version
const message='个人整合版由本地源码维护；原作者更新不会覆盖此版本，需要时单独评估合并。'
export function getUpdateChecker() {
  return {
    async status(){return {status:'unsupported',localTag:'v'+version,latestTag:null,noteCode:'personal-edition',lastError:{kind:'personal-edition',message},restartRequired:false}},
    async update(){return {ok:false,code:'unsupported',error:message}},
    async badgeUpdate(){return 0}
  }
}
