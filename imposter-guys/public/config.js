// Where the game server lives.
// Leave empty when the server itself serves this site (npm start, Render, Railway, Fly...).
// When the site is on static hosting (Netlify), put your server address here, e.g.
//   window.IG_SERVER = "https://imposter-guys.onrender.com";
window.IG_SERVER = /(^|\.)imposterguys\.com$/.test(location.hostname) ? "https://imposter-guys-production.up.railway.app" : "";
