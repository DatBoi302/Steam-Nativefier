(()=>{const id=2661400248;const o=appStore.GetAppOverviewByAppID(id);const d=appDetailsStore.GetAppDetails(id);
const pick=(x,re)=>x?Object.fromEntries(Object.entries(x).filter(([k,v])=>re.test(k)&&(typeof v!=='object'||v===null))):null;
return {ov:pick(o,/time|play|size|added|install|display|app_type|local/i), det:pick(d,/Shortcut|Played|Playtime|Install|Size|Path|Launch|bIs/i)}})()
