import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import os from 'node:os'
import type { GameState, Player, PlayerColour } from '../shared/types.js'

const app = express()
app.use(cors())
app.use(express.json())
const httpServer = createServer(app)
const io = new Server(httpServer, { cors: { origin: '*', methods: ['GET','POST'] } })

const MAX_PLAYERS = 10
const colours: PlayerColour[] = ['pink','blue','lime','purple','orange','cyan','yellow','red','white','teal']
const state: GameState = { phase:'lobby', roundIndex:0, questionIndex:0, players:[], buzzWinner:null, timerRemaining:30, timerRunning:false, answerVisible:false, reveal:null, lastAction:'Waiting for players' }
const playersBySocket = new Map<string,string>()
const buzzLocks = new Set<string>()
let timerHandle: NodeJS.Timeout | undefined
let spotifyTokens: { accessToken:string; refreshToken:string; expiresAt:number } | null = null
let grantedSpotifyScopes = ''
let spotifyAccountName = ''
let spotifyUserId = ''
let playbackTokenFingerprint = ''

const saveState = () => fs.writeFileSync(path.join(process.cwd(),'game-state.json'), JSON.stringify(state,null,2))
try { Object.assign(state, JSON.parse(fs.readFileSync(path.join(process.cwd(),'game-state.json'),'utf8'))) } catch {}

const broadcast = () => io.emit('game:state', state)
const getPlayer = (socketId:string) => state.players.find(p => p.id === playersBySocket.get(socketId))

io.on('connection', socket => {
  socket.emit('game:state', state)

  socket.on('player:join', ({name, reconnectId}:{name:string; reconnectId?:string}) => {
    const cleanName = name.trim().slice(0,24)
    if (!cleanName) return
    const existing = reconnectId ? state.players.find(p => p.id === reconnectId) : undefined
    if (existing) { playersBySocket.set(socket.id, existing.id); socket.emit('player:assigned', existing); broadcast(); return }
    if (state.players.length >= MAX_PLAYERS) { socket.emit('player:error','All ten player places are full'); return }
    const player: Player = { id:crypto.randomUUID(), name:cleanName, colour:colours[state.players.length], score:0, roundScore:0, buzzes:0, correct:0, answers:0 }
    state.players.push(player); playersBySocket.set(socket.id,player.id); socket.emit('player:assigned',player); state.lastAction=`${player.name} joined the show`; broadcast()
  })

  socket.on('player:buzz', ({sentAt}:{sentAt:number}) => {
    const player = getPlayer(socket.id)
    if (!player || state.phase !== 'round' || state.buzzWinner || buzzLocks.has(player.id)) return
    const receivedAt = Date.now()
    buzzLocks.add(player.id); player.buzzes++
    clearInterval(timerHandle)
    state.timerRunning=false
    state.buzzWinner = { player, timestamp:sentAt, latency:receivedAt-sentAt }
    state.lastAction=`${player.name} buzzed first!`
    io.emit('buzz:winner', state.buzzWinner); io.emit('playback:pause'); broadcast()
  })

  socket.on('quizmaster:action', (action:{type:string; payload?:any}) => {
    if (action.type === 'round:start') { state.phase='round'; state.roundIndex=typeof action.payload?.round==='number'?action.payload.round:state.roundIndex; state.questionIndex=0; state.answerVisible=false; state.buzzWinner=null; buzzLocks.clear(); state.lastAction='Round started' }
    if (action.type === 'round:next') { state.questionIndex++; state.answerVisible=false; state.reveal=null; state.buzzWinner=null; buzzLocks.clear(); state.lastAction='Next question' }
    if (action.type === 'round:previous') { state.questionIndex=Math.max(0,state.questionIndex-1); state.answerVisible=false; state.reveal=null; buzzLocks.clear(); state.lastAction='Previous question' }
    if (action.type === 'reveal') { const reveal=action.payload?.reveal; if (reveal && typeof reveal.title==='string' && reveal.title.trim()) { state.answerVisible=true; state.phase='revealed'; state.reveal={title:reveal.title.trim(),artist:typeof reveal.artist==='string'?reveal.artist:'',year:reveal.year,spotifyUri:reveal.spotifyUri}; state.lastAction='Answer revealed' } else { state.answerVisible=false; state.lastAction='No reveal answer metadata available' } }
    if (action.type === 'buzz:reset') { state.buzzWinner=null; buzzLocks.clear(); state.lastAction='Buzzers reset' }
    if (action.type === 'score:award') { const p=state.players.find(x=>x.id===action.payload?.playerId); if(p){p.score+=action.payload?.points??0;p.roundScore+=action.payload?.points??0;p.correct++;p.answers++;state.lastAction=`${p.name} awarded ${action.payload?.points??0} points`} }
    if (action.type === 'score:deduct') { const p=state.players.find(x=>x.id===action.payload?.playerId); if(p){p.score-=action.payload?.points??0;p.roundScore-=action.payload?.points??0;p.answers++;state.lastAction=`${p.name} lost ${action.payload?.points??0} points`} }
    if (action.type === 'timer:start') { state.timerRunning=true; clearInterval(timerHandle); timerHandle=setInterval(()=>{ if(state.timerRemaining<=0){state.timerRunning=false;clearInterval(timerHandle);broadcast();return} state.timerRemaining--; broadcast()},1000) }
    if (action.type === 'timer:pause') { state.timerRunning=false; clearInterval(timerHandle) }
    if (action.type === 'timer:reset') { clearInterval(timerHandle); state.timerRunning=false; state.timerRemaining=action.payload?.seconds??30 }
    if (action.type === 'emergency') { clearInterval(timerHandle); state.timerRunning=false; state.buzzWinner=null; buzzLocks.clear(); state.answerVisible=false; state.phase='lobby'; state.lastAction='Emergency stop' }
    if (action.type === 'round:select') { state.roundIndex=action.payload?.roundIndex??0; state.lastAction=`Round ${state.roundIndex+1} selected`; }
    if (action.type === 'question:start') {
      clearInterval(timerHandle)
      state.phase='round'; state.answerVisible=false; state.reveal=null; state.buzzWinner=null; buzzLocks.clear(); state.timerRemaining=action.payload?.seconds??30; state.timerRunning=true
      timerHandle=setInterval(()=>{if(state.timerRemaining<=0){state.timerRunning=false;clearInterval(timerHandle);broadcast();return}state.timerRemaining--;broadcast()},1000)
      state.lastAction='Question active — buzzers unlocked'
    }
    if (action.type === 'judgement:correct') {
      if (state.buzzWinner) { const p=state.buzzWinner.player; const points=Number(action.payload?.points)||0; p.score+=points; p.roundScore+=points; p.correct++; p.answers++; state.lastAction=`${p.name} answered correctly — ${points} points awarded` }
    }
    if (action.type === 'judgement:incorrect') {
      state.buzzWinner=null; buzzLocks.clear(); state.phase='round'; state.lastAction='Incorrect — remaining buzzers unlocked'; io.emit('playback:resume')
      if (state.timerRemaining>0 && !state.timerRunning) { state.timerRunning=true; clearInterval(timerHandle); timerHandle=setInterval(()=>{if(state.timerRemaining<=0){state.timerRunning=false;clearInterval(timerHandle);broadcast();return}state.timerRemaining--;broadcast()},1000) }
    }
    if (action.type === 'question:next') { state.questionIndex++; state.phase='lobby'; state.answerVisible=false; state.reveal=null; state.buzzWinner=null; buzzLocks.clear(); clearInterval(timerHandle); state.timerRunning=false; state.timerRemaining=30; state.lastAction='Ready for next question' }
    if (action.type === 'players:clear') {
      clearInterval(timerHandle)
      state.players=[]; state.buzzWinner=null; buzzLocks.clear(); playersBySocket.clear(); state.timerRunning=false; state.answerVisible=false; state.reveal=null; state.phase='lobby'; state.lastAction='All players deleted'
      io.emit('players:cleared')
    }
    saveState(); broadcast()
  })

  socket.on('disconnect',()=>{ /* reconnect by reconnectId from client */ })
})

const getLanAddress = (): string | null => {
  const candidates: string[] = []
  for (const interfaces of Object.values(os.networkInterfaces())) {
    for (const address of interfaces || []) {
      if (address.family === 'IPv4' && !address.internal) candidates.push(address.address)
    }
  }
  return candidates.find(address => address.startsWith('192.168.'))
    || candidates.find(address => address.startsWith('10.'))
    || candidates.find(address => /^172\.(1[6-9]|2\d|3[01])\./.test(address))
    || candidates[0]
    || null
}

app.get('/api/health', (_req,res)=>res.json({ok:true,players:state.players.length,spotify:!!spotifyTokens}))
app.get('/api/network', (req,res)=>{
  const lanAddress = getLanAddress()
  const configuredBaseUrl = process.env.PUBLIC_BASE_URL?.trim()
  let baseUrl = configuredBaseUrl

  if (!baseUrl || /^https?:\/\/localhost/i.test(baseUrl) || /^https?:\/\/127\.0\.0\.1/i.test(baseUrl)) {
    const requestHost = req.get('host') || ''
    const portMatch = requestHost.match(/:(\d+)$/)
    const port = portMatch?.[1]
    const protocol = req.protocol === 'https' ? 'https' : 'http'

    if (lanAddress) baseUrl = port ? `${protocol}://${lanAddress}:${port}` : `${protocol}://${lanAddress}`
  }

  res.json({lanAddress,baseUrl:baseUrl || null})
})

app.get('/api/spotify/login',(req,res)=>{
  const clientId=process.env.SPOTIFY_CLIENT_ID
  if(!clientId) return res.status(500).json({error:'SPOTIFY_CLIENT_ID is not configured'})
  const scopes=['streaming','user-read-email','user-read-private','playlist-read-private','playlist-read-collaborative','user-modify-playback-state','user-read-playback-state']
  console.log('[Spotify TEMP] OAuth scopes requested:', scopes.join(' '))
  const params=new URLSearchParams({response_type:'code',client_id:clientId,scope:scopes.join(' '),redirect_uri:process.env.SPOTIFY_REDIRECT_URI||'http://localhost:3001/api/spotify/callback',show_dialog:req.query.force==='1'?'true':'true'})
  res.redirect(`https://accounts.spotify.com/authorize?${params}`)
})

app.get('/api/spotify/callback',async(req,res)=>{
  const code=typeof req.query.code==='string'?req.query.code:''
  if(!code) return res.redirect('/quizmaster')
  const body=new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:process.env.SPOTIFY_REDIRECT_URI||'http://localhost:3001/api/spotify/callback'})
  const auth=Buffer.from(`${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`).toString('base64')
  const response=await fetch('https://accounts.spotify.com/api/token',{method:'POST',headers:{Authorization:`Basic ${auth}`,'Content-Type':'application/x-www-form-urlencoded'},body})
  const data=await response.json() as any
  console.log('[Spotify TEMP] Token response status:', response.status)
  console.log('[Spotify TEMP] Granted scopes:', data.scope || '(none returned)')
  grantedSpotifyScopes=typeof data.scope==='string'?data.scope:''
  if(data.access_token){
    spotifyTokens={accessToken:data.access_token,refreshToken:data.refresh_token,expiresAt:Date.now()+data.expires_in*1000}
    try{const accountResponse=await fetch('https://api.spotify.com/v1/me',{headers:{Authorization:`Bearer ${spotifyTokens.accessToken}`}});const account=await accountResponse.json() as any;if(accountResponse.ok){spotifyAccountName=account.display_name||account.id||'';spotifyUserId=account.id||''}}catch{spotifyAccountName='';spotifyUserId='' }
    res.redirect('/quizmaster?spotify=connected')
  } else {console.log('[Spotify TEMP] Token exchange full response:', JSON.stringify(data));res.redirect('/quizmaster?spotify=error')}
})

app.get('/api/spotify/playlists',async(_req,res)=>{
  if(!spotifyTokens) return res.status(401).json({error:'Spotify login required'})
  const endpoint='https://api.spotify.com/v1/me/playlists?limit=50'
  const response=await fetch(endpoint,{headers:{Authorization:`Bearer ${spotifyTokens.accessToken}`}})
  const bodyText=await response.text()
  console.log('[Spotify TEMP] /me/playlists endpoint:', endpoint)
  console.log('[Spotify TEMP] /me/playlists response status:', response.status)
  console.log('[Spotify TEMP] /me/playlists full response:', bodyText)
  let body:any
  try{body=JSON.parse(bodyText)}catch{body={raw:bodyText}}
  res.status(response.status).json(body)
})

app.get('/api/spotify/playlist/:id/tracks',async(req,res)=>{
  if(!spotifyTokens) return res.status(401).json({error:'Spotify login required'})
  const playlistId=encodeURIComponent(req.params.id)
  const bearerHeaders={Authorization:`Bearer ${spotifyTokens.accessToken}`,Accept:'application/json'}
  const redactedHeaders={Authorization:'Bearer <redacted>',Accept:'application/json'}

  const accountResponse=await fetch('https://api.spotify.com/v1/me',{headers:bearerHeaders})
  const accountBodyText=await accountResponse.text()
  let accountBody:any=null
  try{accountBody=JSON.parse(accountBodyText)}catch{accountBody={raw:accountBodyText}}
  if(accountResponse.ok)spotifyUserId=accountBody.id||spotifyUserId
  console.log('[Spotify TEMP] Spotify user ID:', spotifyUserId||'(missing)')
  console.log('[Spotify TEMP] /v1/me response status:', accountResponse.status)
  console.log('[Spotify TEMP] /v1/me full response:', accountBodyText)
  console.log('[Spotify TEMP] /v1/me request headers:', redactedHeaders)

  const metadataEndpoint=`https://api.spotify.com/v1/playlists/${playlistId}?fields=id,name,owner(id,display_name),public,collaborative,tracks(total),snapshot_id`
  const metadataResponse=await fetch(metadataEndpoint,{headers:bearerHeaders})
  const metadataBodyText=await metadataResponse.text()
  console.log('[Spotify TEMP] Playlist metadata endpoint:', metadataEndpoint)
  console.log('[Spotify TEMP] Playlist metadata request headers:', redactedHeaders)
  console.log('[Spotify TEMP] Playlist metadata status:', metadataResponse.status)
  console.log('[Spotify TEMP] Playlist metadata full response:', metadataBodyText)

  const endpoint=`https://api.spotify.com/v1/playlists/${playlistId}/tracks?limit=100&offset=0`
  const trackRequestHeaders={Authorization:`Bearer ${spotifyTokens.accessToken}`,Accept:'application/json'}
  const response=await fetch(endpoint,{headers:trackRequestHeaders})
  const bodyText=await response.text()
  console.log('[Spotify TEMP] Granted scopes at track request:', grantedSpotifyScopes || '(not recorded)')
  console.log('[Spotify TEMP] Spotify user ID at track request:', spotifyUserId||'(missing)')
  console.log('[Spotify TEMP] Playlist tracks exact URL:', endpoint)
  console.log('[Spotify TEMP] Playlist tracks request headers:', redactedHeaders)
  console.log('[Spotify TEMP] Playlist tracks response status:', response.status)
  console.log('[Spotify TEMP] Playlist tracks full Spotify error response:', bodyText)
  console.log('[Spotify TEMP] Playlist token fingerprint:', spotifyTokenFingerprint(spotifyTokens.accessToken))
  console.log('[Spotify TEMP] Playback token fingerprint:', playbackTokenFingerprint||'(no playback request recorded)')
  console.log('[Spotify TEMP] Playlist/playback token differs:', playbackTokenFingerprint?(spotifyTokenFingerprint(spotifyTokens.accessToken)!==playbackTokenFingerprint):'(not comparable)')
  let body:any
  try{body=JSON.parse(bodyText)}catch{body={raw:bodyText}}
  res.status(response.status).json(body)
})

app.get('/api/spotify/token',(req,res)=>{if(!spotifyTokens||Date.now()>=spotifyTokens.expiresAt)return res.status(401).json({error:'Spotify login required'});res.json({accessToken:spotifyTokens.accessToken})})
app.post('/api/spotify/play',async(req,res)=>{if(!spotifyTokens)return res.status(401).json({error:'Spotify login required'});playbackTokenFingerprint=spotifyTokenFingerprint(spotifyTokens.accessToken);console.log('[Spotify TEMP] Playback request token fingerprint:', playbackTokenFingerprint);const {uri,position_ms=0,device_id}=req.body||{};if(!uri)return res.status(400).json({error:'Spotify URI required'});const url=device_id?`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(device_id)}`:'https://api.spotify.com/v1/me/player/play';const response=await fetch(url,{method:'PUT',headers:{Authorization:`Bearer ${spotifyTokens.accessToken}`,'Content-Type':'application/json'},body:JSON.stringify({uris:[uri],position_ms:Number(position_ms)||0})});res.status(response.status).send(response.status===204?'':await response.text())})
app.post('/api/spotify/pause',async(_req,res)=>{if(!spotifyTokens)return res.status(401).json({error:'Spotify login required'});const response=await fetch('https://api.spotify.com/v1/me/player/pause',{method:'PUT',headers:{Authorization:`Bearer ${spotifyTokens.accessToken}`}});res.status(response.status).send(response.status===204?'':await response.text())})
app.post('/api/spotify/transfer',async(req,res)=>{if(!spotifyTokens)return res.status(401).json({error:'Spotify login required'});const {device_id}=req.body||{};if(!device_id)return res.status(400).json({error:'Device ID required'});const response=await fetch('https://api.spotify.com/v1/me/player',{method:'PUT',headers:{Authorization:`Bearer ${spotifyTokens.accessToken}`,'Content-Type':'application/json'},body:JSON.stringify({device_ids:[device_id],play:false})});res.status(response.status).send(response.status===204?'':await response.text())})
app.post('/api/spotify/seek',async(req,res)=>{if(!spotifyTokens)return res.status(401).json({error:'Spotify login required'});const position=Math.max(0,Number(req.body?.position_ms)||0);const deviceId=req.body?.device_id?`&device_id=${encodeURIComponent(req.body.device_id)}`:'';const response=await fetch(`https://api.spotify.com/v1/me/player/seek?position_ms=${position}${deviceId}`,{method:'PUT',headers:{Authorization:`Bearer ${spotifyTokens.accessToken}`}});res.status(response.status).send(response.status===204?'':await response.text())})
app.post('/api/spotify/disconnect',(_req,res)=>{
  spotifyTokens=null
  grantedSpotifyScopes=''
  spotifyAccountName=''
  spotifyUserId=''
  playbackTokenFingerprint=''
  res.json({configured:Boolean(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET),connected:false,accountName:'',scopes:''})
})

app.get('/api/spotify/status',(_req,res)=>{
  const configured=Boolean(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET)
  res.json({configured,connected:Boolean(spotifyTokens),accountName:spotifyAccountName,scopes:grantedSpotifyScopes})
})

const __dirname=path.dirname(fileURLToPath(import.meta.url))
const dist=path.resolve(__dirname,'../dist')
if(fs.existsSync(dist)){app.use(express.static(dist));app.use((req,res,next)=>{if(req.method==='GET'&&!req.path.startsWith('/api')&&!req.path.startsWith('/socket.io'))res.sendFile(path.join(dist,'index.html'));else next()})}

const port=Number(process.env.PORT||3001)
httpServer.listen(port,'0.0.0.0',()=>console.log(`Molly's Music Quiz listening on http://0.0.0.0:${port}`))

const spotifyTokenFingerprint = (token:string) => crypto.createHash('sha256').update(token).digest('hex').slice(0,12)

app.get('/api/spotify/playlist/:id/raw',async(req,res)=>{
  if(!spotifyTokens) return res.status(401).json({error:'Spotify login required'})
  const playlistId=encodeURIComponent(req.params.id)
  const endpoint=`https://api.spotify.com/v1/playlists/${playlistId}`
  const response=await fetch(endpoint,{headers:{Authorization:`Bearer ${spotifyTokens.accessToken}`,Accept:'application/json'}})
  const bodyText=await response.text()
  let body:any
  try{body=JSON.parse(bodyText)}catch{body={raw:bodyText}}

  const tracksTotal=body?.tracks?.total
  const items=Array.isArray(body?.tracks?.items)?body.tracks.items:Array.isArray(body?.items)?body.items:[]
  const firstThree=items.slice(0,3).map((item:any)=>({
    itemType:item?.track?.type||item?.episode?.type||item?.item?.type||null,
    uri:item?.track?.uri||item?.episode?.uri||item?.item?.uri||item?.uri||null,
    isLocal:item?.is_local??null,
    trackName:item?.track?.name||item?.item?.name||null,
    episodeName:item?.episode?.name||null
  }))

  console.log('[Spotify RAW playlist] endpoint:',endpoint)
  console.log('[Spotify RAW playlist] status:',response.status)
  console.log('[Spotify RAW playlist] tracks.total:',tracksTotal??'(missing)')
  console.log('[Spotify RAW playlist] first 3 items:',JSON.stringify(firstThree))
  console.log('[Spotify RAW playlist] full response:',bodyText)

  res.status(response.status).json(body)
})
