import {nodes,switches,pulses,replay,isFinished} from './engine.mjs';
import {restore,save as saveHistory} from './src/store.mjs';
const byId=id=>document.getElementById(id);
const palette={ivory:'#f4eed4',ember:'#f07a60',mint:'#8ad6aa',coral:'#eea8d0'};
let history=[];
try {history=restore(localStorage);} catch {}
let pending=null;
function element(name,attrs={},text=null) {
  const el=document.createElementNS('http://www.w3.org/2000/svg',name);
  for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,String(value));
  if (text!==null) el.textContent=text;
  return el;
}
function button(text,click){const el=document.createElement('button');el.textContent=text;el.onclick=click;return el;}
function render() {
  const state=replay(history).at(-1);
  byId('tick').textContent=`Beat ${state.tick} · phase ${state.tick%3}`;
  const diagram=byId('harbor'); diagram.replaceChildren();
  for(const [id,node] of Object.entries(nodes)) {
    for(const [index,id2] of (node.next||[]).entries()) {
      const target=nodes[id2];
      diagram.append(element('line',{x1:node.x,y1:node.y,x2:target.x,y2:target.y,class:index===(state.switchTo[id]??0)?'directed':'route'}));
    }
  }
  for(const [id,node] of Object.entries(nodes)) {
    diagram.append(element('circle',{cx:node.x,cy:node.y,r:4.5,class:node.terminal?'gate':id===pending?'pending':'station'}));
    diagram.append(element('text',{x:node.x,y:node.y+1.4},id));
    if(node.terminal) diagram.append(element('text',{x:node.x,y:node.y+10,class:'port-name'},node.terminal));
  }
  for(const [id,marker] of Object.entries(state.markers)) {
    if(marker.status!=='active') continue;
    const {x,y}=nodes[marker.node];
    diagram.append(element('circle',{cx:x+4.8,cy:y-3.8,r:2.5,fill:palette[id],class:'pulse'}));
  }
  const controls=byId('switches'); controls.replaceChildren();
  for(const id of switches) {
    const choice=state.switchTo[id];
    const el=button(`${id} → ${nodes[id].next[choice]}`,()=>{pending=pending===id?null:id;render();});
    el.setAttribute('aria-pressed',String(pending===id)); controls.append(el);
  }
  const overview=byId('manifest'); overview.replaceChildren();
  for(const [id,spec] of Object.entries(pulses)) {
    const cell=document.createElement('div');
    const label=document.createElement('strong'); label.textContent=id;label.style.color=palette[id];
    const details=document.createElement('span');details.textContent=`${nodes[spec.gate].terminal} by ${spec.due}`;
    const result=document.createElement('b');result.textContent=state.markers[id].status;
    cell.append(label,details,result);overview.append(cell);
  }
  const won=Object.values(state.markers).every(pulse=>pulse.status==='delivered');
  byId('notes').textContent=won?'Harbor cleared. All pulses delivered.':isFinished(state)?`Run ended. ${state.notes.join(' · ')}`:state.notes.join(' · ');
  byId('advance').disabled=isFinished(state);
  byId('back').disabled=history.length===0;
}
function save(){saveHistory(localStorage,history);render();}
byId('advance').onclick=()=>{history.push(pending);pending=null;save();};
byId('back').onclick=()=>{history.pop();pending=null;save();};
byId('reset').onclick=()=>{history=[];pending=null;save();};
render();
