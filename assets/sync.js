/* Synchronisation entre appareils (téléphone, PC…).

   Principe : le site (le dépôt GitHub) est la seule référence. Un navigateur ne garde JAMAIS sa propre copie
   des listes ; il garde seulement les gestes pas encore envoyés (« ajouter X », « retirer Y », « changer la
   pochette de Z »), et les rejoue un par un sur la version du moment. Deux appareils ne peuvent donc plus
   s'écraser l'un l'autre, et il n'y a plus de question à poser.

   Sync.charger()                     lit les données (à appeler une fois, renvoie une promesse)
   Sync.voir(nom) / regarder(nom)     version du site + gestes en attente (copie / lecture seule)
   Sync.modifier(nom, avant, apres)   enregistre la différence entre deux états, puis l'envoie
   Sync.rafraichir()                  reprend ce que les autres appareils ont changé
   Sync.annuler(nom, sha, parent, f)  annule tout ou partie d'un ancien enregistrement (page Historique)
   Évènement window « sync » {nom, local} quand une donnée a changé, « sync-envoye » {nom} après un envoi réussi.

   Chaque envoi est un « commit » dont le message décrit les changements (avant → après) : c'est lui, l'historique. */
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

  // même fiche dont on a corrigé le groupe ou le titre ?
  function renomme(a,b,memePlace){ function egal(f){ return texteDe(a[f]) && texteDe(a[f])===texteDe(b[f]); }
    if(!(egal('groupe')||egal('album'))) return false; if(egal('pochette')||egal('preview')||memePlace) return true;
    return ['groupe','album','annee','duree','historique','date'].filter(egal).length>=3; }

  function diffListe(avant, apres, norme){
    var A=(avant||[]).map(norme||copie), B=(apres||[]).map(norme||copie), ka=cles(A), kb=cles(B), ia={}, ib={}, modifs=[], retraits=[], ajouts=[];
    ka.forEach(function(k,i){ ia[k]=i; }); kb.forEach(function(k,i){ ib[k]=i; });
    function nom(r){ return texteDe(r.groupe)+' — '+texteDe(r.album); }
    kb.forEach(function(k,i){
      var b=B[i]; if(!(k in ia)){ ajouts.push({t:'+',k:k,n:nom(b),r:b,_i:i}); return; }
      var a=A[ia[k]], c={}, n=0;
      Object.keys(Object.assign({},a,b)).forEach(function(f){ if(IGNORES[f]) return; if(texteDe(a[f])!==texteDe(b[f])){ c[f]=b[f]===undefined?null:b[f]; n++; } });
      if(n) modifs.push({t:'~',k:k,n:nom(b),c:c});
    });
    ka.forEach(function(k,i){ if(!(k in ib)) retraits.push({t:'-',k:k,n:nom(A[i]),_r:A[i],_i:i}); });
    ajouts=ajouts.filter(function(aj){ var i=-1; retraits.some(function(re,n){ if(renomme(re._r,aj.r, ka[re._i-1]===kb[aj._i-1] && ka[re._i+1]===kb[aj._i+1])){ i=n; return true; } return false; }); if(i<0) return true;
      var a=retraits[i]._r, c={}; Object.keys(Object.assign({},a,aj.r)).forEach(function(f){ if(!IGNORES[f] && texteDe(a[f])!==texteDe(aj.r[f])) c[f]=aj.r[f]===undefined?null:aj.r[f]; });
      modifs.push({t:'~',k:retraits[i].k,n:aj.n,c:c}); retraits.splice(i,1); return false; });
    retraits.forEach(function(re){ delete re._r; delete re._i; }); ajouts.forEach(function(aj){ delete aj._i; });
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
  function message(nom, ops, annule){ var f=FICHIERS[nom]; if(annule) return 'Annulation · '+message(nom,ops); if(f.type===BADGES) return 'Mise à jour des badges'; if(!ops.length) return f.titre+' : mise à jour'; var V={'+':'ajout de ','-':'retrait de ','~':'modification de '};
    return f.titre+' : '+ops.slice(0,3).map(function(o){ return V[o.t]+(o.n||o.k); }).join(' ; ')+(ops.length>3?' ; et '+(ops.length-3)+' autre(s)':''); }

  var MUETS={preview:1,pending_review:1,review_reason:1,auto_confidence:1,auto_source:1,auto_fields:1,duree_verifiee:1,ajoute_le:1,commande_le:1,recu_le:1};
  function court(v){ v=texteDe(v); if(/^data:/.test(v)) return '(image importée)'; return v.length>140?v.slice(0,138)+'…':v; }
  function joli(k){ return k.split('|').map(function(m){ return m.replace(/(^| )(\p{L})/gu,function(x){ return x.toUpperCase(); }); }).join(' — '); }
  function details(nom, avant, apres, max){ var out=[], plus=0; max=max||80;
    function ajoute(o){ if(out.length<max) out.push(o); else plus++; }
    if(FICHIERS[nom].type===BADGES){ var A=aplatir(avant), B=aplatir(apres);
      diffBadges(avant,apres).forEach(function(o){ var x=o.s+'\u0001'+o.k, a=A[x], b=B[x], al=ALBUMS.indexOf(o.s)>=0, r=b||a;
        if(al && a && b) return; // album déjà là, simple complément d'info
        ajoute({t:a===undefined?'+':b===undefined?'-':'~', s:o.s, k:o.k, n:al?r.groupe+' — '+r.album:joli(o.k), v:DICOS.indexOf(o.s)>=0?[a||'',b||'']:undefined}); });
    } else { var ia={}, ka=cles(avant||[]); ka.forEach(function(k,i){ ia[k]=avant[i]; });
      diffListe(avant,apres).forEach(function(o){ if(o.t!=='~'){ ajoute({t:o.t,k:o.k,n:o.n}); return; }
        var c={}, n=0; Object.keys(o.c).forEach(function(f){ if(MUETS[f]) return; c[f]=[court(ia[o.k][f]),court(o.c[f])]; n++; }); if(!n) return;
        var d={t:'~',k:o.k,n:o.n,c:c}; if(c.groupe||c.album) d.k2=cle(Object.assign({},ia[o.k],o.c)); ajoute(d); }); }
    var r={o:out}; if(plus) r.plus=plus; return r; }

  var Pur={details:details, cle:cle, diffListe:diffListe, appliquerListe:appliquerListe, diffBadges:diffBadges, appliquerBadges:appliquerBadges, message:message};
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
    var ops=diff(nom, avant, apres, normes[nom]);
    if(nom==='collection') ops.forEach(function(o){ if(o.t==='+' && !o.r.ajoute_le) o.r.ajoute_le=aujourdhui(); });
    return deposer(nom, ops, true); }
  function aujourdhui(){ var d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
  function deposer(nom, ops, local){ if(!ops.length) return 0;
    var t=Date.now().toString(36)+Math.random().toString(36).slice(2,7); ops.forEach(function(o,i){ o.id=t+'-'+i; });
    garder(nom, attente(nom).concat(ops)); delete vues[nom]; signaler(nom,local); planifier(nom); return ops.length; }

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
          var det=details(nom, site, neuf), an=ops.length>0 && ops.every(function(o){ return o.an; }); det.ap=appareil(); if(an) det.an=1;
          var corps={message:message(nom,det.o,an)+'\n\n[détail] '+JSON.stringify(det), content:b64(JSON.stringify(neuf,null,FICHIERS[nom].indent)), branch:'main'}; if(sha) corps.sha=sha;
          var rep=await (await api('contents/'+FICHIERS[nom].chemin,{method:'PUT',body:corps})).json();
          envois[nom]={t:Date.now(), ancien:sha}; sha=rep&&rep.content&&rep.content.sha||null; var ecrit=true;
        }
        forcer[nom]=false;
        var avant=JSON.stringify(regarder(nom)); base[nom]={sha:sha,data:neuf}; oublier(nom, ops);
        if(JSON.stringify(regarder(nom))!==avant) signaler(nom,false);
        if(NOMS.some(function(n){ return n!==nom && v[n] && !(base[n]&&base[n].sha===v[n]); })) setTimeout(function(){ rafraichir(true); },0); // un autre fichier a changé entre-temps
        if(ops.length && !enAttente()) etat('✔ Enregistré',2200);
        if(ecrit) try{ window.dispatchEvent(new CustomEvent('sync-envoye',{detail:{nom:nom}})); }catch(x){}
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

  function appareil(){ var u=navigator.userAgent, t=/iPad|Tablet|Android(?!.*Mobile)/i.test(u)?'Tablette':/Mobi|iPhone|Android/i.test(u)?'Téléphone':'PC'; return t+' · '+(/Firefox|FxiOS/.test(u)?'Firefox':/Edg/.test(u)?'Edge':/OPR|Opera/.test(u)?'Opera':/SamsungBrowser/.test(u)?'Samsung':/Chrome|CriOS/.test(u)?'Chrome':/Safari/.test(u)?'Safari':'navigateur'); }

  /* ------------------------------------------------------------ historique et annulation */
  // enregistrements d'un fichier, du plus récent au plus ancien
  function journal(nom, page){ return api('commits?sha=main&path='+encodeURIComponent(FICHIERS[nom].chemin)+'&per_page=40&page='+(page||1)+'&_='+Date.now()).then(function(r){ return r.json(); }).then(function(l){ return l.map(function(c){ var m=c.commit.message, d=/\n\n\[détail\] (\{[\s\S]*\})\s*$/.exec(m), det=null; try{ det=d?JSON.parse(d[1]):null; }catch(e){}
      return { f:nom, sha:c.sha, parent:c.parents&&c.parents[0]?c.parents[0].sha:null, t:Date.parse(c.commit.committer.date), qui:c.commit.author.name, titre:m.split('\n')[0], det:det }; }); }); }
  function versionA(nom, ref){ if(!ref) return Promise.resolve(vide(nom)); return api('contents/'+FICHIERS[nom].chemin+'?ref='+ref,{accept:'application/vnd.github.raw+json'}).then(function(r){ return r.json(); }).catch(function(e){ if(e.status===404) return vide(nom); throw e; }); }
  // rejoue à l'envers, sur la version actuelle, et laisse tranquille ce qui a changé depuis
  async function annuler(nom, sha, parent, garde){
    var v=await Promise.all([versionA(nom,sha), versionA(nom,parent)]), inv=diff(nom, v[0], v[1]), faits=[], passes=[], cur=regarder(nom);
    if(garde) inv=inv.filter(garde);
    if(FICHIERS[nom].type===BADGES){ var C=aplatir(cur), A=aplatir(v[0]); inv=inv.filter(function(o){ var x=o.s+'\u0001'+o.k, ok=canon(C[x])===canon(A[x]); (ok?faits:passes).push(o); return ok; }); }
    else { var ic={}, ia={}; cles(cur).forEach(function(k,i){ ic[k]=cur[i]; }); cles(v[0]).forEach(function(k,i){ ia[k]=v[0][i]; });
      inv=inv.filter(function(o){ var c=ic[o.k], ok;
        if(o.t==='+') ok=!c; else if(o.t==='-') ok=!!c;
        else { ok=false; if(c){ Object.keys(o.c).forEach(function(f){ if(texteDe(c[f])!==texteDe(ia[o.k][f])) delete o.c[f]; }); ok=Object.keys(o.c).some(function(f){ return !MUETS[f]; }); } }
        (ok?faits:passes).push(o); return ok; }); }
    if(FICHIERS[nom].type===LISTE && cur.length>=10 && inv.filter(function(o){ return o.t==='-'; }).length>cur.length*0.5) throw new Error('trop');
    // un album retiré doit aussi perdre sa marque « acheté » / « souhaité », sinon il reviendrait tout seul
    var s={collection:'achetes',wishlist:'souhaits'}[nom]; if(s){ var B=aplatir(regarder('badges')); deposer('badges', inv.filter(function(o){ return o.t==='-' && B[s+'\u0001'+o.k]; }).map(function(o){ return {t:'x',s:s,k:o.k,an:1}; }), false); }
    inv.forEach(function(o){ o.an=1; }); deposer(nom, inv, false); return {faits:faits, passes:passes}; }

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

  root.Sync=Object.assign({ charger:charger, rafraichir:rafraichir, pret:function(n){ return !!base[n]; }, voir:voir, regarder:regarder, modifier:modifier, planifier:planifier, journal:journal, versionA:versionA, annuler:annuler, aujourdhui:aujourdhui, proprio:proprio, enAttente:enAttente,
    changer:function(nom,f){ var a=voir(nom), b=f(copie(a)); return modifier(nom, a, b); },
    norme:function(nom,f){ normes[nom]=f; }, complement:function(nom,f){ complement[nom]=f; } }, Pur);
})(typeof window!=='undefined'?window:this);
