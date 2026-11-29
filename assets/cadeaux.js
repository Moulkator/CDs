/* Réservations de cadeaux (liste de souhaits).
   - Les invités cliquent « 🎁 Je compte l'offrir » : l'album passe en « Déjà réservé » pour les autres.
   - Les réservations sont enregistrées dans un Google Sheet (Apps Script publié en application web).
   - Rien n'est affiché sur un appareil qui contient le jeton GitHub du propriétaire (surprise préservée).
   - Remise à zéro automatique chaque année le 15 février (faite par le script du Sheet). */
(function(){
  // Adresse de l'application web Apps Script (se termine par /exec)
  var URL = 'https://script.google.com/macros/s/AKfycbyZuk6APZTqQBGtOjKa9a_K-Fp_8mVy7sHAcd-ag66xHM6jJvddj8TYUIGm-7QRah48/exec';

  var LS_MIENS='cadeaux-miens-v1', LS_VU='cadeaux-vu-v1', LS_PRENOM='cadeaux-prenom-v1', LS_CACHE='cadeaux-cache-v1', LS_TIP='cadeaux-tip-ferme-v1';
  var resas={};          // clé album -> {id, n}
  var charge=false, dernier=null;

  function ls(k,d){ try{ var v=localStorage.getItem(k); return v?JSON.parse(v):d; }catch(e){ return d; } }
  function lsSet(k,v){ try{ if(v==null) localStorage.removeItem(k); else localStorage.setItem(k,JSON.stringify(v)); }catch(e){} }
  function proprio(){ try{ return !!localStorage.getItem('gh-token-v1'); }catch(e){ return false; } }
  function actif(){ return !!URL && !proprio(); }
  function norm(s){ return (s==null?'':String(s)).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(); }
  function cle(g,a){ return (norm(g)+'|'+norm(a).replace(/\b(deluxe|edition|bonus|remastered|remaster|digipak|version)\b/g,'')).replace(/ /g,''); }
  function esc(s){ return (s==null?'':String(s)).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  // Brouillage léger : un coup d'œil au Sheet ne gâche pas la surprise
  // préfixe « ~ » : sans lui, Google Sheets prend un texte commençant par = ou + pour une formule (#ERROR!)
  function brouille(s){ s=String(s||''); if(!s) return ''; return '~'+btoa(unescape(encodeURIComponent(s))).split('').reverse().join(''); }
  function debrouille(s){ s=String(s||'').replace(/^~/,''); if(!s) return ''; try{ return decodeURIComponent(escape(atob(s.split('').reverse().join('')))); }catch(e){ return ''; } }
  function hasard(){ return 'r'+Math.random().toString(36).slice(2,10)+Date.now().toString(36); }

  function appel(params, ok, ko){
    var cb='cadeaux_'+Date.now()+'_'+Math.floor(Math.random()*1e6), sc=document.createElement('script');
    var t=setTimeout(function(){ fin(); ko&&ko(); },15000);
    function fin(){ clearTimeout(t); try{ delete window[cb]; }catch(e){ window[cb]=void 0; } if(sc.parentNode) sc.parentNode.removeChild(sc); }
    window[cb]=function(d){ fin(); ok&&ok(d||{}); };
    sc.onerror=function(){ fin(); ko&&ko(); };
    var q=Object.keys(params).map(function(k){ return k+'='+encodeURIComponent(params[k]); }).join('&');
    sc.src=URL+'?'+(q?q+'&':'')+'callback='+cb+'&_='+Date.now(); document.body.appendChild(sc);
  }
  function appliquer(list){
    resas={}; (list||[]).forEach(function(x){ var k=debrouille(x.k); if(k) resas[k]={id:x.id, n:debrouille(x.n)}; });
    // mes réservations annulées ailleurs ou remises à zéro : on les oublie
    var m=ls(LS_MIENS,{}), ch=false; Object.keys(m).forEach(function(k){ if(!resas[k] || resas[k].id!==m[k].id){ delete m[k]; ch=true; } }); if(ch) lsSet(LS_MIENS,m);
    lsSet(LS_CACHE,{t:Date.now(), list:list||[]}); charge=true; majTout();
  }
  function charger(){ if(!actif()) return; appel({}, function(r){ if(r.ok) appliquer(r.list); }, function(){}); }

  function resa(g,a){ if(!actif()) return null; var k=cle(g,a), r=resas[k]; if(!r) return null; var m=ls(LS_MIENS,{})[k]; return {n:r.n||'', mien:!!(m&&m.id===r.id)}; }

  function reserver(g,a,fini){
    if(!actif()) return; var k=cle(g,a);
    if(resas[k]){ alert('Cet album est déjà réservé par quelqu\'un d\'autre.'); return; }
    var p=prompt('🎁 « '+a+' » de '+g+'\n\nTon prénom (facultatif, visible uniquement des autres invités) :', ls(LS_PRENOM,'')||'');
    if(p===null) return; p=p.trim().slice(0,40); lsSet(LS_PRENOM,p);
    var id=hasard(), s=hasard();
    appel({action:'add', id:id, k:brouille(k), n:brouille(p), s:s}, function(r){
      if(r.deja){ alert('Oups, quelqu\'un vient juste de le réserver !'); }
      else if(r.plein){ alert('Impossible d\'enregistrer la réservation pour le moment (liste pleine). Préviens Alexis !'); }
      else if(r.ok){ var m=ls(LS_MIENS,{}); m[k]={id:id,s:s,g:g,a:a}; lsSet(LS_MIENS,m); var vu=ls(LS_VU,null); if(vu&&vu.k===k) lsSet(LS_VU,null); toast('🎁 Réservé ! Les autres verront qu\'il est pris.'); }
      if(r.list) appliquer(r.list); fini&&fini();
    }, function(){ alert('Impossible d\'enregistrer la réservation pour le moment. Réessaie dans un instant.'); });
  }
  function annuler(g,a,fini){
    var k=cle(g,a), m=ls(LS_MIENS,{}), x=m[k]; if(!x) return;
    if(!confirm('Annuler ta réservation de « '+a+' » ?\nL\'album redeviendra disponible pour les autres.')) return;
    appel({action:'del', id:x.id, s:x.s}, function(r){ delete m[k]; lsSet(LS_MIENS,m); toast('Réservation annulée'); if(r.list) appliquer(r.list); fini&&fini(); },
      function(){ alert('Impossible d\'annuler pour le moment. Réessaie dans un instant.'); });
  }

  function toast(t){ var el=document.getElementById('toast'); if(!el){ return; } el.textContent=t; el.style.display='block'; clearTimeout(toast._t); toast._t=setTimeout(function(){ el.style.display='none'; },2600); }

  /* ---------- Affichage ---------- */
  function badgeCouv(hote, r){
    var old=hote.querySelector(':scope > .resa-cov'); if(old) old.remove(); if(!r) return;
    var b=document.createElement('span'); b.className='resa-cov'+(r.mien?' mien':''); b.textContent=r.mien?'🎁 Réservé par toi':'🎁 Réservé';
    hote.appendChild(b);
  }
  // Album en grand (Album aléatoire de la liste de souhaits)
  function principal(d){
    if(d) dernier=d; d=dernier; var links=document.getElementById('vLinks'); if(!links) return;
    var box=document.getElementById('vResa');
    if(!box){ box=document.createElement('div'); box.id='vResa'; links.insertAdjacentElement('afterend',box);
      links.addEventListener('click',function(e){ var lien=e.target.closest&&e.target.closest('a'); if(!lien||!actif()||!dernier) return; var k=cle(dernier.groupe,dernier.album); if(resas[k]) return; lsSet(LS_VU,{k:k,g:dernier.groupe,a:dernier.album,t:Date.now(),sid:session()}); }); }
    var img=document.getElementById('cardImg'), wrap=document.getElementById('vCouv');
    if(img && !wrap){ wrap=document.createElement('div'); wrap.id='vCouv'; img.parentNode.insertBefore(wrap,img); wrap.appendChild(img); var ph=document.getElementById('cardPh'); if(ph) wrap.appendChild(ph); }
    var r=(actif()&&d&&d.groupe)?resa(d.groupe,d.album):null;
    if(wrap){ badgeCouv(wrap,r); wrap.classList.toggle('resa-pris',!!(r&&!r.mien)); }
    var carte=links.closest('.card'); if(carte) carte.classList.toggle('resa-mien',!!(r&&r.mien));
    if(!actif()||!d||!d.groupe){ box.innerHTML=''; box.style.display='none'; links.style.display=''; return; }
    box.style.display='';
    if(r && !r.mien){ links.style.display='none'; box.className='resa-box pris'; box.innerHTML='<span class="resa-badge">🎁 Déjà réservé'+(r.n?' par '+esc(r.n):'')+'</span><div class="resa-txt">Quelqu\'un compte déjà l\'offrir.</div>'; return; }
    links.style.display='';
    if(r && r.mien){ box.className='resa-box mien'; box.innerHTML='<span class="resa-badge">🎁 Tu as réservé cet album</span><button type="button" class="resa-annul">Annuler ma réservation</button>'; box.querySelector('.resa-annul').onclick=function(){ annuler(d.groupe,d.album); }; return; }
    box.className='resa-box libre'; box.innerHTML='<button type="button" class="resa-btn">🎁 Je compte l\'offrir</button><div class="resa-txt">Clique avant de l\'acheter : les autres verront qu\'il est pris.</div>';
    box.querySelector('.resa-btn').onclick=function(){ reserver(d.groupe,d.album); };
  }
  // Vignettes (liste complète, suggestions) : grisées + badge
  function groupeAlbum(el){ var img=el.querySelector('img[data-g]'); if(img) return [img.getAttribute('data-g'),img.getAttribute('data-a')||''];
    var g=el.querySelector('.artistname')||el.querySelector('b'), a=el.querySelector('.cap b, .rw-album'); return g&&a?[g.textContent.trim(),a.textContent.trim()]:null; }
  function decorer(root){
    root=root||document; if(document.body.classList.contains('collection-mode')) return;
    Array.prototype.forEach.call(root.querySelectorAll('#listGrid .cell[data-idx], #recentWishGrid .rw-item'),function(el){
      var old=el.querySelector('.resa-tag'); if(old) old.remove(); el.classList.remove('resa-pris','resa-mien');
      var hote=el.querySelector('.coverwrap')||el.querySelector(':scope > .rw-cov');
      if(!hote){ var im=el.querySelector(':scope > img, :scope > .phsmall'); if(!im) return; hote=document.createElement('span'); hote.className='rw-cov'; im.parentNode.insertBefore(hote,im); hote.appendChild(im); }
      var ga=groupeAlbum(el), r=ga?resa(ga[0],ga[1]):null; badgeCouv(hote,r); if(!r) return;
      el.classList.add(r.mien?'resa-mien':'resa-pris');
      var t=document.createElement('span'); t.className='resa-tag'; t.textContent=r.mien?'🎁 Réservé par toi':'🎁 Déjà réservé'+(r.n?' ('+r.n+')':'');
      var cap=el.querySelector('.cap')||el; cap.appendChild(t);
    });
  }
  // Conseil en haut de la page + rappel « tu l'as commandé ? »
  function session(){ try{ var s=sessionStorage.getItem('cadeaux-sid'); if(!s){ s=hasard(); sessionStorage.setItem('cadeaux-sid',s); } return s; }catch(e){ return 'x'; } }
  function bandeaux(){
    var ctl=document.getElementById('mainControls'); if(!ctl) return;
    var tip=document.getElementById('cadeauxTip'); if(!tip){ tip=document.createElement('div'); tip.id='cadeauxTip'; ctl.insertAdjacentElement('beforebegin',tip); }
    var html='';
    if(actif()){
      var vu=ls(LS_VU,null);
      if(vu && (Date.now()-vu.t>30*864e5)){ lsSet(LS_VU,null); vu=null; }
      if(vu && charge && vu.sid!==session() && !resas[vu.k]) html+='<div class="resa-rappel">🛒 La dernière fois, tu as regardé <b>'+esc(vu.a)+'</b> de '+esc(vu.g)+'. Tu l\'as commandé ?<span><button type="button" class="resa-oui">Oui, je l\'offre</button><button type="button" class="resa-non">Non</button></span></div>';
      if(!ls(LS_TIP,false)) html+='<div class="resa-conseil"><button type="button" class="resa-x" title="Masquer">✕</button>🎄 <b>Tu veux m\'offrir un CD ?</b> Clique sur « 🎁 Je compte l\'offrir » <b>avant</b> de l\'acheter :<br>les autres verront qu\'il est pris, ça évite les doublons. Les albums grisés sont déjà réservés.</div>';
    }
    tip.innerHTML=html; tip.style.display=html?'':'none';
    var oui=tip.querySelector('.resa-oui'), non=tip.querySelector('.resa-non'), x=tip.querySelector('.resa-x');
    if(oui) oui.onclick=function(){ var v=ls(LS_VU,null); if(v) reserver(v.g,v.a,bandeaux); };
    if(non) non.onclick=function(){ lsSet(LS_VU,null); bandeaux(); };
    if(x) x.onclick=function(){ lsSet(LS_TIP,true); bandeaux(); };
  }
  function majTout(){ principal(); decorer(); bandeaux(); try{ document.dispatchEvent(new CustomEvent('cadeaux-maj')); }catch(e){} }

  window.Cadeaux={ actif:actif, resa:resa, reserver:reserver, annuler:annuler, principal:principal, decorer:decorer, cle:cle };

  function demarrer(){
    var c=ls(LS_CACHE,null); if(actif() && c && c.list && Date.now()-c.t<7*864e5) appliquer(c.list); else bandeaux();
    charger(); setInterval(function(){ if(!document.hidden) charger(); },120000);
    document.addEventListener('visibilitychange',function(){ if(!document.hidden) charger(); });
    document.addEventListener('owner-changed',function(){ majTout(); charger(); });
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',demarrer); else demarrer();
})();
