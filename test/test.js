// 用假的 jinsb runtime 跑邏輯，不代表真機行為
const fs=require("fs"),assert=require("assert");
const pkg=JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
const P={noads:true,noshop:false},hooks={},turns=[];let changed;const logs=[];
const parents={IGMedia:["IGFeedItem"],IGAdItem:[],IGDiscoveryGridItem:[],IGSpinner:[]};
const obj=(c,m={})=>({class:()=>c,isKindOfClass_:k=>k===c||(parents[c]||[]).includes(k),respondsToSelector_:s=>s in m,...m});
new Function("always","hook","pref","onPrefs","log","cls",pkg.script)(
 (c,s,v)=>{const t={c,key:null,on:null};turns.push(t);return x=>t.on=x},(c,s,f)=>hooks[c]=f,k=>P[k],f=>changed=f,m=>logs.push(m),c=>c);
const post=obj("IGMedia",{isSponsored:()=>false,isSponsoredApp:()=>false}),spon=obj("IGMedia",{isSponsored:()=>true}),
 app=obj("IGMedia",{isSponsored:()=>false,isSponsoredApp:()=>true}),ad=obj("IGAdItem"),
 gAd=obj("IGDiscoveryGridItem",{model:()=>ad}),gOk=obj("IGDiscoveryGridItem",{model:()=>post}),spin=obj("IGSpinner"),
 bad={class(){throw Error("x")}};
const all=[post,spon,app,ad,gAd,gOk,spin,bad,"str",null];
assert.equal(Object.keys(hooks).length,7);assert.equal(turns.length,10);
for(const f of Object.values(hooks))assert.deepStrictEqual(f({},()=>all,{}),[post,gOk,spin,bad,"str",null]);
const f=hooks.IGSundialFeedDataSource,clean=[post];assert.strictEqual(f({},()=>clean,{}),clean);assert.strictEqual(f({},()=>null,{}),null);
assert.equal(turns.filter(t=>t.on).length,8);
P.noads=false;P.noshop=true;changed();assert.strictEqual(f({},()=>all,{}),all);assert.equal(turns.filter(t=>t.on).length,2);
console.log("ok");
