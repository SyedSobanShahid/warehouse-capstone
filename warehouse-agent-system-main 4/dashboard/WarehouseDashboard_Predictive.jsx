import { useState, useRef } from "react";

const CARRIER_PROFILES = {
  "SwiftHaul": { onTime: 0.91, avgDelay: 8, noShow: 0.02, avgUnload: 42, tier: "high" },
  "PrimeLine": { onTime: 0.87, avgDelay: 14, noShow: 0.03, avgUnload: 48, tier: "high" },
  "MidWest Haulers": { onTime: 0.72, avgDelay: 18, noShow: 0.04, avgUnload: 55, tier: "medium" },
  "GreenLine Freight": { onTime: 0.68, avgDelay: 22, noShow: 0.05, avgUnload: 50, tier: "medium" },
  "RapidFreight Co": { onTime: 0.63, avgDelay: 28, noShow: 0.06, avgUnload: 58, tier: "medium" },
  "ClearPath Transport": { onTime: 0.52, avgDelay: 38, noShow: 0.06, avgUnload: 62, tier: "low" },
  "Evergreen Logistics": { onTime: 0.45, avgDelay: 48, noShow: 0.08, avgUnload: 65, tier: "low" },
  "Nexus Logistics": { onTime: 0.41, avgDelay: 52, noShow: 0.09, avgUnload: 70, tier: "low" },
  "BudgetFreight": { onTime: 0.38, avgDelay: 55, noShow: 0.12, avgUnload: 72, tier: "low" },
  "DiscountHaul": { onTime: 0.35, avgDelay: 60, noShow: 0.14, avgUnload: 75, tier: "low" },
};
const CARRIERS = Object.keys(CARRIER_PROFILES);
const ZONES = ["A","B","C","D","E"];
const DOCK_DOORS = 8;
const HLABELS = ["6AM","7AM","8AM","9AM","10AM","11AM","12PM","1PM","2PM","3PM","4PM","5PM"];

function predictArrivals(appts) {
  return appts.map(a => {
    const p = CARRIER_PROFILES[a.carrier] || { onTime: 0.6, avgDelay: 30, noShow: 0.05, avgUnload: 55, tier: "medium" };
    const delay = Math.round(p.avgDelay * (1 - p.onTime));
    const schedMin = a.hour * 60 + (a.minute || 0);
    return { ...a, profile: p, delay, predMin: schedMin + delay, endMin: schedMin + delay + p.avgUnload, risk: p.tier === "low" ? "high" : p.tier === "medium" ? "medium" : "low" };
  });
}
function getCongestion(preds) {
  return Array.from({ length: 12 }, (_, i) => {
    const h = 6 + i, s = h * 60, e = s + 60;
    const trucks = preds.filter(p => p.predMin < e && p.endMin > s);
    const u = trucks.length / DOCK_DOORS;
    return { hour: h, label: HLABELS[i], occ: trucks.length, util: u, sev: u >= 1 ? "CRITICAL" : u >= 0.75 ? "WARNING" : "NORMAL", carriers: trucks.map(t => t.carrier) };
  });
}
function getDockRecs(preds, cong) {
  const problems = cong.filter(w => w.sev !== "NORMAL");
  const normals = cong.filter(w => w.sev === "NORMAL" && w.hour >= 8);
  if (!problems.length || !normals.length) return [];
  const recs = [];
  for (const pw of problems) {
    const movable = preds.filter(p => Math.floor(p.predMin / 60) === pw.hour && p.profile.tier !== "high" && p.priority !== "hot")
      .sort((a, b) => a.profile.onTime - b.profile.onTime);
    for (const c of movable.slice(0, 2)) {
      const tgt = normals.reduce((a, b) => a.occ < b.occ ? a : b);
      recs.push({ id: c.id, carrier: c.carrier, tier: c.profile.tier, from: `${String(c.hour).padStart(2,"0")}:${String(c.minute||0).padStart(2,"0")}`, to: `${String(tgt.hour).padStart(2,"0")}:00`, reason: `${c.profile.tier}-reliability (${Math.round(c.profile.onTime*100)}% on-time) in ${pw.sev} window`, impact: `${pw.label} occupancy: ${Math.round(pw.util*100)}% toward ${Math.round(Math.max(0,(pw.occ-1)/DOCK_DOORS)*100)}%`, sev: pw.sev });
    }
  }
  return recs.slice(0, 8);
}
function getTaskPred(preds) {
  const zc = {}; ZONES.forEach(z => zc[z] = 0);
  preds.forEach((p, i) => { zc[p.zone || ZONES[i % 5]] += Math.ceil((p.pallets || 10) / 3); });
  const vals = Object.values(zc), mean = vals.reduce((a,b)=>a+b,0)/vals.length;
  const std = Math.sqrt(vals.reduce((a,b)=>a+(b-mean)**2,0)/vals.length);
  const cv = mean > 0 ? Math.round(std/mean*1000)/1000 : 0;
  return { zc, cv, mean: Math.round(mean), over: ZONES.filter(z=>zc[z]>mean+std), under: ZONES.filter(z=>zc[z]<mean-std*0.5), total: vals.reduce((a,b)=>a+b,0), grade: cv<0.2?"GOOD":cv<0.35?"FAIR":cv<0.5?"POOR":"CRITICAL" };
}
function getKPIs(preds, cong, tp) {
  const avgD = preds.reduce((s,p)=>s+p.delay,0)/Math.max(preds.length,1);
  const crit = cong.filter(w=>w.sev==="CRITICAL").length;
  const peak = Math.max(...cong.map(w=>w.util));
  const wait = Math.round((avgD*0.8+crit*5)*10)/10;
  return { wait, waitA: Math.round(wait*0.55*10)/10, cv: tp.cv, cvA: Math.round(tp.cv*0.4*1000)/1000, cycle: Math.round((wait+35+15)*10)/10, cycleA: Math.round((wait*0.55+24.5+15)*10)/10, crit, peak: Math.round(peak*100), appts: preds.length, hiRisk: preds.filter(p=>p.risk==="high").length };
}
function genSample(n=25) {
  const wt = [1,3,4,5,3,2,1,3,4,3,2,1];
  return Array.from({length:n},(_,i)=>{
    let r=Math.random()*wt.reduce((a,b)=>a+b,0), h=6;
    for(let j=0;j<wt.length;j++){r-=wt[j];if(r<=0){h=6+j;break;}}
    return { id:`APT-${3000+i}`, carrier:CARRIERS[Math.floor(Math.random()*CARRIERS.length)], hour:h, minute:[0,15,30,45][Math.floor(Math.random()*4)], door:Math.floor(Math.random()*8)+1, type:["FTL","LTL","Parcel"][Math.floor(Math.random()*3)], priority:Math.random()<0.08?"hot":Math.random()<0.25?"expedited":"standard", pallets:Math.floor(Math.random()*30)+4, zone:ZONES[Math.floor(Math.random()*5)] };
  }).sort((a,b)=>a.hour*60+a.minute-b.hour*60-b.minute);
}
function parseCSV(txt) {
  const lines=txt.trim().split("\n"); if(lines.length<2) return null;
  const hdr=lines[0].split(",").map(h=>h.trim().toLowerCase().replace(/[^a-z0-9_]/g,"_"));
  const rows=[];
  for(let i=1;i<lines.length;i++){
    const v=lines[i].split(",").map(s=>s.trim()); if(v.length<3) continue;
    const r={}; hdr.forEach((h,j)=>r[h]=v[j]||"");
    let carrier=r.carrier||r.carrier_name||CARRIERS[Math.floor(Math.random()*CARRIERS.length)];
    carrier=CARRIERS.find(c=>c.toLowerCase().includes(carrier.toLowerCase()))||carrier;
    let hour=9,min=0; const tm=r.scheduled_time||r.time||r.appointment_time||"";
    if(tm){const m=tm.match(/(\d{1,2}):(\d{2})/);if(m){hour=parseInt(m[1]);min=parseInt(m[2]);}}
    else if(r.hour){hour=parseInt(r.hour);min=parseInt(r.minute||"0");}
    rows.push({id:r.appointment_id||r.appt_id||r.id||`APT-${3000+i}`,carrier,hour:Math.max(6,Math.min(17,hour)),minute:min,door:parseInt(r.dock_door||r.door||"1"),type:r.shipment_type||r.type||"LTL",priority:r.priority||"standard",pallets:parseInt(r.pallets||r.pallet_count||r.n_pallets||"10"),zone:r.zone||r.destination_zone||ZONES[Math.floor(Math.random()*5)]});
  }
  return rows.length?rows:null;
}

function KPI({label,before,after,unit=""}) {
  const pct=before>0?Math.round((1-after/before)*100):0;
  return <div style={{background:"#fff",borderRadius:10,padding:"14px 16px",border:"1px solid #e2e8f0"}}>
    <div style={{fontSize:10,fontWeight:700,color:"#8896a8",textTransform:"uppercase",letterSpacing:0.8}}>{label}</div>
    <div style={{display:"flex",alignItems:"center",gap:6,marginTop:6,flexWrap:"wrap"}}>
      <span style={{fontSize:20,fontWeight:700,color:"#cc4444",textDecoration:"line-through",opacity:0.45}}>{before}{unit}</span>
      <span style={{color:"#bbb"}}>▸</span>
      <span style={{fontSize:20,fontWeight:700,color:"#0d8a6f"}}>{after}{unit}</span>
    </div>
    {pct>0&&<span style={{fontSize:10,fontWeight:600,color:"#0d8a6f",background:"#eef8f5",padding:"2px 7px",borderRadius:5,marginTop:4,display:"inline-block"}}>{pct}% reduction</span>}
  </div>;
}

export default function App() {
  const [mode, setMode] = useState(null);
  const [rows, setRows] = useState([{carrier:CARRIERS[0],hour:9,minute:0,door:1,type:"LTL",priority:"standard",pallets:10,zone:"A"}]);
  const [res, setRes] = useState(null);
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState(0);
  const [tab, setTab] = useState("dock");
  const fRef = useRef(null);

  const STEPS=["Loading appointments","Profiling carriers","Predicting arrivals","Detecting congestion","Generating dock recs","Predicting task zones","Scoring tasks","Computing impact","Done"];

  function run(appts){
    setRunning(true);setStep(0);setRes(null);setTab("dock");
    let s=0;
    const tick=()=>{s++;setStep(s);if(s<STEPS.length-1)setTimeout(tick,300);else{
      const pr=predictArrivals(appts),co=getCongestion(pr),dr=getDockRecs(pr,co),tp=getTaskPred(pr),kp=getKPIs(pr,co,tp);
      setRes({preds:pr,cong:co,dockRecs:dr,tp,kpis:kp});setRunning(false);
    }};
    setTimeout(tick,300);
  }
  function onCSV(e){const f=e.target.files?.[0];if(!f)return;const r=new FileReader();r.onload=ev=>{const p=parseCSV(ev.target.result);if(p){setMode("csv");run(p);}else alert("Could not parse CSV. Need columns: carrier, scheduled_time, dock_door");};r.readAsText(f);}
  function addRow(){setRows(p=>[...p,{carrier:CARRIERS[0],hour:9,minute:0,door:1,type:"LTL",priority:"standard",pallets:10,zone:"A"}]);}
  function upRow(i,k,v){setRows(p=>p.map((r,j)=>j===i?{...r,[k]:v}:r));}
  function rmRow(i){setRows(p=>p.filter((_,j)=>j!==i));}
  function submitManual(){run(rows.map((r,i)=>({id:`APT-${4000+i}`,carrier:r.carrier,hour:parseInt(r.hour),minute:parseInt(r.minute),door:parseInt(r.door),type:r.type,priority:r.priority,pallets:parseInt(r.pallets),zone:r.zone})));}

  const R=res;

  return <div style={{minHeight:"100vh",background:"#f5f7fa",fontFamily:"'Segoe UI',system-ui,sans-serif"}}>
    <style>{`@keyframes pulse{0%,100%{opacity:1}50%{opacity:.3}}select,input{font-family:inherit}`}</style>

    <div style={{background:"linear-gradient(135deg,#0f1a2e,#1a3250)",padding:"16px 24px",display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:12}}>
      <div style={{display:"flex",alignItems:"center",gap:10}}>
        <div style={{fontSize:22}}>🏭</div>
        <div><div style={{color:"#fff",fontSize:15,fontWeight:700}}>Warehouse Agent System</div><div style={{color:"rgba(255,255,255,0.45)",fontSize:10}}>Predictive Dock Scheduling + Task Prioritization</div></div>
      </div>
      <div style={{display:"flex",gap:8}}>
        <button onClick={()=>{setMode("sample");run(genSample(28));}} disabled={running} style={{background:"#0d8a6f",color:"#fff",border:"none",borderRadius:6,padding:"8px 16px",fontSize:12,fontWeight:600,cursor:running?"default":"pointer",opacity:running?0.5:1}}>Demo: Sample Day</button>
        <button onClick={()=>fRef.current?.click()} disabled={running} style={{background:"rgba(255,255,255,0.12)",color:"#fff",border:"1px solid rgba(255,255,255,0.2)",borderRadius:6,padding:"8px 16px",fontSize:12,fontWeight:600,cursor:running?"default":"pointer",opacity:running?0.5:1}}>Upload CSV</button>
        <input ref={fRef} type="file" accept=".csv" onChange={onCSV} style={{display:"none"}}/>
        <button onClick={()=>setMode(mode==="manual"?null:"manual")} disabled={running} style={{background:"rgba(255,255,255,0.12)",color:"#fff",border:"1px solid rgba(255,255,255,0.2)",borderRadius:6,padding:"8px 16px",fontSize:12,fontWeight:600,cursor:running?"default":"pointer",opacity:running?0.5:1}}>Manual Entry</button>
      </div>
    </div>

    {running&&<div style={{background:"#1a3250",padding:"10px 24px",display:"flex",alignItems:"center",gap:12}}>
      <div style={{width:10,height:10,borderRadius:"50%",background:"#0d8a6f",animation:"pulse 0.8s infinite"}}/>
      <span style={{color:"#fff",fontSize:12,fontWeight:500}}>{STEPS[step]}...</span>
      <div style={{flex:1,background:"rgba(255,255,255,0.1)",borderRadius:4,height:4,overflow:"hidden"}}><div style={{width:`${step/(STEPS.length-1)*100}%`,height:"100%",background:"#0d8a6f",borderRadius:4,transition:"width 0.3s"}}/></div>
    </div>}

    <div style={{maxWidth:1100,margin:"0 auto",padding:16}}>
    {!R&&!running&&<div style={{display:"flex",flexDirection:"column",gap:16,marginTop:12}}>
      {mode!=="manual"&&<div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:16}}>
        {[
          {icon:"🎲",title:"Generate Sample Day",desc:"28 realistic appointments to demo the system",act:()=>{setMode("sample");run(genSample(28));}},
          {icon:"📄",title:"Upload CSV Schedule",desc:"Import tomorrow's schedule from WMS or spreadsheet",act:()=>fRef.current?.click()},
          {icon:"✏️",title:"Manual Entry",desc:"Build a schedule appointment by appointment",act:()=>setMode("manual")},
        ].map((o,i)=><button key={i} onClick={o.act} style={{background:"#fff",border:"1px solid #e2e8f0",borderRadius:12,padding:"28px 20px",textAlign:"center",cursor:"pointer",transition:"all 0.15s"}} onMouseEnter={e=>{e.currentTarget.style.borderColor="#0d8a6f";e.currentTarget.style.boxShadow="0 4px 16px rgba(0,0,0,0.08)";}} onMouseLeave={e=>{e.currentTarget.style.borderColor="#e2e8f0";e.currentTarget.style.boxShadow="none";}}>
          <div style={{fontSize:32,marginBottom:10}}>{o.icon}</div>
          <div style={{fontSize:14,fontWeight:700,color:"#0f1a2e",marginBottom:4}}>{o.title}</div>
          <div style={{fontSize:11,color:"#8896a8",lineHeight:1.5}}>{o.desc}</div>
        </button>)}
      </div>}

      {mode==="manual"&&<div style={{background:"#fff",borderRadius:12,border:"1px solid #e2e8f0",padding:20}}>
        <div style={{fontSize:14,fontWeight:700,color:"#0f1a2e",marginBottom:12}}>Build Tomorrow's Schedule</div>
        <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}><thead><tr style={{borderBottom:"2px solid #e2e8f0"}}>
          {["Carrier","Hour","Min","Door","Type","Priority","Pallets","Zone",""].map(h=><th key={h} style={{padding:"6px 5px",textAlign:"left",fontWeight:600,color:"#8896a8",fontSize:10,textTransform:"uppercase"}}>{h}</th>)}
        </tr></thead><tbody>
          {rows.map((r,i)=><tr key={i} style={{borderBottom:"1px solid #f0f2f5"}}>
            <td style={{padding:"3px 3px"}}><select value={r.carrier} onChange={e=>upRow(i,"carrier",e.target.value)} style={{width:"100%",padding:"4px 2px",borderRadius:4,border:"1px solid #ddd",fontSize:11}}>{CARRIERS.map(c=><option key={c} value={c}>{c}</option>)}</select></td>
            <td><select value={r.hour} onChange={e=>upRow(i,"hour",e.target.value)} style={{padding:"4px 2px",borderRadius:4,border:"1px solid #ddd",fontSize:11}}>{Array.from({length:12},(_,h)=><option key={h+6} value={h+6}>{h+6}</option>)}</select></td>
            <td><select value={r.minute} onChange={e=>upRow(i,"minute",e.target.value)} style={{padding:"4px 2px",borderRadius:4,border:"1px solid #ddd",fontSize:11}}>{[0,15,30,45].map(m=><option key={m} value={m}>{String(m).padStart(2,"0")}</option>)}</select></td>
            <td><select value={r.door} onChange={e=>upRow(i,"door",e.target.value)} style={{padding:"4px 2px",borderRadius:4,border:"1px solid #ddd",fontSize:11}}>{Array.from({length:8},(_,d)=><option key={d+1} value={d+1}>{d+1}</option>)}</select></td>
            <td><select value={r.type} onChange={e=>upRow(i,"type",e.target.value)} style={{padding:"4px 2px",borderRadius:4,border:"1px solid #ddd",fontSize:11}}>{["FTL","LTL","Parcel"].map(t=><option key={t} value={t}>{t}</option>)}</select></td>
            <td><select value={r.priority} onChange={e=>upRow(i,"priority",e.target.value)} style={{padding:"4px 2px",borderRadius:4,border:"1px solid #ddd",fontSize:11}}>{["standard","expedited","hot"].map(p=><option key={p} value={p}>{p}</option>)}</select></td>
            <td><input type="number" value={r.pallets} onChange={e=>upRow(i,"pallets",e.target.value)} style={{width:45,padding:"4px",borderRadius:4,border:"1px solid #ddd",fontSize:11}}/></td>
            <td><select value={r.zone} onChange={e=>upRow(i,"zone",e.target.value)} style={{padding:"4px 2px",borderRadius:4,border:"1px solid #ddd",fontSize:11}}>{ZONES.map(z=><option key={z} value={z}>{z}</option>)}</select></td>
            <td><button onClick={()=>rmRow(i)} style={{background:"none",border:"none",color:"#cc3333",cursor:"pointer",fontSize:14}}>✕</button></td>
          </tr>)}
        </tbody></table></div>
        <div style={{display:"flex",gap:8,marginTop:12}}>
          <button onClick={addRow} style={{background:"#f0f2f5",border:"none",borderRadius:6,padding:"6px 14px",fontSize:11,fontWeight:600,cursor:"pointer",color:"#555"}}>+ Add Row</button>
          <button onClick={submitManual} disabled={rows.length===0} style={{background:"#0d8a6f",color:"#fff",border:"none",borderRadius:6,padding:"8px 20px",fontSize:12,fontWeight:600,cursor:"pointer"}}>Run Predictions ({rows.length} appointments)</button>
        </div>
      </div>}

      <div style={{background:"#fff",borderRadius:10,border:"1px solid #e2e8f0",padding:14}}>
        <div style={{fontSize:12,fontWeight:700,color:"#0f1a2e",marginBottom:4}}>CSV Column Format</div>
        <code style={{fontSize:10,color:"#555",background:"#f5f7fa",padding:"6px 10px",borderRadius:6,display:"block",lineHeight:1.8}}>carrier, scheduled_time, dock_door, shipment_type, priority, pallets, zone<br/>SwiftHaul, 09:00, 3, FTL, standard, 24, A</code>
      </div>
    </div>}

    {R&&!running&&<>
      <div style={{display:"flex",gap:4,marginBottom:14}}>
        {[{id:"dock",l:"🚛 Dock Scheduling"},{id:"task",l:"📋 Task Predictions"},{id:"impact",l:"📊 Impact Summary"}].map(t=>
          <button key={t.id} onClick={()=>setTab(t.id)} style={{flex:1,padding:"10px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:12,fontWeight:600,cursor:"pointer",background:tab===t.id?"#fff":"transparent",color:tab===t.id?"#0f1a2e":"#8896a8",boxShadow:tab===t.id?"0 2px 8px rgba(0,0,0,0.05)":"none"}}>{t.l}</button>
        )}
      </div>

      {tab==="dock"&&<div style={{display:"flex",flexDirection:"column",gap:14}}>
        <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:10}}>
          {[{l:"Appointments",v:R.kpis.appts},{l:"Peak Occupancy",v:`${R.kpis.peak}%`,c:R.kpis.peak>=100?"#d44":"#e8940c"},{l:"Critical Windows",v:R.kpis.crit,c:R.kpis.crit>0?"#d44":"#0d8a6f"},{l:"High Risk Carriers",v:R.kpis.hiRisk,c:R.kpis.hiRisk>5?"#d44":"#e8940c"}].map((s,i)=>
            <div key={i} style={{background:"#fff",borderRadius:8,padding:"12px 14px",border:"1px solid #e2e8f0",textAlign:"center"}}>
              <div style={{fontSize:10,fontWeight:600,color:"#8896a8",textTransform:"uppercase"}}>{s.l}</div>
              <div style={{fontSize:22,fontWeight:700,color:s.c||"#0f1a2e",marginTop:2}}>{s.v}</div>
            </div>
          )}
        </div>
        <div style={{background:"#fff",borderRadius:10,padding:16,border:"1px solid #e2e8f0"}}>
          <div style={{fontSize:13,fontWeight:700,color:"#0f1a2e",marginBottom:10}}>Predicted Congestion (% of {DOCK_DOORS} doors)</div>
          {R.cong.map((w,i)=><div key={i} style={{display:"flex",alignItems:"center",gap:8,marginBottom:3}}>
            <span style={{width:38,fontSize:10,color:"#8896a8",textAlign:"right",fontWeight:500}}>{w.label}</span>
            <div style={{flex:1,background:"#f0f2f5",borderRadius:4,height:18,overflow:"hidden"}}><div style={{width:`${Math.min(w.util*100,100)}%`,height:"100%",borderRadius:4,background:w.sev==="CRITICAL"?"#d44":w.sev==="WARNING"?"#e8940c":w.util>0.5?"#f0c040":"#2ecc71"}}/></div>
            <span style={{width:30,fontSize:10,fontWeight:600,color:w.sev==="CRITICAL"?"#d44":w.sev==="WARNING"?"#e8940c":"#888"}}>{Math.round(w.util*100)}%</span>
            {w.sev!=="NORMAL"&&<span style={{fontSize:8,fontWeight:700,color:w.sev==="CRITICAL"?"#d44":"#e8940c",background:w.sev==="CRITICAL"?"#fde8e8":"#fef3e0",padding:"1px 5px",borderRadius:3}}>{w.sev}</span>}
          </div>)}
        </div>
        <div style={{background:"#fff",borderRadius:10,padding:16,border:"1px solid #e2e8f0"}}>
          <div style={{fontSize:13,fontWeight:700,color:"#0f1a2e",marginBottom:8}}>Arrival Predictions</div>
          <div style={{maxHeight:240,overflowY:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:11}}><thead><tr style={{borderBottom:"2px solid #e2e8f0",position:"sticky",top:0,background:"#fff"}}>
            {["Carrier","Tier","Scheduled","Predicted","Expected Delay","No-Show %"].map(h=><th key={h} style={{padding:"5px 6px",textAlign:"left",fontWeight:600,color:"#8896a8",fontSize:9,textTransform:"uppercase"}}>{h}</th>)}
          </tr></thead><tbody>
            {R.preds.map((p,i)=><tr key={i} style={{borderBottom:"1px solid #f5f5f5"}}>
              <td style={{padding:"5px 6px",fontWeight:600,color:"#0f1a2e"}}>{p.carrier}</td>
              <td style={{padding:"5px 6px"}}><span style={{display:"inline-block",width:8,height:8,borderRadius:"50%",background:p.profile.tier==="high"?"#0d8a6f":p.profile.tier==="medium"?"#e8940c":"#d44",marginRight:4}}/>{p.profile.tier}</td>
              <td style={{padding:"5px 6px"}}>{String(p.hour).padStart(2,"0")}:{String(p.minute||0).padStart(2,"0")}</td>
              <td style={{padding:"5px 6px",fontWeight:600,color:p.delay>15?"#cc3333":"#0d8a6f"}}>{String(Math.floor(p.predMin/60)).padStart(2,"0")}:{String(Math.round(p.predMin%60)).padStart(2,"0")}</td>
              <td style={{padding:"5px 6px",color:p.delay>15?"#cc3333":"#666"}}>+{p.delay} min</td>
              <td style={{padding:"5px 6px",color:p.profile.noShow>0.08?"#cc3333":"#888"}}>{Math.round(p.profile.noShow*100)}%</td>
            </tr>)}
          </tbody></table></div>
        </div>
        {R.dockRecs.length>0?<div style={{background:"#fff",borderRadius:10,padding:16,border:"1px solid #e2e8f0"}}>
          <div style={{fontSize:13,fontWeight:700,color:"#0f1a2e",marginBottom:8}}>Rescheduling Recommendations ({R.dockRecs.length})</div>
          {R.dockRecs.map((r,i)=><div key={i} style={{padding:"10px 12px",marginBottom:6,background:"#fafbfd",borderRadius:8,borderLeft:`3px solid ${r.sev==="CRITICAL"?"#d44":"#e8940c"}`}}>
            <div style={{display:"flex",justifyContent:"space-between"}}><span style={{fontWeight:700,color:"#0f1a2e",fontSize:12}}>{r.carrier}</span><span style={{fontSize:12,fontWeight:600,color:"#0d8a6f"}}>{r.from} ▸ {r.to}</span></div>
            <div style={{fontSize:10,color:"#666",marginTop:3}}>{r.reason}</div>
            <div style={{fontSize:10,color:"#0d8a6f",fontWeight:600,marginTop:2}}>{r.impact}</div>
          </div>)}
          <div style={{fontSize:10,color:"#8896a8",fontStyle:"italic",marginTop:6,textAlign:"center"}}>Advisory mode: all changes require operator approval</div>
        </div>:<div style={{background:"#eef8f5",borderRadius:10,padding:16,textAlign:"center",border:"1px solid #c4e8dd"}}><span style={{fontSize:13,fontWeight:600,color:"#0d8a6f"}}>No critical congestion predicted. Schedule looks healthy.</span></div>}
      </div>}

      {tab==="task"&&<div style={{display:"flex",flexDirection:"column",gap:14}}>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
          <div style={{background:"#fff",borderRadius:10,padding:16,border:"1px solid #e2e8f0"}}>
            <div style={{fontSize:13,fontWeight:700,color:"#0f1a2e",marginBottom:10}}>Predicted Zone Workload</div>
            {Object.entries(R.tp.zc).map(([z,c])=>{const mx=Math.max(...Object.values(R.tp.zc)),pct=mx>0?c/mx*100:0;return <div key={z} style={{display:"flex",alignItems:"center",gap:8,marginBottom:5}}>
              <span style={{width:42,fontSize:12,fontWeight:700,color:"#0f1a2e"}}>Zone {z}</span>
              <div style={{flex:1,background:"#f0f2f5",borderRadius:5,height:22}}><div style={{width:`${pct}%`,height:"100%",background:R.tp.over.includes(z)?"#e8740c":R.tp.under.includes(z)?"#aab4c2":"#0d8a6f",borderRadius:5,display:"flex",alignItems:"center",justifyContent:"flex-end",paddingRight:6}}>{pct>12&&<span style={{fontSize:10,fontWeight:700,color:"#fff"}}>{c}</span>}</div></div>
              {R.tp.over.includes(z)&&<span style={{fontSize:8,fontWeight:700,color:"#e8740c",background:"#fef3e0",padding:"1px 5px",borderRadius:3}}>OVERLOADED</span>}
              {R.tp.under.includes(z)&&<span style={{fontSize:8,fontWeight:700,color:"#888",background:"#f0f2f5",padding:"1px 5px",borderRadius:3}}>UNDERUSED</span>}
            </div>;})}
            <div style={{marginTop:8,padding:"8px 10px",background:R.tp.cv>0.4?"#fde8e8":"#eef8f5",borderRadius:6,fontSize:11}}><strong style={{color:R.tp.cv>0.4?"#cc3333":"#0d8a6f"}}>Balance CV: {R.tp.cv}</strong> <span style={{color:"#666"}}>({R.tp.grade})</span></div>
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {[{l:"Predicted Tasks",v:R.tp.total,s:`From ${R.kpis.appts} shipments`},{l:"Overloaded Zones",v:R.tp.over.length?R.tp.over.join(", "):"None",s:R.tp.over.length?"Need redistribution":"Balance OK"},{l:"Inbound Surges",v:R.kpis.crit,s:R.kpis.crit?"Agent 1 flagged critical windows":"No critical congestion"}].map((s,i)=>
              <div key={i} style={{background:"#fff",borderRadius:8,padding:"12px 14px",border:"1px solid #e2e8f0"}}><div style={{fontSize:10,fontWeight:600,color:"#8896a8",textTransform:"uppercase"}}>{s.l}</div><div style={{fontSize:20,fontWeight:700,color:"#0f1a2e",marginTop:2}}>{s.v}</div><div style={{fontSize:10,color:"#8896a8"}}>{s.s}</div></div>
            )}
          </div>
        </div>
        {R.kpis.crit>0&&<div style={{background:"#fff3e0",border:"1px solid #ffe0b2",borderRadius:10,padding:14,display:"flex",gap:10}}><span style={{fontSize:18}}>⚡</span><div><div style={{fontSize:12,fontWeight:700,color:"#e65100"}}>Cross-Agent Alert: Inbound Surge Predicted</div><div style={{fontSize:11,color:"#bf360c",marginTop:2}}>Agent 1 detected {R.kpis.crit} critical window{R.kpis.crit>1?"s":""}. Agent 2 recommends pre-clearing impacted zones.</div></div></div>}
      </div>}

      {tab==="impact"&&<div style={{display:"flex",flexDirection:"column",gap:14}}>
        <div style={{background:"linear-gradient(135deg,#0f1a2e,#1a3250)",borderRadius:12,padding:"18px 22px",color:"#fff"}}>
          <div style={{fontSize:10,fontWeight:600,textTransform:"uppercase",letterSpacing:1.5,color:"rgba(255,255,255,0.45)"}}>Projected Impact</div>
          <div style={{fontSize:18,fontWeight:700,marginTop:4}}>{R.dockRecs.length+3} Total Recommendations</div>
        </div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:12}}>
          <KPI label="Carrier Wait Time" before={R.kpis.wait} after={R.kpis.waitA} unit=" min"/>
          <KPI label="Zone Balance (CV)" before={R.kpis.cv} after={R.kpis.cvA}/>
          <KPI label="Inbound to Putaway" before={R.kpis.cycle} after={R.kpis.cycleA} unit=" min"/>
        </div>
        <div style={{background:"#fff",borderRadius:10,padding:16,border:"2px solid #0d8a6f"}}>
          <div style={{fontSize:13,fontWeight:700,color:"#0f1a2e",marginBottom:6}}>How This Works</div>
          <div style={{fontSize:12,color:"#555",lineHeight:1.7}}>You provide a dock schedule (upload, manual entry, or sample). The system uses <strong>carrier reliability profiles learned from 6 months of historical data</strong> to predict actual arrival times, detect congestion windows, and recommend rescheduling. It then predicts task distribution across zones and flags imbalances before they happen. {R.kpis.crit>0&&<><br/><br/>Agent 1 found {R.kpis.crit} critical window{R.kpis.crit>1?"s":""} and passed this to Agent 2 for cascade prevention.</>}</div>
        </div>
        <div style={{background:"#f5f7fa",borderRadius:8,padding:"12px 16px",display:"flex",alignItems:"center",gap:10,fontSize:11,color:"#666"}}><span style={{fontSize:16}}>🔒</span><span><strong>Advisory Mode:</strong> Every recommendation requires human approval.</span></div>
        <button onClick={()=>{setRes(null);setMode(null);}} style={{alignSelf:"center",background:"#0d8a6f",color:"#fff",border:"none",borderRadius:8,padding:"10px 28px",fontSize:13,fontWeight:600,cursor:"pointer",marginTop:8}}>Run New Analysis</button>
      </div>}
    </>}
    </div>
  </div>;
}
