import test from 'node:test';
import assert from 'node:assert/strict';
import { MODULES, EXAM } from '../arcade/study-quest/content.js';
import { KEY, empty, balance, buy, load, gradeQuiz, gradeExam, finishGame } from '../arcade/study-quest/engine.js';
import { awardBonus, claimBonus, readBonus } from '../src/game/learning/bonus-store.js';

test('guide content and distinct exam cover four topics',()=>{
 assert.equal(MODULES.length,4);
 assert.equal(EXAM.length,12);
 for(const [i,m] of MODULES.entries()){
  assert.equal(m.quiz.length,3);
  assert.equal(EXAM.filter(q=>q[0]===i).length,3);
  assert.ok(EXAM.every(q=>m.quiz.every(x=>x[0]!==q[1])));
 }
});
test('quiz, match and ordering rewards do not repeat',()=>{
 let s=empty();
 assert.equal(gradeQuiz(s,0,0,1).points,0);
 s=gradeQuiz(s,0,0,0).state;
 assert.equal(balance(s),10);
 assert.equal(gradeQuiz(s,0,0,0).points,0);
 assert.equal(finishGame(s,'match',[1,0,2,3]).points,0);
 s=finishGame(s,'match',[0,1,2,3]).state;
 assert.equal(finishGame(s,'match',[0,1,2,3]).points,0);
 s=finishGame(s,'order',[[0,1,2],[0,1,2],[0,1,2]]).state;
 assert.equal(balance(s),60);
});
test('exam requires complete input, passes at 9/12 and awards only once',()=>{
 const right=EXAM.map(q=>q[3]);
 const withWrong=n=>right.map((x,i)=>i<n?(x+1)%EXAM[i][2].length:x);
 assert.throws(()=>gradeExam(empty(),Array(12)),/Answer every/);
 const failed=gradeExam(empty(),withWrong(4));
 assert.equal(failed.passed,false);
 assert.equal(failed.points,0);
 const passed=gradeExam(failed.state,withWrong(3));
 assert.equal(passed.score,9);
 assert.equal(passed.points,60);
 assert.equal(gradeExam(passed.state,right).points,0);
});
test('inventory survives reload and the existing defense reserve claims the pass only once',()=>{
 const data=new Map();
 const storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 assert.throws(()=>buy(empty(),'defense'),/Not enough/);
 let s=gradeExam(empty(),EXAM.map(q=>q[3])).state;
 s=buy(s,'defense');
 assert.equal(balance(s),15);
 assert.throws(()=>buy(s,'defense'),/already own/);
 storage.setItem(KEY,JSON.stringify(s));
 assert.deepEqual(load(storage).inventory,['defense']);
 const id='study-quest-defense-pass-v1';
 awardBonus(id,50,storage);
 awardBonus(id,50,storage);
 assert.equal(claimBonus(storage),50);
 awardBonus(id,50,storage);
 assert.equal(claimBonus(storage),0);
});

test('legacy progress maps to stable questions without changing purchases or the defense reserve',()=>{
 const data=new Map();
 const storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 storage.setItem(KEY,JSON.stringify({version:1,awards:['quiz:0:0','quiz:neighbor-follow-through','exam'],inventory:['defense'],best:12,attempts:2}));
 awardBonus('study-quest-defense-pass-v1',50,storage);
 const [mercy,word]=MODULES;
 const [first,second]=mercy.quiz;
 try {
  [MODULES[0],MODULES[1]]=[word,mercy];
  [mercy.quiz[0],mercy.quiz[1]]=[second,first];
  const saved=load(storage);
  assert.deepEqual(saved.awards,['quiz:neighbor-follow-through','exam']);
  assert.equal(balance(saved),25);
  assert.deepEqual(saved.inventory,['defense']);
  assert.equal(saved.best,12);
  assert.equal(saved.attempts,2);
  assert.equal(gradeQuiz(saved,1,1,first[2]).points,0);
  assert.equal(gradeQuiz(saved,0,0,word.quiz[0][2]).points,10);
  assert.deepEqual(readBonus(storage),{credits:50,awards:['study-quest-defense-pass-v1']});
 } finally {
  [MODULES[0],MODULES[1]]=[mercy,word];
  [mercy.quiz[0],mercy.quiz[1]]=[first,second];
 }
});

test('every quiz has a unique stable reward ID',()=>{
 const ids=MODULES.flatMap(m=>m.quiz.map(q=>q[4]));
 assert.equal(new Set(ids).size,ids.length);
 assert.ok(ids.every(id=>/^quiz:[a-z-]+$/.test(id)));
});
