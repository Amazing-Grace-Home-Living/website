import test from 'node:test';
import assert from 'node:assert/strict';
import { MODULES, EXAM } from '../arcade/study-quest/content.js';
import { KEY, empty, balance, buy, load, gradeQuiz, gradeExam, finishGame } from '../arcade/study-quest/engine.js';
import { awardBonus, claimBonus } from '../src/game/learning/bonus-store.js';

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
