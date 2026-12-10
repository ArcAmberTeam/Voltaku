'use strict';

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
 '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

module.exports = function siteBrand({ siteTitle, siteLogo }) {
 const logo = siteLogo ? `<img class="site-wordmark" src="${escape(siteLogo)}" alt="" width="512" height="196">` : '';
 return `<a class="brand site-brand" href="/">${logo}<span class="site-brand-name">${escape(siteTitle)}</span></a>`;
};

module.exports.favicon = function favicon() {
 const config = nodebb.require('./src/meta').config;
 const url = config['brand:favicon'] || '/assets/uploads/system/favicon.ico';
 const updated = config['brand:favicon:updatedAt'];
 const href = updated ? url + (url.includes('?') ? '&' : '?') + 'v=' + encodeURIComponent(updated) : url;
 return '<link rel="icon" type="image/x-icon" href="' + escape(href) + '">';
};
