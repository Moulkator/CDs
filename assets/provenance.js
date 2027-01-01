/* Petite fenêtre affichée quand un album entre dans la collection (« Possédé », badge « Acheté », « → Collec. »)
   ou quand on le commande : provenance (ou boutique) et date.
   Provenance.demander({groupe, album, pochette, info}, function(historique){ … })        provenance et date facultatives
   Provenance.commander({groupe, album, pochette, info}, function(date, boutique){ … })   boutique facultative
   Rien n'est appelé si on annule. */
(function(){
  'use strict';
  var MOIS=['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'], DEFAUT=['Bandcamp','Discogs','Site officiel','Cadeau','Magasin','Concert'], BOUTIQUES=['Bandcamp','Discogs','Site officiel','Fnac','Amazon'], PAS_BOUTIQUE=/^(cadeau|offert|don|concert|magasin|promo|achat)(?![a-zà-ÿ])/i;
  var fen=null, suite=null, cmd=false, tactile=!(window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches);
  function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function fmt(iso){ var p=String(iso||'').split('-'); return p.length===3?(+p[2])+' '+MOIS[+p[1]-1]+' '+p[0]:''; }
  // texte du champ « Historique » : « Acheté le 1 janv. 2027 · Bandcamp », « Reçu le 25 déc. 2026 · Cadeau de JC »
  function composer(prov, date){ prov=String(prov||'').replace(/\s+/g,' ').trim(); var d=date?(/^(cadeau|offert|don)(?![a-zà-ÿ])/i.test(prov)?'Reçu le ':'Acheté le ')+fmt(date):''; return [d,prov].filter(Boolean).join(' · '); }
  // provenances déjà utilisées dans la collection, les plus fréquentes d'abord
  function connues(){ var n={}, ordre=[]; Sync.regarder('collection').concat(Sync.regarder('badges').commandes||[]).forEach(function(r){
      var p=String(r.historique||'').replace(/(command[ée]e?|re[çc]ue?|achet[ée]e?)\s+le\s+\d{1,2}(er)?\s+[a-zéèû]+\.?\s+\d{4}/gi,' ').replace(/\s*\?+\s*$/,'').replace(/\s+/g,' ').replace(/^[\s,;·–—-]+|[\s,;·–—-]+$/g,''); if(!p || p.length>60) return;
      var k=p.toLowerCase(); if(!n[k]){ n[k]={t:p,c:0}; ordre.push(n[k]); } n[k].c++; });
    return ordre.sort(function(a,b){ return b.c-a.c; }); }

  function creer(){
    fen=document.createElement('dialog'); fen.id='provFen'; fen.setAttribute('aria-labelledby','provTitre');
    fen.innerHTML='<form method="dialog"><div class="pv-tete"><div class="aj-cov pv-cov"></div><div class="aj-txt"><div id="provTitre" class="pv-titre"></div><div class="aj-t pv-alb"></div><div class="aj-g pv-grp"></div></div></div>'+
      '<label class="pv-champ"><span class="pv-l1"></span> <span class="aj-mut">(facultatif)</span><input type="text" id="provTexte" list="provListe" maxlength="200" autocomplete="off"></label><datalist id="provListe"></datalist><div class="h-chips pv-chips"></div>'+
      '<label class="pv-champ pv-date"><span class="pv-l2"></span><span class="aj-mut pv-l3"></span><span class="pv-dl"><input type="date" id="provDate"><button type="button" class="h-plus" id="provSansDate">Sans date</button></span></label>'+
      '<p class="aj-mut pv-info"></p><div class="pv-actions"><button type="button" class="pv-non" id="provNon">Annuler</button><button type="submit" class="pv-oui"></button></div></form>';
    document.body.appendChild(fen);
    var q=function(s){ return fen.querySelector(s); };
    q('form').addEventListener('submit',function(e){ e.preventDefault(); var f=suite, t=q('#provTexte').value.replace(/\s+/g,' ').trim(), d=q('#provDate').value; suite=null; fen.close(); if(!f) return; if(cmd) f(d||Sync.aujourdhui(), t); else f(composer(t,d)); });
    q('#provNon').addEventListener('click',function(){ fen.close(); });
    q('#provSansDate').addEventListener('click',function(){ q('#provDate').value=''; });
    fen.addEventListener('close',function(){ suite=null; });
    fen.addEventListener('click',function(e){ e.stopPropagation(); if(e.target===fen) fen.close(); });       // clic à côté = annuler
    fen.addEventListener('keydown',function(e){ if(e.key==='Escape') e.stopPropagation(); });                // ne ferme pas aussi le panneau derrière
    q('.pv-chips').addEventListener('click',function(e){ var b=e.target.closest('button'); if(!b) return; var i=q('#provTexte'); i.value=i.value===b.textContent?'':b.textContent; marquer(); if(!tactile){ i.focus(); i.setSelectionRange(i.value.length,i.value.length); } });
    q('#provTexte').addEventListener('input',marquer);
    function marquer(){ var v=q('#provTexte').value.trim().toLowerCase(); Array.prototype.forEach.call(q('.pv-chips').children,function(b){ b.classList.toggle('on',b.textContent.toLowerCase()===v); }); }
  }

  function demander(a, f){ ouvrir(a, f, false); }
  function commander(a, f){ ouvrir(a, f, true); }
  function ouvrir(a, f, commande){
    if(!fen) creer(); var q=function(s){ return fen.querySelector(s); }, c=connues(), vus={}; cmd=commande; if(cmd) c=c.filter(function(x){ return !PAS_BOUTIQUE.test(x.t); });
    q('#provTitre').textContent=cmd?'Noter une commande':'Ajouter à ma collection'; q('.pv-l1').textContent=cmd?'Boutique':'Provenance'; q('#provTexte').placeholder=cmd?'Bandcamp, Discogs, site du label…':'Bandcamp, cadeau de…, concert…';
    q('.pv-l2').textContent=cmd?'Date de la commande':'Date '; q('.pv-l3').textContent=cmd?'':'(efface-la si tu l’as depuis longtemps)'; q('#provSansDate').style.display=cmd?'none':''; q('#provDate').required=cmd; q('.pv-oui').textContent=cmd?'🛒 Commandé':'📀 Ajouter';
    suite=f; q('.pv-alb').textContent=a.album||''; q('.pv-grp').textContent=a.groupe||''; q('.pv-info').textContent=a.info||''; q('.pv-info').style.display=a.info?'':'none';
    q('.pv-cov').innerHTML=a.pochette?'<img src="'+esc(a.pochette)+'" alt="" data-g="'+esc(a.groupe)+'" data-a="'+esc(a.album)+'">':'♫';
    q('#provTexte').value=a.provenance||''; q('#provDate').value=Sync.aujourdhui(); q('#provDate').max=Sync.aujourdhui();
    q('.pv-chips').innerHTML=c.filter(function(x){ return x.c>1; }).map(function(x){ return x.t; }).concat(cmd?BOUTIQUES:DEFAUT).filter(function(t){ var k=t.toLowerCase(); if(vus[k]) return false; vus[k]=1; return true; }).slice(0,6).map(function(t){ return '<button type="button" class="h-chip">'+esc(t)+'</button>'; }).join('');
    q('#provListe').innerHTML=c.map(function(x){ return '<option value="'+esc(x.t)+'">'; }).join('');
    fen.showModal(); if(tactile) q('.pv-oui').focus(); else q('#provTexte').focus(); // sur téléphone, le clavier ne s'ouvre que si on touche le champ
  }
  window.Provenance={demander:demander, commander:commander, composer:composer};
})();
