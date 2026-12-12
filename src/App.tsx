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
  const [playlistStatus,setPlaylistStatus]=useState<{ok:boolean;message:string;trackCount?:number}>({ok:true,message:'No playlist loaded'})
  const [roundTracks,setRoundTracks]=useState<any[][]>([[],[],[],[],[],[]])
  const [lyricSettings,setLyricSettings]=useState<{startMs:number;durationSeconds:number}[]>(() => Array.from({length:20},()=>({startMs:25000,durationSeconds:15})))
  const [connectionEditors,setConnectionEditors]=useState<{question:string;songA:string;songB:string;songC:string;answer:string}[]>(() => Array.from({length:10},()=>({question:'',songA:'',songB:'',songC:'',answer:''})))
  const [songAwards,setSongAwards]=useState<Record<string,boolean>>({})
  const playerRef=useRef<any>(null)
  const clipTimerRef=useRef<any>(null)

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
      if(status.configured&&status.connected)fetch('/api/spotify/playlists').then(r=>r.ok?r.json():null).then(d=>d&&setPlaylists(d.items||[])).catch(()=>{})
      else setPlaylists([])
    }catch{}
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
  const award= (points:number)=>{if(!state?.buzzWinner)return;socket?.emit('quizmaster:action',{type:'score:award',payload:{playerId:state.buzzWinner.player.id,points}})}
  const startQuestion=async()=>{await playClip();send('question:start',{seconds:30})}
  const nextQuestion=async()=>{await pausePlayback();const max=state?.roundIndex===3?20:state?.roundIndex===5?20:state?.roundIndex===4?10:10;setQuestion(q=>Math.min(max,q+1));send('question:next')}
  const reveal=()=>{
    pausePlayback()
    const round=state?.roundIndex||0
    const track=tracks[question-1]
    const connection=connectionEditors[question-1]
    const reveal=round===2
      ?{title:`The year was ${track?.album?.release_date?.slice(0,4)||'revealed after judging'}`,artist:'',year:Number(track?.album?.release_date?.slice(0,4)||0)||undefined,spotifyUri:track?.uri}
      :round===4
        ?{title:connection.answer||'Connection',artist:'',spotifyUri:track?.uri}
        :round===3
          ?{title:'Lyric answer',artist:'Read by the quizmaster',spotifyUri:track?.uri}
          :track?{title:track.name,artist:track.artists?.map((a:any)=>a.name).join(', ')||'',year:track.album?.release_date?.slice(0,4),spotifyUri:track.uri}:{title:'Answer',artist:''}
    send('reveal',{reveal})
  }
  const awardSong=()=>{if(!state?.buzzWinner)return;const key=`${state.roundIndex}-${question}-${state.buzzWinner.player.id}`;setSongAwards(previous=>({...previous,[key]:true}));award(1)}
  const awardArtist=()=>{if(!state?.buzzWinner)return;const key=`${state.roundIndex}-${question}-${state.buzzWinner.player.id}`;if(songAwards[key])award(1)}
  const awardPoints=(points:number)=>award(points)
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
    setPoints(roundIndex===2||roundIndex===4?3:1)
    setQuestion(1)
    setTracks(roundTracks[roundIndex]||[])
    setPlaylistStatus({ok:true,message:roundTracks[roundIndex]?.length?'Playlist loaded':'Select and load this round playlist',trackCount:roundTracks[roundIndex]?.length||0})
    send('round:select',{roundIndex})
  }

  const load=async()=>{
    if(!playlist){setPlaylistStatus({ok:false,message:'Choose a playlist first',trackCount:0});return}
    setPlaylistStatus({ok:true,message:'Loading playlist…'})
    try{
      const r=await fetch(`/api/spotify/playlist/${encodeURIComponent(playlist)}/tracks`)
      const data=await r.json().catch(()=>null)
      if(!r.ok){setPlaylistStatus({ok:false,message:'Playlist could not be loaded',trackCount:0});return}
      const items=Array.isArray(data?.items)?data.items.map((item:any)=>item.track).filter((track:any)=>track?.uri):[]
      if(items.length===0){setPlaylistStatus({ok:false,message:'No playable tracks found',trackCount:0});return}
      setTracks(items)
      setRoundTracks(previous=>previous.map((round,index)=>index===state.roundIndex?items:round))
      setQuestion(1)
      setPlaylistStatus({ok:true,message:'Playlist loaded',trackCount:items.length})
    }catch{setPlaylistStatus({ok:false,message:'Playlist could not be loaded',trackCount:0})}
  }

  const playClip=async()=>{
    const round=state?.roundIndex||0
    if(round===4){
      const editor=connectionEditors[question-1]
      const uris=[editor.songA,editor.songB,editor.songC].filter(Boolean)
      if(uris.length===0){setPlaybackError('Choose three songs in the connection editor');return false}
      try{setPlaybackError('');for(let i=0;i<uris.length;i++){const r=await fetch('/api/spotify/play',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({uri:uris[i],position_ms:0,device_id:deviceId||undefined})});if(!r.ok)throw new Error(await r.text()||'Spotify could not start playback');if(i<uris.length-1)await new Promise(resolve=>setTimeout(resolve,5000))}return true}catch(e:any){setPlaybackError(e.message||'Spotify playback failed');return false}
    }
    const track=tracks[question-1]
    if(!track?.uri){setPlaybackError('Load this round playlist before starting the question');return false}
    const lyric=lyricSettings[question-1]
    const start=round===3?lyric.startMs:clipStartMs
    const duration=round===3?lyric.durationSeconds:clipDurationSeconds
    try{setPlaybackError('');const r=await fetch('/api/spotify/play',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({uri:track.uri,position_ms:start,device_id:deviceId||undefined})});if(!r.ok)throw new Error(await r.text()||'Spotify could not start playback');if(clipTimerRef.current)clearTimeout(clipTimerRef.current);clipTimerRef.current=setTimeout(()=>pausePlayback(),duration*1000);return true}catch(e:any){setPlaybackError(e.message||'Spotify playback failed');return false}
  }
  const pausePlayback=async()=>{try{const r=await fetch('/api/spotify/pause',{method:'POST'});if(!r.ok)throw new Error(await r.text()||'Could not pause Spotify');if(clipTimerRef.current)clearTimeout(clipTimerRef.current);setPlaybackError('')}catch(e:any){setPlaybackError(e.message||'Could not pause Spotify')}}
  const resumePlayback=async()=>{if(playerRef.current){try{await playerRef.current.resume();setPlaybackError('');return}catch{}}await playClip()}

  useEffect(()=>{if(!socket)return;socket.on('playback:pause',pausePlayback);socket.on('playback:resume',resumePlayback);return()=>{socket.off('playback:pause',pausePlayback);socket.off('playback:resume',resumePlayback)}},[socket,tracks,question,clipStartMs,clipDurationSeconds,deviceId])
  useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if(e.target instanceof HTMLInputElement)return;const key=e.key.toLowerCase();if(key===' ')startQuestion();if(key==='n')nextQuestion();if(key==='r')reveal();if(key==='b')send('buzz:reset');if(key==='escape')send('emergency')};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)},[state?.buzzWinner,points])
  const deletePlayers=()=>{if(window.confirm('Delete all joined players and reset their scores?'))send('players:clear')}
  const disconnectSpotify=async()=>{
    try{await fetch('/api/spotify/disconnect',{method:'POST'})}catch{}
    if(playerRef.current){try{playerRef.current.disconnect()}catch{};playerRef.current=null}
    setSpotifyConnected(false)
    setDeviceName('')
    setDeviceId('')
    setPlaylist('')
    setPlaylists([])
    setTracks([])
    setQuestion(1)
    setPlaybackError('')
    setPlaylistStatus({ok:true,message:'No playlist loaded',trackCount:0})
  }
  const reconnectSpotify=()=>{window.location.href='/api/spotify/login?force=1'}

  const currentTrack=tracks[question-1]

  return <main className="quizmaster">
    <header><Logo small/><div className="qm-status"><span className={spotifyConnected?'live':''}/><b>{spotifyConnected?'SPOTIFY CONNECTED':'SPOTIFY NOT CONNECTED'}</b>{spotifyConfigured&&window.location.protocol==='https:'&&!spotifyConnected&&<a href="/api/spotify/login?force=1"> CONNECT SPOTIFY</a>}</div></header>
    <div className="qm-layout">
      <aside className="left-panel">
        <h3>ROUNDS</h3>
        <div className="round-selector">
          {['QUICKFIRE','QUICKFIRE','GUESS THE YEAR','FINISH THE LYRIC','CONNECTIONS','FINAL QUICKFIRE'].map((name,i)=><button key={name+i} className={state?.roundIndex===i?'active':''} onClick={()=>selectRound(i)}><small>ROUND {i+1}</small><b>{name}</b></button>)}
        </div>
        {spotifyConnected&&<><label>PLAYLIST FOR ROUND {state?.roundIndex+1}<select value={playlist} onChange={e=>setPlaylist(e.target.value)}><option value="">Choose playlist</option>{playlists.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label><button className="secondary" onClick={load}>LOAD PLAYLIST</button></>}
        <div className={`playlist-status ${playlistStatus.ok?'success':'failure'}`}><strong>{playlistStatus.message}</strong>{typeof playlistStatus.trackCount==='number'&&<span>{playlistStatus.trackCount} tracks loaded</span>}</div>
        {playbackError&&<div className="playback-error">{playbackError}</div>}
        <h3>PLAYERS</h3><button className="delete-players" disabled={!state?.players.length} onClick={deletePlayers}>DELETE PLAYERS</button>{state?.players.map(p=><div className="qm-player" style={{borderLeft:`5px solid ${colours[p.colour]}`}}><b>{p.name}</b><strong>{p.score}</strong></div>)}
      </aside>
      <section className="console">
        <div className="question-card"><small>CURRENT QUESTION — ROUND {state?.roundIndex+1}</small><h1>{question} / {(state?.roundIndex===3||state?.roundIndex===5)?20:(state?.roundIndex===4)?10:10}</h1><p>{['Quickfire','Quickfire','Guess The Year','Finish The Lyric','Connections','Final Quickfire'][state?.roundIndex||0]}</p></div>

        {(state?.roundIndex===3)&&<div className="round-editor"><b>LYRIC CLIP {question}</b><label>Song<select value={tracks[question-1]?.uri||''} onChange={e=>{const next=[...tracks];next[question-1]=tracks.find(t=>t.uri===e.target.value)||next[question-1];setTracks(next)}}><option value="">Choose song</option>{roundTracks[3]?.map((track:any)=><option value={track.uri} key={track.uri}>{track.name}</option>)}</select></label><label>Start time (seconds)<input type="number" min="0" value={Math.round(lyricSettings[question-1].startMs/1000)} onChange={e=>setLyricSettings(previous=>previous.map((setting,i)=>i===question-1?{...setting,startMs:Math.max(0,Number(e.target.value)||0)*1000}:setting))}/></label><label>Duration (seconds)<input type="number" min="1" value={lyricSettings[question-1].durationSeconds} onChange={e=>setLyricSettings(previous=>previous.map((setting,i)=>i===question-1?{...setting,durationSeconds:Math.max(1,Number(e.target.value)||1)}:setting))}/></label></div>}

        {(state?.roundIndex===4)&&<div className="round-editor"><b>CONNECTION QUESTION {question}</b><label>Question<input value={connectionEditors[question-1].question} onChange={e=>setConnectionEditors(previous=>previous.map((item,i)=>i===question-1?{...item,question:e.target.value}:item))}/></label><label>Song A<select value={connectionEditors[question-1].songA} onChange={e=>setConnectionEditors(previous=>previous.map((item,i)=>i===question-1?{...item,songA:e.target.value}:item))}><option value="">Choose song</option>{roundTracks[4]?.map((track:any)=><option value={track.uri} key={track.uri}>{track.name}</option>)}</select></label><label>Song B<select value={connectionEditors[question-1].songB} onChange={e=>setConnectionEditors(previous=>previous.map((item,i)=>i===question-1?{...item,songB:e.target.value}:item))}><option value="">Choose song</option>{roundTracks[4]?.map((track:any)=><option value={track.uri} key={track.uri}>{track.name}</option>)}</select></label><label>Song C<select value={connectionEditors[question-1].songC} onChange={e=>setConnectionEditors(previous=>previous.map((item,i)=>i===question-1?{...item,songC:e.target.value}:item))}><option value="">Choose song</option>{roundTracks[4]?.map((track:any)=><option value={track.uri} key={track.uri}>{track.name}</option>)}</select></label><label>Connection answer<input value={connectionEditors[question-1].answer} onChange={e=>setConnectionEditors(previous=>previous.map((item,i)=>i===question-1?{...item,answer:e.target.value}:item))}/></label></div>}

        {state?.buzzWinner&&<div className="winning-player" style={{borderColor:colours[state.buzzWinner.player.colour]}}>FIRST BUZZ: <b>{state.buzzWinner.player.name}</b></div>}
        <div className="game-flow">
          <button className="start-question" onClick={startQuestion}>START QUESTION</button>
          {state?.buzzWinner&&<button className="incorrect" onClick={incorrect}>INCORRECT</button>}
          {(state?.roundIndex===0||state?.roundIndex===1)&&<><button className="correct" onClick={awardSong} disabled={!state?.buzzWinner}>+1 SONG</button><button className="correct" onClick={awardArtist} disabled={!state?.buzzWinner||!songAwards[`${state.roundIndex}-${question}-${state.buzzWinner?.player.id}`]}>+1 ARTIST</button><button className="reveal" onClick={reveal}>REVEAL</button></>}
          {state?.roundIndex===2&&<><button className="correct" onClick={()=>awardPoints(3)} disabled={!state?.buzzWinner}>+3</button><button className="correct" onClick={()=>awardPoints(2)} disabled={!state?.buzzWinner}>+2</button><button className="correct" onClick={()=>awardPoints(1)} disabled={!state?.buzzWinner}>+1</button><button className="reveal" onClick={reveal}>REVEAL YEAR</button></>}
          {state?.roundIndex===3&&<><button className="correct" onClick={()=>awardPoints(1)} disabled={!state?.buzzWinner}>CORRECT +1</button><button className="reveal" onClick={reveal}>REVEAL</button></>}
          {state?.roundIndex===4&&<><button className="correct" onClick={()=>awardPoints(3)} disabled={!state?.buzzWinner}>+3</button><button className="correct" onClick={()=>awardPoints(2)} disabled={!state?.buzzWinner}>+2</button><button className="correct" onClick={()=>awardPoints(1)} disabled={!state?.buzzWinner}>+1</button><button className="reveal" onClick={reveal}>REVEAL CONNECTION</button></>}
          {state?.roundIndex===5&&<><button className="correct" onClick={()=>awardPoints(1)} disabled={!state?.buzzWinner}>CORRECT +1</button><button className="reveal" onClick={reveal}>REVEAL</button></>}
          <button className="next" onClick={nextQuestion}>NEXT QUESTION</button>
        </div>
      </section>
    </div>
  </main>
}

export default function App(){const connect=useStore(s=>s.connect);useEffect(()=>connect(),[connect]);const path=window.location.pathname;return <>{path.startsWith('/quizmaster')?<QuizmasterMode/>:path.startsWith('/display')?<DisplayMode/>:<PlayerMode/>}</>}
