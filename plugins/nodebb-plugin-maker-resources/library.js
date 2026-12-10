'use strict';
const core=p=>nodebb.require(p),user=core('./src/user'),meta=core('./src/meta'),translator=core('./src/translator');
const {generateToken}=core('./src/middleware/csrf'),html=require('./page');
const registration=require('./registration');
module.exports.registration=registration;
module.exports.brandStyles = data => {
 data.links.push({rel:'stylesheet', href:core('nconf').get('relative_path')+'/assets/plugins/nodebb-plugin-maker-resources/public/brand.css?v=type1'});
 return data;
};
module.exports.aiReview = require('./ai-review');
module.exports.init=async({router,middleware})=>{
 require('./security').init(router);
 registration.init({router,middleware});
 const guard=[middleware.authenticateRequest,middleware.redirectToHomeIfBanned,middleware.maintenanceMode,middleware.registrationComplete];
 const auth=[...guard,middleware.ensureLoggedIn,middleware.applyCSRF];
 const wrap=fn=>async(req,res)=>{try{await fn(req,res);}catch(err){if(!res.headersSent)res.status(err.status||400).json({error:await translator.translate(err.message,meta.config.defaultLang)});}};
 const requireAdmin=(req,res,next)=>user.isAdministrator(req.uid).then(ok=>ok?next():res.status(403).json({error:'仅管理员可访问'})).catch(next);
 await require('./resource-service').init({router,guard,auth,requireAdmin,wrap});
 await require('./editorial').init({router,middleware});
 router.get('/api/maker/health',(req,res)=>res.json({service:'maker-community',version:'2.0.0'}));
 for(const route of ['/resources','/resources/new','/resources/:id','/resources/:id/edit'])router.get(route,...guard,wrap(async(req,res)=>{
 const account=req.uid?await user.getUserFields(req.uid,['username','userslug']):null;
 const navigation=await require('./cms').visibleNavigation();
 res.type('html').send(html({csrf:generateToken(req),user:account,uid:req.uid||0,siteTitle:meta.config.title,siteLogo:meta.config['brand:logo'],isAdmin:req.uid>0&&await user.isAdministrator(req.uid),path:req.path,navigation}));
 }));
};
