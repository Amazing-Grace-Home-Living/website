import { MODULES as M, EXAM, ORDER } from './content.js';
import { KEY, CATALOG, MATCH, load, balance, gradeQuiz, gradeExam, finishGame, buy } from './engine.js';
import { awardBonus, readBonus } from '../../src/game/learning/bonus-store.js';
const board=document.querySelector('#board'), status=document.querySelector('#status'), wallet=document.querySelector('#wallet');
const nav=document.querySelector('#nav');
let storage;
try{storage=window.localStorage;}catch{}
let state=load(storage), view='guide', current=null;
const transferID='study-quest-defense-pass-v1';
const html=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(label,cmd,data='',extra='')=>'<button type="button" data-command="'+cmd+'" data-value="'+html(data)+'" '+extra+'>'+html(label)+'</button>';
const heading=(label,desc='')=>'<h2 tabindex="-1">'+html(label)+'</h2>'+(desc?'<p class="note">'+html(desc)+'</p>':'');
const persist=next=>{ if(!storage) throw Error('Enable browser storage to save Study Points.');try{storage.setItem(KEY,JSON.stringify(next));}catch{throw Error('This browser could not save progress. No points were changed.');}state=next; };
const currentSave=()=>load(storage);
function syncPass(){
 if(!storage||!state.inventory.includes('defense')) return false;
 const b=readBonus(storage);
 if(b.awards.includes(transferID)) return true;
 if(b.credits>4950) return false;
 return awardBonus(transferID,50,storage).awards.includes(transferID);
}
function paint(body,message=''){
 board.innerHTML=body;
 nav.querySelectorAll('button').forEach(b=>b.setAttribute('aria-current',String(b.dataset.view===view)));
 wallet.textContent=balance(state)+' Study Points';
 status.textContent=message;
}
function show(name, focus=true){
 state=currentSave();
 view=name; current=null;
 const passReady=syncPass();
 if(name==='guide'){
  paint(heading('Exam study guide','Start with the reading, explain it in your own words, then try the topic quiz.')+
    '<div class="grid">'+M.map((m,i)=>'<article class="tile"><p class="eyebrow">LESSON '+(i+1)+'</p><h3>'+html(m.title)+'</h3><small>'+html(m.reading)+'</small><p>'+html(m.guide)+'</p><p><strong>Reflect:</strong> '+html(m.reflect)+'</p>'+btn('Try this quiz','quiz',i)+'</article>').join('')+'</div>'+btn('Print study guide','print'));
 }else if(name==='quiz'){
  paint(heading('Topic quizzes','Get instant feedback. The first correct answer earns 10 points; retries are free.')+
    '<div class="grid">'+M.map((m,i)=>'<article class="tile"><h3>'+html(m.title)+'</h3><p>'+m.quiz.filter((_,j)=>state.awards.includes('quiz:'+i+':'+j)).length+' of '+m.quiz.length+' mastered</p>'+btn('Start quiz','quiz',i)+'</article>').join('')+'</div>');
 }else if(name==='games'){
  paint(heading('Minigames','Each game awards 25 points the first time you complete it.')+'<div class="grid"><article class="tile"><h3>Verse Match</h3><p>Connect each clue to its passage.</p>'+btn('Play Verse Match','match')+'</article><article class="tile"><h3>Story Sequence</h3><p>Put three scenes in order in each of three rounds.</p>'+btn('Play Story Sequence','order')+'</article></div>');
 }else if(name==='exam'){
  paint(heading('Practice test','A 12-question Bible study practice exam, not an official credential. No timer and no hints during the attempt. Pass with 9 correct.')+
    '<div class="panel"><p>'+(state.attempts?'Best score: '+state.best+' / '+EXAM.length+' · Attempts: '+state.attempts:'No attempts yet.')+'</p><p>Your first pass earns 60 Study Points. Review explanations after submitting.</p>'+btn('Start practice test','exam','', 'class="primary"')+'</div>');
 }else if(name==='shops'){
  paint(heading('Shops & markets','Trade Study Points for collectibles or a pack you can use in another game.')+'<div class="shops">'+['Point Store','Town Market','Super Duper Malls'].map(section=>'<section><h3>'+section+'</h3><div class="grid">'+CATALOG.filter(i=>i.section===section).map(i=>'<article class="tile"><span class="icon" aria-hidden="true">'+i.icon+'</span><h3>'+html(i.name)+'</h3><p>'+html(i.note)+'</p>'+btn(state.inventory.includes(i.id)?'Owned':balance(state)<i.cost?i.cost+' points · need '+(i.cost-balance(state)):'Buy · '+i.cost+' points','buy',i.id,(state.inventory.includes(i.id)||balance(state)<i.cost)?'disabled':'')+'</article>').join('')+'</div></section>').join('')+'</div>');
 }else if(name==='pack'){
  paint(heading('Your inventory','Collectibles stay on this browser. The Supply Pass adds credits to Matrix Defense on this same website.')+
   '<div class="grid">'+(CATALOG.filter(i=>state.inventory.includes(i.id)).map(i=>'<article class="tile"><span class="icon" aria-hidden="true">'+i.icon+'</span><h3>'+html(i.name)+'</h3><p>'+html(i.credits?(passReady?'Credits sent. Open Matrix Defense and choose Use Signal Bonus or start Wave 1. Opening the board alone won’t spend them.':'The credit reserve is full or unavailable. Return here after starting a Matrix Defense mission to try again.'):i.note)+'</p>'+(i.credits?'<a href="/src/game/tower-defense/">Open Matrix Defense</a>':'')+'</article>').join('')||'<p>No items yet. Complete a challenge, then visit the shops.</p>')+'</div>');
 }
 if(focus) board.querySelector('h2')?.focus();
}
function quiz(m,j=0){
 view='quiz';current={kind:'quiz',m,j};
 const q=M[m].quiz[j];
 paint(heading(M[m].title,'Question '+(j+1)+' of '+M[m].quiz.length)+'<div class="panel"><h3>'+html(q[0])+'</h3><div class="stack">'+q[1].map((x,i)=>btn(x,'answer',i)).join('')+'</div></div>');
 board.querySelector('h2').focus();
}
const radio=(text,i,j)=>'<label class="choice"><input required type="radio" name="q'+i+'" value="'+j+'">'+html(text)+'</label>';
const form=(body,submit)=>'<form id="play">'+body+'<button class="primary" type="submit">'+submit+'</button></form>';
function startExam(){
 current={kind:'exam'};
 paint(heading('Practice test','Answer all 12 questions before submitting.')+form(EXAM.map((q,i)=>'<fieldset><legend>'+(i+1)+'. '+html(q[1])+'</legend>'+q[2].map((x,j)=>radio(x,i,j)).join('')+'</fieldset>').join(''),'Submit test'));
 board.querySelector('h2').focus();
}
function rotate(a,n){return a.slice(n).concat(a.slice(0,n));}
function startMini(kind){
 current={kind};
 if(kind==='match'){
  const options=rotate(MATCH.map(([passage],i)=>[i,passage]),2);
  paint(heading('Verse Match','Choose the passage that fits each clue.')+
   form(MATCH.map(([,clue],i)=>'<div class="tile"><label for="match'+i+'">'+html(clue)+'</label><select id="match'+i+'" required name="m'+i+'"><option value="">Choose a passage</option>'+options.map(([j,p])=>'<option value="'+j+'">'+html(p)+'</option>').join('')+'</select></div>').join(''),'Check matches'));
 }else{
  paint(heading('Story Sequence','Choose the first, second, and third events in each scene.')+
   form(ORDER.map((round,i)=>'<fieldset><legend>Scene '+(i+1)+'</legend>'+round.map((_,j)=>'<label for="s'+i+j+'">Step '+(j+1)+'</label><select name="s'+i+j+'" id="s'+i+j+'" required><option value="">Choose an event</option>'+rotate(round.map((v,k)=>[k,v]),1+i%2).map(([k,v])=>'<option value="'+k+'">'+html(v)+'</option>').join('')+'</select>').join('')+'</fieldset>').join(''),'Check sequences'));
 }
 board.querySelector('h2').focus();
}
nav.addEventListener('click',e=>{const button=e.target.closest('button[data-view]');if(button)show(button.dataset.view);});
board.addEventListener('click',e=>{
 const b=e.target.closest('button[data-command]');if(!b)return;
 const c=b.dataset.command,v=b.dataset.value;
 try{
  if(c==='quiz') quiz(Number(v));
  if(c==='next'){const [m,j]=v.split(':').map(Number);quiz(m,j);}
  if(c==='view')show(v);
  if(c==='print')window.print();
  if(c==='exam')startExam();
  if(c==='match'||c==='order')startMini(c);
  if(c==='buy'){
   state=currentSave();
   if(v==='defense'&&readBonus(storage).credits>4950&&!readBonus(storage).awards.includes(transferID))throw Error('Use some Matrix Defense credits before buying this pass.');
   persist(buy(state,v));show('pack');
   status.textContent=CATALOG.find(i=>i.id===v).name+' added to inventory.';
  }
  if(c==='answer'&&current?.kind==='quiz'){
   const {m,j}=current; const q=M[m].quiz[j];
   const r=gradeQuiz(currentSave(),m,j,Number(v)); if(r.points)persist(r.state);else state=r.state;
   current=null;
   paint(heading(r.correct?'Correct':'Not quite')+'<div class="panel"><p>Answer: <strong>'+html(q[1][q[2]])+'</strong></p><p>'+html(q[3])+'</p>'+ (j+1<M[m].quiz.length?btn('Next question','next',m+':'+(j+1)):btn('All quizzes','view','quiz'))+'</div>',r.points?'+'+r.points+' Study Points':'No additional points this time.');
   board.querySelector('h2').focus();
  }
 }catch(err){status.textContent=err.message;}
});
board.addEventListener('submit',e=>{
 if(e.target.id!=='play'||!current)return;
 e.preventDefault();
 const f=new FormData(e.target), val=k=>f.get(k)==null||f.get(k)===''?-1:Number(f.get(k));
 try{
  if(current.kind==='exam'){
   const answers=EXAM.map((_,i)=>val('q'+i));const r=gradeExam(currentSave(),answers);persist(r.state);
   current=null;
   const topics=M.map((m,i)=>{const items=EXAM.map((q,j)=>[q,j]).filter(([q])=>q[0]===i);return '<li>'+html(m.title)+': '+items.filter(([q,j])=>answers[j]===q[3]).length+' / '+items.length+'</li>';}).join('');
   paint(heading('Score: '+r.score+' / '+EXAM.length, r.passed?'Practice test passed.':'Review the topics below, then try again.')+
    '<div class="panel"><h3>By topic</h3><ul>'+topics+'</ul>'+btn('Review study guide','view','guide')+'</div><h3>Answer review</h3>'+
    EXAM.map((q,i)=>'<article class="tile"><strong class="'+(answers[i]===q[3]?'correct':'incorrect')+'">'+(answers[i]===q[3]?'Correct':'Review')+'</strong><h3>'+html(q[1])+'</h3><p>Your answer: '+html(q[2][answers[i]])+'</p><p>Correct answer: <strong>'+html(q[2][q[3]])+'</strong></p><p>'+html(q[4])+'</p></article>').join(''),r.points?'+'+r.points+' Study Points':'');
  }else{
   const kind=current.kind,answers=kind==='match'?MATCH.map((_,i)=>val('m'+i)):ORDER.map((a,i)=>a.map((_,j)=>val('s'+i+j)));
   const r=finishGame(currentSave(),kind,answers);if(r.points)persist(r.state);else state=r.state;
   current=null;
   paint(heading(r.correct?'Challenge complete':'One or more answers need a second look')+
    '<div class="panel"><p>'+(r.correct?'Great work. Play again for practice or visit the shops.':'Use the study guide, or try the challenge again.')+'</p><div class="choice-row">'+btn('Play again',kind)+btn('Study guide','view','guide')+btn('Visit shops','view','shops')+'</div></div>',r.points?'+'+r.points+' Study Points':'');
  }
  board.querySelector('h2').focus();
 }catch(err){status.textContent=err.message;}
});
addEventListener('storage',event=>{if(event.key===KEY){state=currentSave();wallet.textContent=balance(state)+' Study Points';}});
show('guide',false);
