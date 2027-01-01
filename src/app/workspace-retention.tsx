'use client';
import {useLayoutEffect,useMemo,useRef} from 'react';
import {Trash2} from 'lucide-react';
import {workspaceUsage,type WorkspaceUsage} from '../lib/workspace-capacity';

const integer = (value:number) => value.toLocaleString('en-US');

function Allowance({label,usage,unit}:{label:string;usage:WorkspaceUsage['captures'];unit:string}){
 const remaining = integer(usage.remaining);
 const used = integer(usage.used);
 const limit = integer(usage.limit);
 const description = used+' of '+limit+' '+unit+' used; '+remaining+' '+unit+' remaining.';
 return <div className="retention-allowance">
  <dt>{label}</dt>
  <dd>
   <strong>{used} / {limit}{unit==='bytes'?' bytes':''}</strong>
   <span>{remaining} {unit} remaining</span>
   <meter min={0} max={usage.limit} value={usage.used} aria-label={label} aria-valuetext={description}/>
  </dd>
 </div>;
}

export default function WorkspaceRetention({data,busy,onClear}:{data:Parameters<typeof workspaceUsage>[0];busy:boolean;onClear:()=>void}){
 const usage=useMemo(()=>workspaceUsage(data),[data]);
 const empty=!usage.captures.used&&!usage.snapshots.used;
 const heading=useRef<HTMLHeadingElement>(null),restoreAfterClear=useRef(false);
 useLayoutEffect(()=>{
  if(empty&&restoreAfterClear.current){restoreAfterClear.current=false;heading.current?.focus({preventScroll:true});}
 },[empty]);
 return <section className="panel workspace-retention" aria-labelledby="retention-heading">
  <h2 id="retention-heading" ref={heading} tabIndex={-1}>Capture workspace retention</h2>
  <p className="panel-note">Local tab memory only. Captures undergo patterned masking on import; snapshots retain observed or supplied surface evidence.</p>
  <dl className="retention-allowances">
   <Allowance label="Capture slots" usage={usage.captures} unit="slots"/>
   <Allowance label="Snapshot slots" usage={usage.snapshots} unit="slots"/>
   <Allowance label="Serialized workspace bytes" usage={usage.serialized} unit="bytes"/>
   <div className="setting-row retention-fact"><dt>Retained frame rows</dt><dd>{integer(usage.frames)}</dd></div>
  </dl>
  <p className="panel-note" id="retention-budget-note">The 8 MiB budget measures UTF-8 JSON for retained captures, frames and snapshots together, including metadata and the empty workspace structure. It is the actual admission measure, not browser RAM, disk usage, input size or network traffic.</p>
  <p className="panel-note">Capture imports are limited to 1 MiB and 1,000 messages each; a saved surface is limited to 1 MiB. An MCPorter import can consume multiple capture slots. Available slots or bytes alone do not guarantee another import will fit.</p>
  <div className="retention-controls">
   <h3>Clear or export</h3>
   <p className="panel-note" id="retention-clear-note">Clear capture workspace removes all captures, frame rows and snapshots in this tab. Configuration reviews, their baselines and TOML inventory have separate clear controls. Reloading or closing this tab discards its application state. Downloaded files and other tabs are not affected; this is not secure erasure.</p>
   <p className="panel-note">Capture exports require a selected capture in Traffic. Automatic masking recognizes common credential patterns, not every secret; review the preview before sharing.</p>
   <button className="button danger" onClick={()=>{restoreAfterClear.current=true;onClear();}} disabled={busy||empty} aria-describedby="retention-clear-note"><Trash2 size={15}/> Clear capture workspace</button>
  </div>
 </section>;
}
