import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import QRCode from 'qrcode'
import { useStore } from './store'
import { ROUND_NAMES } from '../shared/types'

declare global {
  interface Window { Spotify?: any; onSpotifyWebPlaybackSDKReady?: () => void }
}

const colours: Record<string,string> = {pink:'#ff2eaa',blue:'#38a8ff',lime:'#baff29',purple:'#a855f7',orange:'#ff9f1c',cyan:'#22d3ee',yellow:'#ffd166',red:'#ff4d6d',white:'#f8fafc',teal:'#2dd4bf'}

function Snow(){return <div className="snow" aria-hidden="true">{Array.from({length:38},(_,i)=><i key={i} style={{left:`${(i*37)%100}%`,animationDelay:`-${(i%12)*.8}s`,animationDuration:`${8+(i%7)}s`}}>✦</i>)}</div>}
function Logo({small=false}:{small?:boolean}){return <motion.div className={small?'logo small':'logo'} initial={{scale:.7,rotate:-3}} animate={{scale:1,rotate:0}}><span>MOLLY'S</span><strong>CHRISTMAS</strong><em>MUSIC EXTRAVAGANZA</em></motion.div>}

function Scoreboard(){const state=useStore(s=>s.state)!;return <div className="scoreboard">{state.players.map((p,i)=><motion.div className="score-card" key={p.id} style={{borderColor:colours[p.colour]}} animate={{scale:[1,1.05,1]}}><small>PLAYER {i+1}</small><b style={{color:colours[p.colour]}}>{p.name}</b><strong>{p.score}</strong><span>PTS</span></motion.div>)}</div>}

function DisplayMode(){const state=useStore(s=>s.state)!;return <main className="display"><Snow/><Logo/><header><div className="round-pill">ROUND {state.roundIndex+1}</div><h1>{ROUND_NAMES[state.roundIndex]||'Ready?'}</h1></header><div className="display-grid"><section className="stage"><div className="equaliser">{Array.from({length:32},(_,i)=><i key={i} style={{height:`${20+(i*23)%70}%`,animationDelay:`-${i*.07}s`}} />)}</div><AnimatePresence mode="wait"><motion.div key={state.buzzWinner?.player.id||state.lastAction} className="buzz-announcement" initial={{scale:.2,opacity:0}} animate={{scale:1,opacity:1}} exit={{opacity:0}}>{state.buzzWinner?<><small>FIRST BUZZ</small><b style={{color:colours[state.buzzWinner.player.colour]}}>{state.buzzWinner.player.name}</b></>:<span>{state.lastAction}</span>}</motion.div></AnimatePresence>{state.answerVisible&&state.reveal&&<motion.div className="answer-card" initial={{y:100,opacity:0}} animate={{y:0,opacity:1}}><small>THE ANSWER</small><b>{state.reveal.title}</b><em>{state.reveal.artist}{state.reveal.year?` • ${state.reveal.year}`:''}</em></motion.div>}</section><aside><div className={`timer ${state.timerRemaining<=10?'danger':''}`}>{state.timerRemaining}</div><Scoreboard/></aside></div></main>}

function PlayerMode(){const {socket,assigned}=useStore();const [name,setName]=useState(localStorage.getItem('molly-player-name')||'');const state=useStore(s=>s.state)!;
useEffect(()=>{const id=localStorage.getItem('molly-player-id');if(id&&name)socket?.emit('player:join',{name,reconnectId:id})},[socket])
const join=()=>{if(!name.trim())return;localStorage.setItem('molly-player-name',name.trim());socket?.emit('player:join',{name:name.trim()})}
const buzz=()=>{if(!assigned||state.buzzWinner)return;socket?.emit('player:buzz',{sentAt:Date.now()})}
const won=state.buzzWinner?.player.id===assigned?.id
const locked=!!state.buzzWinner&&!won
if(!assigned)return <main className="player join"><Logo/><form onSubmit={e=>{e.preventDefault();join()}}><h1>ENTER YOUR NAME</h1><input value={name} onChange={e=>setName(e.target.value)} maxLength={24} placeholder="Player name"/><button>JOIN THE SHOW</button></form></main>
return <main className={`player ${assigned.colour} ${won?'won':locked?'locked':''}`}><header><span className="dot"/>CONNECTED<small>{assigned.name}</small></header><button className="buzz" onPointerDown={buzz} disabled={locked||!!state.buzzWinner}><motion.span whileTap={{scale:.86}}>{won?"YOU'RE IN!":locked?'WAIT':'BUZZ'}</motion.span></button><footer>{assigned.score} PTS <b>#{state.players.findIndex(p=>p.id===assigned.id)+1}</b></footer></main>
}

function QuizmasterMode(){
  const {socket,state}=useStore()
  const [qr,setQr]=useState('')
  const [lanUrl,setLanUrl]=useState('Detecting local network…')
  const [tracks,setTracks]=useState<any[]>([])
  const [playlist,setPlaylist]=useState('')
  const [playlists,setPlaylists]=useState<any[]>([])
  const [question,setQuestion]=useState(1)
  const [points,setPoints]=useState(2)
  const [spotifyConfigured,setSpotifyConfigured]=useState(false)
  const [spotifyConnected,setSpotifyConnected]=useState(false)
  const [deviceName,setDeviceName]=useState('')
  const [deviceId,setDeviceId]=useState('')
  const [playbackError,setPlaybackError]=useState('')
  const [clipStartMs,setClipStartMs]=useState(25000)
  const [clipDurationSeconds,setClipDurationSeconds]=useState(15)
  const [playlistStatus,setPlaylistStatus]=useState<{ok:boolean;message:string;httpStatus?:number;spotifyError?:string;trackCount?:number}>({ok:true,message:'No playlist loaded'})
  const [playlistDebug,setPlaylistDebug]=useState<{selectedId:string;name:string;httpStatus:number|null;responseBody:string;rawItemsLength:number;filteredItemsLength:number;firstItem:any|null}>({selectedId:'',name:'',httpStatus:null,responseBody:'',rawItemsLength:0,filteredItemsLength:0,firstItem:null})
  const [playbackStatus,setPlaybackStatus]=useState<'stopped'|'playing'|'paused'|'unknown'>('unknown')
  const playerRef=useRef<any>(null)
  const clipTimerRef=useRef<any>(null)
  const [spotifyAccountName,setSpotifyAccountName]=useState('')
  const [spotifyScopes,setSpotifyScopes]=useState('')

  useEffect(()=>{
    fetch('/api/network').then(r=>r.json()).then((network:{lanAddress:string|null;baseUrl:string|null})=>{const baseUrl=network.baseUrl||window.location.origin;setLanUrl(`${baseUrl}/player`);return QRCode.toDataURL(`${baseUrl}/player`,{width:360,margin:2})}).then(setQr).catch(()=>{const fallback=`${window.location.origin}/player`;setLanUrl(fallback);QRCode.toDataURL(fallback,{width:360,margin:2}).then(setQr)})
    refreshSpotifyStatus()
  },[])

  const refreshSpotifyStatus=async()=>{
    try{
      const r=await fetch('/api/spotify/status')
      const status=await r.json()
      setSpotifyConfigured(Boolean(status.configured))
      setSpotifyConnected(Boolean(status.connected))
      setSpotifyAccountName(status.accountName||'')
      setSpotifyScopes(status.scopes||'')
      if(status.configured&&status.connected)fetch('/api/spotify/playlists').then(r=>r.ok?r.json():null).then(d=>d&&setPlaylists(d.items||[])).catch(()=>{})
      else setPlaylists([])
    }catch{setSpotifyConfigured(false);setSpotifyConnected(false);setSpotifyAccountName('');setSpotifyScopes('')}
  }

  useEffect(()=>{
    if(!spotifyConnected||window.location.protocol!=='https:')return
    if(!document.getElementById('spotify-sdk')){const script=document.createElement('script');script.id='spotify-sdk';script.src='https://sdk.scdn.co/spotify-player.js';script.async=true;document.body.appendChild(script)}
    const initialise=()=>{if(!window.Spotify||playerRef.current)return;const player=new window.Spotify.Player({name:"Molly's Music Quiz",getOAuthToken:(callback:(token:string)=>void)=>{fetch('/api/spotify/token').then(r=>r.ok?r.json():Promise.reject('Spotify login required')).then(d=>callback(d.accessToken)).catch(()=>setPlaybackError('Spotify authentication token unavailable'))}});playerRef.current=player;player.addListener('ready',({device_id}:{device_id:string})=>{setDeviceId(device_id);setDeviceName("Molly's Music Quiz");setPlaybackError('');fetch('/api/spotify/transfer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({device_id})}).then(r=>{if(!r.ok)throw new Error('Could not transfer playback')}).catch(e=>setPlaybackError(e.message||'Could not transfer playback'))});player.addListener('not_ready',()=>setPlaybackError('Spotify browser device is not ready'));player.addListener('initialization_error',({message}:{message:string})=>setPlaybackError(message));player.addListener('authentication_error',({message}:{message:string})=>setPlaybackError(message));player.addListener('account_error',({message}:{message:string})=>setPlaybackError(message));player.addListener('playback_error',({message}:{message:string})=>setPlaybackError(message));player.connect()}
    window.onSpotifyWebPlaybackSDKReady=initialise
    if(window.Spotify)initialise()
    return()=>{if(playerRef.current){playerRef.current.disconnect();playerRef.current=null}}
  },[spotifyConnected])

  const send=(type:string,payload?:any)=>socket?.emit('quizmaster:action',{type,payload})
  const startQuestion=()=>send('question:start',{seconds:30})
  const nextQuestion=()=>{setQuestion(q=>q+1);send('question:next')}
  const reveal=()=>{const track=tracks[question-1];send('reveal',{reveal:track?{title:track.name,artist:track.artists?.map((a:any)=>a.name).join(', ')||'',year:track.album?.release_date?.slice(0,4),spotifyUri:track.uri}:{title:'Verbal Answer',artist:'Correct answer judged by the quizmaster'}})}
  const correct=()=>send('judgement:correct',{points})
  const incorrect=()=>send('judgement:incorrect')

  const roundConfigs=[
    {points:2,duration:15},
    {points:2,duration:15},
    {points:3,duration:15},
    {points:5,duration:10},
    {points:4,duration:15},
    {points:1,duration:5},
  ]
  const selectRound=(roundIndex:number)=>{
    const config=roundConfigs[roundIndex]
    setPoints(config.points)
    setClipDurationSeconds(config.duration)
    setQuestion(1)
    send('round:select',{roundIndex})
  }

  const load=async()=>{
    const selected=playlists.find(p=>p.id===playlist)
    const selectedName=selected?.name||'Unknown playlist'
    if(!playlist){setPlaylistStatus({ok:false,message:'No playlist selected',spotifyError:'Choose a playlist before loading',trackCount:0});setPlaylistDebug({selectedId:'',name:'',httpStatus:null,responseBody:'',rawItemsLength:0,filteredItemsLength:0,firstItem:null});return}
    setPlaylistStatus({ok:true,message:'Loading playlist…'})
    try{
      const r=await fetch(`/api/spotify/playlist/${encodeURIComponent(playlist)}/tracks`)
      const responseBody=await r.text()
      let data:any=null
      try{data=JSON.parse(responseBody)}catch{data=null}
      const rawItems=Array.isArray(data?.items)?data.items:[]
      const firstItem=rawItems[0]??null
      console.log('[Playlist load diagnostics]',{selectedPlaylistId:playlist,playlistName:selectedName,httpStatus:r.status,responseBody,rawItemsLength:rawItems.length,firstItem})

      if(!r.ok){setPlaylistStatus({ok:false,message:'Playlist loading failed',httpStatus:r.status,spotifyError:data?.error?.message||data?.error||`HTTP ${r.status} ${r.statusText}`,trackCount:tracks.length});setPlaylistDebug({selectedId:playlist,name:selectedName,httpStatus:r.status,responseBody,rawItemsLength:rawItems.length,filteredItemsLength:0,firstItem});return}

      const items=rawItems.map((item:any)=>item.track).filter((track:any)=>track?.uri)
      setPlaylistDebug({selectedId:playlist,name:selectedName,httpStatus:r.status,responseBody,rawItemsLength:rawItems.length,filteredItemsLength:items.length,firstItem})
      console.log('[Playlist load diagnostics after filtering]',{rawItemsLength:rawItems.length,filteredItemsLength:items.length,firstItem})
      if(items.length===0){setPlaylistStatus({ok:false,message:'No playable tracks loaded',httpStatus:r.status,spotifyError:data?.error?.message||'Spotify returned no tracks with a URI',trackCount:tracks.length});return}
      setTracks(items)
      setQuestion(1)
      setPlaylistStatus({ok:true,message:'Playlist loaded successfully',httpStatus:r.status,trackCount:items.length})
    }catch(error:any){setPlaylistStatus({ok:false,message:'Playlist loading failed',spotifyError:error?.message||'Could not reach the Spotify playlist endpoint',trackCount:tracks.length});setPlaylistDebug({selectedId:playlist,name:selectedName,httpStatus:null,responseBody:'',rawItemsLength:0,filteredItemsLength:0,firstItem:null})}
  }

  const playClip=async()=>{const track=tracks[question-1];if(!track?.uri){setPlaybackError('Select and load a playlist track first');return}try{setPlaybackError('');const r=await fetch('/api/spotify/play',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({uri:track.uri,position_ms:clipStartMs,device_id:deviceId||undefined})});if(!r.ok)throw new Error(await r.text()||'Spotify could not start playback');setPlaybackStatus('playing');if(clipTimerRef.current)clearTimeout(clipTimerRef.current);clipTimerRef.current=setTimeout(()=>pausePlayback(),clipDurationSeconds*1000)}catch(e:any){setPlaybackError(e.message||'Spotify playback failed')}}
  const pausePlayback=async()=>{try{const r=await fetch('/api/spotify/pause',{method:'POST'});if(!r.ok)throw new Error(await r.text()||'Could not pause Spotify');setPlaybackStatus('paused');if(clipTimerRef.current)clearTimeout(clipTimerRef.current);setPlaybackError('')}catch(e:any){setPlaybackError(e.message||'Could not pause Spotify')}}
  const stopPlayback=async()=>{try{await fetch('/api/spotify/pause',{method:'POST'});const r=await fetch('/api/spotify/seek',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({position_ms:0,device_id:deviceId||undefined})});if(!r.ok)throw new Error(await r.text()||'Could not stop Spotify');setPlaybackStatus('stopped');if(clipTimerRef.current)clearTimeout(clipTimerRef.current);setPlaybackError('')}catch(e:any){setPlaybackError(e.message||'Could not stop Spotify')}}
  const replayClip=()=>playClip()
  const resumePlayback=async()=>{if(playerRef.current){try{await playerRef.current.resume();setPlaybackError('');return}catch{}}await playClip()}

  useEffect(()=>{if(!socket)return;socket.on('playback:pause',pausePlayback);socket.on('playback:resume',resumePlayback);return()=>{socket.off('playback:pause',pausePlayback);socket.off('playback:resume',resumePlayback)}},[socket,tracks,question,clipStartMs,clipDurationSeconds,deviceId])
  useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if(e.target instanceof HTMLInputElement)return;const key=e.key.toLowerCase();if(key===' ')startQuestion();if(key==='n')nextQuestion();if(key==='r')reveal();if(key==='b')send('buzz:reset');if(key==='escape')send('emergency')};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)},[state?.buzzWinner,points])
  const deletePlayers=()=>{if(window.confirm('Delete all joined players and reset their scores?'))send('players:clear')}
  const disconnectSpotify=async()=>{
    try{await fetch('/api/spotify/disconnect',{method:'POST'})}catch{}
    if(playerRef.current){try{playerRef.current.disconnect()}catch{};playerRef.current=null}
    setSpotifyConnected(false)
    setSpotifyAccountName('')
    setSpotifyScopes('')
    setDeviceName('')
    setDeviceId('')
    setPlaylist('')
    setPlaylists([])
    setTracks([])
    setQuestion(1)
    setPlaybackStatus('unknown')
    setPlaybackError('')
    setPlaylistStatus({ok:true,message:'No playlist loaded',trackCount:0})
    setPlaylistDebug({selectedId:'',name:'',httpStatus:null,responseBody:'',rawItemsLength:0,filteredItemsLength:0,firstItem:null})
  }
  const reconnectSpotify=()=>{window.location.href='/api/spotify/login?force=1'}

  const currentTrack=tracks[question-1]

  return <main className="quizmaster"><header><Logo small/><div className="qm-status spotify-session"><span className={spotifyConnected?'live':''}/><b> SPOTIFY {spotifyConnected?'CONNECTED':'NOT CONNECTED'}</b>{spotifyConnected&&<span className="spotify-account"><br/>Account: {spotifyAccountName||'Unknown'}<br/>Scopes: {spotifyScopes||'None'}</span>}<div className="spotify-session-controls">{spotifyConfigured&&window.location.protocol==='https:'&&!spotifyConnected&&<a href="/api/spotify/login?force=1">CONNECT SPOTIFY</a>}{spotifyConnected&&<><button onClick={reconnectSpotify}>RECONNECT SPOTIFY</button><button className="disconnect" onClick={disconnectSpotify}>DISCONNECT SPOTIFY</button></>}</div></div></header><div className="qm-layout"><aside className="left-panel"><h3>GAME CONTROL</h3>{spotifyConfigured&&spotifyConnected&&window.location.protocol==='https:'?<><label>Spotify playlist<select value={playlist} onChange={e=>setPlaylist(e.target.value)}><option value="">Choose playlist</option>{playlists.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label><button onClick={load} className="secondary">LOAD PLAYLIST</button><div className="playlist-raw-debug"><strong>PLAYLIST RESPONSE DEBUG</strong><span>Selected playlist ID: {playlistDebug.selectedId||'None'}</span><span>Playlist name: {playlistDebug.name||'None'}</span><span>HTTP status: {playlistDebug.httpStatus??'N/A'}</span><span>Raw d.items length: {playlistDebug.rawItemsLength}</span><span>Filtered items length: {playlistDebug.filteredItemsLength}</span><b>Response body</b><pre>{playlistDebug.responseBody||'No response body'}</pre><b>First item</b><pre>{playlistDebug.firstItem?JSON.stringify(playlistDebug.firstItem,null,2):'No first item'}</pre></div><div className={`playlist-status ${playlistStatus.ok?'success':'failure'}`}><strong>{playlistStatus.message}</strong>{typeof playlistStatus.trackCount==='number'&&<span>Tracks loaded: {playlistStatus.trackCount}</span>}<span>HTTP status: {playlistStatus.httpStatus||'N/A'}</span>{playlistStatus.spotifyError&&<span>Spotify error: {playlistStatus.spotifyError}</span>}<div className="current-track"><b>Current track {tracks.length?question+'/'+tracks.length:'0/0'}</b><span>{currentTrack?.name||'No track selected'}</span><code>{currentTrack?.uri||'No Spotify URI'}</code></div></div><div className="spotify-device"><b>{deviceName?'DEVICE: '+deviceName:'DEVICE: Connecting…'}</b><code>{deviceId?'ID: '+deviceId:'Waiting for Spotify device'}</code></div><div className="clip-settings"><label>START MS<input type="number" min="0" value={clipStartMs} onChange={e=>setClipStartMs(Math.max(0,Number(e.target.value)||0))}/></label><label>DURATION SECONDS<input type="number" min="1" max="120" value={clipDurationSeconds} onChange={e=>setClipDurationSeconds(Math.max(1,Number(e.target.value)||1))}/></label></div><div className="spotify-controls"><button onClick={playClip}>▶ PLAY TRACK</button><button onClick={pausePlayback}>⏸ PAUSE</button><button onClick={stopPlayback}>⏹ STOP</button><button onClick={replayClip}>⏮ REPLAY CLIP</button></div>{playbackError&&<div className="playback-error">{playbackError}</div>}</>:<div className="spotify-unavailable"><b>SPOTIFY OPTIONAL</b><span>Spotify integration requires deployment to a secure HTTPS URL.</span></div>}<h3>PLAYERS</h3><button className="delete-players" disabled={!state?.players.length} onClick={deletePlayers}>DELETE PLAYERS</button>{state?.players.map(p=><div className="qm-player" style={{borderLeft:`5px solid ${colours[p.colour]}`}}><b>{p.name}</b><strong>{p.score}</strong></div>)}</aside><section className="console"><div className="round-tabs">{ROUND_NAMES.map((r,i)=><button className={state?.roundIndex===i?'active':''} onClick={()=>selectRound(i)} key={r}>{i+1}</button>)}</div><div className="question-card"><small>TRACK {question} / {tracks.length||10}</small><h1>{currentTrack?.name||ROUND_NAMES[state?.roundIndex||0]}</h1><p>{currentTrack?.artists?.map((a:any)=>a.name).join(', ')||'Load a playlist to begin'}</p></div><label className="points-entry">CORRECT POINTS<input type="number" min="1" max="20" value={points} onChange={e=>setPoints(Math.max(1,Number(e.target.value)||1))}/></label><div className="game-flow"><button className="start-question" onClick={startQuestion}>▶ START QUESTION</button>{state?.buzzWinner&&<div className="winning-player" style={{borderColor:colours[state.buzzWinner.player.colour]}}>WINNER: <b>{state.buzzWinner.player.name}</b></div>}<button className="correct" onClick={correct} disabled={!state?.buzzWinner}>✅ CORRECT (+{points})</button><button className="incorrect" onClick={incorrect} disabled={!state?.buzzWinner}>❌ INCORRECT — UNLOCK REMAINING</button><button className="reveal" onClick={reveal}>👀 REVEAL ANSWER <kbd>R</kbd></button><button className="next" onClick={nextQuestion}>➡️ NEXT TRACK <kbd>N</kbd></button></div><button onClick={()=>send('emergency')} className="danger emergency">EMERGENCY STOP <kbd>ESC</kbd></button></section></div><div className="playback-debug"><h3>PLAYBACK DEBUG</h3><pre>{JSON.stringify({playbackStatus,deviceId,deviceName,tracks,question,clipStartMs,clipDurationSeconds},null,2)}</pre></div></main>
}

export default function App(){const connect=useStore(s=>s.connect);useEffect(()=>connect(),[connect]);const path=window.location.pathname;return <>{path.startsWith('/quizmaster')?<QuizmasterMode/>:path.startsWith('/display')?<DisplayMode/>:<PlayerMode/>}</>}
