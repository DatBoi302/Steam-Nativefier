(async()=>{const w=g_PopupManager.GetExistingPopup('SP Desktop_uid0').window,d=w.document;
const btn=d.querySelector('[data-gpe-collapse-all]');let sc=d.querySelector('[data-gpe-coll]');while(sc&&!(/auto|scroll/.test(getComputedStyle(sc).overflowY)&&sc.scrollHeight>sc.clientHeight))sc=sc.parentElement;
const res={};for(const k of ['foldall','unfoldall']){const out=[];const t0=performance.now();btn.click();
while(performance.now()-t0<2600){out.push([Math.round(performance.now()-t0),sc.scrollHeight]);await new Promise(r=>w.requestAnimationFrame(r));}
let j=[];for(let i=1;i<out.length;i++){const dh=out[i][1]-out[i-1][1];if(Math.abs(dh)>150)j.push([out[i][0],dh]);}
await new Promise(r=>setTimeout(r,500));
res[k]={start:out[0][1],end:out.at(-1)[1],jumps:j,stuck:[...d.querySelectorAll('[data-gpe-coll]')].filter(e=>e.getAnimations().length||e.style.height).length,folded:d.querySelectorAll('[data-gpe-collapsed]').length};}
return res})()
