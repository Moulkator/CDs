/* Discographie d'un artiste : un clic sur un nom de groupe, n'importe où sur le site, ouvre un panneau
   par-dessus la page (la page en dessous ne bouge pas, on retrouve son scroll en fermant).
   Sources : Deezer (discographie complète) + données du site (sorties suivies, collection, liste de souhaits, commandes). */
(function(){
  var SEL = '#vGroupe, #listGrid .artistname, .rw-item > b, #pageSorties .card .g, #randG, .cmdrow b';
  var DATA=null, ouvert=false, jeton=0;

  function esc(s){ return (s==null?'':String(s)).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function norm(s){ return (s==null?'':String(s)).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(); }
  // titre sans les mentions d'édition (Deluxe, Remastered…), pour regrouper les versions d'un même disque
  // titre sans les mentions d'édition (Deluxe, Bonus…) pour regrouper les versions d'un même disque ; les remasters / ré-enregistrements restent à part
  function tnorm(t){ return norm(String(t||'').replace(/[\(\[][^\)\]]*[\)\]]/g,function(m){ return /(deluxe|bonus|expanded|digipak|special|limited|edition|édition)/i.test(m) && !/(remaster|anniversary|re-?record|version|live)/i.test(m) ? '' : m; }).replace(/\bdeluxe\b/ig,'')); }
  var RE_COMP=/\b\d+\s+years\b|\bdecade\b|\bhits\b|(19|20)\d\d\s*[-–]\s*(19|20)\d\d|best of|greatest hits|anthology|the very best|compilation|essentials|rarities|b-sides|the collection|\bcollected\b|singles collection/i, RE_SPLIT=/\bsplit\b|\s\/\s|\svs\.?\s/i, RE_LIVE=/\b(live|unplugged)\b|in concert|en concert/i, RE_REMA=/re-?record|remaster|remix|redux|re-?issue|anniversary|revisited|\bversion\b/i;
  function categorie(x){ var t=x.titre||''; if(RE_SPLIT.test(t)) return 'split';
    var sec=(x.mb&&x.mb.sec)||[]; if(sec.indexOf('compilation')>=0) return 'compile'; if(sec.indexOf('live')>=0) return 'live'; if(sec.indexOf('remix')>=0) return 'rema';
    if(sec.length || (x.mb && x.mb.pt==='other')) return 'autre'; if(RE_LIVE.test(t)) return 'live'; if(x.type==='compile' || RE_COMP.test(t)) return 'compile'; if(RE_REMA.test(t)) return 'rema';
    if(x.type==='ep') return 'ep'; if(x.type==='single') return 'single'; if(x.type==='compile') return 'compile'; return 'album'; }
  var FILTRES=[['tout','Tout'],['album','Albums'],['rema','Remasters / Re-recordings'],['live','Lives'],['ep','EPs'],['single','Singles'],['split','Splits'],['compile','Compilations']];
  function jsonp(url, ok, ko){
    var cb='art_'+Date.now()+'_'+Math.floor(Math.random()*1e6), sc=document.createElement('script');
    var t=setTimeout(function(){ fin(); ko&&ko(); },12000);
    function fin(){ clearTimeout(t); try{ delete window[cb]; }catch(e){ window[cb]=void 0; } if(sc.parentNode) sc.parentNode.removeChild(sc); }
    window[cb]=function(d){ fin(); ok&&ok(d); }; sc.onerror=function(){ fin(); ko&&ko(); };
    sc.src=url+(url.indexOf('?')>=0?'&':'?')+'output=jsonp&callback='+cb; document.body.appendChild(sc);
  }
  function getJSON(u){ return fetch(u+'?_='+Math.floor(Date.now()/60000)).then(function(r){ return r.ok?r.json():null; }).catch(function(){ return null; }); }
  function charger(){
    if(DATA) return Promise.resolve(DATA);
    return Promise.all([getJSON('data/sorties.json'),Sync.charger(),getJSON('data/artists.json'),getJSON('data/mbid-cache.json')]).then(function(r){
      DATA={ sorties:(r[0]&&r[0].items)||[], coll:Sync.voir('collection'), wish:Sync.voir('wishlist'), badges:Sync.voir('badges'), artists:r[2]||[], mbid:r[3]||{} }; return DATA;
    });
  }
  window.addEventListener('sync',function(){ DATA=null; }); // une donnée a changé : on relira au prochain panneau
  function owner(){ return document.body.classList.contains('owner'); }

  function fmtDate(d){ if(!d) return ''; d=String(d); var m=['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
    if(/^\d{4}-\d{2}-\d{2}/.test(d)) return (+d.slice(8,10))+' '+m[+d.slice(5,7)-1]+' '+d.slice(0,4);
    if(/^\d{4}-\d{2}/.test(d)) return m[+d.slice(5,7)-1]+' '+d.slice(0,4); return d.slice(0,4); }
  var TYPES={album:'Album', ep:'EP', single:'Single', compile:'Compilation'};

  /* ---------- Panneau ---------- */
  function panneau(){
    var p=document.getElementById('artPanel'); if(p) return p;
    p=document.createElement('div'); p.id='artPanel';
    p.innerHTML='<div class="ap-in"><div class="ap-top"><div class="ap-head"><div class="ap-pic"></div><div class="ap-tit"><div class="ap-name"></div><div class="ap-sub"></div></div><a class="ap-ma" target="_blank" rel="noopener" title="Fiche du groupe sur Metallum">Metallum ↗</a>'+
      '<button type="button" class="ap-close" title="Fermer (Échap)">✕</button></div><div class="ap-filtres"></div></div><div class="ap-grid"></div></div>';
    document.body.appendChild(p);
    p.addEventListener('click',function(e){ if(e.target===p) fermer(); });
    p.querySelector('.ap-close').addEventListener('click',function(){ fermer(); });
    p.querySelector('.ap-filtres').addEventListener('click',function(e){ var b=e.target.closest('[data-f]'); if(!b||!COURANT) return; COURANT.filtre=b.getAttribute('data-f'); afficher(); p.querySelector('.ap-in').scrollTop=0; });
    return p;
  }
  var COURANT=null;
  function ouvrir(nom){
    nom=String(nom||'').trim(); if(!nom) return;
    var p=panneau(), mon=++jeton; COURANT={nom:nom, liste:null, nb:{}};
    p.querySelector('.ap-name').textContent=nom; p.querySelector('.ap-ma').href='https://www.metal-archives.com/search?searchString='+encodeURIComponent(nom)+'&type=band_name'; p.querySelector('.ap-sub').textContent='Chargement de la discographie…';
    p.querySelector('.ap-pic').style.backgroundImage=''; p.querySelector('.ap-grid').innerHTML='';
    p.querySelector('.ap-filtres').innerHTML='';
    p.classList.add('on'); document.documentElement.classList.add('ap-lock'); p.querySelector('.ap-in').scrollTop=0;
    if(!ouvert){ ouvert=true; try{ history.pushState({artPanel:1},'',location.href); }catch(e){} }
    charger().then(function(D){ if(mon!==jeton) return;
      // fiche préparée par le robot (Deezer + MusicBrainz) ; à défaut, on interroge Deezer en direct
      var fiche=getJSON('data/discos-mb/'+norm(nom).replace(/ /g,'-')+'.json');
      var dz=fiche.then(function(dc){ if(dc && dc.dza && dc.dza.length) return [dc.dz?{id:dc.dz.id, picture_medium:dc.dz.pic}:{}, dc.dza.map(function(a){ return {title:a[0], release_date:a[1], record_type:a[2], cover_medium:a[3], link:a[4]?'https://www.deezer.com/album/'+a[4]:''}; })];
        return new Promise(function(ok){ deezer(nom,D,function(ar,albums){ ok([ar,albums]); }); }); });
      Promise.all([dz, musicbrainz(nom,D)]).then(function(r){ if(mon!==jeton) return; fusion(nom,D,r[0][0],r[0][1],r[1]); }); });
  }
  function fermer(depuisHistorique){
    var p=document.getElementById('artPanel'); if(!p||!p.classList.contains('on')) return;
    p.classList.remove('on'); document.documentElement.classList.remove('ap-lock'); jeton++;
    if(ouvert){ ouvert=false; if(!depuisHistorique){ try{ history.back(); }catch(e){} } }
  }
  window.addEventListener('popstate',function(){ if(ouvert){ ouvert=false; fermer(true); } });
  document.addEventListener('keydown',function(e){ if(e.key==='Escape') fermer(); });

  function jsonpDz(url,ok,ko,essai){ essai=essai||0; jsonp(url,function(r){ if(r && r.error && essai<2) return setTimeout(function(){ jsonpDz(url,ok,ko,essai+1); },2500); ok(r); },function(){ if(essai<1) return setTimeout(function(){ jsonpDz(url,ok,ko,essai+1); },1500); ko&&ko(); }); }
  function deezer(nom,D,fini){
    var ng=norm(nom), conf=D.artists.filter(function(a){ return norm(a.groupe)===ng; })[0]||{};
    function albums(ar){ jsonpDz('https://api.deezer.com/artist/'+ar.id+'/albums?limit=300',function(r){ fini(ar,(r&&r.data)||[]); },function(){ fini(ar,[]); }); }
    if(conf.deezer_id){ jsonpDz('https://api.deezer.com/artist/'+conf.deezer_id,function(a){ albums(a&&a.id?a:{id:conf.deezer_id,name:nom}); },function(){ albums({id:conf.deezer_id,name:nom}); }); return; }
    jsonpDz('https://api.deezer.com/search/artist?q='+encodeURIComponent(conf.search||nom)+'&limit=10',function(r){
      var h=((r&&r.data)||[]), ex=h.filter(function(a){ return norm(a.name)===ng; }).sort(function(a,b){ return (b.nb_fan||0)-(a.nb_fan||0); })[0];
      if(ex) albums(ex); else fini(null,[]);
    },function(){ fini(null,[]); });
  }

  // MusicBrainz : types précis (Compilation, Live, Remix…) + disques absents de Deezer
  function attendre(ms){ return new Promise(function(ok){ setTimeout(ok,ms); }); }
  function mbGet(u){ var c=new AbortController(), t=setTimeout(function(){ c.abort(); },9000);
    return fetch('https://musicbrainz.org/ws/2/'+u+(u.indexOf('?')<0?'?':'&')+'fmt=json',{signal:c.signal}).then(function(r){ clearTimeout(t); return r.ok?r.json():null; }).catch(function(){ clearTimeout(t); return null; }); }
  var MA={};   // page Metallum du groupe (fournie par MusicBrainz)
  function maLien(nom){ return MA[norm(nom)] || 'https://www.metal-archives.com/search?searchString='+encodeURIComponent(nom)+'&type=band_name'; }
  function musicbrainz(nom,D){
    var ng=norm(nom), conf=D.artists.filter(function(a){ return norm(a.groupe)===ng; })[0]||{}, cache=(D.mbid||{})[ng]||{};
    var id=conf.mbid||cache.mbid;
    // copie préparée par le robot du site (le navigateur n'arrive pas toujours à joindre MusicBrainz)
    return getJSON('data/discos-mb/'+ng.replace(/ /g,'-')+'.json').then(function(dc){
      if(dc && dc.ma) MA[ng]=dc.ma;
      if(dc && dc.rg) return dc.rg.map(function(x){ return {id:x[4]||'', title:x[0], 'first-release-date':x[1], 'primary-type':x[2], 'secondary-types':x[3]?x[3].split(','):[]}; });
      return direct(); });
    function direct(){
    var echec=false; function g(u){ return mbGet(u).then(function(r){ if(!r) echec=true; return r; }); }
    var trouve=id?Promise.resolve(id):g('artist?query='+encodeURIComponent('artist:"'+nom+'"')+'&limit=5').then(function(r){
      var a=((r&&r.artists)||[]).filter(function(x){ return norm(x.name)===ng; })[0]; return a?a.id:null; });
    return trouve.then(function(mbid){ if(!mbid) return echec?null:[];
      var tous=[];
      function page(off){ return g('release-group?artist='+mbid+'&limit=100&offset='+off).then(function(r){
        var rg=(r&&r['release-groups'])||[]; tous=tous.concat(rg);
        if(r && off+100<(r['release-group-count']||0) && off<300) return attendre(1100).then(function(){ return page(off+100); });
        return tous; }); }
      return (id?Promise.resolve():attendre(1100)).then(function(){ return page(0); });
    }).then(function(l){ return echec&&!(l&&l.length)?null:l; }).catch(function(){ return null; });
    }
  }
  function fusion(nom,D,ar,albums,mbs){
    var ng=norm(nom), today=new Date().toISOString().slice(0,10), par={}, alias={};
    // « Titre : sous-titre » et « Titre » désignent le même disque (ex. Deezer coupe souvent le sous-titre)
    function ajoute(t,o){ if(!tnorm(t)) return; var suf='|'+(o.type==='single'?'s':''), k=tnorm(t)+suf, base=tnorm(String(t).split(/\s*(?::|–|—|\s-\s)\s*/)[0]), kb=base+suf;
      if(!par[k]){ if(alias[k]) k=alias[k]; else if(base.length>=4 && kb!==k && par[kb]) k=kb;
        else if(o.date && o.date.length===10){ var mots=tnorm(t).split(' ').filter(function(m){ return m.length>2; });
          Object.keys(par).some(function(k2){ var y=par[k2]; if(y.date!==o.date || k2.slice(-suf.length)!==suf) return false; var m2=k2.slice(0,-suf.length).split(' ').filter(function(m){ return m.length>2; });
            var com=mots.filter(function(m){ return m2.indexOf(m)>=0; }).length; if(com>=2 && com>=Math.min(mots.length,m2.length)*0.5){ k=k2; return true; } return false; }); } }
      var x=par[k];
      if(!x){ par[k]=o; o.titre=t; o.titres=[t]; o.st={}; if(base.length>=4 && kb!==k && !alias[kb]) alias[kb]=k; return; }
      if(x.titres.indexOf(t)<0) x.titres.push(t);
      if(o.date && (!x.date || (o.date.length>x.date.length && o.date.slice(0,4)===x.date.slice(0,4)) || (o.date.length===x.date.length && o.date<x.date))) x.date=o.date;
      if(x.type!=='album' && o.type==='album') x.type='album';
      if(String(t).length<String(x.titre).length) x.titre=t;
      if(o.mb && !x.mb) x.mb=o.mb;
      if((!x.cover || /coverartarchive/.test(x.cover)) && o.cover && !/coverartarchive/.test(o.cover)) x.cover=o.cover; else if(!x.cover && o.cover) x.cover=o.cover; if(!x.lien && o.lien) x.lien=o.lien; }
    albums.forEach(function(a){ ajoute(a.title,{date:a.release_date||'', type:a.record_type||'album', cover:a.cover_medium||'', big:a.cover_big||'', lien:a.link||''}); });
    (mbs||[]).forEach(function(g){ var pt=(g['primary-type']||'').toLowerCase(), sec=(g['secondary-types']||[]).map(function(x){ return String(x).toLowerCase(); });
      if(!pt && !sec.length) return;
      ajoute(g.title,{date:g['first-release-date']||'', type:pt==='ep'?'ep':pt==='single'?'single':'album', mb:{pt:pt,sec:sec}, cover:g.id?'https://coverartarchive.org/release-group/'+g.id+'/front-250':''}); });
    D.sorties.forEach(function(i){ if(norm(i.groupe)===ng) ajoute(i.album,{date:i.date||'', type:i.type||'album', cover:i.pochette||''}); });
    function statut(liste,cle){ (liste||[]).forEach(function(r){ if(!r||norm(r.groupe)!==ng||!r.album) return; var k=tnorm(r.album)+'|';
      if(!par[k]) ajoute(r.album,{date:String(r.annee||'').slice(0,4), type:'album', cover:r.pochette||''}); if(par[k]) par[k].st[cle]=1; }); }
    statut(D.coll,'coll'); statut(D.wish,'wish');
    var cmd=(D.badges.commandes||[]);
    if(owner()) statut(cmd,'cmd');
    var couv={}; Object.keys(par).forEach(function(k){ var x=par[k]; if(x.cover && !/coverartarchive/.test(x.cover)){ var b=norm(String(x.titre).replace(/[\(\[].*$/,'')); if(b && !couv[b]) couv[b]=x.cover; } });
    Object.keys(par).forEach(function(k){ var x=par[k]; if(!x.cover || /coverartarchive/.test(x.cover)){ var b=norm(String(x.titre).replace(/[\(\[].*$/,'')); if(couv[b]) x.cover=couv[b]; } });
    var liste=Object.keys(par).map(function(k){ var x=par[k]; if(x.date && x.date>today) x.st.avenir=1; return x; });
    liste.sort(function(a,b){ return (b.date||'0')<(a.date||'0')?-1:(b.date||'0')>(a.date||'0')?1:0; });
    COURANT.liste=liste; COURANT.ar=ar; COURANT.mbOk=mbs!==null; panneau().querySelector('.ap-ma').href=maLien(nom); afficher();
  }

  function afficher(){
    var p=panneau(), C=COURANT; if(!C||!C.liste) return;
    var n={tout:C.liste.length}, nColl=0, f=C.filtre||'tout';
    C.liste.forEach(function(x){ x.cat=categorie(x); n[x.cat]=(n[x.cat]||0)+1; if(x.st.coll) nColl++; });
    if(f!=='tout' && !n[f]) f=C.filtre='tout';
    var vis=C.liste.filter(function(x){ return f==='tout' || x.cat===f; });
    p.querySelector('.ap-filtres').innerHTML=FILTRES.filter(function(F){ return F[0]==='tout' || n[F[0]]; }).map(function(F){ return '<button type="button" data-f="'+F[0]+'" class="'+(F[0]===f?'on':'')+'">'+F[1]+' <span>'+n[F[0]]+'</span></button>'; }).join('');
    var pic=C.ar&&(C.ar.picture_medium||C.ar.picture); p.querySelector('.ap-pic').style.backgroundImage=pic?'url("'+pic+'")':'';
    var sub=[n.album?n.album+' album'+(n.album>1?'s':'')+' studio':'', n.ep?n.ep+' EP':'', n.live?n.live+' live'+(n.live>1?'s':''):''].filter(Boolean).join(' · ');
    p.querySelector('.ap-sub').textContent=(sub||'Aucun disque trouvé')+(nColl?' — '+nColl+' dans la collection':'')+(C.ar?'':' (introuvable sur Deezer)')+(C.mbOk?'':' · classement approximatif (types MusicBrainz pas encore récupérés pour ce groupe)');
    var g=p.querySelector('.ap-grid'); C.vis=vis;
    g.innerHTML=vis.map(function(x,i){ return carte(x,i); }).join('') || '<div class="ap-vide">Rien trouvé pour ce groupe.</div>';
    Array.prototype.forEach.call(g.querySelectorAll('.ap-card'),function(el){ lier(el, vis[+el.getAttribute('data-i')]); });
  }

  // état en direct (mode propriétaire) : on teste toutes les variantes du titre
  function etat(x){
    var st={coll:x.st.coll,wish:x.st.wish,cmd:x.st.cmd,avenir:x.st.avenir}, ref=x.titre, e0=null;
    if(owner() && window.SortiesAPI){ x.titres.forEach(function(t){ var e=SortiesAPI.etat(COURANT.nom,t);
      if(e.connu==='collection'||e.achete) st.coll=1; if(e.connu==='wishlist'||e.souhait) st.wish=1; if(e.cmd) st.cmd=1;
      if(!e0 && (e.souhait||e.achete||e.cmd)){ e0=e; ref=t; } }); }
    return {st:st, e:e0||{}, ref:ref};
  }
  function item(x,ref){ return {groupe:COURANT.nom, album:ref||x.titre, date:x.date||'', pochette:x.big||x.cover||'', _from:'Discographie'}; }
  function badges(st){ var b=[]; if(st.coll) b.push('<span class="ap-b ap-coll">📀 Possédé</span>'); if(st.cmd) b.push('<span class="ap-b ap-cmd">🛒 Commandé</span>');
    if(st.wish && !st.coll && !st.cmd) b.push('<span class="ap-b ap-wish">🎁 Liste de souhaits</span>'); if(st.avenir) b.push('<span class="ap-b ap-avenir">🔜 À venir</span>'); return b.join(''); }
  function boutons(x,E){
    var h='', yt=window.YTA && (owner() || YTA.known(COURANT.nom,x.titre)); if(yt) h+=YTA.markup(COURANT.nom,x.titre);
    if(!owner()) return h;
    if(E.st.cmd) return h+'<button data-act="cmdrecu">Reçu</button><button data-act="cmdannul">Annuler</button>';
    if(!E.st.coll){ if(E.e.souhait) h+='<button data-act="unwish">Retirer</button>'; else if(!E.st.wish) h+='<button data-act="wish">Souhait</button>'; h+='<button data-act="cmd">Commandé</button><button data-act="coll">Possédé</button>'; }
    else if(E.e.achete) h+='<button data-act="uncoll">Retirer</button>';
    return h;
  }
  function carte(x,i){
    var E=etat(x), cov=x.cover?'<img src="'+esc(x.cover)+'" alt="" loading="lazy" data-g="'+esc(COURANT.nom)+'" data-a="'+esc(x.titre)+'">':'<div class="ap-ph">♫</div>';
    return '<div class="ap-card card'+(E.st.coll?' possede':'')+'" data-i="'+i+'"><div class="coverwrap">'+cov+'</div>'+
      '<div class="ap-t">'+esc(x.titre)+'</div><div class="ap-d">'+esc([fmtDate(x.date),TYPES[x.type]||x.type].filter(Boolean).join(' · '))+'</div><div class="ap-liens">'+(x.lien?'<a href="'+esc(x.lien)+'" target="_blank" rel="noopener">Deezer</a>':'')+'<a href="'+esc(maLien(COURANT.nom))+'" target="_blank" rel="noopener">Metallum</a><a href="https://www.youtube.com/results?search_query='+encodeURIComponent(COURANT.nom+' '+x.titre+' full album')+'" target="_blank" rel="noopener">YouTube 🔎</a></div>'+
      '<div class="ap-bs">'+badges(E.st)+'</div><div class="ap-acts">'+boutons(x,E)+'</div></div>';
  }
  function lier(el,x){
    if(!el||!x) return; var E=etat(x), it=item(x,E.ref);
    if(window.YTA) YTA.bind(el,COURANT.nom,x.titre);
    function maj(){ var E2=etat(x); el.classList.toggle('possede',!!E2.st.coll); el.querySelector('.ap-bs').innerHTML=badges(E2.st);
      var acts=el.querySelector('.ap-acts');
      if(el.querySelector('.coverwrap iframe')){ Array.prototype.forEach.call(acts.querySelectorAll('button:not(.ytbtn)'),function(b){ b.remove(); }); acts.insertAdjacentHTML('beforeend',boutons(x,E2).replace(/^<div class="yt">[\s\S]*?<\/div>/,'')); lierActions(); }
      else { var n=document.createElement('div'); n.innerHTML=carte(x,el.getAttribute('data-i')); var c=n.firstChild; el.replaceWith(c); el=c; lier(c,x); }
      DATA=null; }
    function lierActions(){
      var A={ wish:function(){ SortiesAPI.souhait(it); }, unwish:function(){ SortiesAPI.retirerSouhait(it); }, cmd:function(){ SortiesAPI.commande(it,maj); return false; },
        cmdrecu:function(){ SortiesAPI.recu(it); }, cmdannul:function(){ return SortiesAPI.annulerCommande(it); }, coll:function(){ SortiesAPI.posseder(it,maj); return false; }, uncoll:function(){ SortiesAPI.retirerPossede(it); } };
      Array.prototype.forEach.call(el.querySelectorAll('.ap-acts [data-act]'),function(b){ var f=A[b.getAttribute('data-act')]; if(!f||b._lie) return; b._lie=1;
        b.addEventListener('click',function(e){ e.stopPropagation(); if(!window.SortiesAPI) return; if(f()===false) return; maj(); }); });
    }
    lierActions();
  }

  // Un clic sur un nom de groupe ouvre sa discographie (sans déclencher l'action de la carte)
  document.addEventListener('click',function(e){
    if(!e.target.closest || document.body.classList.contains('editing-mode')) return;
    var el=e.target.closest(SEL); if(!el || el.closest('#artPanel')) return;
    var nom=(el.textContent||'').trim(); if(!nom || /^clique sur le bouton/i.test(nom)) return;
    e.preventDefault(); e.stopPropagation(); ouvrir(nom);
  }, true);

  window.Artiste={ ouvrir:ouvrir, fermer:fermer };
  panneau();
})();
