import {nodes,switches,pulses,replay,isFinished} from './engine.mjs';
import {restore,save as saveHistory} from './src/store.mjs';
import {planBoth,applyPlan,planMatches} from './src/planner.mjs';
const byId=id=>document.getElementById(id);
const palette={ivory:'#f4eed4',ember:'#f07a60',mint:'#8ad6aa',coral:'#eea8d0'};
let history=[];
try {history=restore(localStorage);} catch {}
let pending=null;
let plans=null;
let activeShift='daily';
let previewIndex=0;
function element(name,attrs={},text=null) {
  const el=document.createElementNS('http://www.w3.org/2000/svg',name);
  for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,String(value));
  if (text!==null) el.textContent=text;
  return el;
}
function button(text,click){const el=document.createElement('button');el.textContent=text;el.onclick=click;return el;}
function createText(text){const p=document.createElement('p');p.textContent=text;return p;}
function phaseText(phases){return phases?.length ? `phase ${phases.join(' or ')}` : 'any phase';}
function recompute(){
  plans=planBoth(history);
  previewIndex=0;
}

function previewShownState(state){
  if(!plans||!plans[activeShift]?.steps?.length) return state;
  return plans[activeShift].steps[Math.min(previewIndex,plans[activeShift].steps.length-1)];
}
function render() {
  const state=replay(history).at(-1);
  const shown=previewShownState(state);
  byId('tick').textContent=previewIndex>0
    ?`Preview beat ${shown.beat} · phase ${shown.beat%3} (live: beat ${state.tick})`
    :`Beat ${state.tick} · phase ${state.tick%3}`;
  const diagram=byId('harbor'); diagram.replaceChildren();
  for(const [id,node] of Object.entries(nodes)) {
    for(const [index,id2] of (node.next||[]).entries()) {
      const target=nodes[id2];
      diagram.append(element('line',{x1:node.x,y1:node.y,x2:target.x,y2:target.y,class:index===(shown.switchTo[id]??0)?'directed':'route'}));
    }
  }
  for(const [id,node] of Object.entries(nodes)) {
    diagram.append(element('circle',{cx:node.x,cy:node.y,r:4.5,class:node.terminal?'gate':id===pending?'pending':'station'}));
    diagram.append(element('text',{x:node.x,y:node.y+1.4},id));
    if(node.terminal) diagram.append(element('text',{x:node.x,y:node.y+10,class:'port-name'},node.terminal));
  }
  for(const [id,marker] of Object.entries(shown.markers)) {
    if(marker.status!=='active') continue;
    const {x,y}=nodes[marker.node];
    diagram.append(element('circle',{cx:x+4.8,cy:y-3.8,r:2.5,fill:palette[id],class:'pulse'}));
  }
  const controls=byId('switches'); controls.replaceChildren();
  for(const id of switches) {
    const choice=shown.switchTo[id];
    const el=button(`${id} → ${nodes[id].next[choice]}`,()=>{pending=pending===id?null:id;previewIndex=0;render();});
    el.setAttribute('aria-pressed',String(pending===id)); controls.append(el);
  }
  const overview=byId('manifest'); overview.replaceChildren();
  for(const [id,spec] of Object.entries(pulses)) {
    const cell=document.createElement('div');
    const label=document.createElement('strong'); label.textContent=id;label.style.color=palette[id];
    const details=document.createElement('span');details.textContent=`${nodes[spec.gate].terminal} by ${spec.due}`;
    const result=document.createElement('b');result.textContent=shown.markers[id].status;
    cell.append(label,details,result);overview.append(cell);
  }
  const won=Object.values(state.markers).every(pulse=>pulse.status==='delivered');
  byId('notes').textContent=previewIndex>0
    ?'Preview only: the live harbor is unchanged until you adopt this plan.'
    :state.notes.length
      ?`${isFinished(state)&&!won?'Run ended. ':''}${state.notes.join(' · ')}`
      :isFinished(state)?'Run ended without delivering every pulse.':'';
  byId('advance').disabled=isFinished(state);
  byId('back').disabled=history.length===0;
  renderPlanner(state);
}
function save(){saveHistory(localStorage,history);render();}
byId('advance').onclick=()=>{history.push(pending);pending=null;recompute();save();};
byId('back').onclick=()=>{history.pop();pending=null;recompute();save();};
byId('reset').onclick=()=>{history=[];pending=null;recompute();save();};
/* ---------- planning panel ---------- */

function arrivalNote(arrival){
  const {id,status,phase,toLabel,actualGate,targetGate,requiredPhases,deadline,pulses:grouped}=arrival;
  if(status==='delivered') return `received by ${actualGate} on phase ${phase}`;
  if(status==='collision') return `${grouped.join(' and ')} collide at ${toLabel} on phase ${phase}`;
  if(status==='closed gate') return `reaches ${actualGate} on phase ${phase}; it opens on ${phaseText(requiredPhases)}`;
  if(status==='wrong gate') return `reaches ${toLabel}, but ${id} needs ${targetGate}`;
  if(status==='late') return `arrives after the beat ${deadline} deadline`;
  return `moves to ${toLabel} on phase ${phase}`;
}

function renderSummaryCard(result){
  const card=document.createElement('div'); card.className=`plan-card${activeShift===result.shift?' is-active':''}`;
  const title=document.createElement('h3'); title.textContent=result.shift==='combined'?'Combined shift':'Daily shift';
  card.append(title);
  const line=document.createElement('p');line.className='plan-line';
  if(result.status==='ok'||result.status==='complete'){
    line.textContent=result.status==='complete'
      ? `Already complete at beat ${result.finishTick}.`
      : `${result.switchCount} switch${result.switchCount===1?'':'es'} · finish beat ${result.finishTick} · ${result.moves.length} beat${result.moves.length===1?'':'s'} left`;
    card.append(line);
    if(result.shift==='combined'){
      const extra=document.createElement('p');extra.className='plan-detail';
      extra.textContent=result.combined.satisfied
        ? `ivory and ember are received together on beat ${result.combined.deliveryBeat}.`
        : 'ivory and ember are not received together in this plan.';
      card.append(extra);
    }
    const moves=document.createElement('p');moves.className='plan-moves';
    moves.textContent=result.status==='complete'?'':`Moves: ${result.toggles.map(t=>`beat ${t.beat} ${t.label}`).join(' · ')||'no further switches'}`;
    card.append(moves);
    const actions=document.createElement('div');actions.className='plan-actions';
    const show=button(activeShift===result.shift?'Showing this preview':'Show preview',()=>{activeShift=result.shift;previewIndex=0;render();});
    show.disabled=result.status==='complete';
    const adoptButton=button('Adopt this plan',()=>adopt(result.shift,result.moves.length));
    adoptButton.disabled=result.status==='complete';
    actions.append(show,adoptButton);card.append(actions);
  } else {
    line.textContent=`No plan. ${result.message}`;
    card.append(line);
    if(result.failure){
      const failure=document.createElement('p');failure.className='plan-failure';
      failure.textContent=`Beat ${result.failure.beat} · ${result.failure.reason}`;
      card.append(failure);
    }
  }
  return card;
}

function renderPreview(result){
  const box=byId('preview');
  box.replaceChildren();
  if(!result){
    box.append(createText('Press "Plan the rest" to compare a daily and a combined schedule.'));
    return;
  }
  if(result.status!=='ok'&&result.status!=='complete'){
    box.append(createText('This shift has no legal continuation here, so there is nothing to step through. Free play, undo and recalculating remain available.'));
    return;
  }
  if(result.status==='complete'||result.steps.length<=1){
    box.append(createText('Nothing left to preview.'));
    return;
  }
  const nav=document.createElement('div');nav.className='preview-nav';
  const head=document.createElement('strong');
  head.textContent=previewIndex===0?'Current position':`Planned beat ${result.steps[previewIndex].beat}`;
  const back=button('Previous beat',()=>{previewIndex=Math.max(0,previewIndex-1);render();});
  back.disabled=previewIndex===0;
  const next=button('Next beat',()=>{previewIndex=Math.min(result.steps.length-1,previewIndex+1);render();});
  next.disabled=previewIndex>=result.steps.length-1;
  const leave=button('Back to current moment',()=>{previewIndex=0;render();});
  nav.append(back,head,next,leave);box.append(nav);
  const step=result.steps[previewIndex];
  const summary=document.createElement('p');summary.className='preview-summary';
  summary.textContent=step.isCurrent
    ? `Beat ${step.beat} · phase ${step.phase} · each pulse is shown where it currently waits.`
    : `Beat ${step.beat} · phase ${step.phase} · ${step.change?`switch ${step.change.label}`:'no switch flipped'}`;
  box.append(summary);
  const table=document.createElement('table');table.className='preview-table';
  const headRow=document.createElement('tr');
  for(const label of ['Pulse','Now at','Receiving gate','Needs gate & phase','State','This beat']) {
    const th=document.createElement('th');th.textContent=label;headRow.append(th);
  }
  table.append(headRow);
  const arrivals=new Map();
  for(const arrival of step.arrivals){
    for(const id of arrival.pulses??[arrival.id]) if(!arrivals.has(id)) arrivals.set(id,arrival);
  }
  for(const [id,pulse] of Object.entries(step.pulses)){
    const row=document.createElement('tr');
    const name=document.createElement('td');name.textContent=id;name.style.color=palette[id];
    const place=document.createElement('td');place.textContent=pulse.locationLabel??'—';
    const gate=document.createElement('td');
    gate.textContent=pulse.receivingGate??'—';
    const needs=document.createElement('td');
    needs.textContent=pulse.requiredPhases?`${pulse.targetGate} · ${phaseText(pulse.requiredPhases)}`:(pulse.targetGate??'—');
    const st=document.createElement('td');st.textContent=pulse.status;
    const beat=document.createElement('td');
    const arrival=arrivals.get(id);
    beat.textContent=arrival?arrivalNote(arrival):'holds';
    row.append(name,place,gate,needs,st,beat);table.append(row);
  }
  box.append(table);
  const gateList=document.createElement('p');gateList.className='preview-gates';
  gateList.textContent=`Gates this beat: ${step.gates.map(gate=>`${gate.name} ${gate.openNow?'open':'closed'} (phase ${gate.opens.join(' or ')})`).join(' · ')}`;
  box.append(gateList);
  const note=document.createElement('p');note.className='preview-note';
  note.textContent=previewIndex===0?'Previewing does not change the live game.':'';
  box.append(note);
  const actions=document.createElement('div');actions.className='plan-actions';
  const label=previewIndex>0?`Adopt first ${previewIndex} beat${previewIndex===1?'':'s'}`:'Adopt this plan';
  const adoptPart=button(label,()=>adopt(result.shift,previewIndex>0?previewIndex:result.moves.length));
  adoptPart.disabled=result.status==='complete';
  actions.append(adoptPart);box.append(actions);
}

function renderPlanner(state){
  const root=byId('planner');
  root.replaceChildren();
  const preview=byId('preview');
  preview.replaceChildren();
  const hint=createText('Preview the whole remaining harbor beat by beat. Nothing is written until you adopt. Free play stays available.');
  hint.className='plan-hint';root.append(hint);
  const actions=document.createElement('div');actions.className='plan-actions';
  const load=button(plans?'Recalculate plans':'Plan the rest',()=>{
    pending=null;
    plans=planBoth(history);previewIndex=0;activeShift=plans.daily.status==='ok'||plans.daily.status==='complete'?'daily':'combined';render();
  });
  actions.append(load);
  if(plans){
    for(const shift of ['daily','combined']){
      const pick=button(shift==='daily'?'Daily shift':'Combined shift',()=>{activeShift=shift;previewIndex=0;render();});
      pick.setAttribute('aria-pressed',String(activeShift===shift));
      pick.disabled=!['ok','complete'].includes(plans[shift].status);
      actions.append(pick);
    }
  }
  root.append(actions);
  if(pending!==null){
    const note=createText(`A manual switch (${pending}) is selected but not committed. Advance the beat or clear the selection before adopting a plan.`);
    note.className='plan-failure';root.append(note);
  }
  if(!plans) return;
  const cards=document.createElement('div');cards.className='plan-cards';
  for(const shift of ['daily','combined']){
    const result=plans[shift];
    const card=renderSummaryCard(result);
    if((result.status==='ok'||result.status==='complete')&&!planMatches(history,result)){
      const stale=createText('This plan no longer matches the live position. Recalculate before adopting.');
      stale.className='plan-failure';card.append(stale);
    }
    cards.append(card);
  }
  root.append(cards);
  const heading=document.createElement('h3');
  heading.textContent=activeShift==='combined'?'Combined shift preview':'Daily shift preview';
  root.append(heading);
  renderPreview(plans[activeShift]);
}

function adopt(shift,count){
  if(pending!==null) return;
  const result=plans?.[shift];
  if(!result||!['ok','complete'].includes(result.status)) return;
  if(!planMatches(history,result)){plans=planBoth(history);render();return;}
  history=applyPlan(history,result,count);
  pending=null;
  plans=planBoth(history);
  activeShift=shift;
  previewIndex=0;
  saveHistory(localStorage,history);
  render();
}

/* ---------- startup ---------- */
// Only real adopted moves persist; an unadopted preview is never restored.
render();
