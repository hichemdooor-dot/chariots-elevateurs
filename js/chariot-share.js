(() => {
  'use strict';
  const labels = {client:'Client', production:'Production', full:'Fiche complète'};
  const dateTime = date => new Date(date).toLocaleString('fr-DZ',{dateStyle:'short',timeStyle:'short',hour12:false});
  function element(tag, text, cls) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }

  // One field list for the preview, public page and PDF. No private fallback data.
  function sheet({audience, chariot:c}) {
    const special = /GERBEUR|TRANSPALETTE/i.test(c.engine);
    const sections = [
      ['Identification', [
        ...(audience === 'production' ? [['Client', c.client]] : []),
        ...(!special ? [['N° châssis', c.chassis]] : []),
        ['N° de série', c.serial_number], [special ? 'Modèle' : 'Moteur', c.engine],
        ...(!special ? [['N° moteur', c.engine_number]] : [])
      ]],
      ['Caractéristiques', [
        ['Capacité', c.capacity],
        ...(!/TRANSPALETTE/i.test(c.engine) ? [['Hauteur de levage', c.lifting_height]] : []),
        ...(!special ? [['Mât', c.mast_type], ['Fourches', c.fork_dimension], ['Pneus', c.tire_type], ['Couleur', c.color]] : [])
      ]]
    ];
    if (audience === 'production') {
      sections.push(['Production', [['Statut', c.status], ['Emplacement', c.stock]]],
        ['Observations en cours', [['', c.observations || 'Aucune observation en cours.']]]);
    } else if (c.delivery_date) {
      sections.push(['Livraison', [['Date de livraison', String(c.delivery_date).slice(0,10).split('-').reverse().join('/')]]]);
    }
    return {ref: (special ? c.serial_number : c.chassis) || c.serial_number || 'Équipement', audience, sections};
  }
  function render(target, data) {
    const {ref, audience, sections} = sheet(data);
    target.classList.add('sbi-share-sheet');
    target.replaceChildren(element('div','Fiche '+labels[audience]+' · '+ref,'ss-title'));
    for (const [heading, rows] of sections) {
      target.append(element('div',heading,'ss-section'));
      for (const [key,val] of rows) {
        const row = element('div',undefined,key ? 'ss-row' : 'ss-note');
        if (key) row.append(element('span',key));
        row.append(element('b',String(val ?? '').trim() || '—'));
        target.append(row);
      }
    }
  }
  async function pdf(data) {
    if (!window.jspdf?.jsPDF) throw Error('Module PDF indisponible. Rechargez la page.');
    const {ref,audience,sections} = sheet(data);
    const doc = new window.jspdf.jsPDF({unit:'mm',format:'a4',compress:true});
    const title = 'Fiche '+labels[audience]+' · '+ref;
    doc.setProperties({title,author:'BENOUATAS INDUSTRIE'});
    let y, page = 0;
    const navy = '#102c41', orange = '#bc4907';
    function header() {
      doc.setFillColor(navy).rect(0,0,210,30,'F');
      doc.setFillColor(orange).rect(0,30,210,1,'F');
      doc.setTextColor('#ffffff').setFont('helvetica','bold').setFontSize(20).text('SBI',16,18);
      doc.setFontSize(10).text('BENOUATAS INDUSTRIE',36,18);
      doc.text('FICHE '+labels[audience].toUpperCase(),194,18,{align:'right'});
      doc.setFontSize(9).setTextColor('#52697a').text('Édité le '+dateTime(Date.now()),16,287);
      doc.text('Page '+(++page),194,287,{align:'right'});
      y=43;
    }
    function room(mm) { if (y+mm>278) { doc.addPage(); header(); } }
    // Use browser fonts for values outside the PDF standard font's character set.
    function value(text,x,width) {
      const canvas=document.createElement('canvas');
      canvas.width=width*9; canvas.height=61;
      const ctx=canvas.getContext('2d');
      ctx.font='34px sans-serif'; ctx.fillStyle=navy;
      doc.setFont('helvetica','normal').setTextColor(navy).setFontSize(11);
      for (const part of String(text ?? '').trim().split(/\r?\n/)) {
        if (/^[\x20-\xff’—–œ]*$/i.test(part)) {
          for (const line of doc.splitTextToSize(part,width)) {
            room(6); doc.text(line,x,y); y+=6;
          }
        } else {
          let line='';
          const paint=()=>{
            room(7); ctx.clearRect(0,0,canvas.width,canvas.height);
            ctx.fillText(line,0,43); doc.addImage(canvas,'PNG',x,y-5,width,6.8); y+=7;
          };
          for (const ch of part) {
            if (ctx.measureText(line+ch).width>canvas.width) { paint(); line=''; }
            line+=ch;
          }
          paint();
        }
      }
    }
    header();
    value('Référence : '+ref,16,178);
    for (const [heading,rows] of sections) {
      room(23); y+=3;
      doc.setFillColor('#edf2f6').rect(16,y-5,178,8,'F');
      doc.setFont('helvetica','bold').setFontSize(10).setTextColor(orange).text(heading,19,y);
      y+=10;
      for (const [key,val] of rows) {
        room(8);
        if (key) doc.setTextColor('#52697a').setFontSize(10).text(key,19,y);
        value(String(val ?? '').trim() || '—',key ? 74 : 19,key ? 116 : 171);
        y+=2;
      }
    }
    const file = new File([doc.output('blob')],'SBI-'+audience+'-'+String(ref).replace(/[^A-Za-z0-9_-]/g,'-')+'.pdf',{type:'application/pdf'});
    if (navigator.canShare?.({files:[file]})) {
      try { await navigator.share({files:[file],title}); return; }
      catch (e) { if (e.name==='AbortError') return; }
    }
    const a=element('a');
    a.href=URL.createObjectURL(file); a.download=file.name; a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  }

  function open(client,qr,base) {
    if (document.getElementById('sbi-share')) return;
    const dialog=element('dialog');
    dialog.id='sbi-share';
    dialog.setAttribute('aria-labelledby','ss-heading');
    dialog.innerHTML=`
      <div class="ss-head"><strong id="ss-heading">Partager la fiche</strong><button aria-label="Fermer" class="ss-close">×</button></div>
      <div class="ss-tabs" role="group" aria-label="Destinataire ou gestion">
        <button data-mode="client">Client</button><button data-mode="production">Production</button><button data-mode="links">Gérer les liens</button>
      </div>
      <div class="ss-body"><div class="ss-message" role="status"></div><div class="ss-main"></div></div>
      <div class="ss-actions" hidden></div>`;
    document.body.append(dialog);
    const $=s=>dialog.querySelector(s);
    const main=$('.ss-main'), actions=$('.ss-actions'), message=$('.ss-message');
    let mode, sequence=0;
    const active=n=>dialog.open && n===sequence;
    dialog.onclose=()=>dialog.remove();
    $('.ss-close').onclick=()=>dialog.close();
    dialog.showModal();
    async function request(action,fields={}) {
      const {data,error}=await client.functions.invoke('sbi-share-chariot',{body:{qr_id:qr,action,...fields}});
      if (error) {
        const detail=await error.context?.json?.().catch(()=>null);
        throw Error(detail?.error || 'Service indisponible. Vérifiez la connexion et réessayez.');
      }
      if (!data || data.error) throw Error(data?.error || 'Réponse de partage invalide.');
      return data;
    }
    function button(text,fn,cls) {
      const b=element('button',text,cls);
      b.type='button';
      b.onclick=async()=>{
        const n=sequence;
        b.disabled=true;
        try { await fn(); }
        catch (e) { if (active(n)) {message.textContent=e.message; $('.ss-body').scrollTop=0;} }
        finally { b.disabled=false; }
      };
      return b;
    }
    function duration(initial=7) {
      const select=element('select');
      select.setAttribute('aria-label','Durée à partir de maintenant');
      for(const d of [1,7,30,90]) select.add(new Option(d===1?'24 heures':d+' jours',d,false,d===initial));
      return select;
    }
    function linkButtons(link) {
      const url=new URL(link.audience==='full'?'chariot.html':'partage-chariot.html',base);
      if (link.audience==='full') {
        url.searchParams.set('id',qr); url.searchParams.set('token',link.token);
      } else url.hash='token='+encodeURIComponent(link.token);
      const copy=button('Copier le lien',async()=>{
        try { await navigator.clipboard.writeText(url.href); copy.textContent='Lien copié'; }
        catch { window.prompt('Copiez le lien',url.href); }
      });
      const buttons=[copy];
      if (navigator.share) buttons.push(button('Partager',async()=>{
        try { await navigator.share({title:'SBI · Fiche '+labels[link.audience],url:url.href}); }
        catch(e){ if(e.name!=='AbortError') copy.click(); }
      },'ss-primary'));
      return buttons;
    }
    function manage({links,legacyBlocked}) {
      main.append(element('div',links.length?'Liens actifs · '+links.length:'Aucun nouveau lien actif','ss-section'));
      for (const link of links) {
        const item=element('div',undefined,'ss-link');
        item.append(element('strong',labels[link.audience]+' · '+dateTime(link.created_at)),
          element('p','Expire le '+dateTime(link.expires_at)),...linkButtons(link));
        const edit=element('div',undefined,'ss-edit'), days=duration();
        edit.append(days,button('Modifier la durée',async()=>{
          if (!confirm('Recalculer l’expiration à partir de maintenant ?')) return;
          await request('expire',{id:link.id,days:+days.value}); if(dialog.open) load('links');
        }),button('Révoquer',async()=>{
          if (!confirm('Désactiver définitivement ce lien ?')) return;
          await request('revoke',{id:link.id}); if(dialog.open) load('links');
        },'ss-danger'));
        item.append(edit); main.append(item);
      }
      main.append(element('p',legacyBlocked?'Anciens liens désactivés pour ce chariot.':
        'Les liens créés avant cette mise à jour ne sont pas listés. Vous pouvez les désactiver ensemble pour ce chariot.'));
      if (!legacyBlocked) main.append(button('Révoquer les anciens liens',async()=>{
        if (!confirm('Désactiver tous les anciens liens de ce chariot ? Les liens listés restent valides.')) return;
        await request('revoke_legacy'); if(dialog.open) load('links');
      },'ss-danger'));
    }
    async function load(next) {
      const n=++sequence;
      mode=next;
      for (const b of dialog.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
      main.replaceChildren(); actions.replaceChildren(); actions.hidden=true;
      message.textContent='Chargement…'; $('.ss-body').scrollTop=0;
      try {
        const data=await request(next==='links'?'list':'preview',{audience:next});
        if (!active(n)) return;
        message.textContent='';
        if (next==='links') return manage(data);
        if (data.audience!==next || !data.chariot) throw Error('Aperçu indisponible.');
        const card=element('div');
        render(card,data);
        main.append(element('p',next==='client'?'Aperçu client · Sans noms, stock ni observations.':
          'Aperçu production · Nom du client, emplacement et observations en cours inclus.'),card);
        const days=duration(), field=element('label','Validité du lien');
        field.append(days);
        const warning=element('small','Toute personne avec le lien peut consulter les données à jour. Le PDF reste une copie indépendante.');
        const row=element('div',undefined,'ss-buttons');
        const file=button('Partager en PDF',()=>pdf(data));
        row.append(file,button('Créer le lien',async()=>{
          const audience=next;
          const link=await request('create',{audience,days:+days.value});
          if (!active(n)) return;
          field.replaceChildren(element('strong','Expire le '+dateTime(link.expires_at)));
          row.replaceChildren(file,...linkButtons({...link,audience}));
        },'ss-primary'));
        actions.append(field,warning,row); actions.hidden=false;
      } catch(e) {
        if (active(n)) {message.textContent=e.message; main.append(button('Réessayer',()=>load(next)));}
      }
    }
    dialog.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>load(b.dataset.mode));
    load('client');
  }
  window.SbiChariotShare={open,render};
})();
