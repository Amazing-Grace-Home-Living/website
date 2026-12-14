// Shared council domain logic; no credentials or external side effects.
export const targets = Object.freeze(["extension","nicholai.online","amazinggracehl.org","voiceofjesusministry.net"]);
export const nodes = Object.freeze(["mobile","laptop","browser"]);
export const modes = Object.freeze({offline:[0,0,0],low:[10,100,10],medium:[37,57,47],high:[50,70,60]});
export function budget({mode="offline",percent,weeklyAverage=0,hardCap=0,power=100}={}) {
  if (!Object.hasOwn(modes,mode)) throw Error("Invalid mode");
  const [min,max,def]=modes[mode]; const p=percent??def;
  if (![p,weeklyAverage,hardCap,power].every(Number.isFinite)||p<min||p>max||weeklyAverage<0||hardCap<0||power<0||power>100) throw Error("Invalid budget");
  const total=Math.floor(Math.min(weeklyAverage*p/100,hardCap)*1e6)/1e6;
  const weights=power<=50?{luna:.5,terra:.5,other:0}:mode==="low"?{luna:.4,terra:.4,other:.2}:mode==="medium"?{luna:.25,terra:.25,other:.5}:{luna:.5,terra:.45,other:.05};
  return {total,weights,mode,percent:p};
}
export class Council {
  constructor(snapshot={}) { this.goals=structuredClone(snapshot.goals??{}); this.proposals=structuredClone(snapshot.proposals??{}); }
  editGoal({id,text,target,enabled=true}) {
    if(typeof id!=="string"||!/^[-a-zA-Z0-9_]{1,80}$/.test(id)||["__proto__","constructor","prototype"].includes(id)||typeof text!=="string"||!text.trim()||text.length>4000||!targets.includes(target)||typeof enabled!=="boolean") throw Error("Invalid goal");
    this.goals[id]={id,text,target,enabled}; return this.goals[id];
  }
  propose({id,node,target,idea}) {
    if(typeof id!=="string"||!/^[-a-zA-Z0-9_]{1,80}$/.test(id)||["__proto__","constructor","prototype"].includes(id)||Object.hasOwn(this.proposals,id)||!nodes.includes(node)||!targets.includes(target)||typeof idea!=="string"||!idea.trim()||idea.length>8000) throw Error("Invalid proposal");
    this.proposals[id]={id,node,target,idea,votes:{}}; return this.proposals[id];
  }
  vote({id,node,decision,reason}) {
    if(!Object.hasOwn(this.proposals,id)||!nodes.includes(node)||!["yes","no","abstain"].includes(decision)||typeof reason!=="string"||reason.length>2000) throw Error("Invalid vote");
    this.proposals[id].votes[node]={decision,reason}; return this.tally(id);
  }
  tally(id) {
    const votes=Object.values(this.proposals[id].votes);
    const yes=votes.filter(v=>v.decision==="yes").length;
    return {yes,received:votes.length,recommended:votes.length===3&&yes>=2,requiresReview:true};
  }
  snapshot(){return structuredClone({goals:this.goals,proposals:this.proposals});}
}
