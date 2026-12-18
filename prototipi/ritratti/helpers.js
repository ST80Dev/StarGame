const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hash=s=>{let h=2166136261;for(const c of s){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return h>>>0};
const rngOf=seed=>{let a=hash(seed);return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296}};
const pick=(r,a)=>a[Math.floor(r()*a.length)];
const ROLE={comandante:['#5cc8d6','Comandante'],ingegnere:['#e3a35f','Ingegnere di flotta'],stratega:['#a493f0','Stratega'],governatore:['#63c98f','Governatore'],consigliere:['#74aee0','Consigliere'],broker:['#dcbc5b','Broker Mekhari'],annunciatore:['#aab4bf','Rete Orionica']};
function hex2rgb(h){const n=parseInt(h.slice(1),16);return[n>>16,n>>8&255,n&255]}
const BAYER=[[0,.5],[.75,.25]];
function rgb2hsl([r,g,b]){r/=255;g/=255;b/=255;const M=Math.max(r,g,b),m=Math.min(r,g,b),l=(M+m)/2;let h=0,s=0;if(M!==m){const d=M-m;s=l>.5?d/(2-M-m):d/(M+m);h=M===r?(g-b)/d+(g<b?6:0):M===g?(b-r)/d+2:(r-g)/d+4;h*=60}return[h,s,l]}
function hsl2rgb([h,s,l]){h=((h%360)+360)%360;const c=(1-Math.abs(2*l-1))*s,x=c*(1-Math.abs((h/60)%2-1)),m=l-c/2;let [r,g,b]=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];return[Math.round((r+m)*255),Math.round((g+m)*255),Math.round((b+m)*255)]}
const toHex=c=>'#'+c.map(v=>Math.max(0,Math.min(255,v|0)).toString(16).padStart(2,'0')).join('');
const FN=['Ilsa','Corvan','Mireth','Daro','Seyla','Tavik','Oren','Kessa','Vael','Joran','Nyra','Bastien','Talia','Edrik','Sora','Malek'];
const LN=['Varenne','Okoro','Thale','Drask','Imhof','Sarrow','Keldane','Vos','Arlen','Marhet','Quell','Dovran','Eskar','Lund','Pereth','Cass'];
const ROLES=['comandante','ingegnere','stratega','governatore','consigliere','broker'];
