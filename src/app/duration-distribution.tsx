import {useId,useState} from 'react';
import {durationBands,type DurationBandCounts,type DurationDistribution,type DurationOutcome} from '../lib/duration-distribution';

type Props={left:DurationDistribution;right:DurationDistribution;coverageA:string;coverageB:string};
const outcomes:[DurationOutcome,string][]=[['all','All matched responses'],['result','Result received'],['rpc-error','RPC error'],['tool-error','Tool reported error']];
function CountBar({count,max}:{count:number;max:number}){
 return <td><span className="duration-dist__count">{count}</span><meter aria-hidden="true" className="duration-dist__meter" min={0} max={max} value={count} optimum={max}>{count}</meter></td>;
}
const coverage=(side:string,row:DurationBandCounts)=>`${side}: ${row.timed} measured of ${row.matched} matched; ${row.unavailable} unavailable.`;
export function DurationDistributionView({left,right,coverageA,coverageB}:Props){
 const id=useId(),[outcome,setOutcome]=useState<DurationOutcome>('all');
 const a=left[outcome],b=right[outcome],max=Math.max(0,...a.bands,...b.bands);
 return <details className="duration-dist">
   <summary>Observed duration distribution</summary>
   <p className="duration-dist__intro">Fixed millisecond bands show measured matched tool-call samples, not rates or quality. Compare the exact counts, including RPC and tool error outcomes when selected.</p>
   <div className="duration-dist__controls"><label htmlFor={id+'-outcome'}>Recorded outcome</label>
    <select id={id+'-outcome'} aria-describedby={id+'-coverage'} value={outcome} onChange={e=>setOutcome(e.target.value as DurationOutcome)}>{outcomes.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
   </div>
   <div className="duration-dist__coverage" id={id+'-coverage'} role="status" aria-atomic="true">
    <p>{coverage('A',a)} {coverage('B',b)}</p>
    <p>Frame rows retained / imported: A {coverageA}; B {coverageB}.</p>
   </div>
   <table className="duration-dist__table"><caption>{max?`Common bar scale: 0 to ${max} samples per band. Exact counts shown.`:'No observed durations for this outcome in either capture. Zero band counts do not imply zero latency.'}</caption>
    <thead><tr><th scope="col">Observed duration band</th><th scope="col">A samples</th><th scope="col">B samples</th></tr></thead>
    <tbody>{durationBands.map((name,i)=><tr key={name}><th scope="row">{name}</th><CountBar count={a.bands[i]} max={max||1}/><CountBar count={b.bands[i]} max={max||1}/></tr>)}
    <tr className="duration-dist__missing"><th scope="row">Unavailable duration (not in bands)</th><td>{a.unavailable}</td><td>{b.unavailable}</td></tr></tbody>
   </table>
   <p className="duration-dist__note">Only matched responses with finite, non-negative durations enter the bands. Unresolved and invalid correlations are not included. A measured zero has its own band. Samples may differ in number, traffic mix and timing coverage; neither bar length nor protocol status establishes performance improvement, result correctness or causation.</p>
 </details>;
}
