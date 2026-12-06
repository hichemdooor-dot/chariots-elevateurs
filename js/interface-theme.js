(function(){
'use strict';
const KEY='sbi-interface-theme-v1';
const DEFAULTS={primary:'#087bf0',background:'#f4f8fc',surface:'#ffffff',text:'#103b66',muted:'#6d8399',font:'Arial',density:'comfortable',radius:9};
const PRESETS={
 blue:{...DEFAULTS,primary:'#087bf0',background:'#f4f8fc',surface:'#ffffff',text:'#103b66'},
 navy:{...DEFAULTS,primary:'#123b63',background:'#edf2f7',surface:'#ffffff',text:'#18344d'},
 teal:{...DEFAULTS,primary:'#078b83',background:'#f1f8f7',surface:'#ffffff',text:'#164b4a'},
 purple:{...DEFAULTS,primary:'#7255d8',background:'#f6f4fb',surface:'#ffffff',text:'#34285f'}
};
let readyResolve;
const ready=new Promise(resolve=>readyResolve=resolve);
function clean(value){
 const s={...DEFAULTS,...(value||{})};
 ['primary','background','surface','text','muted'].forEach(k=>{if(!/^#[0-9a-f]{6}$/i.test(s[k]))s[k]=DEFAULTS[k]});
 if(!['Arial','Verdana','Tahoma','Georgia','system-ui'].includes(s.font))s.font=DEFAULTS.font;
 if(!['comfortable','compact'].includes(s.density))s.density=DEFAULTS.density;
 s.radius=Math.max(4,Math.min(20,Number(s.radius)||9));
 return s;
}
function apply(value){
 const s=clean(value),root=document.documentElement;
 root.style.setProperty('--sbi-primary',s.primary);
 root.style.setProperty('--sbi-background',s.background);
 root.style.setProperty('--sbi-surface',s.surface);
 root.style.setProperty('--sbi-text',s.text);
 root.style.setProperty('--sbi-muted',s.muted);
 root.style.setProperty('--sbi-radius',s.radius+'px');
 root.style.setProperty('--blue',s.primary);
 root.style.setProperty('--navy',s.primary);
 root.style.setProperty('--blueDark',s.primary);
 root.style.setProperty('--soft',s.background);
 root.style.setProperty('--text',s.text);
 root.style.setProperty('--muted',s.muted);
 root.dataset.sbiDensity=s.density;
 root.dataset.sbiFont=s.font;
 let style=document.getElementById('sbi-global-interface-theme');
 if(!style){style=document.createElement('style');style.id='sbi-global-interface-theme';document.head.appendChild(style)}
 style.textContent=`
 body{background:var(--sbi-background)!important;color:var(--sbi-text)!important;font-family:${s.font},sans-serif!important}
 .top{background:linear-gradient(90deg,var(--sbi-primary),color-mix(in srgb,var(--sbi-primary) 72%,#071d33))!important}
 .btn:not(.light):not(.danger),.chip.active{background:var(--sbi-primary)!important}
 .nav a:hover,.nav a.active{background:color-mix(in srgb,var(--sbi-primary) 11%,white)!important;color:var(--sbi-primary)!important}
 .card,.item,.stat-card,.profile-card{background:var(--sbi-surface)!important;border-color:color-mix(in srgb,var(--sbi-text) 13%,white)!important}
 .page-title,h1,h2,h3{color:var(--sbi-text)}
 .sub,.muted,.meta{color:var(--sbi-muted)}
 .card,.item,.search,.btn,.field input,.field select,.field textarea,.form-control{border-radius:var(--sbi-radius)!important}
 html[data-sbi-density="compact"] .card{padding:10px}
 html[data-sbi-density="compact"] .content{padding-top:12px;padding-bottom:12px}
 html[data-sbi-density="compact"] .item{min-height:44px;padding:7px 9px}
 html[data-sbi-density="compact"] table th,html[data-sbi-density="compact"] table td{padding:6px 8px}
 html[data-sbi-density="compact"] .grid4,html[data-sbi-density="compact"] .stats-grid{gap:7px}
 html[data-sbi-density="comfortable"] .card{padding:var(--sbi-card-padding,13px)}
 `;
 try{localStorage.setItem(KEY,JSON.stringify(s))}catch(_){}
 return s;
}
async function load(){
 try{const cached=localStorage.getItem(KEY);if(cached)apply(JSON.parse(cached))}catch(_){}
 try{
  if(typeof supabaseClient==='undefined')return readyResolve(clean(DEFAULTS));
  const {data,error}=await supabaseClient.from('sbi_interface_settings').select('settings').eq('id',true).maybeSingle();
  if(!error&&data?.settings)apply(data.settings);
 }catch(e){console.warn('Interface SBI: lecture des paramètres impossible',e)}
 readyResolve(clean((()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch(_){return {}}})()));
}
async function save(value){
 const settings=clean(value);
 if(typeof supabaseClient==='undefined')throw new Error('Connexion Supabase indisponible.');
 const {data:userData,error:userError}=await supabaseClient.auth.getUser();
 if(userError||!userData?.user)throw new Error('Connectez-vous pour enregistrer les paramètres.');
 const {error}=await supabaseClient.from('sbi_interface_settings').upsert({id:true,settings,updated_by:userData.user.id,updated_at:new Date().toISOString()},{onConflict:'id'});
 if(error)throw error;
 apply(settings);
 return settings;
}
window.SBI_INTERFACE_THEME={defaults:DEFAULTS,presets:PRESETS,apply,save,ready,load};
load();
})();