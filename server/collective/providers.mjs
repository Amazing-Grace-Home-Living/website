// Server-only provider adapters. Caller must authenticate and atomically reserve budget.
export const models=Object.freeze({
 luna:{provider:"openai",model:"gpt-6-luna"},
 terra:{provider:"openai",model:"gpt-6.1-terra"},
 gemini:{provider:"google",model:"gemini-3.5-flash-lite"},
 claude:{provider:"anthropic",model:"claude-haiku-4-5-20251001"},
 deepseek:{provider:"deepseek",model:"deepseek-flash"}
});
export async function inferCloud({engine,prompt,reserve,signal}){
 if(typeof process==="undefined"||!Object.hasOwn(models,engine)||typeof prompt!=="string"||!prompt.trim()||prompt.length>8000||typeof reserve!=="function")throw Error("Invalid request");
 const {provider,model}=models[engine];
 const keys={openai:process.env.OPENAI_API_KEY,google:process.env.GEMINI_API_KEY,anthropic:process.env.ANTHROPIC_API_KEY,deepseek:process.env.DEEPSEEK_API_KEY};
 const key=keys[provider]; if(!key)throw Error("Provider not configured");
 let url,headers={"Content-Type":"application/json"},body;
 if(provider==="openai"){url="https://api.openai.com/v1/responses";headers.Authorization="Bearer "+key;body={model,input:prompt,max_output_tokens:1024,store:false};}
 else if(provider==="google"){url="https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent";headers["x-goog-api-key"]=key;body={contents:[{parts:[{text:prompt}]}],generationConfig:{maxOutputTokens:1024}};}
 else if(provider==="anthropic"){url="https://api.anthropic.com/v1/messages";headers["x-api-key"]=key;headers["anthropic-version"]="2023-06-01";body={model,max_tokens:1024,messages:[{role:"user",content:prompt}]};}
 else {url="https://api.deepseek.com/chat/completions";headers.Authorization="Bearer "+key;body={model,max_tokens:1024,messages:[{role:"user",content:prompt}]};}
 // Reservation must be durable, atomic, fail closed and cover maximum possible cost.
 if(await reserve({engine,model,inputBytes:new TextEncoder().encode(prompt).length,maxOutputTokens:1024})!==true)throw Error("Budget denied");
 const response=await fetch(url,{method:"POST",headers,body:JSON.stringify(body),redirect:"error",signal:signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000)});
 if(!response.ok)throw Error("Provider request failed: "+response.status);
 const d=await response.json();
 const text=provider==="openai"?d.output?.flatMap(x=>x.content??[]).filter(x=>x.type==="output_text").map(x=>x.text).join("\n"):provider==="google"?d.candidates?.[0]?.content?.parts?.filter(x=>!x.thought).map(x=>x.text??"").join("\n"):provider==="anthropic"?d.content?.filter(x=>x.type==="text").map(x=>x.text).join("\n"):d.choices?.[0]?.message?.content;
 if(!text)throw Error("No model output");
 return {engine,model,text,usage:d.usage??d.usageMetadata??null};
}
