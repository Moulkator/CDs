/* Deux vues réservées au mode propriétaire :
   - « Derniers ajouts » (bouton de la collection) : ajouts récents et commandes, même déjà reçues ;
   - page « Historique » : chaque enregistrement du site, avec de quoi l'annuler (voir Sync.journal / Sync.annuler). */
(function(){
  'use strict';
  function $(id){ return document.getElementById(id); }
  function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  var COURTS=['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
  var LONGS=['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
  var JOURS=['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];
  function fmt(iso){ var p=String(iso||'').split('-'); return p.length===3?(+p[2])+' '+COURTS[+p[1]-1]+' '+p[0]:''; }
  function jours(a,b){ return Math.round((Date.parse(b)-Date.parse(a))/864e5); }
  function pluriel(n,m){ return n+' '+m+(n>1?'s':''); }

  /* ============================================================ Derniers ajouts */
  // « 10 déc. 2026 » → 2026-12-10
  var RE_DATE='(\\d{1,2})(?:er)?\\s+(janv|f[ée]vr|mars|avr|mai|juin|juil|ao[ûu]t|sept|oct|nov|d[ée]c)[a-zéû]*\\.?\\s+(\\d{4})';
  function dateApres(txt, mot){ var m=new RegExp(mot+'\\s+le\\s+'+RE_DATE,'i').exec(txt||''); if(!m) return ''; var n=m[2].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''), L=['janv','fevr','mars','avr','mai','juin','juil','aout','sept','oct','nov','dec'], i=L.indexOf(n); return i<0?'':m[3]+'-'+String(i+1).padStart(2,'0')+'-'+String(m[1]).padStart(2,'0'); }
  // le texte « Historique » de la fiche passe avant les dates notées à part : c'est lui qu'on corrige à la main
  function ajouts(){
    var out=[]; (Sync.regarder('badges').commandes||[]).forEach(function(c){ out.push({r:c, cmd:c.date||'', attente:true, date:c.date||''}); });
    Sync.regarder('collection').forEach(function(r){ var cmd=dateApres(r.historique,'command[ée]e?')||r.commande_le||'', recu=dateApres(r.historique,'re[çc]ue?')||r.recu_le||'', d=(cmd&&recu)||r.ajoute_le||recu||''; if(!d) return; out.push({r:r, cmd:cmd, recu:recu, date:d}); });
    return out.sort(function(a,b){ return a.date<b.date?1:a.date>b.date?-1:0; }); }

  var filtreAj='tout';
  // ce que dit le champ « Historique » en plus des dates déjà affichées : la provenance
  function provenance(x){ var h=String(x.r.historique||''), ote=function(mot,iso){ h=h.replace(new RegExp(mot+'\\s+le\\s+'+RE_DATE,'i'),function(m){ return !iso||dateApres(m,mot)===iso?' ':m; }); };
    if(x.cmd){ ote('command[ée]e?'); ote('re[çc]ue?'); } else ote('re[çc]ue?',x.date); ote('achet[ée]e?',x.date); return h.replace(/\s+/g,' ').replace(/^[\s,;·–—-]+|[\s,;·–—-]+$/g,''); }
  function ligneAjout(x,i){
    var r=x.r, info='', p=provenance(x), n=String(r.note||'').trim();
    if(x.attente){ var att=x.cmd?jours(x.cmd,Sync.aujourdhui()):0; info='🛒 Commandé le '+esc(fmt(x.cmd))+' · <b class="aj-att">en attente'+(att>0?' depuis '+pluriel(att,'jour'):'')+'</b>'; }
    else if(x.cmd && x.recu){ var j=jours(x.cmd,x.recu); info='🛒 Commandé le '+esc(fmt(x.cmd))+' <span class="aj-fl">→</span> 📦 reçu le '+esc(fmt(x.recu))+(j>0?' <span class="aj-mut">('+pluriel(j,'jour')+')</span>':''); }
    else info='📀 Ajouté le '+esc(fmt(x.date));
    info+=p?'<div class="aj-prov">'+esc(p)+'</div>':'<div><button type="button" class="aj-plus" data-i="'+i+'">＋ Ajouter la provenance</button></div>';
    if(n) info+='<div class="aj-mut aj-note">📝 '+esc(n)+'</div>';
    return '<div class="aj-row"><div class="aj-cov">'+(r.pochette?'<img src="'+esc(r.pochette)+'" alt="" loading="lazy" data-g="'+esc(r.groupe)+'" data-a="'+esc(r.album)+'">':'♫')+'</div><div class="aj-txt"><div class="aj-t">'+esc(r.album)+'</div><div class="aj-g">'+esc(r.groupe)+'</div><div class="aj-i">'+info+'</div></div><button type="button" class="aj-mod" data-i="'+i+'" title="Modifier cet album" aria-label="Modifier '+esc(r.album)+'">✎</button></div>'; }
  function rendreAjouts(){
    var tous=ajouts(), cmds=tous.filter(function(x){ return !!x.cmd; }), autres=tous.filter(function(x){ return !x.cmd; }), l=filtreAj==='cmd'?cmds:filtreAj==='autres'?autres:tous, att=l.filter(function(x){ return x.attente; }), faits=l.filter(function(x){ return !x.attente; });
    $('ajChips').innerHTML=[['tout','Tout',tous.length],['cmd','Commandes',cmds.length],['autres','Autres ajouts',autres.length]].map(function(c){ return '<button type="button" class="h-chip'+(filtreAj===c[0]?' on':'')+'" data-f="'+c[0]+'">'+c[1]+' <span>'+c[2]+'</span></button>'; }).join('');
    var html=att.length?'<h3 class="h-jour">En attente de réception</h3><div class="aj-liste">'+att.map(function(x){ return ligneAjout(x,tous.indexOf(x)); }).join('')+'</div>':'', mois='';
    faits.forEach(function(x){ var m=x.date.slice(0,7); if(m!==mois){ if(mois) html+='</div>'; mois=m; var t=LONGS[+m.slice(5)-1]; html+='<h3 class="h-jour">'+t.charAt(0).toUpperCase()+t.slice(1)+' '+m.slice(0,4)+'</h3><div class="aj-liste">'; } html+=ligneAjout(x,tous.indexOf(x)); });
    if(mois) html+='</div>';
    $('ajListe').innerHTML=html||'<div class="h-vide">Rien pour ce filtre.</div>';
    Array.prototype.forEach.call($('ajListe').querySelectorAll('.aj-mod,.aj-plus'),function(b){ b.addEventListener('click',function(){ var x=tous[+b.getAttribute('data-i')]; ListesAPI.modifier(x.r,{commande:x.attente, provenance:b.classList.contains('aj-plus')}); }); });
    Array.prototype.forEach.call($('ajChips').children,function(b){ b.addEventListener('click',function(){ filtreAj=b.getAttribute('data-f'); rendreAjouts(); }); }); }
  function fermerAjouts(){ $('ajoutsModal').classList.remove('show'); }
  $('ajoutsBtn').addEventListener('click',function(){ rendreAjouts(); $('ajoutsModal').classList.add('show'); $('ajoutsModal').scrollTop=0; });
  $('ajoutsClose').addEventListener('click',fermerAjouts);
  $('ajoutsModal').addEventListener('click',function(e){ if(e.target===$('ajoutsModal')) fermerAjouts(); });
  document.addEventListener('keydown',function(e){ if(e.key==='Escape' && !$('albumModal').classList.contains('show')) fermerAjouts(); });
  window.addEventListener('hashchange',fermerAjouts);

  /* ============================================================ Page Historique */
  var ORDRE=['collection','badges','wishlist','suivi'];
  var FILTRES=[['tout','Tout',ORDRE],['collection','Collection',['collection']],['wishlist','Liste de souhaits',['wishlist']],['badges','Badges et commandes',['badges']],['suivi','Sorties suivies',['suivi']]];
  var CHAMPS={groupe:'groupe',album:'titre',style:'style',pays:'pays',langue:'langue',annee:'année',duree:'durée',historique:'historique',note:'note',date:'date',precision:'précision de la date'};
  var H={filtre:'tout', sources:{}, ancien:null, ouverts:{}, resultats:{}, occupe:false, erreur:''};
  ORDRE.forEach(function(n){ H.sources[n]={page:0,fini:false,l:[]}; });

  function fichiers(){ return FILTRES.filter(function(f){ return f[0]===H.filtre; })[0][2]; }
  function lireAncien(){ if(H.ancien) return Promise.resolve(); return fetch('data/historique-ancien.json').then(function(r){ return r.ok?r.json():{}; }).catch(function(){ return {}; }).then(function(d){ H.ancien=d; }); }
  function completer(e){ if(!e.det) e.det=(H.ancien||{})[e.f+':'+e.sha.slice(0,10)]||null; return e; }
  function pageSuivante(n){ var s=H.sources[n]; return Sync.journal(n,s.page+1).then(function(l){ s.page++; if(l.length<40) s.fini=true; var vus={}; s.l.forEach(function(e){ vus[e.sha]=1; }); l.forEach(function(e){ if(!vus[e.sha]) s.l.push(completer(e)); }); }); }
  // en dessous de cette date, il manque encore des pages d'au moins un fichier
  function limite(){ return Math.max.apply(null, fichiers().map(function(n){ var s=H.sources[n]; return s.fini?0:s.l.length?s.l[s.l.length-1].t:Infinity; })); }
  function visibles(){ var lim=limite(), l=[]; fichiers().forEach(function(n){ H.sources[n].l.forEach(function(e){ if(e.t>=lim && !(e.det && !e.det.o.length && !e.det.plus)) l.push(e); }); });
    l.sort(function(a,b){ return b.t-a.t; }); var g=[];
    l.forEach(function(e){ var d=g[g.length-1]; // un même geste (« je l'ai ») touche plusieurs listes à quelques secondes d'intervalle
      if(d && d.qui===e.qui && d.fin-e.t<=10000 && !d.p.some(function(x){ return x.f===e.f; })){ d.p.push(e); d.fin=e.t; } else g.push({t:e.t, fin:e.t, qui:e.qui, p:[e]}); });
    g.forEach(function(x){ x.p.sort(function(a,b){ return ORDRE.indexOf(a.f)-ORDRE.indexOf(b.f); }); x.id=x.p.map(function(e){ return e.sha.slice(0,8); }).join('-'); }); return g; }

  async function charger(plus){
    if(H.occupe) return; H.occupe=true; H.erreur=''; rendre();
    try{ await lireAncien(); var but=plus?visibles().length+15:15;
      for(var tour=0; tour<8; tour++){ var lim=limite(); if(lim===0 || (isFinite(lim) && visibles().length>=but)) break;
        await Promise.all(fichiers().filter(function(n){ var s=H.sources[n]; return !s.fini && (!s.l.length || s.l[s.l.length-1].t>=lim); }).map(pageSuivante)); }
    }catch(e){ H.erreur=e.status===401||e.status===403?'GitHub refuse le jeton (expiré ?).':'Impossible de lire l’historique (pas de réseau ?).'; }
    H.occupe=false; rendre(); }
  // après un enregistrement : on ajoute seulement les nouveautés en tête
  var tNouv=null;
  function nouveautes(){ if(!ouverte()) return; clearTimeout(tNouv); tNouv=setTimeout(function(){ Promise.all(ORDRE.filter(function(n){ return H.sources[n].page>0; }).map(function(n){ return Sync.journal(n,1).then(function(l){ var s=H.sources[n], vus={}; s.l.forEach(function(e){ vus[e.sha]=1; }); s.l=l.filter(function(e){ return !vus[e.sha]; }).map(completer).concat(s.l); }); })).then(rendre,function(){}); },1200); }

  function image(v){ return /^https?:|^data\/pochettes/.test(v)?'<img class="h-poch" src="'+esc(v)+'" alt="" loading="lazy">':'<i>'+(v?esc(v):'aucune')+'</i>'; }
  function champ(f,v){ if(f==='pochette') return 'pochette '+image(v[0])+' → '+image(v[1]); if(f==='manual_verified') return v[1]?'marqué comme vérifié':'n’est plus marqué vérifié';
    var q=function(x){ return x?'<q>'+esc(x)+'</q>':'<i>vide</i>'; }; return esc(CHAMPS[f]||f)+' '+q(v[0])+' → '+q(v[1]); }
  function phrase(f,o){ var n='<b>'+esc(o.n)+'</b>', p=o.t==='+', S;
    if(f==='collection') return o.t==='~'?n+' : '+Object.keys(o.c).map(function(c){ return champ(c,o.c[c]); }).join(' ; '):n+(p?' ajouté à la collection':' retiré de la collection');
    if(f==='wishlist') return o.t==='~'?n+' <span class="aj-mut">(liste de souhaits)</span> : '+Object.keys(o.c).map(function(c){ return champ(c,o.c[c]); }).join(' ; '):n+(p?' ajouté à la liste de souhaits':' retiré de la liste de souhaits');
    if(f==='suivi') return o.t==='~'?n+' <span class="aj-mut">(sortie suivie)</span> : '+Object.keys(o.c).map(function(c){ return champ(c,o.c[c]); }).join(' ; '):n+(p?' ajouté aux sorties suivies':' retiré des sorties suivies');
    S=o.s; if(S==='statuts_sorties'||S==='statuts_decouvrir'){ var v=o.v||['','']; return n+' : '+(v[0]?'«\u00a0'+esc(v[0])+'\u00a0»':'sans badge')+' → '+(v[1]?'«\u00a0'+esc(v[1])+'\u00a0»':'sans badge'); }
    if(S==='commandes') return n+(p?' : commandé':' n’est plus dans les commandes en cours');
    if(S==='achetes') return n+(p?' marqué « dans ma collection »':' n’est plus marqué « dans ma collection »');
    if(S==='souhaits') return n+(p?' marqué « souhaité »':' n’est plus marqué « souhaité »');
    if(S==='a_ecouter') return n+(p?' ajouté à « À écouter »':' retiré de « À écouter »');
    if(S==='masques') return n+(p?' masqué dans Découvertes':' réaffiché dans Découvertes');
    if(S==='sorties_exclues') return n+(p?' : sortie masquée':' : sortie réaffichée');
    if(S==='groupes_ignores') return n+(p?' : groupe plus suivi':' : groupe suivi à nouveau');
    if(S==='groupes_refuses') return p?'Un groupe homonyme signalé comme « mauvais groupe »':'Signalement « mauvais groupe » retiré';
    if(S==='youtube_skip') return p?'Une vidéo parasite bloquée':'Une vidéo débloquée';
    if(S==='notifs_vues') return n+(p?' : notification de sortie validée':' : notification de sortie réaffichée');
    return n; }
  function auteur(g){ var ap=''; g.p.some(function(e){ ap=e.det&&e.det.ap||''; return !!ap; }); if(ap) return (/^T[ée]l/.test(ap)?'📱 ':/^Tab/.test(ap)?'📱 ':'💻 ')+esc(ap); return g.qui==='sorties-bot'?'🤖 Robot':g.qui==='Claude'?'Claude':'Toi'; }
  function jourDe(t){ var d=new Date(t), a=new Date(), h=new Date(); h.setDate(h.getDate()-1); var k=function(x){ return x.toDateString(); }; if(k(d)===k(a)) return 'Aujourd’hui'; if(k(d)===k(h)) return 'Hier'; var j=JOURS[d.getDay()]; return j.charAt(0).toUpperCase()+j.slice(1)+' '+d.getDate()+' '+LONGS[d.getMonth()]+' '+d.getFullYear(); }
  function heure(t){ var d=new Date(t); return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }

  function carte(g){
    var lignes=[], plus=0, inconnus=[]; g.p.forEach(function(e,i){ if(!e.det){ inconnus.push([e,i]); return; } plus+=e.det.plus||0; e.det.o.forEach(function(o,j){ lignes.push({e:e,o:o,i:i,j:j}); }); });
    var tot=lignes.length+plus, ouvert=H.ouverts[g.id], vues=(ouvert||lignes.length<=6)?lignes:lignes.slice(0,5), an=g.p.some(function(e){ return e.det&&e.det.an; }), annulable=tot<=150 && g.p.every(function(e){ return !!e.parent; }), res=H.resultats;
    return '<article class="h-carte" data-id="'+esc(g.id)+'"><header><time>'+heure(g.t)+'</time><span>'+auteur(g)+'</span>'+(an?'<span class="h-tag">↩ annulation</span>':'')+(annulable&&tot>1?'<button type="button" class="h-tout" data-tout>'+(res[g.id]?'':'↩ Tout annuler')+'</button>':'')+'</header>'+
      vues.map(function(l){ var id=l.e.sha+':'+l.j, s={'+':'plus','-':'moins','~':'modif'}[l.o.t]; return '<div class="h-ligne"><span class="h-ico '+s+'">'+{'+':'+','-':'−','~':'✎'}[l.o.t]+'</span><div class="h-txt">'+phrase(l.e.f,l.o)+(res[id]?'<div class="h-res">'+esc(res[id])+'</div>':'')+'</div>'+(annulable&&!res[id]&&!res[g.id]?'<button type="button" class="h-un" data-i="'+l.i+'" data-j="'+l.j+'" title="Annuler ce changement" aria-label="Annuler ce changement">↩</button>':'')+'</div>'; }).join('')+
      (vues.length<lignes.length?'<button type="button" class="h-plus" data-ouvrir>Voir les '+(lignes.length-vues.length)+' autres changements</button>':'')+
      (plus&&vues.length===lignes.length?'<div class="aj-mut h-reste">… et '+pluriel(plus,'autre')+' dans le même enregistrement</div>':'')+
      inconnus.map(function(x){ return '<div class="h-ligne"><span class="h-ico modif">✎</span><div class="h-txt">'+esc(x[0].titre)+'</div><button type="button" class="h-plus" data-detail="'+x[1]+'">Voir le détail</button></div>'; }).join('')+
      (res[g.id]?'<div class="h-res">'+esc(res[g.id])+'</div>':'')+'</article>'; }

  function rendre(){ var box=$('hListe'); if(!box) return;
    $('hChips').innerHTML=FILTRES.map(function(f){ return '<button type="button" class="h-chip'+(H.filtre===f[0]?' on':'')+'" data-f="'+f[0]+'">'+f[1]+'</button>'; }).join('');
    Array.prototype.forEach.call($('hChips').children,function(b){ b.addEventListener('click',function(){ H.filtre=b.getAttribute('data-f'); rendre(); charger(false); }); });
    var lim=limite(), g=isFinite(lim)?visibles():[], html='', jour='';
    g.forEach(function(x){ var j=jourDe(x.t); if(j!==jour){ jour=j; html+='<h3 class="h-jour">'+j+'</h3>'; } html+=carte(x); });
    if(H.erreur) html+='<div class="h-vide">'+esc(H.erreur)+' <button type="button" class="h-plus" id="hPlus">Réessayer</button></div>';
    else if(H.occupe) html+='<div class="h-vide">Lecture de l’historique…</div>';
    else if(lim>0) html+='<button type="button" class="h-suite" id="hPlus">Voir plus ancien</button>';
    else html+='<div class="h-vide">'+(g.length?'C’est le début : le site est né le 18 septembre 2026.':'Rien pour ce filtre.')+'</div>';
    box.innerHTML=html; if($('hPlus')) $('hPlus').addEventListener('click',function(){ charger(true); });
    Array.prototype.forEach.call(box.querySelectorAll('.h-carte'),function(el){ var x=g.filter(function(y){ return y.id===el.getAttribute('data-id'); })[0]; if(x) lier(el,x); }); }

  function lier(el,g){
    var o=el.querySelector('[data-ouvrir]'); if(o) o.addEventListener('click',function(){ H.ouverts[g.id]=1; rendre(); });
    Array.prototype.forEach.call(el.querySelectorAll('[data-detail]'),function(b){ b.addEventListener('click',function(){ var e=g.p[+b.getAttribute('data-detail')]; b.disabled=true; b.textContent='Lecture…'; Promise.all([Sync.versionA(e.f,e.parent),Sync.versionA(e.f,e.sha)]).then(function(v){ e.det=Sync.details(e.f,v[0],v[1],80); rendre(); },function(){ b.disabled=false; b.textContent='Réessayer'; }); }); });
    Array.prototype.forEach.call(el.querySelectorAll('.h-un'),function(b){ b.addEventListener('click',function(){ var e=g.p[+b.getAttribute('data-i')], j=+b.getAttribute('data-j'); b.disabled=true; defaire([e], e.det.o[j]).then(function(t){ H.resultats[e.sha+':'+j]=t; rendre(); }); }); });
    var t=el.querySelector('[data-tout]'); if(t) t.addEventListener('click',function(){ var n=g.p.reduce(function(s,e){ return s+(e.det?e.det.o.length+(e.det.plus||0):0); },0);
      if(n>3 && !t._sur){ t._sur=1; t.textContent='Confirmer : annuler '+n+' changements'; t.classList.add('sur'); return; } t.disabled=true; defaire(g.p,null).then(function(x){ H.resultats[g.id]=x; rendre(); }); }); }

  // une seule ligne (o) ou tout l'enregistrement ; renvoie la phrase à afficher
  async function defaire(parts, o){
    var faits=0, passes=0, hors=[], INV={'+':'-','-':'+','~':'~'};
    try{ for(var i=0;i<parts.length;i++){ var e=parts[i]; var r=await Sync.annuler(e.f, e.sha, e.parent, function(op){
        if(o && (e.f==='badges'?(op.s!==o.s||op.k!==o.k):(op.t!==INV[o.t]||op.k!==(o.k2||o.k)))) return false;
        if(e.f==='wishlist' && op.t==='+' && window.ListesAPI && ListesAPI.horsListe(op.r)){ hors.push(op.r.album); return false; } return true; }); faits+=r.faits.length; passes+=r.passes.length; } }
    catch(err){ return err.message==='trop'?'Refusé : cela viderait plus de la moitié de la liste.':'Impossible de lire l’ancienne version (pas de réseau ?). Rien n’a été changé.'; }
    var t=faits?'✔ Annulé'+(o||faits===1?'':' ('+pluriel(faits,'changement')+')'):'Rien à annuler'; if(passes) t+=faits?' — '+pluriel(passes,'élément')+' modifié'+(passes>1?'s':'')+' depuis, laissé'+(passes>1?'s':'')+' tel'+(passes>1?'s':'')+' quel'+(passes>1?'s':''):' : déjà annulé, ou modifié depuis';
    if(hors.length) t+=' — « '+hors[0]+' » est dans ta collection ou commandé : il ne peut pas revenir dans la liste de souhaits';
    return t+'.'; }

  function ouverte(){ return location.hash==='#historique' && Sync.proprio(); }
  function arriver(){ if(!ouverte()) return; window.scrollTo(0,0); Sync.charger().then(function(){ if(fichiers().some(function(n){ return !H.sources[n].page; })) charger(false); else { rendre(); nouveautes(); } }); }
  window.addEventListener('hashchange',arriver);
  window.addEventListener('sync-envoye',nouveautes);
  window.addEventListener('sync',function(){ if($('ajoutsModal').classList.contains('show')) rendreAjouts(); });
  document.addEventListener('owner-changed',arriver);
  arriver();
})();
