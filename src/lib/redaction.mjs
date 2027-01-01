/** Shared, deliberately incomplete masking for known credential representations. */
const tokenPattern=/(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{10,}|xox[baprs]-[A-Za-z0-9-]{12,}|\bBearer[ \t]+[A-Za-z0-9._~+/=-]{12,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_.-]+)|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gi;
const secretKey = /^(authorization|proxy[_-]?authorization|cookie|set-cookie|x-api-key|api[_-]?key|(?:access|refresh|session)[_-]?token|token|password|client[_-]?secret|secret|private[_-]?key|(?:aws[_-]?)?secret[_-]?access[_-]?key|database[_-]?url|connection[_-]?string)$/i;
export const isCredentialKey = key => secretKey.test(key);
export const hasMaskedMarker = value => typeof value==='string' && /\[REDACTED(?: KEY(?: [0-9]+)?)?\]/.test(value);

// A full URL with an explicitly recognized credential query key is sensitive,
// even if no userinfo or familiar provider token prefix is present. Decode only
// the parameter name (once, as in ordinary URL query parsing), never its value.
function credentialQuery(uri) {
 const queryStart=uri.indexOf('?'),fragment=uri.indexOf('#');
 if(queryStart<0||(fragment>=0&&fragment<queryStart))return false;
 const query=uri.slice(queryStart+1,fragment<0?undefined:fragment);
 return query.split('&').some(pair=>{
  const equal=pair.indexOf('=');
  if(equal<0)return false;
  try{return isCredentialKey(decodeURIComponent(pair.slice(0,equal).replace(/\+/g,' ')));}catch{return false;}
 });
}
export function redactText(value) {
 return String(value)
  .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"<>]+/gi,uri=>credentialQuery(uri)?'[REDACTED]':uri)
  .replace(tokenPattern,'[REDACTED]')
  // A credential-bearing URI can also contain sensitive paths/queries; mask the full URI.
  // Apostrophe is a legal URI sub-delimiter, not a safe place to stop masking.
  .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^/\s?#]+@[^\s"<>]*/gi,'[REDACTED]')
  // Mask recognized HTTP Basic credentials without treating ordinary "Basic ..." prose as credentials.
  .replace(/\bBasic[ \t]+([A-Za-z0-9+/]{4,}={0,2})(?![A-Za-z0-9+/=])/gi,(whole,encoded)=>{
   try{return atob(encoded).includes(':')?'[REDACTED]':whole;}catch{return whole;}
  });
}
