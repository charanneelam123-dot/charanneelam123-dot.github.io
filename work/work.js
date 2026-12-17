/* Project story pages: title fit, arrival and exit wipes, scroll reveals, and the project diagram loop.
   The diagram builders are copied from v26.html; the SVG markup itself is the settled final frame. */
(function(){
  'use strict';
  var D=document.documentElement;
  var RM=D.classList.contains('rm')||(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
  function q(s,r){return (r||document).querySelector(s);}
  function qa(s,r){return [].slice.call((r||document).querySelectorAll(s));}
  var GATE='cubic-bezier(.76,0,.24,1)';

  /* ---------- title fit: one line when it reads big enough, else wrap by word so the longest word fits ---------- */
  var title=q('.title');
  function fitTitle(){
    if(!title) return;
    var par=title.parentElement, cs=getComputedStyle(par);
    var avail=par.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);
    var W=window.innerWidth, H=window.innerHeight, mob=W<=768;
    var cap=mob?W*.24:Math.min(H*.3,W*.2);
    title.style.fontSize='100px';
    title.classList.add('one');
    var whole=title.scrollWidth;
    var one=100*avail*.985/whole;
    if(!mob&&one>=cap*.55){ title.style.fontSize=Math.min(one,cap).toFixed(2)+'px'; return; }
    title.classList.remove('one');
    var maxW=0; qa('.wd',title).forEach(function(w){ maxW=Math.max(maxW,w.offsetWidth); });
    var fs=maxW>0?Math.min(100*avail*.985/maxW,cap):100;
    title.style.fontSize=fs.toFixed(2)+'px';
  }
  fitTitle();
  if(document.fonts&&document.fonts.ready) document.fonts.ready.then(fitTitle);
  var rz; window.addEventListener('resize',function(){ clearTimeout(rz); rz=setTimeout(fitTitle,120); });

  /* ---------- sound: a short synthesized whoosh, only on a click (a user gesture), never on arrival ---------- */
  var actx=null, nbuf=null;
  function whoosh(){
    try{ if(localStorage.getItem('cn26-sound')==='0') return; }catch(e){}
    var AC=window.AudioContext||window.webkitAudioContext; if(!AC) return;
    try{
      if(!actx){ actx=new AC(); var n=actx.sampleRate; nbuf=actx.createBuffer(1,n,n); var d=nbuf.getChannelData(0); for(var i=0;i<n;i++) d[i]=Math.random()*2-1; }
      if(actx.state==='suspended') actx.resume();
      var t=actx.currentTime+.01, dur=.5;
      var g=actx.createGain(); g.gain.setValueAtTime(.0001,t); g.gain.exponentialRampToValueAtTime(.16,t+dur*.45); g.gain.exponentialRampToValueAtTime(.0001,t+dur);
      var out=g;
      if(actx.createStereoPanner){ var p=actx.createStereoPanner(); p.pan.setValueAtTime(-.7,t); p.pan.linearRampToValueAtTime(.7,t+dur); g.connect(p); out=p; }
      out.connect(actx.destination);
      var bp=actx.createBiquadFilter(); bp.type='bandpass'; bp.Q.value=1.2; bp.frequency.setValueAtTime(260,t); bp.frequency.exponentialRampToValueAtTime(2600,t+dur); bp.connect(g);
      var s=actx.createBufferSource(); s.buffer=nbuf; s.connect(bp); s.start(t); s.stop(t+dur+.02);
    }catch(e){}
  }

  /* ---------- wipes ---------- */
  var wipe=null, bar=wipe&&q('i',wipe), thin=wipe&&q('b',wipe), leaving=false;
  function anim(el,from,to,opts){ if(!el||!el.animate) return null; return el.animate([from,to],opts); }
  /* cross-document View Transitions (work.css opts in): when the browser runs one, the red wipe stands down */
  var VT=!RM&&('onpagereveal' in window)&&!!document.startViewTransition;
  function arrive(){
    if(!wipe||RM||!bar||!bar.animate){ if(wipe) wipe.style.visibility='hidden'; return; }
    wipe.classList.add('go');
    bar.style.transformOrigin='right'; thin.style.transformOrigin='right';
    anim(thin,{transform:'scaleX(1)'},{transform:'scaleX(0)'},{duration:360,delay:20,easing:GATE,fill:'both'});
    var a=anim(bar,{transform:'scaleX(1)'},{transform:'scaleX(0)'},{duration:400,delay:40,easing:GATE,fill:'both'});
    a.onfinish=function(){ if(!leaving) wipe.style.visibility='hidden'; };
  }
  function leave(href){
    leaving=true;
    if(!wipe||!bar||!bar.animate){ location.href=href; return; }
    wipe.classList.add('go'); wipe.style.visibility='visible';
    bar.getAnimations&&bar.getAnimations().forEach(function(x){x.cancel();});
    thin.getAnimations&&thin.getAnimations().forEach(function(x){x.cancel();});
    bar.style.transformOrigin='left'; thin.style.transformOrigin='left';
    anim(thin,{transform:'scaleX(0)'},{transform:'scaleX(1)'},{duration:220,easing:GATE,fill:'forwards'});
    anim(bar,{transform:'scaleX(0)'},{transform:'scaleX(1)'},{duration:250,delay:30,easing:GATE,fill:'forwards'});
    whoosh();
    setTimeout(function(){ location.href=href; },290);
  }
  function hideWipe(){ if(wipe){ wipe.classList.add('go'); wipe.style.visibility='hidden'; } }
  if(VT){
    /* pagereveal fires before the first frame; with a view transition the page grows in, without one the wipe runs */
    /* the head script records the event, because the first frame can come before this script runs */
    if(D.__pr) (D.__pr==='vt'?hideWipe:arrive)();
    else window.addEventListener('pagereveal',function(e){ if(e.viewTransition) hideWipe(); else arrive(); },{once:true});
  } else arrive();
  /* coming back through the history cache: drop the cover */
  window.addEventListener('pageshow',function(e){
    if(e.persisted&&wipe){ leaving=false; [bar,thin].forEach(function(el){ el.getAnimations&&el.getAnimations().forEach(function(x){x.cancel();}); el.style.transform='scaleX(0)'; }); wipe.style.visibility='hidden'; }
  });
  document.addEventListener('click',function(e){
    var a=e.target.closest&&e.target.closest('a[data-wipe]');
    if(!a) return;
    if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey) return;
    if(a.target&&a.target!=='_self') return;
    var href=a.href;
    if(/(^|\/)(\.\.\/?|index\.html|v26\.html)(#|$)/.test(href)||/^\.\.\/#/.test(href)){ try{ sessionStorage.setItem('cn26-from-story','1'); }catch(_){} }
    return; /* plain navigation: the full-screen red wipe was removed */
    if(VT) return; /* the browser runs a view transition instead */
    e.preventDefault();
    leave(href);
  });

  /* ---------- prefetch the next story page on intent ---------- */
  var pref={};
  function prefetch(e){
    var a=e.target.closest&&e.target.closest('a[href]');
    if(!a||a.target==='_blank'||a.origin!==location.origin||!/\.html$/.test(a.pathname)||a.pathname===location.pathname) return;
    var u=a.origin+a.pathname; if(pref[u]) return; pref[u]=1;
    var l=document.createElement('link'); l.rel='prefetch'; l.href=u; document.head.appendChild(l);
  }
  document.addEventListener('pointerenter',prefetch,true);
  document.addEventListener('focusin',prefetch);

  /* ---------- live demos sleep on free hosting: say so, and knock early ---------- */
  var woke={};
  function wake(a){ if(woke[a.href]||!window.fetch) return; woke[a.href]=1; try{ fetch(a.href,{mode:'no-cors',cache:'no-store',credentials:'omit'}).catch(function(){}); }catch(_){} }
  qa('a[data-demo]').forEach(function(a){
    a.addEventListener('pointerenter',function(){ wake(a); });
    a.addEventListener('focus',function(){ wake(a); });
    a.addEventListener('click',function(){
      wake(a);
      var st=a.parentNode.querySelector('.demo-st');
      if(st) st.textContent='Free hosting: the demo may take about 30 seconds to wake up.';
    });
  });

  /* ---------- motion layer (GSAP); the page is complete without it ---------- */
  var g=window.gsap;
  function showTitle(){ if(title) title.style.visibility='visible'; }
  if(!g||RM) { showTitle(); startViz(); return; }
  var fontsReady=(document.fonts&&document.fonts.ready)?Promise.race([document.fonts.ready,new Promise(function(r){setTimeout(r,1500);})]):Promise.resolve();
  fontsReady.then(motion);
  function motion(){
  fitTitle();
  if(window.ScrollTrigger) g.registerPlugin(window.ScrollTrigger);
  var ST=window.ScrollTrigger, SplitText=window.SplitText;
  var E='expo.out';

  /* hero title: chars rise out of a mask */
  if(title&&SplitText){
    try{
      var sp=SplitText.create(title,{type:'chars',charsClass:'ch',mask:'chars',aria:'auto'});
      g.from(sp.chars,{yPercent:115,duration:1.1,ease:E,stagger:.028,delay:.35});
    }catch(e){}
  }
  showTitle();
  g.from(qa('.h-idx, .h-bot, .h-meta'),{autoAlpha:0,y:24,duration:.9,ease:E,delay:.7,stagger:.1});

  if(ST){
    qa('.sec-t').forEach(function(h){
      var t=h;
      if(SplitText){ try{ t=SplitText.create(h,{type:'chars',charsClass:'ch',mask:'chars',aria:'auto'}).chars; }catch(e){} }
      g.from(t,{yPercent:110,duration:.9,ease:E,stagger:.02,scrollTrigger:{trigger:h,start:'top 88%',once:true}});
    });
    qa('[data-rv]').forEach(function(el){
      g.from(el,{autoAlpha:0,y:36,duration:.9,ease:E,scrollTrigger:{trigger:el,start:'top 90%',once:true}});
    });
    qa('.steps li').forEach(function(li,i){
      g.from(li,{autoAlpha:0,y:24,duration:.8,ease:E,delay:(i%5)*.06,scrollTrigger:{trigger:li,start:'top 92%',once:true}});
    });
    qa('[data-count]').forEach(function(el){
      var end=+el.getAttribute('data-count'), o={n:0};
      g.to(o,{n:end,duration:1.4,ease:'power3.out',scrollTrigger:{trigger:el,start:'top 90%',once:true},
        onStart:function(){ el.textContent='0'; },
        onUpdate:function(){ el.textContent=String(Math.round(o.n)); },
        onComplete:function(){ el.textContent=String(end); }});
    });
  }
  startViz();
  }

  /* ---------- the project diagram: loops while in view; reduced motion keeps the static final frame ---------- */
  function startViz(){
    var f=q('.pv[data-viz]');
    if(RM||!f||!window.gsap||!('IntersectionObserver' in window)) return;
    var g=window.gsap, E='expo.out', M='power2.inOut', hasDraw=!!window.DrawSVGPlugin;
    if(hasDraw) g.registerPlugin(window.DrawSVGPlugin);
    function $(r,s){return r.querySelector(s);} function $$(r,s){return [].slice.call(r.querySelectorAll(s));}
    function line(tl,el,at,dur){
      if(hasDraw) tl.fromTo(el,{drawSVG:'0%'},{drawSVG:'100%',duration:dur||.6,ease:E},at);
      else tl.fromTo(el,{opacity:0},{opacity:1,duration:dur||.6,ease:E},at);
      return tl;
    }
    function tl0(){ return g.timeline({repeat:-1,paused:true,repeatDelay:.2,defaults:{ease:M}}); }
    function say(tl,all,el,at){ tl.to(all,{opacity:0,duration:.2,ease:'none'},at).to(el,{opacity:1,duration:.45,ease:E},'>'); }
    function outro(tl,els){ tl.to(els,{opacity:0,duration:.5,ease:'power1.in'},'+=1.3'); }
    var B={
      agentic:function(s){
        var tok=$(s,'.tok'), dup=$(s,'.dup'), gate=$(s,'.gt'), chk=$(s,'.chk'), nd=$$(s,'.nd'), st=$$(s,'.st');
        var tl=tl0();
        tl.set([tok,chk],{opacity:1},0).set(tok,{x:50,y:150},0).set(dup,{x:50,y:150,opacity:0},0)
          .set(gate,{scaleY:1,transformOrigin:'50% 0%'},0).set(nd,{fillOpacity:0},0).set(st,{opacity:0},0);
        if(hasDraw) tl.set(chk,{drawSVG:'0%'},0); else tl.set(chk,{opacity:0},0);
        tl.fromTo(tok,{scale:0},{scale:1,duration:.5,ease:E},0).to(st[0],{opacity:1,duration:.4,ease:E},0)
          .to(nd[0],{fillOpacity:1,duration:.3},.2)
          .to(tok,{x:150,duration:.6},.35).to(nd[1],{fillOpacity:1,duration:.3},'>-.1')
          .to(tok,{y:86,duration:.35}).to(nd[4],{fillOpacity:1,duration:.3},'>-.1')
          .to(tok,{y:150,duration:.35})
          .to(tok,{x:242,duration:.55});
        say(tl,st,st[1],'>-.1'); say(tl,st,st[2],'+=.25');
        line(tl,chk,'+=.45',.5); say(tl,st,st[3],'<');
        tl.to(gate,{scaleY:0,duration:.35},'>-.1')
          .to(tok,{x:360,duration:.55},'>-.05').to(nd[2],{fillOpacity:1,duration:.3},'>-.1')
          .to(tok,{x:440,duration:.45}).to(nd[3],{fillOpacity:1,duration:.3},'>-.1')
          .to(gate,{scaleY:1,duration:.35},'<')
          .to(dup,{opacity:1,duration:.3,ease:E},'+=.1').to(dup,{x:242,duration:.8},'<');
        say(tl,st,st[4],'>-.1');
        tl.to(dup,{opacity:0,duration:.4,ease:'none'},'+=.45');
        outro(tl,[tok,chk].concat(st)); tl.to(nd,{fillOpacity:0,duration:.5,ease:'power1.in'},'<');
        return tl;
      },
      findoc:function(s){
        var qb=$(s,'.qb'), mk=$$(s,'.mk'), doc=$$(s,'.doc'), ex=$$(s,'.exo'), tg=$$(s,'.tg'), al=$$(s,'.al'), ct=$$(s,'.ct');
        var tl=tl0();
        tl.set(qb,{scaleX:0,transformOrigin:'0% 50%'},0).set(mk,{fill:'transparent'},0).set(doc,{opacity:1},0)
          .set(ex.concat(tg,ct),{opacity:0},0).set(al,{scaleX:0,transformOrigin:'0% 50%'},0)
          .to(qb,{scaleX:1,duration:.9,ease:E},.2)
          .to(mk[0],{fill:'currentColor',duration:.25},'+=.1').to(doc[1],{opacity:.55,duration:.5,ease:E},'<')
          .to(mk[1],{fill:'currentColor',duration:.25},'+=.35')
          .to(mk[2],{fill:'currentColor',duration:.25},'+=.35');
        [[0,0],[1,1],[2,0]].forEach(function(p,i){
          tl.to(al[i],{scaleX:1,duration:.6,ease:E},i?'+=.25':'+=.3').to(ct[i],{opacity:1,duration:.4,ease:E},'>-.15')
            .to([ex[p[1]],tg[p[1]]],{opacity:1,duration:.45,ease:E},'<');
        });
        outro(tl,[qb].concat(al,ct,ex,tg)); tl.to(mk,{fill:'transparent',duration:.5},'<').to(doc[1],{opacity:1,duration:.5},'<');
        return tl;
      },
      incident:function(s){
        var lg=$(s,'.lg'), hl=$(s,'.hl'), mt=$(s,'.mt'), cn=$(s,'.cn'), card=$(s,'.card'), ok=$(s,'.ok');
        var tl=tl0();
        tl.set(lg,{y:0},0).set([hl,card],{opacity:0},0);
        if(hasDraw) tl.set([mt,cn,ok],{drawSVG:'0%'},0); else tl.set([mt,cn,ok],{opacity:0},0);
        tl.to(lg,{opacity:1,duration:.3},0);
        for(var i=1;i<=4;i++) tl.to(lg,{y:-24*i,duration:.38,ease:E},.25+i*.42);
        line(tl,mt,.4,1.6);
        tl.to(hl,{opacity:1,duration:.4,ease:E},'+=.2');
        line(tl,cn,'+=.1',.4);
        tl.fromTo(card,{opacity:0,x:10},{opacity:1,x:0,duration:.6,ease:E},'>-.15');
        line(tl,ok,'+=.6',.45);
        outro(tl,[hl,cn,card,ok,mt,lg]);
        return tl;
      },
      fraud:function(s){
        var br=$$(s,'.br'), dt=$$(s,'.dt'), fl=$$(s,'.fl'), thr=$(s,'.thr'), rt=$(s,'.rt'), rtl=$(s,'.rtl');
        var tl=tl0();
        tl.set(br,{opacity:.45},0).set(dt,{opacity:1},0).set(dt,{scale:0,transformOrigin:'50% 50%'},0).set(fl.concat([thr,rt,rtl]),{opacity:0},0)
          .set(thr,{y:-50},0).set(rt,{y:-40},0);
        if(hasDraw) tl.set(br,{drawSVG:'0%'},0);
        br.forEach(function(b,i){
          var at=.2+i*.11;
          if(hasDraw) tl.to(b,{drawSVG:'100%',duration:.5,ease:E},at);
          tl.to(dt[i],{scale:1,duration:.4,ease:E},at+.15);
        });
        tl.to(thr,{opacity:1,duration:.4,ease:E},'+=.1')
          .to(thr,{y:34,duration:.7},'>').to(thr,{y:-14,duration:.6}).to(thr,{y:0,duration:.6,ease:E})
          .to(fl,{opacity:1,duration:.45,ease:E,stagger:.12},'>-.1')
          .to(rt,{opacity:1,y:0,duration:.7,ease:E},'+=.2').to(rtl,{opacity:1,duration:.45,ease:E},'<.2')
          .to(rt,{scale:.55,transformOrigin:'50% 50%',duration:.5},'+=.3');
        outro(tl,br.concat(dt,fl,[thr,rt,rtl])); tl.set(rt,{scale:1});
        return tl;
      },
      llmeval:function(s){
        var cl=$$(s,'.cl'), cur=$(s,'.cur'), cnt=$(s,'.cnt'), rh=$(s,'.rh'), o={n:0};
        var tl=tl0(), span=3.4;
        tl.set(cl,{opacity:0},0).set(cur,{opacity:0,x:0},0).set(rh,{x:270},0).set(o,{n:0},0)
          .call(function(){cnt.textContent='0';},null,0)
          .to(cur,{opacity:1,duration:.3,ease:E},.15)
          .to(cl,{opacity:1,duration:.18,ease:'none',stagger:span/80},.3)
          .to(cur,{x:344,duration:span,ease:'none'},.3)
          .to(rh,{x:460,duration:span,ease:'none'},.3)
          .to(o,{n:80,duration:span,ease:'none',onUpdate:function(){cnt.textContent=String(Math.round(o.n));}},.3)
          .to(cur,{opacity:0,duration:.3},'>');
        outro(tl,cl);
        return tl;
      },
      agentlab:function(s){
        var b=$$(s,'.al-b'), nm=$$(s,'.al-n'), nt=$(s,'.al-note');
        var tl=tl0();
        tl.set(b,{scaleX:0,transformOrigin:'0% 50%'},0).set(nm,{opacity:0},0).set(nt,{opacity:0},0)
          .to(b,{scaleX:1,duration:.8,ease:E,stagger:.14},.25)
          .to(nm,{opacity:1,duration:.35,ease:E,stagger:.1},.5)
          .to(nt,{opacity:1,duration:.5,ease:E},'>.1');
        outro(tl,b.concat(nm,[nt]));
        return tl;
      },
      changed:function(s){
        var bl=$$(s,'.bl'), br=$$(s,'.br2'), sk=$$(s,'.sk'), nw=$$(s,'.nw'), cx=$$(s,'.cx'), scan=$(s,'.scan'), nt=$(s,'.nt');
        var tl=tl0();
        tl.set(bl.concat(br),{scaleX:0,transformOrigin:'0% 50%'},0).set(nw,{opacity:0},0).set(nt,{opacity:0},0).set(scan,{opacity:0,y:-226},0);
        if(hasDraw) tl.set(sk.concat(cx),{drawSVG:'0%'},0); else tl.set(sk.concat(cx),{opacity:0},0);
        tl.to(bl,{scaleX:1,duration:.6,ease:E,stagger:.06},.2).to(br,{scaleX:1,duration:.6,ease:E,stagger:.06},.35)
          .to(scan,{opacity:1,duration:.3},'>-.2');
        [[0,-146],[1,-56]].forEach(function(p){
          tl.to(scan,{y:p[1],duration:.7},'>');
          line(tl,sk[p[0]],'>',.45);
          tl.fromTo(nw[p[0]],{opacity:0,x:12},{opacity:1,x:0,duration:.6,ease:E},'<.15');
          line(tl,cx[p[0]],'<.1',.4);
        });
        tl.to(scan,{y:0,opacity:0,duration:.6},'>').to(nt,{opacity:1,duration:.5,ease:E},'<.2');
        outro(tl,bl.concat(br,sk,nw,cx,[nt]));
        return tl;
      }
    };
    var svg=f.querySelector('svg'), st={vis:false,tl:null};
    function sync(){
      var on=st.vis&&!document.hidden;
      if(on){ if(!st.tl){ try{ st.tl=B[f.getAttribute('data-viz')](svg); st.tl.timeScale(Math.max(1,st.tl.duration()/8)); f._pvTl=st.tl; }catch(e){ return; } } st.tl.play(); }
      else if(st.tl) st.tl.pause();
    }
    new IntersectionObserver(function(es){ st.vis=es[es.length-1].isIntersecting; sync(); },{threshold:.25}).observe(f);
    document.addEventListener('visibilitychange',sync);
  }
})();
