(function(){
'use strict';
const KEY='sbi-interface-theme-v1';
const DEFAULTS={primary:'#087bf0',background:'#f4f8fc',surface:'#ffffff',text:'#103b66',muted:'#6d8399',font:'Arial',density:'comfortable',radius:9,style:'classic'};
const PRESETS={
 blue:{...DEFAULTS,primary:'#087bf0',background:'#f4f8fc',surface:'#ffffff',text:'#103b66'},
 navy:{...DEFAULTS,primary:'#123b63',background:'#edf2f7',surface:'#ffffff',text:'#18344d'},
 teal:{...DEFAULTS,primary:'#078b83',background:'#f1f8f7',surface:'#ffffff',text:'#164b4a'},
 purple:{...DEFAULTS,primary:'#7255d8',background:'#f6f4fb',surface:'#ffffff',text:'#34285f'},
 modern:{...DEFAULTS,style:'modern',primary:'#087bf0',background:'#f1f6fc',surface:'#ffffff',radius:14},
 minimal:{...DEFAULTS,style:'minimal',primary:'#334155',background:'#ffffff',surface:'#ffffff',text:'#1f2937',muted:'#64748b',radius:4},
 dark:{...DEFAULTS,style:'dark',primary:'#3b9cff',background:'#111827',surface:'#1f2937',text:'#e5edf7',muted:'#a8b7c9',radius:12}
};
let current=clean(DEFAULTS);
let readyResolve;
const ready=new Promise(resolve=>readyResolve=resolve);
function clean(value){
 const s={...DEFAULTS,...(value||{})};
 ['primary','background','surface','text','muted'].forEach(k=>{if(!/^#[0-9a-f]{6}$/i.test(s[k]))s[k]=DEFAULTS[k]});
 if(!['Arial','Verdana','Tahoma','Georgia','system-ui'].includes(s.font))s.font=DEFAULTS.font;
 if(!['comfortable','compact'].includes(s.density))s.density=DEFAULTS.density;
 if(!['classic','modern','minimal','dark'].includes(s.style))s.style=DEFAULTS.style;
 s.radius=Math.max(4,Math.min(20,Number(s.radius)||9));
 return s;
}
function apply(value){
 const s=clean(value),root=document.documentElement;
 current=s;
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
 root.dataset.sbiStyle=s.style;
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
 html[data-sbi-style="modern"] .card,html[data-sbi-style="modern"] .item{box-shadow:0 8px 24px rgba(20,55,90,.09)!important;border-width:0!important}
 html[data-sbi-style="modern"] .top{box-shadow:0 5px 18px rgba(0,0,0,.15)!important}
 html[data-sbi-style="modern"] .btn{font-weight:800;letter-spacing:.1px}
 html[data-sbi-style="minimal"] .card,html[data-sbi-style="minimal"] .item{box-shadow:none!important;border:1px solid color-mix(in srgb,var(--sbi-text) 18%,white)!important}
 html[data-sbi-style="minimal"] .top{box-shadow:none!important}
 html[data-sbi-style="minimal"] .btn{box-shadow:none!important}
 html[data-sbi-style="dark"] body{background:#111827!important;color:#e5edf7!important}
 html[data-sbi-style="dark"] .side,html[data-sbi-style="dark"] .overlay .side,html[data-sbi-style="dark"] .card,html[data-sbi-style="dark"] .item,html[data-sbi-style="dark"] .nav-group-items,html[data-sbi-style="dark"] .sbi-smart-filter-panel{background:#1f2937!important;color:#e5edf7!important;border-color:#374151!important}
 html[data-sbi-style="dark"] .nav a,html[data-sbi-style="dark"] .nav-group-label,html[data-sbi-style="dark"] .card h2,html[data-sbi-style="dark"] .page-title,html[data-sbi-style="dark"] h1,html[data-sbi-style="dark"] h2,html[data-sbi-style="dark"] h3{color:#e5edf7!important}
 html[data-sbi-style="dark"] input,html[data-sbi-style="dark"] select,html[data-sbi-style="dark"] textarea,html[data-sbi-style="dark"] .search{background:#111827!important;color:#e5edf7!important;border-color:#4b5563!important}
 html[data-sbi-style="dark"] table th{background:#273449!important;color:#e5edf7!important}
 html[data-sbi-style="dark"] table td{background:#1f2937!important;color:#dbe6f2!important;border-color:#374151!important}
 html[data-sbi-style="dark"] .sub,html[data-sbi-style="dark"] .meta{color:#a8b7c9!important}
 html[data-sbi-density="compact"] .card{padding:10px}
 html[data-sbi-density="compact"] .content{padding-top:12px;padding-bottom:12px}
 html[data-sbi-density="compact"] .item{min-height:44px;padding:7px 9px}
 html[data-sbi-density="compact"] table th,html[data-sbi-density="compact"] table td{padding:6px 8px}
 html[data-sbi-density="compact"] .grid4,html[data-sbi-density="compact"] .stats-grid{gap:7px}
 html[data-sbi-density="comfortable"] .card{padding:var(--sbi-card-padding,13px)}

 /* Global component coverage: apply the selected theme to shared and page-specific UI on every page. */
 :root{color-scheme:${s.style==='dark'?'dark':'light'}}
 body,main,.content,.layout,.page,.page-content{background:var(--sbi-background)!important;color:var(--sbi-text)!important}
 h1,h2,h3,h4,h5,h6,.page-title,.card-title,.section-title,label,.field label{color:var(--sbi-text)!important}
 p,small,.sub,.muted,.meta,.hint,.help-text,.empty,.description{color:var(--sbi-muted)}
 a:not(.btn):not(.nav a){color:var(--sbi-primary)}
 button:not(.btn):not(.menu-btn):not(.close),input,select,textarea,.form-control,.search,.filter-grid select{font-family:${s.font},sans-serif}
 input:not([type=checkbox]):not([type=radio]):not([type=color]),select,textarea,.form-control,.search,.filter-grid select{background:var(--sbi-surface)!important;color:var(--sbi-text)!important;border-color:color-mix(in srgb,var(--sbi-text) 22%,var(--sbi-surface))!important;border-radius:var(--sbi-radius)!important}
 input::placeholder,textarea::placeholder{color:var(--sbi-muted)!important;opacity:.85}
 button,.btn,.chip,.badge,.pagination button,.tab,.tab-button,.action-btn{border-radius:var(--sbi-radius)}
 .card,.section,.details,.kv,.panel,.modal,.modal-content,.popup,.dropdown-menu,.popover,.toast,.notification,.settings-panel,.filter-panel,.sbi-smart-filter-panel,.table-wrap,.accordion,.accordion-item,.profile-card,.stat-card{border-color:color-mix(in srgb,var(--sbi-text) 16%,var(--sbi-surface))}
 .section,.panel,.modal-content,.popup,.dropdown-menu,.popover,.settings-panel,.filter-panel,.accordion-item{background:var(--sbi-surface)!important;color:var(--sbi-text)!important}
 .section h3,.accordion-header,.table-wrap thead th,.data-table th,table thead th{background:color-mix(in srgb,var(--sbi-primary) 9%,var(--sbi-surface))!important;color:var(--sbi-text)!important}
 .details .kv,.kv,.info-box,.summary-box{background:color-mix(in srgb,var(--sbi-background) 72%,var(--sbi-surface))!important;color:var(--sbi-text)!important;border-color:color-mix(in srgb,var(--sbi-text) 12%,var(--sbi-surface))!important}
 table, .data-table{background:var(--sbi-surface)!important;color:var(--sbi-text)!important}
 table td,.data-table td{color:var(--sbi-text)!important;border-color:color-mix(in srgb,var(--sbi-text) 12%,var(--sbi-surface))!important}
 .nav a,.nav-group-label,.sidebar-title{font-family:${s.font},sans-serif}
 .btn:not(.light):not(.danger):not(.success),button.primary,.btn-primary,.action-primary,.chip.active,.pagination button.active{background:var(--sbi-primary)!important;border-color:var(--sbi-primary)!important;color:#fff!important}
 .btn.light,.btn-secondary,.secondary-action{background:color-mix(in srgb,var(--sbi-background) 75%,var(--sbi-surface))!important;color:var(--sbi-text)!important;border:1px solid color-mix(in srgb,var(--sbi-text) 16%,var(--sbi-surface))!important}
 .top,.side,.overlay .side{font-family:${s.font},sans-serif}
 .top{color:#fff!important}
 .content .card,.content .section,.content .panel,.content .modal-content{border-radius:var(--sbi-radius)}
 .content hr,.divider{border-color:color-mix(in srgb,var(--sbi-text) 15%,var(--sbi-surface))}
 html[data-sbi-density="compact"] .section,html[data-sbi-density="compact"] .panel{padding:9px}
 html[data-sbi-density="compact"] .section h3{padding:8px 10px}
 html[data-sbi-density="comfortable"] .section,html[data-sbi-density="comfortable"] .panel{padding:13px}


 /* Navigation menu: category headers, links, icons, submenu panels and logout. */
 .dash-menu,.nav{background:transparent!important;color:var(--sbi-text)!important}
 .nav-group{border-bottom:1px solid color-mix(in srgb,var(--sbi-text) 10%,transparent)!important;margin:0 0 5px!important;padding:0 0 5px!important}
 .nav-group-toggle{width:100%!important;min-height:42px!important;display:flex!important;align-items:center!important;justify-content:space-between!important;gap:8px!important;padding:10px 11px!important;border:0!important;background:transparent!important;color:var(--sbi-text)!important;border-radius:var(--sbi-radius)!important;text-align:left!important;font:700 12px ${s.font},sans-serif!important;cursor:pointer}
 .nav-group-label{color:inherit!important;font-weight:800!important;letter-spacing:.2px}
 .nav-group-chevron{width:16px!important;height:16px!important;flex:0 0 16px!important;color:var(--sbi-muted)!important;transition:transform .2s ease}
 .nav-group.is-open .nav-group-chevron{transform:rotate(180deg)}
 .nav-group-items{display:grid!important;gap:3px!important;padding:4px 0 5px 7px!important}
 .nav-group:not(.is-open) .nav-group-items{display:none!important}
 .nav a{display:flex!important;align-items:center!important;gap:10px!important;min-height:40px!important;padding:9px 10px!important;border-radius:var(--sbi-radius)!important;color:var(--sbi-text)!important;background:transparent!important;font:600 12px ${s.font},sans-serif!important}
 .nav a .nav-svg{width:17px!important;height:17px!important;flex:0 0 17px!important;color:currentColor!important;opacity:.9}
 .nav a span{min-width:0;line-height:1.25}
 .nav a.active{background:color-mix(in srgb,var(--sbi-primary) 13%,var(--sbi-surface))!important;color:var(--sbi-primary)!important;font-weight:800!important}
 .nav a:hover{background:color-mix(in srgb,var(--sbi-primary) 9%,var(--sbi-surface))!important;color:var(--sbi-primary)!important}
 .nav-separator{height:1px!important;background:color-mix(in srgb,var(--sbi-text) 16%,transparent)!important;margin:10px 5px!important}
 .nav a.logout-link{color:#d04444!important}
 .nav a.logout-link:hover{background:#d0444414!important;color:#d04444!important}
 .overlay .side .dash-menu{padding-bottom:24px!important}
 html[data-sbi-style="classic"] .nav-group-toggle{color:#17476c!important}
 html[data-sbi-style="classic"] .nav-group.is-open .nav-group-toggle{background:color-mix(in srgb,var(--sbi-primary) 7%,white)!important}
 html[data-sbi-style="modern"] .nav-group{border-color:rgba(255,255,255,.12)!important}
 html[data-sbi-style="modern"] .nav-group-toggle{color:#e8f2fc!important}
 html[data-sbi-style="modern"] .nav-group-chevron{color:#c5d8eb!important}
 html[data-sbi-style="modern"] .nav a{color:#dceafa!important}
 html[data-sbi-style="modern"] .nav a.active,html[data-sbi-style="modern"] .nav a:hover{background:rgba(255,255,255,.16)!important;color:#fff!important}
 html[data-sbi-style="modern"] .nav-separator{background:rgba(255,255,255,.2)!important}
 html[data-sbi-style="minimal"] .nav-group{border-color:#e5e7eb!important}
 html[data-sbi-style="minimal"] .nav-group-toggle{color:#334155!important;font-weight:700!important}
 html[data-sbi-style="minimal"] .nav a{color:#475569!important}
 html[data-sbi-style="minimal"] .nav a.active{background:#e2e8f0!important;color:#0f172a!important}
 html[data-sbi-style="dark"] .nav-group{border-color:#334155!important}
 html[data-sbi-style="dark"] .nav-group-toggle{color:#e5edf7!important}
 html[data-sbi-style="dark"] .nav-group-chevron{color:#a8b7c9!important}
 html[data-sbi-style="dark"] .nav a{color:#cbd5e1!important}
 html[data-sbi-style="dark"] .nav a.active,html[data-sbi-style="dark"] .nav a:hover{background:#26364d!important;color:#7dbbff!important}
 html[data-sbi-style="dark"] .nav-separator{background:#334155!important}
 @media(max-width:800px){.overlay .side .dash-menu{padding:5px 2px 28px!important}.overlay .side .nav-group-toggle{min-height:46px!important;font-size:13px!important}.overlay .side .nav a{min-height:45px!important;font-size:13px!important}}


 /* Final contrast and background pass: prevent legacy hard-coded page colors from fighting the selected theme. */
 body,.layout,.content,main,.page,.page-content,.main-content,.workspace,.content-wrapper{background:var(--sbi-background)!important;color:var(--sbi-text)!important}
 .card,.panel,.section,.modal,.modal-content,.popup,.drawer,.dropdown-menu,.popover,.settings-panel,.filter-panel,.table-wrap,.list-container,.empty-state,.summary-card,.info-card,.form-card,.search-panel,.accordion-item,.details-panel{background:var(--sbi-surface)!important;color:var(--sbi-text)!important}
 .card *, .panel *, .section *, .modal-content *, .popup *, .drawer *, .dropdown-menu *, .popover *, .settings-panel *, .filter-panel *{border-color:color-mix(in srgb,var(--sbi-text) 14%,var(--sbi-surface))}
 .card h1,.card h2,.card h3,.card h4,.panel h1,.panel h2,.panel h3,.section h1,.section h2,.section h3,.modal h1,.modal h2,.modal h3{color:var(--sbi-text)!important}
 .card p,.panel p,.section p,.modal p,.card small,.panel small,.section small{color:var(--sbi-muted)}
 .field label,label,.form-label,.control-label{color:var(--sbi-text)!important}
 .table-wrap table,.data-table,table:not(.calendar-grid){background:var(--sbi-surface)!important;color:var(--sbi-text)!important}
 .table-wrap td,.data-table td,table:not(.calendar-grid) td{background:var(--sbi-surface)!important;color:var(--sbi-text)!important}
 .table-wrap th,.data-table th,table:not(.calendar-grid) th{background:color-mix(in srgb,var(--sbi-primary) 12%,var(--sbi-surface))!important;color:var(--sbi-text)!important}
 .table-wrap tr:hover td,.data-table tr:hover td,table tr:hover td{background:color-mix(in srgb,var(--sbi-primary) 7%,var(--sbi-surface))!important}
 .kv,.details .kv,.info-box,.summary-box,.detail-box{background:color-mix(in srgb,var(--sbi-background) 65%,var(--sbi-surface))!important;color:var(--sbi-text)!important}
 .kv small,.details small,.info-box small,.summary-box small{color:var(--sbi-muted)!important}
 .btn.light,.btn-secondary,.secondary-action,.chip:not(.active){background:color-mix(in srgb,var(--sbi-background) 75%,var(--sbi-surface))!important;color:var(--sbi-text)!important}
 .notice,.alert,.warning-box{color:inherit}
 html[data-sbi-style="dark"] body,html[data-sbi-style="dark"] .layout,html[data-sbi-style="dark"] .content,html[data-sbi-style="dark"] main,html[data-sbi-style="dark"] .page,html[data-sbi-style="dark"] .page-content,html[data-sbi-style="dark"] .main-content,html[data-sbi-style="dark"] .workspace,html[data-sbi-style="dark"] .content-wrapper{background:#111827!important;color:#e5edf7!important}
 html[data-sbi-style="dark"] .card,html[data-sbi-style="dark"] .panel,html[data-sbi-style="dark"] .section,html[data-sbi-style="dark"] .modal,html[data-sbi-style="dark"] .modal-content,html[data-sbi-style="dark"] .popup,html[data-sbi-style="dark"] .drawer,html[data-sbi-style="dark"] .dropdown-menu,html[data-sbi-style="dark"] .popover,html[data-sbi-style="dark"] .settings-panel,html[data-sbi-style="dark"] .filter-panel,html[data-sbi-style="dark"] .table-wrap,html[data-sbi-style="dark"] .list-container,html[data-sbi-style="dark"] .empty-state,html[data-sbi-style="dark"] .summary-card,html[data-sbi-style="dark"] .info-card,html[data-sbi-style="dark"] .form-card,html[data-sbi-style="dark"] .search-panel,html[data-sbi-style="dark"] .accordion-item{background:#1f2937!important;color:#e5edf7!important;border-color:#374151!important}
 html[data-sbi-style="dark"] h1,html[data-sbi-style="dark"] h2,html[data-sbi-style="dark"] h3,html[data-sbi-style="dark"] h4,html[data-sbi-style="dark"] h5,html[data-sbi-style="dark"] h6,html[data-sbi-style="dark"] p,html[data-sbi-style="dark"] label,html[data-sbi-style="dark"] .field label,html[data-sbi-style="dark"] .page-title,html[data-sbi-style="dark"] .card-title{color:#e5edf7!important}
 html[data-sbi-style="dark"] small,html[data-sbi-style="dark"] .sub,html[data-sbi-style="dark"] .muted,html[data-sbi-style="dark"] .meta,html[data-sbi-style="dark"] .hint,html[data-sbi-style="dark"] .help-text{color:#a8b7c9!important}
 html[data-sbi-style="dark"] .kv,html[data-sbi-style="dark"] .details .kv,html[data-sbi-style="dark"] .info-box,html[data-sbi-style="dark"] .summary-box,html[data-sbi-style="dark"] .detail-box{background:#273449!important;color:#e5edf7!important;border-color:#374151!important}
 html[data-sbi-style="dark"] .table-wrap table,html[data-sbi-style="dark"] .data-table,html[data-sbi-style="dark"] table:not(.calendar-grid){background:#1f2937!important;color:#e5edf7!important}
 html[data-sbi-style="dark"] .table-wrap td,html[data-sbi-style="dark"] .data-table td,html[data-sbi-style="dark"] table:not(.calendar-grid) td{background:#1f2937!important;color:#e5edf7!important;border-color:#374151!important}
 html[data-sbi-style="dark"] .table-wrap th,html[data-sbi-style="dark"] .data-table th,html[data-sbi-style="dark"] table:not(.calendar-grid) th{background:#273449!important;color:#e5edf7!important}
 html[data-sbi-style="dark"] .btn.light,html[data-sbi-style="dark"] .btn-secondary,html[data-sbi-style="dark"] .secondary-action,html[data-sbi-style="dark"] .chip:not(.active){background:#273449!important;color:#e5edf7!important;border-color:#475569!important}
 html[data-sbi-style="dark"] input:not([type=checkbox]):not([type=radio]):not([type=color]),html[data-sbi-style="dark"] select,html[data-sbi-style="dark"] textarea,html[data-sbi-style="dark"] .form-control,html[data-sbi-style="dark"] .search{background:#111827!important;color:#e5edf7!important;border-color:#475569!important}
 html[data-sbi-style="dark"] input::placeholder,html[data-sbi-style="dark"] textarea::placeholder{color:#94a3b8!important}

 /* Distinct visual systems: header, navigation, cards, tables and controls. */
html[data-sbi-style="classic"] .top{background:linear-gradient(110deg,#073b68,var(--sbi-primary))!important;box-shadow:0 3px 12px rgba(7,40,70,.2)!important}
html[data-sbi-style="classic"] .side{background:#fff!important;border-right:3px solid var(--sbi-primary)!important}
html[data-sbi-style="classic"] .nav a.active{background:color-mix(in srgb,var(--sbi-primary) 12%,white)!important;border-left:3px solid var(--sbi-primary)!important;border-radius:4px 8px 8px 4px!important}
html[data-sbi-style="classic"] .card{border-top:3px solid color-mix(in srgb,var(--sbi-primary) 70%,white)!important;box-shadow:0 3px 12px rgba(23,56,88,.08)!important}
html[data-sbi-style="classic"] .data-table th,html[data-sbi-style="classic"] table th{background:#eaf2f9!important;color:#173f63!important}
html[data-sbi-style="modern"] .top{background:linear-gradient(115deg,var(--sbi-primary),color-mix(in srgb,var(--sbi-primary) 55%,#101d35))!important;height:72px!important;border-radius:0 0 18px 18px!important;margin:0 10px!important;width:calc(100% - 20px)!important}
html[data-sbi-style="modern"] .side{background:linear-gradient(180deg,#102b49,#183f64)!important;border:0!important;border-radius:0 18px 18px 0!important;margin:10px 0 10px 10px!important;height:calc(100vh - 92px)!important;top:82px!important}
html[data-sbi-style="modern"] .nav a{color:#dceafa!important;border-radius:10px!important;padding:13px 14px!important}
html[data-sbi-style="modern"] .nav a.active,html[data-sbi-style="modern"] .nav a:hover{background:rgba(255,255,255,.16)!important;color:#fff!important}
html[data-sbi-style="modern"] .card{border:0!important;border-radius:16px!important;box-shadow:0 10px 28px rgba(22,55,90,.10)!important;padding:20px!important}
html[data-sbi-style="modern"] .stat{border-radius:15px!important;box-shadow:0 8px 20px rgba(15,55,95,.16)!important}
html[data-sbi-style="modern"] .item{border:0!important;border-radius:13px!important;box-shadow:0 4px 15px rgba(20,55,90,.08)!important}
html[data-sbi-style="modern"] .btn{border-radius:11px!important;box-shadow:0 4px 10px color-mix(in srgb,var(--sbi-primary) 22%,transparent)!important}
html[data-sbi-style="modern"] .data-table th,html[data-sbi-style="modern"] table th{background:color-mix(in srgb,var(--sbi-primary) 10%,white)!important;border:0!important}
html[data-sbi-style="modern"] .table-wrap{border:0!important;border-radius:14px!important;box-shadow:0 5px 18px rgba(20,55,90,.07)!important}
html[data-sbi-style="minimal"] .top{background:#fff!important;color:#1f2937!important;box-shadow:0 1px 0 #e5e7eb!important;border-bottom:1px solid #e5e7eb!important}
html[data-sbi-style="minimal"] .brand,html[data-sbi-style="minimal"] .menu-btn,html[data-sbi-style="minimal"] .avatar{color:#1f2937!important}
html[data-sbi-style="minimal"] .avatar{background:#f1f5f9!important;border:1px solid #cbd5e1!important}
html[data-sbi-style="minimal"] .side{background:#f8fafc!important;border-right:1px solid #e5e7eb!important}
html[data-sbi-style="minimal"] .nav a{color:#475569!important;border-radius:4px!important;font-weight:600!important}
html[data-sbi-style="minimal"] .nav a.active{background:#e2e8f0!important;color:#0f172a!important;border-left:3px solid var(--sbi-primary)!important}
html[data-sbi-style="minimal"] .card{border:1px solid #e5e7eb!important;border-radius:4px!important;box-shadow:none!important}
html[data-sbi-style="minimal"] .stat,html[data-sbi-style="minimal"] .item,html[data-sbi-style="minimal"] .btn{border-radius:4px!important;box-shadow:none!important}
html[data-sbi-style="minimal"] .data-table th,html[data-sbi-style="minimal"] table th{background:#f1f5f9!important;color:#334155!important}
html[data-sbi-style="dark"] .top{background:#0b1220!important;border-bottom:1px solid #273449!important;box-shadow:none!important}
html[data-sbi-style="dark"] .side,html[data-sbi-style="dark"] .overlay .side{background:#0b1220!important;border-right:1px solid #273449!important}
html[data-sbi-style="dark"] .nav a{color:#cbd5e1!important}
html[data-sbi-style="dark"] .nav a.active,html[data-sbi-style="dark"] .nav a:hover{background:#26364d!important;color:#7dbbff!important}
html[data-sbi-style="dark"] .card,html[data-sbi-style="dark"] .item{border:1px solid #334155!important;box-shadow:0 5px 18px rgba(0,0,0,.18)!important}
html[data-sbi-style="dark"] .stat{filter:saturate(.8);box-shadow:none!important;border:1px solid #475569!important}
html[data-sbi-style="dark"] .btn{box-shadow:none!important}
html[data-sbi-style="dark"] .data-table th,html[data-sbi-style="dark"] table th{background:#273449!important;color:#e5edf7!important}
html[data-sbi-style="dark"] .table-wrap{border-color:#374151!important}
@media(max-width:800px){html[data-sbi-style="modern"] .top{height:64px!important;margin:0!important;width:100%!important;border-radius:0 0 16px 16px!important}html[data-sbi-style="modern"] .overlay .side{margin:0!important;height:100%!important;border-radius:0 16px 16px 0!important}html[data-sbi-style="minimal"] .overlay .side{background:#f8fafc!important}html[data-sbi-style="dark"] .overlay .side{background:#0b1220!important}}

 /* Dashboard latest-chariots panel: keep the table and title aligned with the active theme. */
 .professional-dashboard .latest-panel,
 .professional-dashboard .latest-panel .section-heading,
 .professional-dashboard .latest-panel .table-scroll{
   background:var(--sbi-surface)!important;color:var(--sbi-text)!important;
 }
 .professional-dashboard .latest-panel .section-heading h2,
 .professional-dashboard .latest-panel h2{
   color:var(--sbi-text)!important;opacity:1!important;
 }
 .professional-dashboard .latest-panel .text-link{color:var(--sbi-primary)!important}
 .professional-dashboard .latest-panel table,
 .professional-dashboard .latest-panel .dash-table,
 .professional-dashboard .latest-panel .modern-table{
   background:var(--sbi-surface)!important;color:var(--sbi-text)!important;
 }
 .professional-dashboard .latest-panel table thead th,
 .professional-dashboard .latest-panel .dash-table thead th,
 .professional-dashboard .latest-panel .modern-table thead th{
   background:color-mix(in srgb,var(--sbi-primary) 12%,var(--sbi-surface))!important;
   color:var(--sbi-text)!important;border-color:color-mix(in srgb,var(--sbi-text) 14%,var(--sbi-surface))!important;
 }
 .professional-dashboard .latest-panel table tbody tr,
 .professional-dashboard .latest-panel .dash-table tbody tr,
 .professional-dashboard .latest-panel .modern-table tbody tr{
   background:var(--sbi-surface)!important;
 }
 .professional-dashboard .latest-panel table tbody td,
 .professional-dashboard .latest-panel .dash-table tbody td,
 .professional-dashboard .latest-panel .modern-table tbody td{
   background:var(--sbi-surface)!important;color:var(--sbi-text)!important;
   border-color:color-mix(in srgb,var(--sbi-text) 13%,var(--sbi-surface))!important;
 }
 .professional-dashboard .latest-panel table tbody tr:hover td{background:color-mix(in srgb,var(--sbi-primary) 6%,var(--sbi-surface))!important}
 html[data-sbi-style="dark"] .professional-dashboard .latest-panel,
 html[data-sbi-style="dark"] .professional-dashboard .latest-panel .section-heading,
 html[data-sbi-style="dark"] .professional-dashboard .latest-panel .table-scroll,
 html[data-sbi-style="dark"] .professional-dashboard .latest-panel table,
 html[data-sbi-style="dark"] .professional-dashboard .latest-panel .dash-table,
 html[data-sbi-style="dark"] .professional-dashboard .latest-panel .modern-table{background:#1f2937!important;color:#e5edf7!important}
 html[data-sbi-style="dark"] .professional-dashboard .latest-panel h2{color:#e5edf7!important}
 html[data-sbi-style="dark"] .professional-dashboard .latest-panel table thead th{background:#273449!important;color:#e5edf7!important}
 html[data-sbi-style="dark"] .professional-dashboard .latest-panel table tbody td{background:#1f2937!important;color:#e5edf7!important;border-color:#374151!important}

`;
 /* Theme preferences are account-scoped in Supabase, not shared browser storage. */
 return s;
}
async function load(){
 
 try{
  if(typeof supabaseClient==='undefined')return readyResolve(clean(DEFAULTS));
  const {data:userData,error:userError}=await supabaseClient.auth.getUser();
  if(userError||!userData?.user)return readyResolve(clean(DEFAULTS));
  const {data,error}=await supabaseClient.from('sbi_user_interface_settings').select('settings').eq('user_id',userData.user.id).maybeSingle();
  if(!error&&data?.settings)apply(data.settings);
 }catch(e){console.warn('Interface SBI: lecture des paramètres impossible',e)}
 readyResolve(current);
}
async function save(value){
 const settings=clean(value);
 if(typeof supabaseClient==='undefined')throw new Error('Connexion Supabase indisponible.');
 const {data:userData,error:userError}=await supabaseClient.auth.getUser();
 if(userError||!userData?.user)throw new Error('Connectez-vous pour enregistrer les paramètres.');
 const {error}=await supabaseClient.from('sbi_user_interface_settings').upsert({user_id:userData.user.id,settings,updated_at:new Date().toISOString()},{onConflict:'user_id'});
 if(error)throw error;
 apply(settings);
 return settings;
}
window.SBI_INTERFACE_THEME={defaults:DEFAULTS,presets:PRESETS,apply,save,ready,load,getCurrent:()=>({...current})};
load();
})();