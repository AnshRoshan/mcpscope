export type PortabilitySnapshot={
 version:1;target:'copilot-portable-json-common-fields';inputMapping:'servers'|'mcpServers';serverCount:number;
 status:'review-needed'|'no-listed-differences';observations:({code:string;scope:'file'}|{code:string;scope:'server';serverCount:number})[]
};
export type PortabilityComparison={
 schemaVersion:1;format:'mcpscope-portability-comparison';target:'copilot-portable-json-common-fields';preflightVersion:1;
 before:{inputMapping:'servers'|'mcpServers';serverCount:number;status:'review-needed'|'no-listed-differences';fileHintGroups:number;serverHintGroups:number};
 after:PortabilityComparison['before'];
 fileHints:{code:string;beforePresent:boolean;afterPresent:boolean}[];
 serverHints:{code:string;beforeCount:number;afterCount:number;delta:number}[];
 boundary:string;
};
export function projectPortabilitySnapshot(report:unknown):PortabilitySnapshot;
export function comparePortabilitySnapshots(before:unknown,after:unknown):PortabilityComparison;
