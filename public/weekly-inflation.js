// v281 · Inflación semanal en supermercados (precios online) — experimental.
(function(){
  const fmt=(v,d=2)=>v==null||!isFinite(v)?'—':`${v>0?'+':''}${v.toLocaleString('es-AR',{minimumFractionDigits:d,maximumFractionDigits:d})}%`;
  const MES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  const dd=d=>{const [y,m,x]=d.split('-');return `${+x}/${+m}`;};
  const ddLong=d=>{const [y,m,x]=d.split('-');return `${+x} de ${MES[m-1]}`;};
  let chart=null;
  function tone(card,v){card.classList.remove('wk-up','wk-down');if(v==null)return;if(v>0.05)card.classList.add('wk-up');else if(v<-0.05)card.classList.add('wk-down');}
  function set(key,value,period,note){const c=document.querySelector(`#wkinfGrid [data-wk="${key}"]`);if(!c)return;c.querySelector('[data-value]').textContent=fmt(value);if(period!=null)c.querySelector('[data-period]').textContent=period;c.querySelector('[data-note]').textContent=note||'';tone(c,value);}
  function render(S){
    const grid=document.getElementById('wkinfGrid');if(!grid)return;
    if(!S||!S.ready){
      const st=S?.status?Object.values(S.status):[];const ok=st.filter(x=>x.ok).length;
      set('total',null,'Variación semanal',st.length?`Primer relevamiento en curso (${ok} de ${st.length} cadenas). El índice arranca con el primer día completo.`:'El relevamiento diario empieza hoy a partir de las 10. La primera variación aparece al segundo día.');
      set('alimentos',null,'Variación semanal','');set('month',null,'Canasta de supermercado','');return;
    }
    const last=ddLong(S.last);
    const per={avg7:'Últimos 7 días vs. 7 anteriores',p2p7:'Últimos 7 días',sinceStart:`Desde el ${ddLong(S.start)}`}[S.method];
    const noteW={avg7:`Promedio de los últimos 7 días contra el de los 7 anteriores. Último relevamiento: ${last}.`,p2p7:`Precio del ${last} contra el de una semana antes.`,sinceStart:`Todavía no hay una semana completa: variación acumulada desde el primer relevamiento (${S.nDays} ${S.nDays===1?'día':'días'}). Último: ${last}.`}[S.method];
    set('total',S.weekly.total,per,noteW);
    set('alimentos',S.weekly.alimentos,per,`División 01 del IPC: ${S.divisions.alimentos.w.toLocaleString('es-AR')}% de la canasta total del INDEC.`);
    const [y,m]=S.monthLabel.split('-');const mes=`${MES[m-1]} ${y}`;
    const noteM={avg:`Promedio de ${mes} hasta el ${last} contra el promedio del mes anterior (comparable con la forma de medir del INDEC).`,p2p:`Precios del ${last} contra el último relevamiento del mes anterior.`,sinceMonthStart:`Desde el primer relevamiento del mes.`}[S.monthMethod];
    set('month',S.month.total,`Canasta de supermercado · ${mes}`,noteM);
    const body=document.getElementById('wkinfBody');body.hidden=false;
    const rows=Object.values(S.classes).sort((a,b)=>b.w-a.w).map(c=>`<tr><td>${c.name} <small>${c.code}</small></td><td>${c.w.toLocaleString('es-AR')}%</td><td class="${c.weekly>0.05?'up':c.weekly<-0.05?'down':''}">${fmt(c.weekly)}</td></tr>`).join('');
    document.getElementById('wkinfRows').innerHTML=rows;
    if(window.Chart&&S.days.length){
      const labels=S.days.map(x=>dd(x.d));
      const ds=[['Total súper','total','#0b5bd3'],['Alimentos','alimentos','#d5a021'],['Limpieza','limpieza','#0d8a67'],['Cuidado personal','cuidado','#9b59b6']].map(([l,k,c],i)=>({label:l,data:S.days.map(x=>x[k]),borderColor:c,backgroundColor:c,borderWidth:i?1.5:2.5,pointRadius:S.days.length<20?2:0,tension:.2}));
      if(chart)chart.destroy();
      chart=new Chart(document.getElementById('wkinfChart'),{type:'line',data:{labels,datasets:ds},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{labels:{boxWidth:10,font:{size:11}}},tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${c.parsed.y.toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2})}`}},title:{display:true,text:`Índice diario (${ddLong(S.start)} = 100)`,font:{size:12}}},scales:{y:{ticks:{font:{size:11}}},x:{ticks:{font:{size:11},maxTicksLimit:10}}}}});
    }
  }
  async function load(){try{const r=await fetch('/api/weekly-inflation',{cache:'no-cache'});render(r.ok?await r.json():null);}catch(e){console.warn('inflación semanal',e);render(null);}}
  window.MacroWeeklyInflation={render};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',load);else load();
})();
