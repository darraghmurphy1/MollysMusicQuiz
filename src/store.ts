import { create } from 'zustand'
import { io, Socket } from 'socket.io-client'
import type { GameState, Player } from '../shared/types'

interface Store { socket:Socket|null; state:GameState|null; assigned:Player|null; connect:()=>void }
const initial:GameState={phase:'lobby',roundIndex:0,questionIndex:0,players:[],buzzWinner:null,timerRemaining:30,timerRunning:false,answerVisible:false,reveal:null,lastAction:'Connecting'}
export const useStore=create<Store>((set,get)=>({
  socket:null,state:initial,assigned:null,
  connect:()=>{ if(get().socket) return; const socket=io({transports:['websocket','polling']}); socket.on('game:state',(state)=>set({state})); socket.on('players:cleared',()=>{localStorage.removeItem('molly-player-id');localStorage.removeItem('molly-player-name');set({assigned:null})}); socket.on('player:assigned',(assigned)=>{set({assigned});localStorage.setItem('molly-player-id',assigned.id);localStorage.setItem('molly-player-name',assigned.name)}); socket.on('connect',()=>{const reconnectId=localStorage.getItem('molly-player-id');if(reconnectId)setTimeout(()=>socket.emit('player:join',{name:localStorage.getItem('molly-player-name')||'Player',reconnectId}),100)}); set({socket}) }
}))
