import { JWT } from "npm:google-auth-library@9.15.1";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";

type Recipient = { uid: string; token: string; kind: string };
const reply = (status: number) => new Response(null,{status});

const alerts: Record<string,string> = {
  machine: "Nouvelle machine ajoutée au parc",
  showroom: "Nouveau transfert vers un showroom",
  reminder: "Rappel de livraison dans 24 h",
  apk: "Nouvelle mise à jour Android disponible"
};

function pushMessage({uid,token,kind}:Recipient) {
  const android = {priority:"HIGH",ttl:"300s"};
  if (!Object.hasOwn(alerts,kind)) return {token,data:{uid,kind},android};
  // 0.1.2 treats all unknown data messages with uid as deliveries.
  // Android displays the notification in the background. Updated clients
  // use recipient in the foreground and check it against the active login.
  return {token,data:{recipient:uid,kind},notification:{title:"SBI",body:alerts[kind]},
    android:{...android,notification:{channel_id:"sbi_operations"}}};
}

// pg_net supplies a random one-use ticket. No request can specify recipients or content.
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply(405);
  const ticket = (await req.json().catch(()=>null))?.ticket;
  if (typeof ticket !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(ticket)) return reply(403);
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      {auth:{persistSession:false,autoRefreshToken:false}});
    const {data,error} = await db.rpc("sbi_claim_push",{ticket});
    if (error) return reply(503);
    if (!data?.length) return reply(204);
    const secret = Deno.env.get("SBI_FCM_SERVICE_ACCOUNT");
    if (!secret) return reply(503);
    const account = JSON.parse(secret);
    if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(account.project_id)) return reply(503);
    const auth = new JWT({email:account.client_email,key:account.private_key,
      scopes:["https://www.googleapis.com/auth/firebase.messaging"]});
    const access = (await auth.authorize()).access_token;
    if (!access) return reply(503);
    const url = "https://fcm.googleapis.com/v1/projects/"+account.project_id+"/messages:send";
    const results = await Promise.allSettled(data.map(async ({uid,token,kind}:Recipient)=>{
      const response = await fetch(url,{method:"POST",headers:{
        Authorization:"Bearer "+access,"Content-Type":"application/json"
      },body:JSON.stringify({message:pushMessage({uid,token,kind})})});
      const result = await response.json();
      if (response.ok) return;
      if (result.error?.details?.some((d:{errorCode:string})=>d.errorCode==="UNREGISTERED")) {
        await db.rpc("sbi_expire_push",{stale:token});
      } else throw Error("FCM rejected push");
    }));
    return reply(results.some(r=>r.status==="rejected")?502:204);
  } catch { return reply(503); }
});
