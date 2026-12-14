import { CONSENT_COOKIE, COOKIE_MAX_AGE, MATCH_COOKIE, MATCH_KEYS, XID_COOKIE } from "@/lib/pinterestCookies";

/**
 * Inline script for the <head>, right after the admin's scripts. The Pinterest base tag queues "load" and "page" at once,
 * so its first event (init) used to leave before the app could say who the shopper is. While that queue waits for
 * Pinterest's own script, this adds the shopper's id and hashed details to "load" (Enhanced Match), or, after a cookie
 * decline, puts the tag's off switch first. Does nothing without the tag. The app takes over from there (pinterestTag.js).
 */
export const PINTEREST_BOOT_SCRIPT = `(function(){try{
var q=window.pintrk&&window.pintrk.queue;if(!q||!q.length)return;
var c=function(n){var m=document.cookie.match(new RegExp("(?:^|; )"+n+"=([^;]*)"));return m?decodeURIComponent(m[1]):""};
var l=function(k){try{return localStorage.getItem(k)||""}catch(e){return""}};
if(l("${CONSENT_COOKIE}")==="declined"){q.unshift(["setConsent",false]);return}
var ok=/^[a-zA-Z0-9-]{8,64}$/,x=c("${XID_COOKIE}");
if(!ok.test(x)){x=l("pairo_vid");if(!ok.test(x))x=window.crypto&&crypto.randomUUID?crypto.randomUUID():"";if(!x)return;
document.cookie="${XID_COOKIE}="+x+"; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"")}
var d={external_id:x};
c("${MATCH_COOKIE}").split("_").forEach(function(p){var kv=p.split(".");if(${JSON.stringify(MATCH_KEYS)}.indexOf(kv[0])>-1&&/^[a-f0-9]{64}$/.test(kv[1]||""))d[kv[0]]=kv[1]});
for(var i=0;i<q.length;i++)if(q[i][0]==="load")q[i][2]=Object.assign(d,q[i][2]);
}catch(e){}})();`;
