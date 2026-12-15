import { MODULES, EXAM, ORDER } from './content.js';
export const KEY = 'aghl-study-quest-v1';
export const CATALOG = [
  {id:'lantern', name:'Wayfinder Lantern', icon:'✦', section:'Town Market', cost:20, note:'Adds a lantern to your quest inventory.'},
  {id:'journal', name:'Traveler’s Journal', icon:'▤', section:'Town Market', cost:35, note:'A collectible from the town market.'},
  {id:'patch', name:'Study Scout Patch', icon:'★', section:'Point Store', cost:30, note:'Add the Study Scout patch to your inventory.'},
  {id:'crest', name:'Seven Stars Crest', icon:'✹', section:'Super Duper Malls', cost:70, note:'A commemorative crest for your collection.'},
  {id:'defense', name:'Matrix Defense Supply Pass', icon:'⬡', section:'Super Duper Malls', cost:45, credits:50, note:'Exchange for 50 Signal Bonus credits. In Matrix Defense, choose Use Signal Bonus or start Wave 1. Just opening the game won’t spend them.'},
];
const rewards = Object.fromEntries([
  ...MODULES.flatMap((m,i)=>m.quiz.map((_,j)=>['quiz:'+i+':'+j,10])),
  ['match',25], ['order',25], ['exam',60]
]);
const has = (ob,k) => Object.hasOwn(ob,k);
export const empty = () => ({version:1, awards:[], inventory:[], best:0, attempts:0});
export function load(storage) {
  try {
    const s=JSON.parse(storage.getItem(KEY));
    if (s?.version!==1) return empty();
    const list=(v, allowed)=>Array.isArray(v)?[...new Set(v.filter(k=>typeof k==='string'&&allowed.includes(k)))]:[];
    const next={version:1,awards:list(s.awards,Object.keys(rewards)),inventory:list(s.inventory,CATALOG.map(i=>i.id)),
      best:Number.isInteger(s.best)&&s.best>=0&&s.best<=EXAM.length?s.best:0,
      attempts:Number.isSafeInteger(s.attempts)&&s.attempts>=0?s.attempts:0};
    if (balance(next)<0) next.inventory=[];
    return next;
  } catch { return empty(); }
}
export const balance = s => s.awards.reduce((n,k)=>n+(has(rewards,k)?rewards[k]:0),0)-CATALOG.filter(i=>s.inventory.includes(i.id)).reduce((n,i)=>n+i.cost,0);
const earn = (s,key) => s.awards.includes(key)||!has(rewards,key)?{state:s,points:0}:{state:{...s,awards:[...s.awards,key]},points:rewards[key]};
export function gradeQuiz(s,moduleIndex,questionIndex,answer) {
  const q=MODULES[moduleIndex]?.quiz[questionIndex];
  if(!q||!Number.isInteger(answer)||answer<0||answer>=q[1].length) throw Error('Choose an answer.');
  const correct=q[2]===answer;
  return {...(correct?earn(s,'quiz:'+moduleIndex+':'+questionIndex):{state:s,points:0}),correct};
}
export function gradeExam(s,answers) {
  if (!Array.isArray(answers)||answers.length!==EXAM.length||EXAM.some((q,i)=>!Number.isInteger(answers[i])||answers[i]<0||answers[i]>=q[2].length)) throw Error('Answer every question before submitting.');
  const score=EXAM.reduce((n,q,i)=>n+Number(q[3]===answers[i]),0);
  const next={...s,best:Math.max(s.best,score),attempts:Math.min(Number.MAX_SAFE_INTEGER,s.attempts+1)};
  const passed=score>=Math.ceil(EXAM.length*.75);
  return {...(passed?earn(next,'exam'):{state:next,points:0}),score,passed};
}
const MATCH = MODULES.map(m=>m.matches[0]);
export { MATCH };
export function finishGame(s,mode,answers) {
  const expected=mode==='match'?MATCH.map((_,i)=>i):mode==='order'?ORDER.map(round=>round.map((_,i)=>i)):null;
  const correct=expected!==null&&JSON.stringify(expected)===JSON.stringify(answers);
  return {...(correct?earn(s,mode):{state:s,points:0}),correct};
}
export function buy(s,id) {
  const item=CATALOG.find(i=>i.id===id);
  if(!item) throw Error('That item is not for sale.');
  if(s.inventory.includes(id)) throw Error('You already own this item.');
  if(balance(s)<item.cost) throw Error('Not enough Study Points.');
  return {...s,inventory:[...s.inventory,id]};
}
