export type PortabilityObservation={code:string;scope:'file';guidance:string}|{code:string;scope:'server';serverCount:number;guidance:string};
export type PortabilityReport={
 version:1;target:'copilot-portable-json-common-fields';inputMapping:'servers'|'mcpServers';serverCount:number;
 status:'review-needed'|'no-listed-differences';observations:PortabilityObservation[];boundary:string;
};
export function reviewPortability(input:unknown):PortabilityReport;
export const PORTABILITY_HINTS:readonly Readonly<{code:string;scope:'file'|'server';guidance:string}>[];
