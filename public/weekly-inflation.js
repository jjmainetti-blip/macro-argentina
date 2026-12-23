// v281 · Inflación semanal en supermercados (precios online) — experimental.
// v287 · Variación de cada semana del mes en curso (1.ª: días 1–7, 2.ª: 8–14, 3.ª: 15–21, 4.ª: 22 a fin de mes),
// promedio móvil de las últimas 4 semanas y gráfico con todo el historial (semanas, meses o índice diario).
// Variación de una semana = promedio del índice diario de esa semana contra el promedio de la semana anterior
// (si no hay semana anterior relevada, punta a punta desde el primer relevamiento). Mes = promedio del mes contra el
// promedio del mes anterior (como mide el INDEC); sin mes anterior completo, punta a punta.
(function(){
  const fmt=(v,d=2)=>v==null||!isFinite(v)?'—':`${v>0?'+':''}${v.toLocaleString('es-AR',{minimumFractionDigits:d,maximumFractionDigits:d})}%`;
  const MES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  const MES3=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  const ORD=['1.ª','2.ª','3.ª','4.ª'];
  const dd=d=>{const [,m,x]=d.split('-');return `${+x}/${+m}`;};
  const ddLong=d=>{const [,m,x]=d.split('-');return `${+x} de ${MES[m-1]}`;};
  const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
  const pct=(a,b)=>a!=null&&b>0?(a/b-1)*100:null;
  let S=null,chart=null,view='weeks',div='total';

  // Semanas: id "AAAA-MM-W" (W = 1..4).
  const weekOf=d=>{const day=+d.slice(8);return `${d.slice(0,7)}-${day<=7?1:day<=14?2:day<=21?3:4}`;};
  const weekLabel=id=>{const [y,m,w]=id.split('-');return `${ORD[w-1]} semana de ${MES[m-1]}`;};
  const weekShort=id=>{const [y,m,w]=id.split('-');return `${ORD[w-1]} ${MES3[m-1]} ${y.slice(2)}`;};
  const weekRange=id=>{const [y,m,w]=id.split('-').map(Number);const last=new Date(Date.UTC(y,m,0)).getUTCDate();const a=(w-1)*7+1,b=w<4?w*7:last;return `${a}–${b}/${m}`;};

  function series(days,key){
    const weeks=[],byW=new Map();
    for(const x of days){const id=weekOf(x.d);if(!byW.has(id)){byW.set(id,[]);weeks.push(id);}byW.get(id).push(x);}
    const out=[];let prev=null;
    for(const id of weeks){
      const rows=byW.get(id),a=avg(rows.map(r=>r[key]));
      let v,basis;
      if(prev){v=pct(a,avg(byW.get(prev).map(r=>r[key])));basis='avg';}
      else if(rows.length>1){v=pct(rows.at(-1)[key],rows[0][key]);basis='p2p';}
      else{v=null;basis='base';}
      out.push({id,v,basis,from:rows[0].d,to:rows.at(-1).d,n:rows.length});prev=id;
    }
    return out;
  }
  function monthSeries(days,key){
    const months=[],byM=new Map();
    for(const x of days){const id=x.d.slice(0,7);if(!byM.has(id)){byM.set(id,[]);months.push(id);}byM.get(id).push(x);}
    const out=[];let prev=null;
    for(const id of months){const rows=byM.get(id);let v,basis;
      if(prev&&byM.get(prev).length>=10){v=pct(avg(rows.map(r=>r[key])),avg(byM.get(prev).map(r=>r[key])));basis='avg';}
      else if(prev){v=pct(rows.at(-1)[key],byM.get(prev).at(-1)[key]);basis='p2p';}
      else{v=rows.length>1?pct(rows.at(-1)[key],rows[0][key]):null;basis='sinceStart';}
      out.push({id,v,basis,from:rows[0].d,to:rows.at(-1).d,n:rows.length});prev=id;}
    return out;
  }
  function tone(card,v){card.classList.remove('wk-up','wk-down');if(v==null)return;if(v>0.05)card.classList.add('wk-up');else if(v<-0.05)card.classList.add('wk-down');}
  function set(key,value,period,note){const c=document.querySelector(`#wkinfGrid [data-wk="${key}"]`);if(!c)return;c.querySelector('[data-value]').textContent=fmt(value);if(period!=null)c.querySelector('[data-period]').textContent=period;c.querySelector('[data-note]').textContent=note||'';tone(c,value);}

  function render(data){
    S=data;const grid=document.getElementById('wkinfGrid');if(!grid)return;
    if(!S||!S.ready){
      const st=S?.status?Object.values(S.status):[];const ok=st.filter(x=>x.ok).length;
      set('week',null,'Semana en curso',st.length?`Primer relevamiento en curso (${ok} de ${st.length} cadenas). El índice arranca con el primer día completo.`:'El relevamiento diario empieza hoy a partir de las 10. La primera variación aparece al segundo día.');
      set('ma4',null,'Variación semanal promedio','');set('month',null,'Canasta de supermercado','');return;
    }
    const days=S.days||[],last=S.last,W=series(days,'total'),WA=series(days,'alimentos'),cur=W.at(-1);
    // tarjeta 1: semana en curso
    const curNote=cur.basis==='avg'?`Promedio de la semana (${weekRange(cur.id)}, ${cur.n} ${cur.n===1?'día relevado':'días relevados'}) contra el de la semana anterior. Alimentos: ${fmt(WA.at(-1)?.v)}. Último relevamiento: ${ddLong(last)}.`
      :cur.basis==='p2p'?`Desde el primer relevamiento (${ddLong(cur.from)}) hasta el ${ddLong(cur.to)}: todavía no hay una semana anterior para comparar.`:`Primer día relevado: la variación aparece desde el segundo día.`;
    set('week',cur.v,`${weekLabel(cur.id)[0].toUpperCase()+weekLabel(cur.id).slice(1)}${cur.to<weekEnd(cur.id)?' · en curso':''}`,curNote);
    // tarjeta 2: promedio móvil de las últimas 4 semanas
    const vals=W.filter(w=>w.v!=null).slice(-4),ma=avg(vals.map(w=>w.v));
    set('ma4',ma,vals.length<4?`Promedio de ${vals.length} ${vals.length===1?'semana':'semanas'} (hasta completar 4)`:'Variación semanal promedio',
      ma==null?'':`${vals.map(w=>weekShort(w.id)).join(', ')}. Equivale a ${fmt((Math.pow(1+ma/100,52/12)-1)*100,1)} por mes.`);
    // tarjeta 3: mes en curso
    const M=monthSeries(days,'total'),m=M.at(-1),[y,mm]=m.id.split('-');
    set('month',m.v,`Canasta de supermercado · ${MES[mm-1]} ${y}`,m.basis==='avg'?`Promedio de ${MES[mm-1]} hasta el ${ddLong(last)} contra el promedio del mes anterior (como mide el INDEC).`:m.basis==='p2p'?`Precios del ${ddLong(last)} contra el último relevamiento del mes anterior.`:`Desde el primer relevamiento (${ddLong(m.from)}).`);
    // semanas del mes en curso
    const box=document.getElementById('wkinfWeeks');box.hidden=false;
    const ym=last.slice(0,7);
    box.innerHTML=[1,2,3,4].map(n=>{const id=`${ym}-${n}`,w=W.find(x=>x.id===id),a=WA.find(x=>x.id===id),isCur=cur.id===id;
      const cls=w?.v==null?'na':w.v>0.05?'up':w.v<-0.05?'down':'';
      const sub=!w?(id<cur.id?'Sin relevamiento':'Todavía no empezó'):w.basis==='base'?'Primer día relevado':`${w.basis==='p2p'?`Desde el ${dd(w.from)} · `:''}Alimentos ${fmt(a?.v)}${isCur&&w.to<weekEnd(id)?' · en curso':''}`;
      return `<div class="wk-week${isCur?' cur':''}"><span>${ORD[n-1]} semana · ${weekRange(id)}</span><b class="${cls}">${w?fmt(w.v):'—'}</b><small>${sub}</small></div>`;}).join('');
    document.getElementById('wkinfBody').hidden=false;
    const rows=Object.values(S.classes||{}).sort((a,b)=>b.w-a.w).map(c=>`<tr><td>${c.name} <small>${c.code}</small></td><td>${c.w.toLocaleString('es-AR')}%</td><td class="${c.weekly>0.05?'up':c.weekly<-0.05?'down':''}">${fmt(c.weekly)}</td></tr>`).join('');
    document.getElementById('wkinfRows').innerHTML=rows;
    drawChart();
  }
  function weekEnd(id){const [y,m,w]=id.split('-').map(Number);const last=new Date(Date.UTC(y,m,0)).getUTCDate();return `${id.slice(0,7)}-${String(w<4?w*7:last).padStart(2,'0')}`;}

  function drawChart(){
    if(!S?.ready||!window.Chart)return;const days=S.days||[];if(!days.length)return;
    const el=document.getElementById('wkinfChart');if(chart)chart.destroy();
    const color=div==='alimentos'?'#d5a021':'#0b5bd3',name=div==='alimentos'?'Alimentos y bebidas':'Canasta de supermercado';
    const tip=c=>`${c.dataset.label}: ${view==='daily'?c.parsed.y.toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2}):fmt(c.parsed.y)}`;
    let cfg;
    if(view==='daily'){
      const keys=[['Total súper','total','#0b5bd3'],['Alimentos','alimentos','#d5a021'],['Limpieza','limpieza','#0d8a67'],['Cuidado personal','cuidado','#9b59b6']];
      cfg={type:'line',data:{labels:days.map(x=>dd(x.d)),datasets:keys.map(([l,k,c],i)=>({label:l,data:days.map(x=>x[k]),borderColor:c,backgroundColor:c,borderWidth:i?1.5:2.5,pointRadius:days.length<25?2:0,tension:.2}))},
        options:{plugins:{title:{display:true,text:`Índice diario (${ddLong(S.start)} = 100)`}}}};
    }else{
      const L=view==='weeks'?series(days,div):monthSeries(days,div),pts=L.filter(x=>x.v!=null);
      const labels=pts.map(x=>view==='weeks'?weekShort(x.id):`${MES3[+x.id.slice(5)-1]} ${x.id.slice(2,4)}`);
      const ds=[{type:'bar',label:name,data:pts.map(x=>+x.v.toFixed(3)),backgroundColor:pts.map(x=>x.v>=0?'rgba(214,69,65,.75)':'rgba(13,138,103,.75)'),borderRadius:4,maxBarThickness:42,order:2}];
      if(view==='weeks'&&pts.length>1){const ma=pts.map((x,i)=>{const s=pts.slice(Math.max(0,i-3),i+1);return +(avg(s.map(z=>z.v))).toFixed(3);});
        ds.push({type:'line',label:'Promedio móvil 4 semanas',data:ma,borderColor:'#071b35',backgroundColor:'#071b35',borderWidth:2,pointRadius:2,tension:.25,order:1});}
      cfg={type:'bar',data:{labels,datasets:ds},options:{plugins:{title:{display:true,text:view==='weeks'?`Variación semanal · ${name}`:`Variación mensual · ${name}`}},scales:{y:{ticks:{callback:v=>`${v}%`}}}}};
    }
    cfg.options=Object.assign({responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false}},cfg.options);
    cfg.options.plugins=Object.assign({legend:{labels:{boxWidth:10,font:{size:11}}},tooltip:{callbacks:{label:tip}}},cfg.options.plugins);
    cfg.options.plugins.title=Object.assign({font:{size:12}},cfg.options.plugins.title);
    cfg.options.scales=Object.assign({x:{ticks:{font:{size:11},maxTicksLimit:14}}},cfg.options.scales||{});
    chart=new Chart(el,cfg);
    document.querySelectorAll('[data-wkdiv]').forEach(b=>b.disabled=view==='daily');
  }
  document.addEventListener('click',e=>{const v=e.target.closest?.('[data-wkview]'),d=e.target.closest?.('[data-wkdiv]');
    if(v){view=v.dataset.wkview;document.querySelectorAll('[data-wkview]').forEach(b=>b.classList.toggle('active',b===v));drawChart();}
    if(d&&!d.disabled){div=d.dataset.wkdiv;document.querySelectorAll('[data-wkdiv]').forEach(b=>b.classList.toggle('active',b===d));drawChart();}});
  async function load(){try{const r=await fetch('/api/weekly-inflation',{cache:'no-cache'});render(r.ok?await r.json():null);}catch(e){console.warn('inflación semanal',e);render(null);}}
  window.MacroWeeklyInflation={render};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',load);else load();
})();
