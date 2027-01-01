/* Synchronisation entre appareils (téléphone, PC…).

   Principe : le site (le dépôt GitHub) est la seule référence. Un navigateur ne garde JAMAIS sa propre copie
   des listes ; il garde seulement les gestes pas encore envoyés (« ajouter X », « retirer Y », « changer la
   pochette de Z »), et les rejoue un par un sur la version du moment. Deux appareils ne peuvent donc plus
   s'écraser l'un l'autre, et il n'y a plus de question à poser.

   Sync.charger()                     lit les données (à appeler une fois, renvoie une promesse)
   Sync.voir(nom) / regarder(nom)     version du site + gestes en attente (copie / lecture seule)
   Sync.modifier(nom, avant, apres)   enregistre la différence entre deux états, puis l'envoie
   Sync.rafraichir()                  reprend ce que les autres appareils ont changé
   Évènement window « sync » {nom, local} quand une donnée a changé. */
(function(root){
  'use strict';

  var LISTE='liste', BADGES='badges';
  var FICHIERS={
    collection:{chemin:'data/collection.json',       type:LISTE,  titre:'Collection', indent:0},
    wishlist:  {chemin:'data/wishlist.json',         type:LISTE,  titre:'Liste de souhaits', indent:0},
    suivi:     {chemin:'data/watchlist-manuel.json', type:LISTE,  titre:'Sorties suivies', indent:1,
                tri:function(a,b){ return (a.date||'9999')<(b.date||'9999')?-1:(a.date||'9999')>(b.date||'9999')?1:0; }},
    badges:    {chemin:'data/mes-badges.json',       type:BADGES, titre:'Badges', indent:1}
  };
  var NOMS=Object.keys(FICHIERS);

  /* ------------------------------------------------------------ fusion (fonctions pures) */
  function plat(s){ s=String(s==null?'':s); return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim() || s.trim().toLowerCase(); }
  function cle(r){ return plat(r&&r.groupe)+'|'+plat(r&&r.album); }
  function copie(x){ return x===undefined?undefined:JSON.parse(JSON.stringify(x)); }
  function texteDe(v){ return v==null?'':String(v); }
  // extraits Deezer : adresses qui expirent en quelques heures, inutile d'en faire une modification
  var IGNORES={preview:1};

  // repère chaque ligne par groupe|album (suivi de #2, #3… si le même album est présent plusieurs fois)
  function cles(liste){ var vus={}; return liste.map(function(r){ var c=cle(r), n=vus[c]=(vus[c]||0)+1; return n>1?c+'#'+n:c; }); }
  function rang(k){ var m=/#(\d+)$/.exec(k); return m?+m[1]:1; }

  function diffListe(avant, apres, norme){
    var A=(avant||[]).map(norme||copie), B=(apres||[]).map(norme||copie), ka=cles(A), kb=cles(B), ia={}, ib={}, modifs=[], retraits=[], ajouts=[];
    ka.forEach(function(k,i){ ia[k]=i; }); kb.forEach(function(k,i){ ib[k]=i; });
    function nom(r){ return texteDe(r.groupe)+' — '+texteDe(r.album); }
    kb.forEach(function(k,i){
      var b=B[i]; if(!(k in ia)){ ajouts.push({t:'+',k:k,n:nom(b),r:b}); return; }
      var a=A[ia[k]], c={}, n=0;
      Object.keys(Object.assign({},a,b)).forEach(function(f){ if(IGNORES[f]) return; if(texteDe(a[f])!==texteDe(b[f])){ c[f]=b[f]===undefined?null:b[f]; n++; } });
      if(n) modifs.push({t:'~',k:k,n:nom(b),c:c});
    });
    ka.forEach(function(k,i){ if(!(k in ib)) retraits.push({t:'-',k:k,n:nom(A[i])}); });
    retraits.sort(function(x,y){ return rang(y.k)-rang(x.k); }); // les doublons par la fin : retirer le n°1 renuméroterait le n°2
    return modifs.concat(retraits, ajouts);
  }

  function appliquerListe(liste, ops){
    var out=(liste||[]).slice(), idx=null;
    function trouver(k){ if(!idx){ idx={}; cles(out).forEach(function(c,i){ idx[c]=i; }); } return idx[k]; }
    (ops||[]).forEach(function(op){
      var i=trouver(op.k);
      if(op.t==='-'){ if(i!==undefined){ out.splice(i,1); idx=null; } }
      else if(op.t==='~'){ // l'album a été retiré depuis un autre appareil : le retrait l'emporte
        if(i===undefined) return; var r=Object.assign({},out[i]);
        Object.keys(op.c).forEach(function(f){ if(op.c[f]===null) delete r[f]; else r[f]=op.c[f]; });
        out[i]=r; if('groupe' in op.c || 'album' in op.c) idx=null; }
      else if(op.t==='+'){
        if(i===undefined){ out.push(copie(op.r)); idx=null; }
        else { var e=Object.assign({},out[i]); Object.keys(op.r).forEach(function(f){ if(!texteDe(e[f]) && texteDe(op.r[f])) e[f]=op.r[f]; }); out[i]=e; } } // déjà là : on complète seulement les vides
    });
    return out;
  }

  // badges : trois sortes de rubriques (dictionnaire, ensemble de mots, liste d'albums), fusionnées entrée par entrée
  var DICOS=['statuts_sorties','statuts_decouvrir'], ENSEMBLES=['masques','sorties_exclues','groupes_ignores','groupes_refuses','youtube_skip','notifs_vues'], ALBUMS=['commandes','achetes','souhaits','a_ecouter'];
  function canon(v){ if(Array.isArray(v)) return '['+v.map(canon).join(',')+']'; if(v&&typeof v==='object') return '{'+Object.keys(v).sort().map(function(k){ return JSON.stringify(k)+':'+canon(v[k]); }).join(',')+'}'; return JSON.stringify(v===undefined?null:v); }
  function aplatir(b){ b=b||{}; var o={};
    DICOS.forEach(function(s){ var d=b[s]||{}; Object.keys(d).forEach(function(k){ o[s+'\u0001'+k]=d[k]; }); });
    ENSEMBLES.forEach(function(s){ (b[s]||[]).forEach(function(k){ o[s+'\u0001'+k]=1; }); });
    ALBUMS.forEach(function(s){ (b[s]||[]).forEach(function(a){ o[s+'\u0001'+cle(a)]=a; }); });
    return o; }
  function diffBadges(avant, apres){
    var A=aplatir(avant), B=aplatir(apres), ops=[];
    Object.keys(A).forEach(function(x){ if(!(x in B)){ var p=x.split('\u0001'); ops.push({t:'x',s:p[0],k:p[1]}); } });
    Object.keys(B).forEach(function(x){ if(!(x in A) || canon(A[x])!==canon(B[x])){ var p=x.split('\u0001'); ops.push({t:'=',s:p[0],k:p[1],v:copie(B[x])}); } });
    return ops; }
  function appliquerBadges(b, ops){
    b=Object.assign({},b||{});
    (ops||[]).forEach(function(op){ var s=op.s, mettre=op.t==='=';
      if(DICOS.indexOf(s)>=0){ b[s]=Object.assign({},b[s]); if(mettre) b[s][op.k]=op.v; else delete b[s][op.k]; }
      else if(ENSEMBLES.indexOf(s)>=0){ var e=(b[s]||[]).slice(), i=e.indexOf(op.k); if(mettre && i<0) e.push(op.k); if(!mettre && i>=0) e.splice(i,1); b[s]=e; }
      else if(ALBUMS.indexOf(s)>=0){ var l=(b[s]||[]).slice(), j=-1; l.some(function(a,n){ if(cle(a)===op.k){ j=n; return true; } return false; });
        if(mettre){ if(j<0) l.push(copie(op.v)); else l[j]=copie(op.v); } else if(j>=0) l.splice(j,1); b[s]=l; }
    });
    return b; }

  function diff(nom, avant, apres, norme){ return FICHIERS[nom].type===BADGES ? diffBadges(avant,apres) : diffListe(avant,apres,norme); }
  function appliquer(nom, data, ops){ if(FICHIERS[nom].type===BADGES) return appliquerBadges(data,ops); var l=appliquerListe(data,ops); if(FICHIERS[nom].tri && ops.length) l.sort(FICHIERS[nom].tri); return l; }
  function vide(nom){ return FICHIERS[nom].type===BADGES?{}:[]; }
  function message(nom, ops){ var f=FICHIERS[nom]; if(f.type===BADGES) return 'Mise à jour des badges'; var V={'+':'ajout de ','-':'retrait de ','~':'modification de '};
    return f.titre+' : '+ops.slice(0,3).map(function(o){ return V[o.t]+(o.n||o.k); }).join(' ; ')+(ops.length>3?' ; et '+(ops.length-3)+' autre(s)':''); }

  var Pur={cle:cle, diffListe:diffListe, appliquerListe:appliquerListe, diffBadges:diffBadges, appliquerBadges:appliquerBadges, message:message};
  if(typeof module!=='undefined' && module.exports){ module.exports=Pur; return; }

  /* ------------------------------------------------------------ gestes en attente d'envoi (dans ce navigateur) */
  var base={}, vues={}, secours={}, forcer={}, minuteurs={}, envois={}, complement={}, normes={};
  function cleAttente(nom){ return 'a-envoyer-'+nom+'-v1'; }
  function lireLS(k,d){ try{ var v=localStorage.getItem(k); return v?JSON.parse(v):d; }catch(e){ return d; } }
  function attente(nom){ var a=lireLS(cleAttente(nom),[]); return (Array.isArray(a)?a:[]).concat(secours[nom]||[]); }
  function garder(nom, ops){ try{ if(ops.length) localStorage.setItem(cleAttente(nom), JSON.stringify(ops)); else localStorage.removeItem(cleAttente(nom)); secours[nom]=[]; }catch(e){ secours[nom]=ops.filter(function(o){ return !lireLS(cleAttente(nom),[]).some(function(p){ return p.id===o.id; }); }); } }
  function oublier(nom, ops){ var ids={}; ops.forEach(function(o){ ids[o.id]=1; }); secours[nom]=(secours[nom]||[]).filter(function(o){ return !ids[o.id]; }); garder(nom, attente(nom).filter(function(o){ return !ids[o.id]; })); delete vues[nom]; }

  function regarder(nom){ if(!vues[nom]) vues[nom]=appliquer(nom, base[nom]?base[nom].data:vide(nom), attente(nom)); return vues[nom]; }
  function voir(nom){ return copie(regarder(nom)); }
  function signaler(nom, local){ try{ window.dispatchEvent(new CustomEvent('sync',{detail:{nom:nom,local:!!local}})); }catch(e){} }
  function poser(nom, sha, data){ // nouvelle version du site ; prévient la page seulement si ce qu'elle affiche change
    var avant=base[nom]?JSON.stringify(regarder(nom)):null; base[nom]={sha:sha,data:data}; delete vues[nom];
    if(avant!==null && JSON.stringify(regarder(nom))!==avant) signaler(nom,false); }

  function modifier(nom, avant, apres){
    if(!proprio()) return 0;
    var ops=diff(nom, avant, apres, normes[nom]); if(!ops.length) return 0;
    var t=Date.now().toString(36)+Math.random().toString(36).slice(2,7); ops.forEach(function(o,i){ o.id=t+'-'+i; });
    garder(nom, attente(nom).concat(ops)); delete vues[nom]; signaler(nom,true); planifier(nom); return ops.length; }

  /* ------------------------------------------------------------ GitHub */
  function depot(){ var r=lireLS('gh-repo-v1',null); if(r) return r; var m=location.hostname.match(/^([^.]+)\.github\.io$/), s=location.pathname.split('/').filter(Boolean); return (m&&s.length&&s[0].indexOf('.')<0)?{owner:m[1],repo:s[0]}:null; }
  function jeton(){ return lireLS('gh-token-v1',''); }
  function proprio(){ return !!(jeton() && depot()); }
  function api(chemin, o){ o=o||{}; var d=depot(), h={Authorization:'Bearer '+jeton(), Accept:o.accept||'application/vnd.github+json'}, opt={method:o.method||'GET', headers:h, cache:'no-store'};
    if(o.body){ h['Content-Type']='application/json'; opt.body=JSON.stringify(o.body); }
    if(window.AbortSignal && AbortSignal.timeout) opt.signal=AbortSignal.timeout(o.method==='PUT'?60000:20000);
    return fetch('https://api.github.com/repos/'+d.owner+'/'+d.repo+'/'+chemin, opt).then(function(r){ if(r.ok) return r; var e=new Error('GitHub '+r.status); e.status=r.status; throw e; }); }
  function b64(s){ var o=new TextEncoder().encode(s), r='', P=32768; for(var i=0;i<o.length;i+=P) r+=String.fromCharCode.apply(null,o.subarray(i,i+P)); return btoa(r); }
  // versions actuelles de tous les fichiers en une seule requête
  function lister(){ return api('contents/data?ref=main&_='+Date.now()).then(function(r){ return r.json(); }).then(function(l){ var par={}, out={}; (l||[]).forEach(function(f){ par[f.path]=f.sha; }); NOMS.forEach(function(n){ out[n]=par[FICHIERS[n].chemin]||null; }); return out; }); }
  // « contents » renvoie un contenu VIDE au-delà de 1 Mo (cas de la collection depuis le 19/12/2026) : on lit le « blob », sans cette limite
  function lireVersion(nom, sha){ if(!sha) return Promise.resolve(vide(nom)); if(base[nom] && base[nom].sha===sha) return Promise.resolve(base[nom].data);
    var brut={accept:'application/vnd.github.raw+json'};
    return api('git/blobs/'+sha,brut).catch(function(e){ if(e.status!==403 && e.status!==404) throw e; return api('contents/'+FICHIERS[nom].chemin+'?ref=main&_='+Date.now(),brut); }).then(function(r){ return r.json(); }).then(function(d){ if(FICHIERS[nom].type===LISTE ? !Array.isArray(d) : (!d||typeof d!=='object')) throw new Error('fichier illisible : '+nom); return d; }); }
  function pause(ms){ return new Promise(function(ok){ setTimeout(ok,ms); }); }

  /* ------------------------------------------------------------ envoi : un fichier à la fois, toujours à partir de la dernière version du site */
  var chaine=Promise.resolve();
  function enFile(f){ var p=chaine.then(f); chaine=p.catch(function(){}); return p; }
  function planifier(nom, meme){ if(meme) forcer[nom]=true; if(!proprio()) return; clearTimeout(minuteurs[nom]); minuteurs[nom]=setTimeout(function(){ pousser(nom); },350); }
  function pousser(nom){ clearTimeout(minuteurs[nom]); delete minuteurs[nom]; return enFile(function(){ return envoyer(nom); }); }

  async function envoyer(nom){
    if(!proprio() || (!attente(nom).length && !forcer[nom])) return false;
    if(attente(nom).length) etat('⏳ Enregistrement…');
    for(var essai=0; ; essai++){
      try{
        var v=await lister(), sha=v[nom], site=await lireVersion(nom, sha), ops=attente(nom), neuf=appliquer(nom, site, ops);
        if(complement[nom]) neuf=complement[nom](neuf)||neuf;
        // garde-fou : jamais d'envoi qui ferait disparaître plus de la moitié d'une liste
        if(FICHIERS[nom].type===LISTE && site.length>=10 && neuf.length<site.length*0.5){ oublier(nom, ops); poser(nom, sha, site); signaler(nom,false); etat('✖ Modification refusée : la liste « '+FICHIERS[nom].titre+' » passerait de '+site.length+' à '+neuf.length+' albums',8000); return false; }
        if(JSON.stringify(neuf)!==JSON.stringify(site)){
          if(FICHIERS[nom].type===BADGES) neuf.maj=new Date().toISOString();
          var corps={message:message(nom,ops), content:b64(JSON.stringify(neuf,null,FICHIERS[nom].indent)), branch:'main'}; if(sha) corps.sha=sha;
          var rep=await (await api('contents/'+FICHIERS[nom].chemin,{method:'PUT',body:corps})).json();
          envois[nom]={t:Date.now(), ancien:sha}; sha=rep&&rep.content&&rep.content.sha||null;
        }
        forcer[nom]=false;
        var avant=JSON.stringify(regarder(nom)); base[nom]={sha:sha,data:neuf}; oublier(nom, ops);
        if(JSON.stringify(regarder(nom))!==avant) signaler(nom,false);
        if(NOMS.some(function(n){ return n!==nom && v[n] && !(base[n]&&base[n].sha===v[n]); })) setTimeout(function(){ rafraichir(true); },0); // un autre fichier a changé entre-temps
        if(ops.length && !enAttente()) etat('✔ Enregistré',2200);
        return true;
      }catch(e){
        if((e.status===409 || e.status===422) && essai<6){ await pause(400*(essai+1)+Math.random()*300); continue; } // un autre appareil ou le robot vient d'écrire : on repart de sa version
        echec(e); return false;
      }
    }
  }
  function enAttente(){ return NOMS.reduce(function(n,x){ return n+attente(x).length; },0); }
  var reessai=null;
  function echec(e){ var s=e&&e.status;
    if(s===401 || s===403){ etat('🔑 Jeton GitHub refusé ou expiré : tes modifs restent gardées sur cet appareil'); return; }
    if(enAttente()) etat(s?'⚠ GitHub ne répond pas ('+s+') : modif gardée ici, nouvel essai automatique':'📴 Pas de réseau : modif gardée ici, elle partira toute seule'); else etat('');
    clearTimeout(reessai); reessai=setTimeout(pousserTout, 30000); }
  function pousserTout(){ if(!proprio()) return; NOMS.forEach(function(n){ if(attente(n).length || forcer[n]) pousser(n); }); }

  /* ------------------------------------------------------------ lecture */
  var chargement=null, dernier=0;
  function depuisPages(nom){ return fetch(FICHIERS[nom].chemin+'?_='+Date.now(),{cache:'no-store'}).then(function(r){ if(!r.ok) throw new Error(r.status); return r.json(); }).then(function(d){ poser(nom,null,d); },function(){}); }
  async function premiereLecture(){
    var ok=false;
    if(proprio()){ // le dépôt lui-même : la version publique du site a une à dix minutes de retard
      try{ var v=await lister(); await Promise.all(NOMS.map(async function(n){ poser(n, v[n], await lireVersion(n, v[n])); })); ok=true; dernier=Date.now(); }
      catch(e){ if(e.status===401 || e.status===403) echec(e); } }
    if(!ok) await Promise.all(NOMS.map(function(n){ return base[n]?null:depuisPages(n); }));
    if(!base.wishlist && !base.collection) etat('📴 Impossible de lire les listes du site (pas de réseau ?)');
    nettoyer(); if(enAttente()) pousserTout();
  }
  function charger(){ return chargement||(chargement=premiereLecture()); }
  function rafraichir(force){ if(!proprio() || !chargement || (!force && Date.now()-dernier<15000)) return Promise.resolve(); dernier=Date.now();
    return chargement.then(function(){ return enFile(async function(){ try{ var v=await lister();
      for(var i=0;i<NOMS.length;i++){ var n=NOMS[i], e=envois[n]; if(!v[n] || (base[n]&&base[n].sha===v[n])) continue;
        if(e && e.ancien===v[n] && Date.now()-e.t<60000) continue; // GitHub sert encore l'ancienne version juste après un envoi
        poser(n, v[n], await lireVersion(n, v[n])); } }catch(err){ if(err.status===401||err.status===403) echec(err); } }); }); }

  // anciennes copies complètes des listes et des badges (à l'origine des écrasements) : plus jamais relues
  function nettoyer(){ try{ var V=['sorties-statuts-v1','sorties-achetes-v1','sorties-souhaits-v1','a-ecouter-v1','groupes-refuses-v1','commandes-v1','decouvrir-masques-v1','decouvrir-statuts-v1','sorties-notifs-vues-v1','sorties-exclues-v1','groupes-ignores-v1'];
    Object.keys(localStorage).forEach(function(k){ if(V.indexOf(k)>=0 || /^(wishlist|collection)-cd-.*-data$/.test(k) || k.indexOf('published-hash-')===0) localStorage.removeItem(k); }); }catch(e){} }

  /* ------------------------------------------------------------ petite étiquette d'état (remplace les fenêtres de confirmation) */
  var tEtat=null;
  function etat(t, duree){ clearTimeout(tEtat); var el=document.getElementById('publishStatus'); if(!el){ if(!t || !document.body) return; el=document.createElement('div'); el.id='publishStatus'; el.setAttribute('role','status'); el.style.cssText='position:fixed;left:50%;transform:translateX(-50%);width:max-content;max-width:min(420px,calc(100vw - 24px));text-align:center;box-shadow:0 4px 14px rgba(0,0,0,.45);z-index:9999;font-size:.78rem;color:#cfc8ee;background:#1c2028;border:1px solid #2a2f3a;border-radius:8px;padding:5px 9px;transition:opacity .3s;pointer-events:none'; document.body.appendChild(el); }
    var mp=document.getElementById('miniplayer'); el.style.bottom=((mp&&mp.offsetHeight)||0)+66+'px'; // au-dessus du mini-lecteur et des messages brefs
    if(t) el.textContent=t; el.style.opacity=t?'1':'0'; if(t && duree) tEtat=setTimeout(function(){ el.style.opacity='0'; }, duree); }

  /* ------------------------------------------------------------ moments où l'on se resynchronise */
  document.addEventListener('visibilitychange',function(){ if(document.visibilityState==='visible'){ rafraichir(); pousserTout(); } else Object.keys(minuteurs).forEach(pousser); });
  window.addEventListener('pageshow',function(e){ if(e.persisted) rafraichir(true); });
  window.addEventListener('online',function(){ pousserTout(); rafraichir(true); });
  window.addEventListener('storage',function(e){ NOMS.forEach(function(n){ if(e.key===cleAttente(n)){ delete vues[n]; } }); });
  document.addEventListener('owner-changed',function(e){ if(e.detail&&e.detail.owner) rafraichir(true); });

  root.Sync=Object.assign({ charger:charger, rafraichir:rafraichir, pret:function(n){ return !!base[n]; }, voir:voir, regarder:regarder, modifier:modifier, planifier:planifier, proprio:proprio, enAttente:enAttente,
    changer:function(nom,f){ var a=voir(nom), b=f(copie(a)); return modifier(nom, a, b); },
    norme:function(nom,f){ normes[nom]=f; }, complement:function(nom,f){ complement[nom]=f; } }, Pur);
})(typeof window!=='undefined'?window:this);
