import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Readable} from 'node:stream'
import test from 'node:test'
import {openHubDb} from '../lib/db.js'
import {WorkspaceManager} from '../lib/workspaces.js'
import {API_PREFIX,createHttpHandler} from '../lib/http.js'

test('brain session move persists ownership and memory projection without moving native history; busy activity is refused',async t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'dsh-session-claims-test-')),db=openHubDb()
  const native=['a','b'].map(id=>{const dir=path.join(home,id);fs.mkdirSync(dir);return {id,path:dir,title:id,sessionIds:id==='a'?['s']:[]}})
  let running=false,activity=[]
  const manager=new WorkspaceManager({db,home,registry:{list:()=>native,get:id=>native.find(n=>n.id===id)},agents:{get:()=>({status:running?'running':'idle'})},activity:async()=>activity,logger:{warn(){}}})
  t.after(async()=>{await manager.close();db.close();assert.ok(path.resolve(home).startsWith(path.resolve(os.tmpdir())+path.sep)&&path.basename(home).startsWith('dsh-session-claims-test-'));fs.rmSync(home,{recursive:true,force:true})})
  await manager.sync()
  const handler=createHttpHandler({db,workspaceManager:manager})
  async function call(method,body){
    const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);Object.assign(req,{method,url:API_PREFIX+'/session-claims',headers:{}})
    let status,json;await handler(req,{writeHead:n=>status=n,end:v=>json=JSON.parse(v)})
    return {status,json}
  }
  const moved=await call('PUT',{sessionId:'s',workspaceId:'b',previousWorkspaceId:'a'})
  assert.equal(moved.status,200);assert.equal(moved.json.claim.workspaceId,'b')
  assert.equal((await call('GET')).json.claims[0].workspaceId,'b')
  assert.equal(JSON.parse(fs.readFileSync(manager.snapshotFile,'utf8')).sessionClaims.s,'b')
  assert.deepEqual(native[0].sessionIds,['s']);assert.deepEqual(native[1].sessionIds,[])
  running=true
  assert.equal((await call('PUT',{sessionId:'s',workspaceId:'a',previousWorkspaceId:'b'})).status,423)
  running=false;activity=['background task']
  assert.equal((await call('PUT',{sessionId:'s',workspaceId:'a',previousWorkspaceId:'b'})).status,423)
  assert.equal((await call('GET')).json.claims[0].workspaceId,'b')
  activity=[]
  assert.equal((await call('PUT',{sessionId:'s',workspaceId:'a',previousWorkspaceId:'b'})).status,200)
})
