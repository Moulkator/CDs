/* Discographie d'un artiste : un clic sur un nom de groupe, n'importe où sur le site, ouvre un panneau
   par-dessus la page (la page en dessous ne bouge pas, on retrouve son scroll en fermant).
   Sources : Deezer (discographie complète) + données du site (sorties suivies, collection, liste de souhaits, commandes). */
(function(){
  var SEL = '#vGroupe, #listGrid .artistname, .rw-item > b, #pageSorties .card .g, #randG, .cmdrow b';
  var DATA=null, ouvert=false, jeton=0;

  function esc(s){ return (s==null?'':String(s)).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function norm(s){ return (s==null?'':String(s)).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(); }
  // titre sans les mentions d'édition (Deluxe, Remastered…), pour regrouper les versions d'un même disque
  function tnorm(t){ return norm(String(t||'').replace(/[\(\[][^\)\]]*(deluxe|edition|édition|remaster|bonus|version|expanded|anniversary|digipak|reissue|special|limited)[^\)\]]*[\)\]]/ig,'').replace(/\b(deluxe|remastered|remaster)\b/ig,'')); }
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
    return Promise.all(['data/sorties.json','data/collection.json','data/wishlist.json','data/mes-badges.json','data/artists.json'].map(getJSON)).then(function(r){
      DATA={ sorties:(r[0]&&r[0].items)||[], coll:r[1]||[], wish:r[2]||[], badges:r[3]||{}, artists:r[4]||[] }; return DATA;
    });
  }
  function owner(){ return document.body.classList.contains('owner'); }

  function fmtDate(d){ if(!d) return ''; d=String(d); var m=['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
    if(/^\d{4}-\d{2}-\d{2}/.test(d)) return (+d.slice(8,10))+' '+m[+d.slice(5,7)-1]+' '+d.slice(0,4);
    if(/^\d{4}-\d{2}/.test(d)) return m[+d.slice(5,7)-1]+' '+d.slice(0,4); return d.slice(0,4); }
  var TYPES={album:'Album', ep:'EP', single:'Single', compile:'Compilation'};

  /* ---------- Panneau ---------- */
  function panneau(){
    var p=document.getElementById('artPanel'); if(p) return p;
    p=document.createElement('div'); p.id='artPanel';
    p.innerHTML='<div class="ap-in"><div class="ap-head"><div class="ap-pic"></div><div class="ap-tit"><div class="ap-name"></div><div class="ap-sub"></div></div>'+
      '<label class="ap-opt"><input type="checkbox" id="apSingles"> Singles</label><button type="button" class="ap-close" title="Fermer (Échap)">✕</button></div><div class="ap-grid"></div></div>';
    document.body.appendChild(p);
    p.addEventListener('click',function(e){ if(e.target===p) fermer(); });
    p.querySelector('.ap-close').addEventListener('click',function(){ fermer(); });
    p.querySelector('#apSingles').addEventListener('change',function(){ afficher(); });
    return p;
  }
  var COURANT=null;
  function ouvrir(nom){
    nom=String(nom||'').trim(); if(!nom) return;
    var p=panneau(), mon=++jeton; COURANT={nom:nom, liste:null, nb:{}};
    p.querySelector('.ap-name').textContent=nom; p.querySelector('.ap-sub').textContent='Chargement de la discographie…';
    p.querySelector('.ap-pic').style.backgroundImage=''; p.querySelector('.ap-grid').innerHTML='';
    p.querySelector('#apSingles').checked=false;
    p.classList.add('on'); document.documentElement.classList.add('ap-lock'); p.querySelector('.ap-in').scrollTop=0;
    if(!ouvert){ ouvert=true; try{ history.pushState({artPanel:1},'',location.href); }catch(e){} }
    charger().then(function(D){ if(mon!==jeton) return; deezer(nom,D,function(ar,albums){ if(mon!==jeton) return; fusion(nom,D,ar,albums); }); });
  }
  function fermer(depuisHistorique){
    var p=document.getElementById('artPanel'); if(!p||!p.classList.contains('on')) return;
    p.classList.remove('on'); document.documentElement.classList.remove('ap-lock'); jeton++;
    if(ouvert){ ouvert=false; if(!depuisHistorique){ try{ history.back(); }catch(e){} } }
  }
  window.addEventListener('popstate',function(){ if(ouvert){ ouvert=false; fermer(true); } });
  document.addEventListener('keydown',function(e){ if(e.key==='Escape') fermer(); });

  function deezer(nom,D,fini){
    var ng=norm(nom), conf=D.artists.filter(function(a){ return norm(a.groupe)===ng; })[0]||{};
    function albums(ar){ jsonp('https://api.deezer.com/artist/'+ar.id+'/albums?limit=300',function(r){ fini(ar,(r&&r.data)||[]); },function(){ fini(ar,[]); }); }
    if(conf.deezer_id){ jsonp('https://api.deezer.com/artist/'+conf.deezer_id,function(a){ albums(a&&a.id?a:{id:conf.deezer_id,name:nom}); },function(){ albums({id:conf.deezer_id,name:nom}); }); return; }
    jsonp('https://api.deezer.com/search/artist?q='+encodeURIComponent(conf.search||nom)+'&limit=10',function(r){
      var h=((r&&r.data)||[]), ex=h.filter(function(a){ return norm(a.name)===ng; }).sort(function(a,b){ return (b.nb_fan||0)-(a.nb_fan||0); })[0];
      if(ex) albums(ex); else fini(null,[]);
    },function(){ fini(null,[]); });
  }

  function fusion(nom,D,ar,albums){
    var ng=norm(nom), today=new Date().toISOString().slice(0,10), par={};
    function ajoute(t,o){ var k=tnorm(t)+'|'+(o.type==='single'?'s':''); if(!tnorm(t)) return; var x=par[k];
      if(!x){ par[k]=o; o.titre=t; o.st={}; return; }
      if(o.date && (!x.date || (o.date.length>x.date.length && o.date.slice(0,4)===x.date.slice(0,4)) || (o.date.length===x.date.length && o.date<x.date))) x.date=o.date;
      if(x.type!=='album' && o.type==='album') x.type='album';
      if(String(t).length<String(x.titre).length) x.titre=t;
      if(!x.cover && o.cover) x.cover=o.cover; if(!x.lien && o.lien) x.lien=o.lien; }
    albums.forEach(function(a){ ajoute(a.title,{date:a.release_date||'', type:a.record_type||'album', cover:a.cover_medium||'', lien:a.link||''}); });
    D.sorties.forEach(function(i){ if(norm(i.groupe)===ng) ajoute(i.album,{date:i.date||'', type:i.type||'album', cover:i.pochette||''}); });
    function statut(liste,cle){ (liste||[]).forEach(function(r){ if(!r||norm(r.groupe)!==ng||!r.album) return; var k=tnorm(r.album)+'|';
      if(!par[k]) ajoute(r.album,{date:String(r.annee||'').slice(0,4), type:'album', cover:r.pochette||''}); if(par[k]) par[k].st[cle]=1; }); }
    statut(D.coll,'coll'); statut(D.wish,'wish');
    var cmd=(D.badges.commandes||[]); try{ cmd=cmd.concat(JSON.parse(localStorage.getItem('commandes-v1')||'[]')); }catch(e){}
    if(owner()) statut(cmd,'cmd');
    var liste=Object.keys(par).map(function(k){ var x=par[k]; if(x.date && x.date>today) x.st.avenir=1; return x; });
    liste.sort(function(a,b){ return (b.date||'0')<(a.date||'0')?-1:(b.date||'0')>(a.date||'0')?1:0; });
    COURANT.liste=liste; COURANT.ar=ar; afficher();
  }

  function afficher(){
    var p=panneau(), C=COURANT; if(!C||!C.liste) return;
    var singles=p.querySelector('#apSingles').checked, n={album:0,ep:0,single:0,compile:0}, nColl=0;
    C.liste.forEach(function(x){ n[x.type]=(n[x.type]||0)+1; if(x.st.coll) nColl++; });
    var vis=C.liste.filter(function(x){ return singles || x.type!=='single'; });
    var pic=C.ar&&(C.ar.picture_medium||C.ar.picture); p.querySelector('.ap-pic').style.backgroundImage=pic?'url("'+pic+'")':'';
    var sub=[n.album?n.album+' album'+(n.album>1?'s':''):'', n.ep?n.ep+' EP':'', n.compile?n.compile+' compil.':'', n.single?n.single+' single'+(n.single>1?'s':''):''].filter(Boolean).join(' · ');
    p.querySelector('.ap-sub').textContent=(sub||'Aucun disque trouvé')+(nColl?' — '+nColl+' dans la collection':'')+(C.ar?'':' (introuvable sur Deezer)');
    p.querySelector('.ap-opt').style.display=n.single?'':'none';
    p.querySelector('.ap-grid').innerHTML=vis.map(function(x){
      var b=[]; if(x.st.coll) b.push('<span class="ap-b ap-coll">📀 Possédé</span>'); if(x.st.cmd) b.push('<span class="ap-b ap-cmd">🛒 Commandé</span>');
      if(x.st.wish) b.push('<span class="ap-b ap-wish">🎁 Liste de souhaits</span>'); if(x.st.avenir) b.push('<span class="ap-b ap-avenir">🔜 À venir</span>');
      var cov=x.cover?'<img src="'+esc(x.cover)+'" alt="" loading="lazy" data-g="'+esc(C.nom)+'" data-a="'+esc(x.titre)+'">':'<div class="ap-ph">♫</div>';
      return '<div class="ap-card'+(x.st.coll?' possede':'')+'">'+(x.lien?'<a href="'+esc(x.lien)+'" target="_blank" rel="noopener" title="Ouvrir sur Deezer">'+cov+'</a>':cov)+
        '<div class="ap-t">'+esc(x.titre)+'</div><div class="ap-d">'+esc([fmtDate(x.date),TYPES[x.type]||x.type].filter(Boolean).join(' · '))+'</div>'+(b.length?'<div class="ap-bs">'+b.join('')+'</div>':'')+'</div>';
    }).join('') || '<div class="ap-vide">Rien trouvé pour ce groupe.</div>';
  }

  // Un clic sur un nom de groupe ouvre sa discographie (sans déclencher l'action de la carte)
  document.addEventListener('click',function(e){
    if(!e.target.closest || document.body.classList.contains('editing-mode')) return;
    var el=e.target.closest(SEL); if(!el || el.closest('#artPanel')) return;
    var nom=(el.textContent||'').trim(); if(!nom || /^clique sur le bouton/i.test(nom)) return;
    e.preventDefault(); e.stopPropagation(); ouvrir(nom);
  }, true);

  window.Artiste={ ouvrir:ouvrir, fermer:fermer };
})();
