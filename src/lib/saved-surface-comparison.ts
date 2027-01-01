import {projectSavedSurface,type SavedSurface} from './saved-surface.ts';
import {compareSurfaces} from './surface.ts';

function evidence(surface:SavedSurface){
 return {surfaceCoverage:surface.surfaceCoverage,definitionCount:surface.surface.length,
  frameCoverage:surface.frameCoverage,frameCount:surface.frameCount,retainedFrameCount:surface.retainedFrameCount,
  recordingFormat:surface.provenance?'mcporter':'unspecified'};
}

/**
 * Compare two independent supplied artifacts, never authenticated server or
 * session identities. The shared comparator generates detailed local review
 * notes, but only bounded counts may cross this summary's evidence boundary.
 */
export function summarizeSavedSurfaceComparison(beforeValue:unknown,afterValue:unknown){
 const before=projectSavedSurface(beforeValue),after=projectSavedSurface(afterValue);
 const notes=compareSurfaces(before.surface,after.surface);
 if(notes.length>100_000)throw Error('Comparison exceeds note budget.');
 const observations={notObservedBeforeUnconfirmed:0,notObservedAfterUnconfirmed:0,sharedNameFieldDifferenceNotes:0,indeterminateNotes:0};
 for(const note of notes){
  if(note.kind==='removed')observations.notObservedAfterUnconfirmed++;
  else if(note.kind==='added')observations.notObservedBeforeUnconfirmed++;
  else if(note.kind==='ambiguous')observations.indeterminateNotes++;
  else if(['schema','required','description','annotations'].includes(note.kind))observations.sharedNameFieldDifferenceNotes++;
  else throw Error('Unknown comparison note.');
 }
 return {schema:'mcpscope.saved-surface-comparison/1',evidence:{origin:'independent-supplied-artifacts',authenticated:false,sameServerEstablished:false,sessionContinuity:'unknown'},
  before:evidence(before),after:evidence(after),observations,
  note:'Counts describe retained supplied fields, not confirmed additions/removals, changes to the same server, unique failures, full catalog coverage, compatibility or authorization. Indeterminate notes include masked or ambiguous identities and masked fields. Zero notes do not establish equivalence. No calls replayed or endpoints contacted.'};
}
