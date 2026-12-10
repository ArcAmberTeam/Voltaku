'use strict';

const pageSize = 20;

function buildIndex(records) {
 const index = Object.values(records || {}).map(value => {
  const { id, uid, type, title, reward, created, hidden, pinned, closed, revision, body } = JSON.parse(value);
  return { id, uid, type, title, reward, created, hidden, pinned, closed, revision,
   searchText: (title + ' ' + body).toLowerCase() };
 });
 return index.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created - a.created || a.id.localeCompare(b.id));
}

exports.create = function (db, cache, key) {
 function index() {
  const cached = cache.get(key);
  if (cached) return cached;
  // Cache the in-flight read immediately. Invalidating it during a write also
  // detaches its eventual result, so it cannot repopulate a newer snapshot.
  const loading = db.getObject(key).then(buildIndex).catch(error => {
   if (cache.get(key) === loading) cache.del(key);
   throw error;
  });
  cache.set(key, loading);
  return loading;
 }

 return {
  invalidate: () => cache.del(key),
  async page({ uid, admin, mine, category, query, requestedPage }) {
   const needle = query.toLowerCase();
   const matched = (await index()).filter(item =>
    (admin || !item.hidden || (mine && item.uid === uid)) &&
    (!mine || item.uid === uid) && (!category || item.type === category) &&
    (!needle || item.searchText.includes(needle)));
   const pages = Math.max(1, Math.ceil(matched.length / pageSize));
   const current = Math.max(1, Math.min(pages, parseInt(requestedPage, 10) || 1));
   return { rows: matched.slice((current - 1) * pageSize, current * pageSize), current, pages };
  },
 };
};
