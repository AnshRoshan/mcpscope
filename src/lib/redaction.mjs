/** Shared, deliberately incomplete masking for known credential representations. */
const tokenPattern=/(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{10,}|xox[baprs]-[A-Za-z0-9-]{12,}|\bBearer[ \t]+[A-Za-z0-9._~+/=-]{12,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_.-]+)|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gi;
export function redactText(value) {
 return String(value)
  .replace(tokenPattern,'[REDACTED]')
  // A credential-bearing URI can also contain sensitive paths/queries; mask the full URI.
  // Apostrophe is a legal URI sub-delimiter, not a safe place to stop masking.
  .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^/\s?#]+@[^\s"<>]*/gi,'[REDACTED]')
  // Mask recognized HTTP Basic credentials without treating ordinary "Basic ..." prose as credentials.
  .replace(/\bBasic[ \t]+([A-Za-z0-9+/]{4,}={0,2})(?![A-Za-z0-9+/=])/gi,(whole,encoded)=>{
   try{return atob(encoded).includes(':')?'[REDACTED]':whole;}catch{return whole;}
  });
}
