'use strict';
/* One shared footer and mobile navigation for all 26 pages. */
const contactEmail='findyourartist.in@gmail.com';
const contactLinks=[
 ['instagram','@findyourartist.in','https://www.instagram.com/findyourartist.in/'],
 ['email',contactEmail,'mailto:'+contactEmail],
 ['phone','+91 97668 87759','tel:+919766887759']
];
const contactChannels=()=>`<ul class="contact-channels">${contactLinks.map(([glyph,label,url])=>`<li><a href="${url}" aria-label="${{instagram:'Instagram',email:'Email',phone:'Call'}[glyph]} ${label}"><span class="channel-icon">${icon(glyph)}</span><span class="channel-label">${label}</span></a></li>`).join('')}</ul>`;
function mobileNavigation(){
 const links=role==='admin'?[['admin-dashboard','Dashboard','home'],['admin-partners','Partners','artists'],['admin-orders','Orders','calendar']]:
 role==='partner'?[['partner-orders','Orders','calendar'],['partner-schedule','Schedule','clock']]:
 [['index','Home','home'],['artists','Artists','artists'],['bookings','Bookings','calendar']];
 links.push([me?profileRoute():'login',me?'Profile':'Sign in',me?'profile':'signin']);
 return `<nav class="mobile" aria-label="Mobile">${links.map(([key,label,glyph])=>`<a href="${key}.html"${active===key?' aria-current="page"':''}>${glyph==='signin'?'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5M5 12h11m-4-4 4 4-4 4"/></svg>':icon(glyph)}<span>${label}</span></a>`).join('')}</nav>`;
}
function renderFooter(){
$('#footer').className='footer';
$('#footer').innerHTML=`<div class="wrap site-footer-wrap">
 <div class="site-footer-brand"><a class="brand footer-logo" href="index.html"><img src="assets/brand-art.webp" alt="Find Your Artist" width="450" height="393" loading="lazy" decoding="async"></a><p>At-home beauty services in Pune. Find an artist for everyday care or your next special occasion.</p></div>
 <nav class="site-footer-links" aria-label="Footer">
  <div><h2>Explore</h2><ul><li><a href="artists.html">Find an artist</a></li><li><a href="index.html#fya-how-title">How it works</a></li><li><a href="about.html">About us</a></li></ul></div>
  <div><h2>Support</h2><ul><li><a href="contact.html">Contact</a></li><li><a href="${me?profileRoute()+'.html':'login.html'}">${me?'My profile':'Sign in'}</a></li><li><a href="policy.html#cancellations">Cancellations and refunds</a></li></ul></div>
  <div><h2>Policies</h2><ul><li><a href="policy.html#terms">Terms and conditions</a></li><li><a href="policy.html#privacy">Privacy</a></li></ul></div>
 </nav>
 <section class="site-footer-contact" aria-labelledby="footer-contact-title"><h2 id="footer-contact-title">Get in touch</h2>${contactChannels()}</section>
 </div><div class="wrap site-footer-bottom"><small>© ${new Date().getFullYear()} Find Your Artist</small><small>At-home beauty in Pune</small></div>
 ${mobileNavigation()}`;
}
