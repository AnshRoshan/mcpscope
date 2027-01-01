/** Narrow explicit-offset ISO date-time evidence. Generic capture parsing
 * accepts legacy Date.parse inputs; the relative timeline requires both
 * endpoints to satisfy this stricter predicate. No source text is emitted.
 */
export function explicitOffsetMillis(value:unknown):number|null{
 if(typeof value!=='string'||value.length>40)return null;
 const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
 if(!m)return null;
 const [year,month,day,hour,minute,second]=m.slice(1,7).map(Number);
 const leap=year%4===0&&(year%100!==0||year%400===0);
 const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
 if(month<1||month>12||day<1||day>days[month-1]||hour>23||minute>59||second>59)return null;
 if(m[7]!=='Z'&&(Number(m[9])>23||Number(m[10])>59||m[7]==='-00:00'))return null;
 const ms=Date.parse(value);
 return Number.isSafeInteger(ms)?ms:null;
}
