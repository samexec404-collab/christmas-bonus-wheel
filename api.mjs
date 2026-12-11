import crypto from "node:crypto";

const json = (data, statusCode=200, extraHeaders={}) => ({
  statusCode,
  headers: { "content-type":"application/json; charset=utf-8", "cache-control":"no-store", ...extraHeaders },
  body: JSON.stringify(data)
});
const bad = (message, statusCode=400) => json({error:message}, statusCode);
const tiers = [10,20,30,40,50,60,70,80,90,100];
const defaults = [4,4,4,4,10,10,12,15,18,20,22,25,28,30,35,40,45,50,60,100];

function env(name) { return (process.env[name] || "").trim(); }
function b64url(input) { return Buffer.from(input).toString("base64url"); }
function signToken(username) {
  const payload = b64url(JSON.stringify({u:username, exp:Date.now()+8*60*60*1000}));
  const sig = crypto.createHmac("sha256", env("SESSION_SECRET")).update(payload).digest("base64url");
  return payload+"."+sig;
}
function verifyToken(event) {
  const auth = event.headers?.authorization || event.headers?.Authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token || !env("SESSION_SECRET")) return false;
  const [payload,sig] = token.split(".");
  if (!payload || !sig) return false;
  const expected = crypto.createHmac("sha256",env("SESSION_SECRET")).update(payload).digest();
  let got; try { got=Buffer.from(sig,"base64url"); } catch { return false; }
  if (got.length!==expected.length || !crypto.timingSafeEqual(got,expected)) return false;
  try { const p=JSON.parse(Buffer.from(payload,"base64url").toString()); return p.u===env("ADMIN_USERNAME") && p.exp>Date.now(); } catch { return false; }
}
function bodyOf(event) { try { return event.body ? JSON.parse(event.body) : {}; } catch { return null; } }
function pathOf(event) {
  let p = event.path || "/";
  p = p.replace(/^\/\.netlify\/functions\/api/, "");
  p = p.replace(/^\/api/, "");
  return p || "/";
}
async function db(path, options={}) {
  const url=env("SUPABASE_URL").replace(/\/$/,"");
  const key=env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Database is not configured yet. Follow NETLIFY-SETUP.md.");
  const response=await fetch(url+"/rest/v1/"+path,{
    ...options,
    headers:{
      apikey:key, Authorization:"Bearer "+key,
      "Content-Type":"application/json", Prefer:options.prefer || "return=representation",
      ...(options.headers||{})
    }
  });
  const text=await response.text();
  if(!response.ok) throw new Error("Database request failed ("+response.status+"): "+text.slice(0,300));
  return text ? JSON.parse(text) : [];
}
async function getSetting(key) {
  const rows=await db("wheel_settings?select=value&key=eq."+encodeURIComponent(key));
  return rows[0]?.value;
}
async function setSetting(key,value) {
  await db("wheel_settings?on_conflict=key",{method:"POST",headers:{"Prefer":"resolution=merge-duplicates,return=representation"},body:JSON.stringify({key,value})});
}
async function ensureDefaults() {
  const title=await getSetting("title");
  if(title===undefined) {
    await setSetting("title","Christmas Bonus Wheel");
    await setSetting("expiryHours",24);
    for(const tier of tiers) await setSetting("tier_"+tier,defaults);
  }
}
async function settings() {
  await ensureDefaults();
  const title=await getSetting("title"), expiryHours=Number(await getSetting("expiryHours"))||24;
  const out=[];
  for(const deposit of tiers) out.push({deposit,prizes:await getSetting("tier_"+deposit)||defaults});
  return {title,expiryHours,tiers:out};
}
export default async (event) => {
  const method=event.httpMethod || "GET";
  const path=pathOf(event);
  try {
    if (method==="OPTIONS") return json({},204,{"access-control-allow-origin":"*","access-control-allow-headers":"content-type,authorization","access-control-allow-methods":"GET,POST,OPTIONS"});
    if (path==="/config" && method==="GET") return json(await settings());
    if (path==="/spin" && method==="POST") {
      const b=bodyOf(event); if(!b) return bad("Invalid request body.");
      const name=String(b.name||"").trim().slice(0,80), username=String(b.username||"").trim().slice(0,80), deposit=Number(b.deposit);
      if(!name||!username||!tiers.includes(deposit)) return bad("Enter your name, game username, and a valid deposit tier.");
      const cfg=await settings(), tier=cfg.tiers.find(t=>t.deposit===deposit), prizes=tier.prizes;
      if(!Array.isArray(prizes)||prizes.length!==20||prizes.some(n=>!Number.isInteger(Number(n))||Number(n)<0)) return bad("This tier needs exactly 20 non-negative whole-number prizes.",500);
      const rewardIndex=crypto.randomInt(0,20), prize=Number(prizes[rewardIndex]);
      const now=new Date(), expires=new Date(now.getTime()*1+cfg.expiryHours*3600000);
      const ref="CBW-"+now.getTime().toString(36).toUpperCase()+"-"+crypto.randomBytes(3).toString("hex").toUpperCase();
      const rows=await db("wheel_claims",{method:"POST",body:JSON.stringify({ref,name,username,deposit,prize,status:"pending",created_at:now.toISOString(),expires_at:expires.toISOString()})});
      return json({ref,name,username,deposit,prize,createdAt:now.toISOString(),expiresAt:expires.toISOString(),rewardIndex});
    }
    if(path==="/admin/login"&&method==="POST"){
      const b=bodyOf(event)||{};
      if(!env("ADMIN_USERNAME")||!env("ADMIN_PASSWORD")||!env("SESSION_SECRET")) return bad("Admin environment variables are not configured.",503);
      const user=String(b.username||""), pass=String(b.password||"");
      const a=Buffer.from(user), c=Buffer.from(env("ADMIN_USERNAME")), p=Buffer.from(pass), q=Buffer.from(env("ADMIN_PASSWORD"));
      const safeEq=(x,y)=>x.length===y.length&&crypto.timingSafeEqual(x,y);
      if(!safeEq(a,c)||!safeEq(p,q)) return bad("Invalid login.",401);
      return json({ok:true,token:signToken(user)});
    }
    if(path.startsWith("/admin/")){
      if(!verifyToken(event)) return bad("Please sign in as admin.",401);
      if(path==="/admin/settings"&&method==="GET") return json(await settings());
      if(path==="/admin/settings"&&method==="POST"){
        const b=bodyOf(event); if(!b||!Array.isArray(b.tiers)) return bad("Missing settings.");
        const title=String(b.title||"Christmas Bonus Wheel").trim().slice(0,80), expiry=Math.max(1,Math.min(168,Number(b.expiryHours)||24));
        for(const t of b.tiers){
          if(!tiers.includes(Number(t.deposit))||!Array.isArray(t.prizes)||t.prizes.length!==20||t.prizes.some(n=>!Number.isInteger(Number(n))||Number(n)<0||Number(n)>100000)) return bad("Each tier must have exactly 20 valid whole-number prizes.");
        }
        await setSetting("title",title); await setSetting("expiryHours",expiry);
        for(const t of b.tiers) await setSetting("tier_"+Number(t.deposit),t.prizes.map(Number));
        return json({ok:true});
      }
      if(path==="/admin/claims"&&method==="GET"){
        await db("wheel_claims?status=eq.pending&expires_at=lt."+encodeURIComponent(new Date().toISOString()),{method:"PATCH",body:JSON.stringify({status:"expired"})});
        return json(await db("wheel_claims?select=*&order=created_at.desc&limit=500"));
      }
      const match=path.match(/^\/admin\/claims\/([^/]+)\/status$/);
      if(match&&method==="POST"){
        const b=bodyOf(event)||{}, status=String(b.status||"");
        if(!["approved","rejected","credited"].includes(status)) return bad("Invalid status.");
        const found=await db("wheel_claims?select=*&ref=eq."+encodeURIComponent(decodeURIComponent(match[1])));
        if(!found.length) return bad("Claim not found.",404);
        if(status==="credited"&&found[0].status!=="approved") return bad("Approve a claim before marking it credited.");
        if(status==="approved"&&new Date(found[0].expires_at).getTime()<Date.now()) return bad("This claim has expired and cannot be approved.");
        await db("wheel_claims?ref=eq."+encodeURIComponent(decodeURIComponent(match[1])),{method:"PATCH",body:JSON.stringify({status})});
        return json({ok:true});
      }
    }
    return bad("Not found.",404);
  } catch(err) {
    console.error(err);
    return json({error:err.message||"Unexpected server error."},500);
  }
};