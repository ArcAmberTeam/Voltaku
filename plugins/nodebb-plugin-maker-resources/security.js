'use strict';
// In-process limits complement NodeBB's account and CSRF protection on this local deployment.
function limiter({limit=120, windowMs=60000, now=Date.now, capacity=10000}={}) {
 const buckets = new Map(); let nextSweep=0;
 return (req,res,next) => {
  const time=now();
  if(time>=nextSweep) { for(const [key,b] of buckets) if(b.until<=time)buckets.delete(key); nextSweep=time+windowMs; }
  const key=req.ip || req.socket?.remoteAddress || 'unknown';
  let bucket=buckets.get(key);
  if(!bucket || bucket.until<=time) {
   if(!bucket && buckets.size>=capacity) {res.set('Retry-After','60');return res.status(429).json({error:'请求较多，请稍后重试'});}
   bucket={count:0,until:time+windowMs};buckets.set(key,bucket);
  }
  if(++bucket.count>limit) {res.set('Retry-After',String(Math.max(1,Math.ceil((bucket.until-time)/1000))));return res.status(429).json({error:'操作过于频繁，请稍后重试'});}
  next();
 };
}
module.exports.limiter=limiter;
module.exports.init=router=>{
 const writes=limiter({limit:120}),uploads=limiter({limit:15});
 router.use((req,res,next)=>{
  const custom=/^\/(api\/maker(?:\/|$)|feed(?:\/|$)|read(?:\/|$)|write(?:\/|$)|manage(?:\/|$)|pages(?:\/|$)|resources(?:\/|$)|activities(?:\/|$))/.test(req.path);
  if(!custom)return next();
  res.set('Cache-Control','private, no-store');
  res.set('X-Content-Type-Options','nosniff');
  res.set('Referrer-Policy','strict-origin-when-cross-origin');
  res.set('X-Frame-Options','SAMEORIGIN');
  res.append('Content-Security-Policy',"frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
  if(!req.path.startsWith('/api/maker/') || ['GET','HEAD','OPTIONS'].includes(req.method))return next();
  writes(req,res,()=>req.is('multipart/form-data') ? uploads(req,res,next) : next());
 });
};
